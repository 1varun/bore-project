import React from 'react';
import { EmptyState, Icon, Panel, StatusPill } from './ui';

const MONITORING_MODULES = {
  cms: {
    title: 'CMS Monitoring',
    icon: 'troubleshoot',
    eyebrow: 'Condition monitoring',
    description: 'Condition monitoring of critical rotating equipment and machinery.',
    emptyTitle: 'CMS Monitoring is not connected yet',
    detail: 'No CMS source or tag data has been configured yet. Connect the condition monitoring source to populate this view.',
  },
  camera: {
    title: 'Camera Feed',
    icon: 'videocam',
    eyebrow: 'Video monitoring',
    description: 'Live camera views for the rig floor and equipment areas.',
    emptyTitle: 'No camera feeds configured',
    detail: 'No camera stream URLs have been added yet. Configure a camera source to make live video available here.',
  },
  alarms: {
    title: 'Alarm Centre',
    icon: 'notification_important',
    eyebrow: 'Alarm management',
    description: 'Active, acknowledged, and historical rig alarms.',
    emptyTitle: 'Alarm Centre is not connected yet',
    detail: 'No alarm source has been configured for this module. Connect the alarm provider to see live and historical alarms.',
  },
  servers: {
    title: 'Project Server Status',
    icon: 'dns',
    eyebrow: 'Infrastructure status',
    description: 'Host and service availability for the rig server.',
    emptyTitle: 'Server monitoring is not connected yet',
    detail: 'No host or server inventory source has been configured for this module.',
  },
};

export default function MonitoringModulePage({ page }) {
  const module = MONITORING_MODULES[page];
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
