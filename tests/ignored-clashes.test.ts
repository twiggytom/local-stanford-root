import { describe, it, expect, vi } from 'vitest'

/**
 * Ignored finals clashes, driven through the real module. They live only in
 * this browser's localStorage.
 */

const MON = '2026-12-07@1140:CS145+CS329X'
const THU = '2026-12-10@1140:CS146S+CS329M'
const A26 = 'Autumn 2026'
const W27 = 'Winter 2027'

function makeStorage(): Storage {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, String(v)) },
    removeItem: (k: string) => { map.delete(k) },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() { return map.size },
  } as Storage
}

/** One device across page loads: its storage survives, module state does not. */
function makeDevice() {
  const storage = makeStorage()
  return {
    async load() {
      vi.resetModules()
      ;(globalThis as { localStorage?: Storage }).localStorage = storage
      return import('@/lib/ignored-clashes')
    },
  }
}

describe('reading a stored list', () => {
  it('keeps string signatures per term, once each', async () => {
    const { readIgnoredClashes } = await makeDevice().load()
    expect(readIgnoredClashes({ [A26]: [MON, MON, THU] })).toEqual({ [A26]: [MON, THU] })
  })

  it('drops anything malformed instead of failing', async () => {
    const { readIgnoredClashes } = await makeDevice().load()
    expect(readIgnoredClashes(null)).toEqual({})
    expect(readIgnoredClashes('x')).toEqual({})
    expect(readIgnoredClashes([MON])).toEqual({})
    expect(readIgnoredClashes({ [A26]: 'x', [W27]: [7, '', MON] })).toEqual({ [W27]: [MON] })
  })

  it('merges two lists per term without repeats', async () => {
    const { mergeIgnoredClashes } = await makeDevice().load()
    expect(mergeIgnoredClashes({ [A26]: [MON] }, { [A26]: [MON, THU], [W27]: [MON] })).toEqual({ [A26]: [MON, THU], [W27]: [MON] })
  })
})

describe('ignoring on this device', () => {
  it('holds across a reload', async () => {
    const laptop = makeDevice()
    let lib = await laptop.load()
    lib.ignoreExamClash(A26, MON)
    lib = await laptop.load()
    expect(lib.useIgnoredClashStore.getState().byTerm).toEqual({ [A26]: [MON] })
  })

  it('keeps earlier ignores when adding another', async () => {
    const lib = await makeDevice().load()
    lib.ignoreExamClash(A26, MON)
    lib.ignoreExamClash(A26, THU)
    lib.ignoreExamClash(A26, MON)
    expect(lib.useIgnoredClashStore.getState().byTerm).toEqual({ [A26]: [MON, THU] })
  })
})
