import { useCartStore } from './cart-store'
import { useCourseStore } from './store'
import { cartHydrated } from './cart-hydration'

/*
 * The schedule lives only in this browser (the cart store persists to
 * localStorage). Everything here re-attaches catalog data to that saved cart.
 */

/** Whether the catalog holds courses a saved schedule can be matched against. */
function catalogReady(): boolean {
  const { hasLoaded, courses } = useCourseStore.getState()
  return hasLoaded && courses.length > 0
}

/**
 * Waits for the course catalog, then resolves true when it holds courses to
 * hydrate against. Resolves false when the load failed or the timeout passed,
 * so callers can't hang. Callers must not hydrate on false: matching a saved
 * cart against an empty catalog resolves nothing.
 */
function waitForCourses(timeoutMs = 10000): Promise<boolean> {
  return new Promise((resolve) => {
    if (catalogReady()) {
      resolve(true)
      return
    }
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      unsub()
      resolve(catalogReady())
    }
    const timer = setTimeout(finish, timeoutMs)
    // Listening before the load starts, so no settle can be missed.
    const unsub = useCourseStore.subscribe((state) => {
      // A load that settled, either way. `hasLoaded` alone is already true
      // while a retry after a failed load is still running.
      if (state.hasLoaded && !state.isLoading) finish()
    })
    // Nothing else may have started the catalog load (a page with no catalog
    // screen mounted), and hydration needs it to re-attach Course objects to the
    // saved cart. After a failed load this is also the retry.
    void useCourseStore.getState().fetchCourses()
  })
}

/**
 * After hydrating cart items with Phase 1 (light) course data, subscribes to
 * re-hydrate those items when Phase 2 enrichment completes so section/time
 * data is correct. Only touches the courses hydrated at load, preserving
 * any items the user added since.
 */
function reHydrateOnEnrichment(syncedIds: Set<string>) {
  if (useCourseStore.getState().hasEnriched) return
  const timer = setTimeout(() => { unsub() }, 60000)
  const unsub = useCourseStore.subscribe((state) => {
    if (!state.hasEnriched) return
    clearTimeout(timer)
    unsub()
    const courseMap = new Map(state.courses.map(c => [c.id, c]))
    useCartStore.setState((cartState) => ({
      items: cartState.items.map(item => {
        if (!syncedIds.has(item.id)) return item
        const enriched = courseMap.get(item.id)
        if (!enriched) return item
        return { ...enriched, selectedTerm: item.selectedTerm, selectedSectionIds: item.selectedSectionIds, selectedUnits: item.selectedUnits, color: item.color, optionalMeetings: item.optionalMeetings }
      })
    }))
  })
}

let _localHydrated = false

/**
 * Re-attaches full Course data from the catalog to the locally-persisted
 * (metadata-only) cart. Runs once on app load so a reload doesn't show
 * title-less / meeting-less cart items. Reads cart state fresh after awaiting
 * so it never clobbers an edit made in the meantime.
 */
export async function hydrateLocalCart(): Promise<void> {
  if (_localHydrated) return
  _localHydrated = true
  await cartHydrated
  if (useCartStore.getState().items.length === 0) return
  // Without a catalog the cart keeps its metadata-only items.
  if (!(await waitForCourses())) return
  const courseMap = new Map(useCourseStore.getState().courses.map(c => [c.id, c]))
  const items = useCartStore.getState().items
  useCartStore.setState({
    items: items.map(item => {
      const course = courseMap.get(item.id)
      if (!course) return item
      return {
        ...course,
        selectedTerm: item.selectedTerm,
        selectedSectionIds: item.selectedSectionIds,
        selectedUnits: item.selectedUnits,
        color: item.color,
        optionalMeetings: item.optionalMeetings,
      }
    }),
  })
  reHydrateOnEnrichment(new Set(items.map(i => i.id)))
}
