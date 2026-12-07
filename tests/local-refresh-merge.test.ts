import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SCRAPED_FIELDS } from '../scripts/catalog-rows.mjs'
import { mergeRefresh, refreshSummary, shrinkageProblem } from '../scripts/local-refresh.mjs'

/**
 * `npm run refresh` has no courses table: the last dump is the only place
 * ratings, hours and quality live, so the merge must carry them over for every
 * course the scrape still returns.
 */
type Row = Record<string, any>
const previousDump = (): Row[] =>
  JSON.parse(readFileSync(join(__dirname, 'fixtures/catalog-rows/previous-dump.json'), 'utf8'))

/** What scrape-sections.mjs --out writes for a row: the scraped columns only. */
const scrapeOf = (row: Row): Row => Object.fromEntries(SCRAPED_FIELDS.map(field => [field, structuredClone(row[field])]))

const CARRIED = ['hours', 'quality', 'quality_pct', 'quality_n', 'rank_scope', 'rating_breakdown', 'cross_list_with', 'difficulty']

describe('local refresh merge', () => {
  it('reproduces the last dump byte for byte when nothing changed', () => {
    const previous = previousDump()
    const { fullJson } = mergeRefresh(previous.map(scrapeOf), previous)
    expect(fullJson).toBe(JSON.stringify(previous))
  })

  it('keeps ratings, hours and quality for courses the scrape still returns', () => {
    const previous = previousDump()
    const scraped = previous.map(scrapeOf)
    // A new quarter: CS106B's sections change, its ratings must not.
    const cs106b = scraped.find(row => row.course_id === 'CS106B')!
    cs106b.sections[0].enrolled = 299
    cs106b.terms = [...cs106b.terms, 'Spring 2027']
    const { all } = mergeRefresh(scraped, previous)
    const before = previous.find(row => row.course_id === 'CS106B')!
    const after = all.find((row: Row) => row.course_id === 'CS106B')!
    for (const key of CARRIED) expect(after[key]).toEqual(before[key])
    expect(after.isNew).toBe(before.isNew)
    expect(after.sections[0].enrolled).toBe(299)
    expect(after.terms).toContain('Spring 2027')
  })

  it('adds a brand-new course with no ratings and drops one the scrape no longer returns', () => {
    const previous = previousDump()
    const scraped = previous.filter(row => row.course_id !== 'HIST1').map(scrapeOf)
    const fresh = { ...scrapeOf(previous[0]), course_id: 'NEWC1', subject: 'NEWC', code: '1', title: 'Brand New' }
    scraped.push(fresh)
    const { all } = mergeRefresh(scraped, previous)
    const ids = all.map((row: Row) => row.course_id)
    expect(ids).toContain('NEWC1')
    expect(ids).not.toContain('HIST1')
    const added = all.find((row: Row) => row.course_id === 'NEWC1')!
    for (const key of ['hours', 'quality', 'quality_n', 'difficulty']) expect(added[key]).toBeNull()

    const summary = refreshSummary(previous, all)
    expect(summary.added).toEqual(['NEWC1'])
    expect(summary.removed).toEqual(['HIST1'])
  })

  it('keeps the instructor links the old evaluation history produced', () => {
    const previous = previousDump()
    const previousInstructors = { names: ['Clark, Susan'], courseLinks: { CS229: { 'clark-s': 'clark-susan' } } }
    const { instructors } = mergeRefresh(previous.map(scrapeOf), previous, previousInstructors)
    expect(instructors.courseLinks.CS229).toEqual({ 'clark-s': 'clark-susan' })
    expect(instructors.names).toContain('Clark, Susan')
    expect(instructors.names).toContain('Bailey, Cynthia')
  })
})

describe('local refresh safety check', () => {
  it('refuses an empty catalog or a drop of more than 10%', () => {
    expect(shrinkageProblem(9000, 0)).toMatch(/empty/)
    expect(shrinkageProblem(9000, 8000)).toMatch(/8000 courses, down from 9000/)
  })
  it('accepts small drops and growth', () => {
    expect(shrinkageProblem(9000, 8200)).toBeNull()
    expect(shrinkageProblem(9000, 9500)).toBeNull()
  })
})
