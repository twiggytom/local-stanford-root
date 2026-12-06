'use client'

import { useEffect } from 'react'
import { hydrateLocalCart } from '@/lib/local-cart'

/** Re-attaches catalog data to the saved (localStorage) cart once per app load. Renders nothing. */
export function LocalCartHydrator() {
  useEffect(() => {
    void hydrateLocalCart()
  }, [])
  return null
}
