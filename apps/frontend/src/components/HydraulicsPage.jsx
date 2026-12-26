import React, { Suspense, lazy } from 'react';
import { LoadingState } from './ui';
import '../hydraulics/hydraulics.css';

const HydraulicsApp = lazy(() => import('../hydraulics/App.js'));

export default function HydraulicsPage({ live }) {
  return (
    <div
      className="hydraulics-root flex min-h-0 flex-col overflow-hidden rounded-md border border-dark-outline-variant bg-dark-surface-container-lowest"
      style={{ width: '100%', height: 'calc(var(--ui-viewport-height, 100vh) - 3.125rem)', minHeight: '0' }}
    >
      <div className="min-h-0 flex-1">
        <Suspense fallback={<div className="p-4"><LoadingState label="Loading hydraulics module…" /></div>}>
          <HydraulicsApp live={live} />
        </Suspense>
      </div>
    </div>
  );
}
