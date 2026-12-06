import { NextResponse } from 'next/server'
import { getRawRowFromDump } from '@/lib/catalog-dump'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ courseId: string }> }
) {
  const { courseId } = await params
  if (!courseId || courseId.length > 64) {
    return NextResponse.json({ error: 'Invalid courseId' }, { status: 400 })
  }

  try {
    const fromDump = await getRawRowFromDump(courseId)
    if (!fromDump) {
      return NextResponse.json({ error: 'Course not found' }, { status: 404 })
    }
    return NextResponse.json(fromDump, {
      headers: { 'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400' },
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to fetch course'
    console.error(`Failed to fetch course ${courseId}:`, err)
    return NextResponse.json(
      { error: process.env.NODE_ENV === 'production' ? 'Internal server error' : message },
      { status: 500 }
    )
  }
}
