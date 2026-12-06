import { NextResponse } from 'next/server'
import { readClassYearRows } from '@/lib/local-data'
import type { ClassYearBreakdown } from '@/types/course'

const MAX_COURSE_IDS = 50
const MAX_COURSE_ID_LENGTH = 64

/**
 * POST /api/class-years — bulk fetch Carta class-level breakdowns. Body: { courseIds: string[] }
 */
export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  try {
    const courseIds = (body as { courseIds?: unknown })?.courseIds
    if (!Array.isArray(courseIds) || courseIds.length === 0) {
      return NextResponse.json({ error: 'courseIds is required' }, { status: 400 })
    }
    if (courseIds.length > MAX_COURSE_IDS) {
      return NextResponse.json({ error: `At most ${MAX_COURSE_IDS} course IDs allowed` }, { status: 400 })
    }

    const ids = courseIds.filter((id): id is string =>
      typeof id === 'string' && id.length > 0 && id.length <= MAX_COURSE_ID_LENGTH)

    if (ids.length === 0) {
      return NextResponse.json({}, { headers: { 'Cache-Control': 'private, no-store' } })
    }

    const data = await readClassYearRows(ids)

    const byCourse: Record<string, ClassYearBreakdown | null> = {}
    // Every requested id gets a key, so the client can tell "no data" from "not asked"
    // and stop re-requesting a course Carta has nothing for.
    for (const id of ids) byCourse[id] = null
    for (const row of data) {
      if (!row.course_id) continue
      byCourse[row.course_id] = { levels: row.levels || {}, total: row.total || 0 }
    }

    return NextResponse.json(byCourse, {
      // Private data: keep out of shared/CDN caches.
      headers: { 'Cache-Control': 'private, no-store' }
    })
  } catch (err) {
    console.error('Class years API error:', err)
    return NextResponse.json(
      { error: process.env.NODE_ENV === 'production' ? 'Failed to fetch class years' : (err instanceof Error ? err.message : 'Failed to fetch class years') },
      { status: 500 }
    )
  }
}
