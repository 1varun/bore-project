import React from 'react';
import { EmptyState, Icon, Panel, StatusPill } from './ui';

const ENGINEERING_MODULES = {
  drilling: {
    icon: 'insights',
    eyebrow: 'Drilling analytics',
    description: 'Drilling performance, trends, and analytical summaries.',
    emptyTitle: 'Drilling analytics is not connected yet',
    detail: 'No drilling analytics source or calculation has been configured for this page yet.',
  },
};

export default function EngineeringModulePage({ page }) {
  const module = ENGINEERING_MODULES[page];
  if (!module) return null;

  return (
    <section className="flex flex-1 flex-col gap-4">
      <Panel className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex shrink-0 items-center justify-center rounded border border-dark-outline bg-dark-surface-container-high p-2 text-dark-primary">
            <Icon name={module.icon} className="text-headline-md" />
          </span>
          <div className="min-w-0">
            <p className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">{module.eyebrow}</p>
            <h2 className="font-title text-title-lg text-dark-on-surface">{module.description}</h2>
          </div>
        </div>
        <StatusPill kind="unknown">Awaiting data source</StatusPill>
      </Panel>

      <Panel className="flex min-h-[18rem] flex-1 items-center justify-center p-5">
        <EmptyState icon={module.icon} title={module.emptyTitle}>
          {module.detail}
        </EmptyState>
      </Panel>
    </section>
  );
}
