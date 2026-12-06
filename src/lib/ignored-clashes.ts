import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

/**
 * The finals clashes a student chose to ignore, per term, each by its clash
 * signature (clashSignature in final-exams.ts). Kept in this browser's localStorage.
 */
export type IgnoredClashes = Record<string, string[]>

/** A stored value as IgnoredClashes, dropping anything malformed. */
export function readIgnoredClashes(value: unknown): IgnoredClashes {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const byTerm: IgnoredClashes = {}
  for (const [term, list] of Object.entries(value)) {
    if (!Array.isArray(list)) continue
    const signatures = [...new Set(list.filter((s): s is string => typeof s === 'string' && s !== ''))]
    if (signatures.length > 0) byTerm[term] = signatures
  }
  return byTerm
}

/** Both lists together, per term, each signature once. */
export function mergeIgnoredClashes(a: IgnoredClashes, b: IgnoredClashes): IgnoredClashes {
  const byTerm: IgnoredClashes = {}
  for (const term of new Set([...Object.keys(a), ...Object.keys(b)])) {
    byTerm[term] = [...new Set([...(a[term] ?? []), ...(b[term] ?? [])])]
  }
  return byTerm
}

type IgnoredClashState = {
  byTerm: IgnoredClashes
  add: (term: string, signature: string) => void
}

export const useIgnoredClashStore = create<IgnoredClashState>()(
  persist(
    set => ({
      byTerm: {},
      add: (term, signature) => set(s => ({ byTerm: mergeIgnoredClashes(s.byTerm, { [term]: [signature] }) })),
    }),
    {
      name: 'stanford-root:ignored-exam-clashes',
      storage: createJSONStorage(() => localStorage),
      partialize: s => ({ byTerm: s.byTerm }),
      merge: (persisted, current) => {
        const saved = persisted as { byTerm?: unknown } | undefined
        return { ...current, byTerm: readIgnoredClashes(saved?.byTerm) }
      },
    },
  ),
)

/** Ignores one clash in this browser. */
export function ignoreExamClash(term: string, signature: string): void {
  useIgnoredClashStore.getState().add(term, signature)
}
