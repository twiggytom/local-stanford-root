import { NextResponse } from 'next/server'
import { toCourseEvaluation } from '@/lib/evaluation-row'
import { readCachedEvaluations, writeCachedEvaluations } from '@/lib/evaluation-cache'
import { readEvaluationRows } from '@/lib/local-data'
import type { CourseEvaluation } from '@/types/course'

const MAX_COURSE_IDS = 50
const MAX_COURSE_ID_LENGTH = 64

/** POST /api/evaluations — bulk fetch by course IDs. Body: { courseIds: string[] } */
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

    // Serve what this process already holds and read local files only for the rest.
    const byCourse: Record<string, CourseEvaluation[]> = {}
    const missing: string[] = []
    for (const id of ids) {
      const cached = readCachedEvaluations(id)
      byCourse[id] = cached ?? []
      if (!cached) missing.push(id)
    }

    if (missing.length > 0) {
      for (const row of await readEvaluationRows(missing)) {
        const courseId = row.course_id
        if (!courseId) continue
        if (!byCourse[courseId]) byCourse[courseId] = []
        byCourse[courseId].push(toCourseEvaluation(row))
      }
      for (const id of missing) writeCachedEvaluations(id, byCourse[id])
    }

    return NextResponse.json(byCourse, {
      // Other students' comments: keep out of shared/CDN caches.
      headers: { 'Cache-Control': 'private, no-store' }
    })
  } catch (err) {
    console.error('Evaluations API error:', err)
    return NextResponse.json(
      { error: process.env.NODE_ENV === 'production' ? 'Failed to fetch evaluations' : (err instanceof Error ? err.message : 'Failed to fetch evaluations') },
      { status: 500 }
    )
  }
}
