'use client';

import dynamic from 'next/dynamic';

const WhatsNew = dynamic(
  () => import('@/components/whats-new').then(m => ({ default: m.WhatsNew })),
  { ssr: false }
);

export function DeferredShell() {
  return <WhatsNew />;
}
