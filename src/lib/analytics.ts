import type { AnalyticsEvent } from './analytics-events'

/**
 * Analytics are off in this single-user local fork: nothing is recorded or sent
 * anywhere. The function stays so the many call sites keep compiling unchanged.
 */
export function track(_event: AnalyticsEvent, _props: Record<string, unknown> = {}): void {}
