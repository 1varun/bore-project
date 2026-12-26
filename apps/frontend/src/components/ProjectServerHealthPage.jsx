import React, { useEffect, useMemo, useState } from 'react';
import { api, responseData } from '../api';
import {
  Alert,
  EmptyState,
  Icon,
  LoadingState,
  Panel,
  StatusPill,
  buttonSecondary,
} from './ui';
import {
  displayValue,
  formatDateTime,
  formatNumber,
  healthStatusLabel,
  statusKind,
} from '../lib/format';
import { findMetrics, healthDetails, healthRows } from '../lib/health';

const SERVICE_ICONS = {
  api: 'dns',
  database: 'database',
  ingestion: 'sensors',
  writer: 'save',
};

function MetricValue({ value }) {
  if (value === undefined || value === null || value === '') return <span className="font-mono text-mono-sm text-dark-on-surface-variant">—</span>;
  if (typeof value !== 'object') return <span className="font-mono text-mono-sm tabular-nums text-dark-on-surface">{displayValue(value)}</span>;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {Object.entries(value).map(([key, item]) => (
        item !== null && typeof item === 'object' ? (
          <details className="min-w-0" key={key}>
            <summary className="cursor-pointer truncate font-mono text-mono-sm text-dark-on-surface-variant">{key.replaceAll('_', ' ')}</summary>
            <div className="mt-1 min-w-0 border-l border-dark-outline-variant pl-2">
              <MetricValue value={item} />
            </div>
          </details>
        ) : (
          <div className="flex min-w-0 items-start justify-between gap-2 font-mono text-mono-sm text-dark-on-surface" key={key}>
            <small className="shrink-0 text-dark-on-surface-variant">{key.replaceAll('_', ' ')}</small>
            <span className="min-w-0 break-words text-right tabular-nums">{displayValue(item)}</span>
          </div>
        )
      ))}
    </div>
  );
}

function MetricsView({ value }) {
  if (typeof value !== 'object' || value === null) return <pre className="overflow-auto rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-3 font-mono text-mono-sm text-dark-on-surface">{String(value)}</pre>;
  const entries = Array.isArray(value)
    ? value.map((item, index) => [item.tier ?? item.name ?? index, item])
    : Object.entries(value);
  if (!entries.length) return <EmptyState icon="monitor_heart" title="No metrics reported">The health endpoint has not returned polling metrics.</EmptyState>;
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
      {entries.map(([key, item]) => (
        <div className="flex min-w-0 flex-col gap-1 rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-3" key={String(key)}>
          <strong className="font-mono text-mono-md text-dark-on-surface">{String(key)}</strong>
          {typeof item === 'object' && item !== null ? (
            <MetricValue value={item} />
          ) : (
            <span className="break-words font-mono text-mono-sm text-dark-on-surface">{displayValue(item)}</span>
          )}
        </div>
      ))}
    </div>
  );
}

function formatBytes(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${formatNumber(bytes / 1024 ** exponent, exponent === 0 ? 0 : 1)} ${units[exponent]}`;
}

function formatDuration(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function usageKind(percent, warn = 75, bad = 90) {
  const value = Number(percent);
  if (!Number.isFinite(value)) return 'unknown';
  if (value >= bad) return 'bad';
  if (value >= warn) return 'warn';
  return 'good';
}

function StatCard({ label, value, detail, percent, icon }) {
  const barColor = percent === undefined
    ? null
    : usageKind(percent) === 'bad'
      ? 'bg-error'
      : usageKind(percent) === 'warn'
        ? 'bg-warning'
        : 'bg-success';
  return (
    <Panel className="flex min-w-0 flex-col gap-1.5 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant">{label}</span>
        {icon && <Icon name={icon} className="text-title-md text-dark-on-surface-variant" />}
      </div>
      <span className="truncate font-headline text-headline-md tabular-nums text-dark-on-surface" title={value}>{value}</span>
      <span className="min-h-[1.5rem] truncate font-mono text-mono-sm tabular-nums text-dark-on-surface-variant" title={detail}>{detail}</span>
      {percent !== undefined && barColor && (
        <div className="h-1 w-full overflow-hidden rounded-full bg-dark-surface-container-high" aria-hidden="true">
          <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.max(0, Math.min(100, Number(percent) || 0))}%` }} />
        </div>
      )}
    </Panel>
  );
}

function InfoItem({ label, children, wide = false }) {
  return (
    <div className={`min-w-0 rounded border border-dark-outline-variant bg-dark-surface-container-lowest px-3 py-2 ${wide ? 'sm:col-span-2' : ''}`}>
      <dt className="font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant">{label}</dt>
      <dd className="mt-1 break-words font-mono text-mono-md text-dark-on-surface">{children}</dd>
    </div>
  );
}

function ServiceHealth({ health, live }) {
  const rows = healthRows(health || {});
  const overallKind = statusKind(health?.status);
  return (
    <Panel className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-title text-title-lg text-dark-on-surface">Service Health</h2>
          <p className="font-mono text-mono-sm text-dark-on-surface-variant">
            {health?.time ? `Checked ${formatDateTime(health.time)}` : 'Waiting for health check'}
          </p>
        </div>
        <StatusPill kind={overallKind}>{healthStatusLabel(health?.status)}</StatusPill>
      </div>
      <div className="flex flex-col divide-y divide-dark-outline-variant">
        {rows.map((row) => (
          <div className="flex items-start justify-between gap-3 py-2.5" key={row.key}>
            <div className="flex min-w-0 items-start gap-2.5">
              <Icon name={SERVICE_ICONS[row.key] || 'monitor_heart'} className="mt-0.5 text-title-md text-dark-on-surface-variant" />
              <div className="min-w-0">
                <h3 className="font-body text-label-lg text-dark-on-surface">{row.label}</h3>
                <p className="mt-0.5 break-words font-mono text-mono-sm text-dark-on-surface-variant">{row.detail}</p>
              </div>
            </div>
            <StatusPill kind={statusKind(row.status)}>{healthStatusLabel(row.status)}</StatusPill>
          </div>
        ))}
        <div className="flex items-start justify-between gap-3 py-2.5">
          <div className="flex min-w-0 items-start gap-2.5">
            <Icon name="link" className="mt-0.5 text-title-md text-dark-on-surface-variant" />
            <div className="min-w-0">
              <h3 className="font-body text-label-lg text-dark-on-surface">Realtime WebSocket</h3>
              <p className="mt-0.5 font-mono text-mono-sm text-dark-on-surface-variant">
                Last telemetry {formatDateTime(live?.lastMessageAt)} · reconnects {live?.reconnects ?? 0}
              </p>
            </div>
          </div>
          <StatusPill kind={live?.connected ? 'good' : 'bad'}>{live?.connected ? 'CONNECTED' : 'DISCONNECTED'}</StatusPill>
        </div>
      </div>
    </Panel>
  );
}

export default function ProjectServerHealthPage({ appState, live }) {
  const [metrics, setMetrics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    let first = true;
    const load = async () => {
      if (first) setLoading(true);
      try {
        const result = await api('/api/server/status');
        if (!active) return;
        setMetrics(responseData(result));
        setError('');
      } catch (loadError) {
        if (active) setError(loadError.message || 'Could not load server metrics.');
      } finally {
        if (active) {
          setLoading(false);
          first = false;
        }
      }
    };
    load();
    const timer = window.setInterval(load, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [refreshKey]);

  const health = appState?.health || {};
  const healthDetailsValue = useMemo(() => healthDetails(health), [health]);
  const pollingMetrics = useMemo(() => findMetrics(healthDetailsValue), [healthDetailsValue]);

  const database = metrics?.database || {};
  const dbOk = database.status === 'ok';
  const server = metrics?.server || {};
  const cpu = metrics?.cpu || {};
  const memory = metrics?.memory || {};
  const disk = metrics?.disk || {};
  const processInfo = metrics?.process || {};
  const load = cpu.load_average || [];
  const topAt = metrics?.generated_at;

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-title text-title-lg text-dark-on-surface">Project Server Health Overview</h2>
          <p className="font-mono text-mono-sm text-dark-on-surface-variant">
            {topAt ? `Sampled ${formatDateTime(topAt)} · auto-refresh 15s` : 'Reading host resources and service health…'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <StatusPill kind={statusKind(health?.status)}>{healthStatusLabel(health?.status)}</StatusPill>
          <button
            type="button"
            className={buttonSecondary}
            onClick={() => {
              setRefreshKey((value) => value + 1);
              appState?.refresh?.();
            }}
            disabled={loading}
          >
            <Icon name="refresh" />
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && <Alert kind="error">Server metrics unavailable: {error}</Alert>}
      {appState?.healthError && (
        <Alert kind="error">
          {appState.healthError}{' '}
          <button type="button" className="font-body text-label-lg underline underline-offset-2" onClick={() => appState?.refresh?.()}>Retry health check</button>
        </Alert>
      )}

      {loading && !metrics ? (
        <LoadingState label="Reading server metrics…" />
      ) : !metrics ? (
        <EmptyState icon="dns" title="Server metrics unavailable">
          The server status endpoint did not return data.
        </EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard
              label="CPU usage"
              value={`${formatNumber(cpu.usage_percent, 1)}%`}
              detail={`${server.cpu_count} cores · ${cpu.sample_seconds}s sample`}
              percent={cpu.usage_percent}
              icon="memory"
            />
            <StatCard
              label="Memory"
              value={`${formatNumber(memory.used_percent, 1)}%`}
              detail={`${formatBytes(memory.used_bytes)} of ${formatBytes(memory.total_bytes)}`}
              percent={memory.used_percent}
              icon="developer_board"
            />
            <StatCard
              label="Disk usage"
              value={`${formatNumber(disk.used_percent, 1)}%`}
              detail={`${formatBytes(disk.free_bytes)} free`}
              percent={disk.used_percent}
              icon="hard_drive"
            />
            <StatCard
              label="Load average"
              value={load.length ? Number(load[0]).toFixed(2) : '—'}
              detail={load.length ? `5m ${Number(load[1]).toFixed(2)} · 15m ${Number(load[2]).toFixed(2)}` : 'Unavailable'}
              icon="speed"
            />
            <StatCard
              label="Server uptime"
              value={formatDuration(server.uptime_seconds)}
              detail={server.boot_time ? `Booted ${formatDateTime(server.boot_time)}` : 'Unavailable'}
              icon="schedule"
            />
            <StatCard
              label="Database size"
              value={dbOk ? formatBytes(database.size_bytes) : '—'}
              detail={dbOk ? `${database.connections_active} active · ${database.connections_total} connections` : 'Database metrics unavailable'}
              icon="storage"
            />
          </div>

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
            <div className="flex min-w-0 flex-col gap-4 lg:col-span-7">
              <ServiceHealth health={health} live={live} />

              <Panel className="flex flex-col gap-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-title text-title-lg text-dark-on-surface">Polling Metrics</h2>
                    <p className="font-mono text-mono-sm text-dark-on-surface-variant">Reported metrics are shown as received from the API.</p>
                  </div>
                </div>
                {pollingMetrics ? (
                  <MetricsView value={pollingMetrics} />
                ) : (
                  <EmptyState icon="monitor_heart" title="No polling metrics">
                    No polling metrics have been reported by the health endpoint.
                  </EmptyState>
                )}
              </Panel>
            </div>

            <div className="flex min-w-0 flex-col gap-4 lg:col-span-5">
              <Panel className="flex flex-col gap-4 p-4">
                <div>
                  <h2 className="font-title text-title-lg text-dark-on-surface">Ingestion Status</h2>
                  <p className="font-mono text-mono-sm text-dark-on-surface-variant">Operational snapshot from the API.</p>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-4 border-t border-dark-outline-variant pt-4">
                  {[
                    ['Running', appState.status?.running === undefined ? '—' : appState.status.running ? 'Yes' : 'No'],
                    ['OPC tags', appState.status?.opc_tag_count ?? '—'],
                    ['Tags populated', appState.status?.opc_tags_populated === undefined ? '—' : appState.status.opc_tags_populated ? 'Yes' : 'No'],
                    ['Workbook available', appState.status?.excel_available === undefined ? '—' : appState.status.excel_available ? 'Yes' : 'No'],
                  ].map(([label, value]) => (
                    <div className="flex min-w-0 flex-col gap-0.5" key={label}>
                      <span className="font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant">{label}</span>
                      <strong className="truncate font-mono text-mono-md text-dark-on-surface">{String(value)}</strong>
                    </div>
                  ))}
                </div>
                {appState.activeSession && (
                  <div className="rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-3">
                    <span className="font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant">Active well</span>
                    <div className="mt-1 font-mono text-mono-md text-dark-on-surface">{appState.activeSession.well_name || `Well ${appState.activeSession.well_id ?? ''}`}</div>
                  </div>
                )}
              </Panel>

              <Panel className="flex flex-col gap-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-title text-title-lg text-dark-on-surface">Database</h2>
                    <p className="font-mono text-mono-sm text-dark-on-surface-variant">PostgreSQL / TimescaleDB storage and connections</p>
                  </div>
                  <StatusPill kind={dbOk ? 'good' : 'bad'}>{dbOk ? 'OK' : (database.status || 'UNKNOWN').toUpperCase()}</StatusPill>
                </div>
                {dbOk ? (
                  <>
                    <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <InfoItem label="Database">{database.name || '—'}</InfoItem>
                      <InfoItem label="Version">{database.version || '—'}</InfoItem>
                      <InfoItem label="Size">{formatBytes(database.size_bytes)}</InfoItem>
                      <InfoItem label="Database uptime">{formatDuration(database.uptime_seconds)}</InfoItem>
                      <InfoItem label="Active connections">{database.connections_active} / {database.max_connections}</InfoItem>
                      <InfoItem label="Total / idle">{database.connections_total} total · {database.connections_idle} idle</InfoItem>
                      <InfoItem label="Queries running over 5s">{database.long_running_queries ?? 0}</InfoItem>
                    </dl>
                    {database.largest_tables?.length > 0 && (
                      <div className="border-t border-dark-outline-variant pt-3">
                        <h3 className="font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant">Largest Tables</h3>
                        <div className="mt-2 flex flex-col gap-1.5">
                          {database.largest_tables.map((table) => (
                            <div className="flex items-center justify-between gap-3 font-mono text-mono-sm" key={table.name}>
                              <span className="min-w-0 truncate text-dark-on-surface">{table.name}</span>
                              <span className="shrink-0 tabular-nums text-dark-on-surface-variant">{formatBytes(table.size_bytes)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="font-mono text-mono-sm text-dark-on-surface-variant">Database metrics could not be read.</p>
                )}
              </Panel>

              <Panel className="flex flex-col gap-3 p-4">
                <div>
                  <h2 className="font-title text-title-lg text-dark-on-surface">API Process</h2>
                  <p className="font-mono text-mono-sm text-dark-on-surface-variant">Backend worker process resources</p>
                </div>
                <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <InfoItem label="PID">{processInfo.pid ?? '—'}</InfoItem>
                  <InfoItem label="Threads">{processInfo.threads ?? '—'}</InfoItem>
                  <InfoItem label="Resident memory">{formatBytes(processInfo.rss_bytes)}</InfoItem>
                  <InfoItem label="Virtual memory">{formatBytes(processInfo.virtual_bytes)}</InfoItem>
                  <InfoItem label="Process uptime">{formatDuration(processInfo.uptime_seconds)}</InfoItem>
                  <InfoItem label="Started at">{formatDateTime(processInfo.started_at)}</InfoItem>
                </dl>
              </Panel>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
