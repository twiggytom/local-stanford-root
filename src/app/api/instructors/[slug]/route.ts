import { NextResponse } from 'next/server'
import { getInstructorDirectory } from '@/lib/catalog-dump'
import { resolveInstructorSlug } from '@/lib/instructors'
import { toCourseEvaluation } from '@/lib/evaluation-row'
import { readInstructorEvaluationRows } from '@/lib/local-data'
import type { CourseEvaluation } from '@/types/course'

export type InstructorEvaluation = CourseEvaluation & { courseId: string }

/**
 * GET /api/instructors/[slug] — every evaluation written for one person.
 *
 * Unlike /api/evaluations this can't be driven from the client's course IDs: the catalog only covers upcoming terms,
 * so an instructor's teaching history exists solely in the evaluations table.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params

  try {
    const directory = await getInstructorDirectory()
    const resolved = resolveInstructorSlug(directory, slug)
    if (resolved.kind !== 'found') {
      return NextResponse.json({ error: 'Instructor not found' }, { status: 404 })
    }

    // Deterministic order matters: ~9% of records are cross-listed under
    // several course IDs, and the dedupe below keeps whichever arrives first.
    const rows = await readInstructorEvaluationRows(resolved.entry.aliases)

    // Cross-listed offerings are stored once per course ID with identical
    // content, so keep one copy or every rating and comment counts twice.
    const seen = new Set<string>()
    const evaluations: InstructorEvaluation[] = []
    for (const row of rows) {
      if (!row.course_id) continue
      const evaluation = toCourseEvaluation(row)
      const key = `${evaluation.term}|${evaluation.courseCode}|${evaluation.instructor}`
      if (seen.has(key)) continue
      seen.add(key)
      evaluations.push({ ...evaluation, courseId: row.course_id })
    }

    return NextResponse.json(
      { slug: resolved.entry.slug, name: resolved.entry.name, evaluations },
      { headers: { 'Cache-Control': 'private, no-store' } }
    )
  } catch (err) {
    console.error('Instructor API error:', err)
    return NextResponse.json(
      { error: process.env.NODE_ENV === 'production' ? 'Failed to fetch instructor' : (err instanceof Error ? err.message : 'Failed to fetch instructor') },
      { status: 500 }
    )
  }
}
