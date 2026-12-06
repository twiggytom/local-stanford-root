import type { EvaluationRow } from '@/lib/evaluation-row'

/**
 * Local-file readers for the data that used to live in Supabase tables.
 * The API routes call these and nothing else for evaluations and class years.
 *
 * Stage 1 of PLAN.md: no local data exists yet, so every reader returns no
 * rows and the site shows its normal empty states. Stage 3 makes the
 * evaluation readers load data/evals/, stage 4 makes readClassYearRows load
 * data/class-years.json.
 */

export type ClassYearRow = { course_id: string; levels: Record<string, number>; total: number }

/** Every evaluation row filed under any of these course IDs. */
export async function readEvaluationRows(_courseIds: string[]): Promise<EvaluationRow[]> {
  return []
}

/** Every evaluation row whose instructor is one of these names, ordered by course_id. */
export async function readInstructorEvaluationRows(_instructorNames: string[]): Promise<EvaluationRow[]> {
  return []
}

/** Carta class-year breakdowns for these course IDs. */
export async function readClassYearRows(_courseIds: string[]): Promise<ClassYearRow[]> {
  return []
}
