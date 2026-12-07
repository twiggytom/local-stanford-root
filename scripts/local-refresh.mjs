/**
 * Refresh the local catalog from Stanford's public sources, with no database.
 *
 *   npm run refresh
 *   npm run refresh -- --academic-year 20272028
 *   npm run refresh -- --skip-syllabi
 *   npm run refresh -- --force      # skip the uncommitted-changes and shrinkage checks
 *
 * 1. scrape-sections.mjs --with-explorecourses --out <tmp>   (Navigator + ExploreCourses)
 * 2. scrape-sections.mjs --prior-years                       (before the dump changes: it reads
 *    the outgoing year from the last dump when the catalog year rolls)
 * 3. merge the scraped columns into data/catalog/full.json, keeping every column the scrape
 *    does not write (ratings, hours, quality, breakdowns, cross-listings), and rebuild
 *    full.json, light.json and public/catalog/instructors.json with dump-catalog.mjs' shaping
 * 4. scrape-syllabi.mjs --recent 4 --attempts 6 (a failure only warns)
 *
 * Nothing is committed. Review `git diff --stat` and commit, or `git checkout` to roll back.
 */

import { spawnSync } from 'child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { SCRAPED_FIELDS, rowsToWrite } from './catalog-rows.mjs'
import { buildDumpFromRows, rowsFromScrape } from './dump-catalog.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const FULL_PATH = join(ROOT, 'data/catalog/full.json')
const LIGHT_PATH = join(ROOT, 'data/catalog/light.json')
const INSTRUCTORS_PATH = join(ROOT, 'public/catalog/instructors.json')

// Everything a refresh may rewrite; it must be committed first so a bad scrape can be rolled back.
const REFRESH_OUTPUTS = [
  'data/catalog',
  'public/catalog/instructors.json',
  'public/syllabi/index.json',
  'scripts/prior-offerings.json',
  'src/lib/repeatable-courses.json',
]

/** A new catalog smaller than this share of the last one is treated as a broken scrape. */
export const MIN_KEEP_RATIO = 0.9

function parseArgs(argv = process.argv.slice(2)) {
  const opts = { academicYear: null, force: false, skipSyllabi: false }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--force') opts.force = true
    if (argv[i] === '--skip-syllabi') opts.skipSyllabi = true
    if (argv[i] === '--academic-year' && /^\d{8}$/.test(argv[i + 1] || '')) opts.academicYear = argv[i + 1]
  }
  return opts
}

/**
 * The new dump's rows from the scrape and the last dump. Scraped columns come
 * from the scrape; ratings and the rest from the last dump; a course the scrape
 * no longer returns loses its sections and so drops out of the dump.
 * @param {object[]} scraped
 * @param {object[]} previous
 * @param {{ names: string[], courseLinks: Record<string, Record<string, string>> } | null} [previousInstructors]
 */
export function mergeRefresh(scraped, previous, previousInstructors = null) {
  const rows = rowsFromScrape(scraped, previous, { allowNew: true })
  const knownExisting = new Set(previous.filter((row) => row.isNew === false).map((row) => row.course_id))
  return buildDumpFromRows(rows, { catalog: rows, knownExisting, previousInstructors })
}

/** Why the new dump should not be written, or null if it looks sane. */
export function shrinkageProblem(previousCount, nextCount, ratio = MIN_KEEP_RATIO) {
  if (nextCount === 0) return 'the new catalog is empty'
  if (previousCount > 0 && nextCount < previousCount * ratio) {
    return `the new catalog has ${nextCount} courses, down from ${previousCount} (more than ${Math.round((1 - ratio) * 100)}% fewer)`
  }
  return null
}

function sectionsByTerm(rows) {
  const counts = {}
  for (const row of rows) for (const section of row.sections || []) counts[section.term] = (counts[section.term] || 0) + 1
  return counts
}

/** Courses added, removed and changed (in any scraped column), and sections per term before and after. */
export function refreshSummary(previous, next) {
  const before = new Set(previous.map((row) => row.course_id))
  const after = new Set(next.map((row) => row.course_id))
  const added = [...after].filter((id) => !before.has(id)).sort()
  const removed = [...before].filter((id) => !after.has(id)).sort()
  const changed = rowsToWrite(next.filter((row) => before.has(row.course_id)), previous).map((row) => row.course_id).sort()
  const oldTerms = sectionsByTerm(previous)
  const newTerms = sectionsByTerm(next)
  const terms = [...new Set([...Object.keys(oldTerms), ...Object.keys(newTerms)])]
    .map((term) => ({ term, before: oldTerms[term] || 0, after: newTerms[term] || 0 }))
  return { added, removed, changed, terms }
}

function run(script, args) {
  console.log(`\n$ node ${script} ${args.join(' ')}`)
  return spawnSync(process.execPath, [join(__dirname, script), ...args], { cwd: ROOT, stdio: 'inherit' }).status === 0
}

function uncommittedOutputs() {
  const result = spawnSync('git', ['status', '--porcelain', '--', ...REFRESH_OUTPUTS], { cwd: ROOT, encoding: 'utf8' })
  if (result.status !== 0) return null
  return result.stdout.trim()
}

const list = (ids) => (ids.length ? ids.slice(0, 15).join(', ') + (ids.length > 15 ? `, … (+${ids.length - 15})` : '') : '-')

async function main() {
  const opts = parseArgs()
  const yearArgs = opts.academicYear ? ['--academic-year', opts.academicYear] : []

  const dirty = uncommittedOutputs()
  if (dirty === null) console.warn('⚠ could not run git status; make sure the current catalog is committed.')
  else if (dirty && !opts.force) {
    console.error(`Refusing to refresh: these files have uncommitted changes, so a bad scrape could not be rolled back:\n${dirty}\nCommit them first, or pass --force.`)
    process.exit(1)
  }

  const previous = JSON.parse(readFileSync(FULL_PATH, 'utf8'))
  const previousInstructors = existsSync(INSTRUCTORS_PATH) ? JSON.parse(readFileSync(INSTRUCTORS_PATH, 'utf8')) : null

  const tmp = mkdtempSync(join(tmpdir(), 'stanford-root-refresh-'))
  const scrapedPath = join(tmp, 'scraped.json')
  try {
    if (!run('scrape-sections.mjs', ['--with-explorecourses', '--out', scrapedPath, ...yearArgs])) {
      console.error('Section scrape failed; the catalog was not changed.')
      process.exit(1)
    }
    if (!run('scrape-sections.mjs', ['--prior-years', ...yearArgs])) {
      console.warn('⚠ prior-years step failed; isNew flags use the existing scripts/prior-offerings.json.')
    }

    console.log('\nBuilding the dumps…')
    const scraped = JSON.parse(readFileSync(scrapedPath, 'utf8'))
    const { all, fullJson, lightJson, instructorsJson } = mergeRefresh(scraped, previous, previousInstructors)

    const problem = shrinkageProblem(previous.length, all.length)
    if (problem && !opts.force) {
      console.error(`Refusing to write: ${problem}. Nothing was changed. Pass --force if this is expected.`)
      process.exit(1)
    }
    if (problem) console.warn(`⚠ ${problem}; writing anyway (--force).`)

    writeFileSync(FULL_PATH, fullJson)
    writeFileSync(LIGHT_PATH, lightJson)
    writeFileSync(INSTRUCTORS_PATH, instructorsJson)
    console.log(`Wrote ${all.length} courses to data/catalog/{full,light}.json and public/catalog/instructors.json`)

    if (!opts.skipSyllabi && !run('scrape-syllabi.mjs', ['--recent', '4', '--attempts', '6'])) {
      console.warn('⚠ syllabus refresh failed; the existing public/syllabi/index.json is kept.')
    }

    const summary = refreshSummary(previous, all)
    console.log('\n── Refresh summary ──')
    console.log(`courses: ${previous.length} → ${all.length}`)
    console.log(`added   (${summary.added.length}): ${list(summary.added)}`)
    console.log(`removed (${summary.removed.length}): ${list(summary.removed)}`)
    console.log(`changed (${summary.changed.length}, in ${SCRAPED_FIELDS.length} scraped columns): ${list(summary.changed)}`)
    console.log('sections per term:')
    for (const { term, before, after } of summary.terms) console.log(`  ${term.padEnd(12)} ${String(before).padStart(6)} → ${after}`)
    console.log('\nReview with `git diff --stat`, then commit. To undo: git checkout -- ' + REFRESH_OUTPUTS.join(' '))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
