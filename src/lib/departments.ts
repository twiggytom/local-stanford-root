import { cache } from 'react'
import { readFile } from 'fs/promises'
import { serverCatalogPath } from '@/lib/catalog-paths'

/**
 * Department codes with courses in the catalog, sorted A-Z.
 *
 * Read from the committed catalog dump the rest of the site serves, so the
 * department list can never drift from the courses behind it. This used to
 * fetch the ExploreCourses browse XML on every render; the scraper stopped
 * using ExploreCourses on 2026-08-25 and this was the last live call to it.
 */
export const getDepartments = cache(async (): Promise<{ subject: string }[]> => {
  const subjects = new Set<string>()
  for (const course of (await readCatalogDump()) ?? []) {
    if (course.subject) subjects.add(course.subject)
  }
  return Array.from(subjects).sort().map(subject => ({ subject }))
})

/** The committed light catalog, or null when it is not on disk. */
async function readCatalogDump(): Promise<{ subject?: string }[] | null> {
  try {
    const raw = await readFile(serverCatalogPath('light.json'), 'utf8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}
