import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api, apiBlob, getAdaptiveTrends, queryString, responseData } from '../api';
import {
  Alert,
  EmptyState,
  Icon,
  Panel,
  StatusPill,
  buttonGhost,
  cardClasses,
} from './ui';
import { resolveRigTags, sampleForResolution } from '../lib/rigTags';
import { OPERATION_COLORS } from '../lib/operationPalette';
import {
  asArray,
  displayValue,
  formatClock,
  formatDateTime,
  formatNumber,
  formatRelativeTime,
  healthStatusLabel,
  numericValue,
  sampleStatus,
  sessionOf,
  statusKind,
  tagDescription,
} from '../lib/format';
import { healthRows } from '../lib/health';
import { useCameraLive } from '../hooks/useCameraLive';

const KPI_CARDS = [
  { key: 'bitDepth', title: 'Bit Depth', helper: (resolved, live) => {
    const text = liveText(resolved, 'wellDepth', live);
    return text ? `Well depth ${text}` : null;
  } },
  { key: 'hookload', title: 'Hookload', helper: (resolved, live) => {
    const text = liveText(resolved, 'wob', live);
    return text ? `WOB ${text}` : null;
  } },
  { key: 'blockPosition', title: 'Block Height', helper: (resolved, live) => {
    const text = liveText(resolved, 'blockSpeed', live);
    return text ? `Block velocity ${text}` : null;
  } },
  { key: 'drillStringTorque', title: 'Drill String Torque', helper: (resolved, live) => {
    const text = liveText(resolved, 'drillStringRpm', live);
    return text ? `Drill string RPM ${text}` : null;
  } },
  { key: 'spp', title: 'Standpipe Pressure', helper: (resolved, live) => {
    const text = liveText(resolved, 'pumpTotal', live);
    return text ? `Total SPM ${text}` : null;
  } },
];

function liveText(resolved, key, live, digits = 1) {
  const resolution = resolved[key];
  const sample = sampleForResolution(resolution, live.values);
  if (!sample) return null;
  const numeric = numericValue(sample.value);
  const value = numeric !== null ? formatNumber(numeric, digits) : displayValue(sample.value);
  return `${value}${resolution.unit ? ` ${resolution.unit}` : ''}`;
}

function statusFor(resolution, sample) {
  if (!resolution?.available) return { text: 'No tag', kind: 'unknown' };
  if (!sample) return { text: 'No data', kind: 'unknown' };
  return sampleStatus(sample, resolution.tag);
}

function KpiCard({ title, resolution, live, helper }) {
  const sample = sampleForResolution(resolution, live.values);
  const status = statusFor(resolution, sample);
  const numeric = numericValue(sample?.value);
  const value = sample ? (numeric !== null ? formatNumber(numeric, 1) : displayValue(sample.value)) : '—';
  const helperLine = helper ? helper() : (sample?.observedAt ? `Observed ${formatClock(sample.observedAt)}` : '');
  return (
    <article className="dashboard-kpi-card flex h-full flex-col justify-between gap-2 rounded-md border border-dark-outline-variant bg-dark-surface-container-low p-4">
      <header className="flex items-center justify-between gap-2">
        <h2 className="font-body text-label-lg text-dark-on-surface-variant">{title}</h2>
        <StatusPill kind={status.kind}>{status.text.toUpperCase()}</StatusPill>
      </header>
      <div className="flex items-center gap-1.5">
        <span className="font-headline text-headline-lg tabular-nums text-dark-on-surface">{value}</span>
        <span className="font-mono text-mono-sm text-dark-on-surface-variant">{resolution?.unit || ''}</span>
      </div>
      <div className="truncate font-mono text-mono-sm tabular-nums text-dark-on-surface-variant" title={helperLine}>
        {helperLine || (resolution?.available ? 'Awaiting telemetry' : 'Tag not configured')}
      </div>
    </article>
  );
}

function EnergyEfficiencyCard({ summary }) {
  const efficiency = summary?.overall_efficiency_pct;
  const diesel = summary?.total_diesel_litres;
  const hasEfficiency = efficiency !== null && efficiency !== undefined && Number.isFinite(Number(efficiency));
  const hasDiesel = diesel !== null && diesel !== undefined && Number.isFinite(Number(diesel));
  const efficiencyValue = hasEfficiency ? formatNumber(efficiency, 1) : '—';
  const efficiencyForColor = hasEfficiency ? Math.max(0, Math.min(40, Number(efficiency))) : 0;
  const efficiencyHue = (efficiencyForColor / 40) * 120;
  const efficiencyBackground = `linear-gradient(135deg, hsl(${efficiencyHue} 64% 34%) 0%, hsl(${efficiencyHue} 62% 21%) 100%)`;
  const helperLine = hasDiesel
    ? `Diesel ${formatNumber(diesel, 1)} ${summary.fuel_unit || 'L'}`
    : 'Awaiting 24 hr energy data';
  return (
    <article
      className={`dashboard-kpi-card flex h-full flex-col justify-between gap-2 rounded-md border border-dark-outline-variant bg-dark-surface-container-low p-4 ${hasEfficiency ? 'energy-efficiency-card' : ''}`}
      style={hasEfficiency ? { '--efficiency-bg': efficiencyBackground } : undefined}
    >
      <header className="flex items-center justify-between gap-2">
        <h2 className="font-body text-label-lg text-dark-on-surface-variant">24 Hr Overall Efficiency</h2>
        <StatusPill kind={summary ? 'good' : 'unknown'}>{summary ? '24H' : 'NO DATA'}</StatusPill>
      </header>
      <div className="flex items-center gap-1.5">
        <span className="font-headline text-headline-lg tabular-nums text-dark-on-surface">{efficiencyValue}</span>
        {hasEfficiency && <span className="font-mono text-mono-sm text-dark-on-surface-variant">%</span>}
      </div>
      <div className="truncate font-mono text-mono-sm tabular-nums text-dark-on-surface-variant" title={helperLine}>{helperLine}</div>
    </article>
  );
}

function OverviewTopDccStream({ onPageChange }) {
  const { url, status, error } = useCameraLive('top-dcc', 'low', 150);
  const [snapshotUrl, setSnapshotUrl] = useState('');
  const [snapshotLoading, setSnapshotLoading] = useState(true);
  const [snapshotError, setSnapshotError] = useState('');
  const offline = status === 'error';

  useEffect(() => {
    let active = true;
    let createdUrl = '';
    const controller = new AbortController();
    const loadSnapshot = async () => {
      try {
        const blob = await apiBlob('/api/cameras/top-dcc/snapshot', { signal: controller.signal });
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setSnapshotUrl(createdUrl);
        setSnapshotError('');
      } catch (loadError) {
        if (active && loadError.name !== 'AbortError') setSnapshotError(loadError.message || 'Snapshot unavailable');
      } finally {
        if (active) setSnapshotLoading(false);
      }
    };
    loadSnapshot();
    return () => {
      active = false;
      controller.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, []);

  const imageUrl = url || snapshotUrl;
  const showingSnapshot = Boolean(snapshotUrl && !url);
  const statusKind = offline ? (snapshotUrl ? 'warn' : 'bad') : status === 'live' ? 'good' : showingSnapshot ? 'info' : 'unknown';
  const statusLabel = status === 'live'
    ? 'LIVE'
    : offline
      ? (snapshotUrl ? 'SNAPSHOT' : 'OFFLINE')
      : showingSnapshot
        ? 'SNAPSHOT'
        : 'CONNECTING';
  return (
    <Panel className="overview-panel overview-camera-panel flex min-w-0 flex-col gap-2 p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-title text-title-lg text-dark-on-surface">Camera View</h2>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill kind={statusKind}>{statusLabel}</StatusPill>
          <button
            type="button"
            className={buttonGhost}
            onClick={() => onPageChange('camera')}
          >
            Open Camera Feed
            <Icon name="arrow_forward" />
          </button>
        </div>
      </header>
      <div className="overview-camera-view">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={url ? 'Top DCC live camera view' : 'Top DCC camera snapshot'}
            draggable="false"
            decoding="async"
          />
        ) : (
          <div className="overview-camera-placeholder">
            <Icon name={offline ? 'videocam_off' : 'videocam'} className="text-title-lg" />
            <span>{snapshotLoading ? 'Loading camera snapshot…' : offline ? (snapshotError || error || 'Camera unavailable') : 'Starting live stream…'}</span>
          </div>
        )}
        {showingSnapshot && (
          <div className="overview-camera-snapshot-note">
            {offline ? 'Snapshot · live stream retrying' : 'Snapshot · connecting live stream…'}
          </div>
        )}
        {offline && !showingSnapshot && <div className="camera-offline-ribbon">Live stream unavailable — retrying</div>}
      </div>
    </Panel>
  );
}

function OverviewTopDccCamera({ onPageChange }) {
  return <OverviewTopDccStream onPageChange={onPageChange} />;
}

const OVERVIEW_OPERATION_META = {
  DRILLING: { label: 'Drilling', color: OPERATION_COLORS.DRILLING },
  CIRCULATING: { label: 'Circulating', color: OPERATION_COLORS.CIRCULATING },
  REAMING: { label: 'Reaming', color: OPERATION_COLORS.REAMING },
  BACKREAMING: { label: 'Backreaming', color: OPERATION_COLORS.BACKREAMING },
  TRIPPING_IN: { label: 'Tripping In', color: OPERATION_COLORS.TRIPPING_IN },
  TRIPPING_OUT: { label: 'Tripping Out', color: OPERATION_COLORS.TRIPPING_OUT },
  CASING: { label: 'Casing', color: OPERATION_COLORS.CASING },
  IDLE: { label: 'InSlip', color: OPERATION_COLORS.IDLE },
  TRANSITION: { label: 'Transition', color: OPERATION_COLORS.TRANSITION },
  UNKNOWN: { label: 'Unknown', color: OPERATION_COLORS.UNKNOWN },
};

const ACTIVITY_RANGE_OPTIONS = [
  { key: '24h', label: '24h', hours: 24 },
  { key: '3d', label: '3d', hours: 72 },
  { key: '7d', label: '7d', hours: 168 },
];

function overviewDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours) return `${hours}h ${minutes}m`;
  if (minutes) return `${minutes}m`;
  return `${total}s`;
}

function OverviewOperationPanel({ operation, embedded = false }) {
  const code = operation?.operation || null;
  const meta = OVERVIEW_OPERATION_META[code] || OVERVIEW_OPERATION_META.UNKNOWN;
  const style = code ? { '--operation-color': meta.color } : undefined;
  const Wrapper = embedded ? 'div' : Panel;
  return (
    <Wrapper className={`overview-operation-panel ${embedded ? 'is-embedded' : ''}`} style={style}>
      <header className="overview-operation-head">
        <div className="min-w-0">
          <span className="operations-kicker">Current Operation</span>
          <h2 className="overview-operation-name">{code ? meta.label : 'Awaiting data'}</h2>
        </div>
        {code && <StatusPill kind={operation?.source === 'MANUAL' ? 'warn' : 'good'}>{operation?.source === 'MANUAL' ? 'MANUAL' : 'DERIVED'}</StatusPill>}
      </header>
      <p className="overview-operation-reason">
        {operation?.reason || 'Waiting for the operation monitor to confirm a state.'}
      </p>
      <div className="overview-operation-since">
        <Icon name="schedule" />
        {operation?.started_at
          ? `Since ${formatDateTime(operation.started_at)} · ${overviewDuration(operation.duration_seconds)}`
          : 'No confirmed operation yet'}
      </div>
    </Wrapper>
  );
}

function Sparkline({ series, specs, emptyLabel = 'Awaiting live telemetry…' }) {
  const height = 190;
  const svgRef = useRef(null);
  const [width, setWidth] = useState(640);
  const padLeft = 46;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 32;
  const all = specs.flatMap((spec) => series[spec.tagName] || []);

  useEffect(() => {
    const node = svgRef.current;
    if (!node) return undefined;
    const measure = () => {
      const nextWidth = Math.round(node.clientWidth);
      if (nextWidth > 0) setWidth(nextWidth);
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(node);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [all.length]);

  if (!all.length) {
    return (
      <div className="flex h-44 items-center justify-center rounded border border-dark-outline-variant bg-dark-surface-container-lowest font-mono text-mono-sm text-dark-on-surface-variant">
        {emptyLabel}
      </div>
    );
  }
  const latest = Math.max(...all.map((point) => point.t));
  const oldestAllowed = latest - 30 * 60 * 1000;
  const visible = specs.map((spec) => ({
    ...spec,
    points: (series[spec.tagName] || []).filter((point) => point.t >= oldestAllowed && point.t <= latest),
  }));
  const start = latest - 30 * 60 * 1000;
  const span = Math.max(1, latest - start);
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  const ticks = Array.from({ length: 5 }, (_, index) => start + (span * index) / 4);

  return (
    <div className="rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-3">
      <svg ref={svgRef} viewBox={`0 0 ${width} ${height}`} className="w-full overflow-visible" style={{ height: `${height}px` }} role="img" aria-label={`Live trend preview of ${specs.map((spec) => spec.label).join(', ')} over the last 30 minutes`}>
        {[0, 0.25, 0.5, 0.75, 1].map((fraction) => (
          <line
            key={fraction}
            x1={padLeft}
            y1={padTop + plotHeight * fraction}
            x2={width - padRight}
            y2={padTop + plotHeight * fraction}
            stroke="#34404E"
            strokeWidth="1"
            strokeDasharray="3 3"
            opacity="0.45"
          />
        ))}
        {[0, 0.25, 0.5, 0.75, 1].map((fraction) => (
          <text
            key={`y-${fraction}`}
            x={padLeft - 7}
            y={padTop + plotHeight * fraction + 3}
            textAnchor="end"
            fill="#8fa1b5"
            fontFamily="Geist Mono, monospace"
            fontSize="9"
          >
            {`${Math.round(100 - fraction * 100)}%`}
          </text>
        ))}
        {ticks.map((tick, index) => (
          <text
            key={tick}
            x={padLeft + (plotWidth * index) / 4}
            y={height - 8}
            textAnchor={index === 0 ? 'start' : index === 4 ? 'end' : 'middle'}
            fill="#D6DFEB"
            fontFamily="Geist Mono, monospace"
            fontSize="10"
          >
            {formatClock(tick)}
          </text>
        ))}
        {visible.map((spec) => {
          if (!spec.points.length) return null;
          const values = spec.points.map((point) => point.v);
          let min = Math.min(...values);
          let max = Math.max(...values);
          if (max - min < 1e-9) {
            const padding = Math.abs(max) * 0.05 || 1;
            min -= padding;
            max += padding;
          }
          const coordinates = spec.points.map((point) => {
            const x = padLeft + ((point.t - start) / span) * plotWidth;
            const y = padTop + ((max - point.v) / (max - min)) * plotHeight;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          });
          return (
            <g key={spec.tagName}>
              <polyline fill="none" stroke={spec.color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" points={coordinates.join(' ')} />
              {coordinates.length === 1 && <circle cx={coordinates[0].split(',')[0]} cy={coordinates[0].split(',')[1]} r="3" fill={spec.color} />}
            </g>
          );
        })}
      </svg>
      <div className="overview-trend-footer">
        {specs.map((spec) => (
          <div className="overview-trend-legend" key={spec.tagName}>
            <span className="overview-trend-legend-line" style={{ background: spec.color }} />
            <span className="overview-trend-legend-label">
              {spec.label}{spec.unit ? ` (${spec.unit})` : ''}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function RecentSetupChanges({ user, appState, onPageChange, onLogin }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    api(`/api/setup-history?${queryString({ limit: 3, offset: 0 })}`)
      .then((result) => {
        if (!active) return;
        const payload = responseData(result);
        setRows(asArray(payload?.data ?? payload));
        setError('');
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [user]);

  return (
    <article className={`overview-panel ${cardClasses} flex flex-col gap-3 p-5`}>
      <header className="flex items-center justify-between gap-3">
        <h2 className="font-title text-title-lg text-dark-on-surface">Setup Tracker</h2>
        <button type="button" className={buttonGhost} onClick={() => (user ? onPageChange('setup') : onLogin())}>
          Show Full History
          <Icon name="arrow_forward" />
        </button>
      </header>
      {error && <Alert kind="error">{error}</Alert>}
      {loading ? (
        <div className="flex flex-1 items-center justify-center py-6 font-mono text-mono-sm text-dark-on-surface-variant">Loading…</div>
      ) : rows.length === 0 ? (
        <EmptyState icon="history" title="No setup changes yet">Changes to Tier 3 setup values will appear here while the session runs.</EmptyState>
      ) : (
        <div className="w-full overflow-x-auto rounded border border-dark-outline-variant bg-dark-surface-container-lowest">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-dark-outline-variant bg-dark-surface-container">
                {['Parameter', 'Previous', 'Updated', 'Time'].map((heading) => (
                  <th key={heading} scope="col" className={`px-3.5 py-2 font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant ${heading === 'Time' ? 'text-right' : ''}`}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-outline-variant">
              {rows.map((row, index) => (
                <tr key={`${row.id ?? index}-${row.observed_at}`} className="transition-colors duration-state-change hover:bg-dark-surface-container">
                  <td className="max-w-[180px] truncate px-3.5 py-2 font-mono text-mono-sm text-dark-on-surface" title={tagDescription(appState.tags, row.tag_name)}>
                    {row.tag_name}
                  </td>
                  <td className="px-3.5 py-2 font-mono text-mono-md tabular-nums text-dark-on-surface-variant">{displayValue(row.old_value)}</td>
                  <td className="px-3.5 py-2 font-mono text-mono-md tabular-nums text-dark-on-surface">{displayValue(row.new_value)}</td>
                  <td className="px-3.5 py-2 text-right font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">{formatDateTime(row.observed_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}

function NetworkHealthCard({ appState, user, onLogin, onPageChange }) {
  const rows = useMemo(() => healthRows(appState.health), [appState.health]);
  return (
    <Panel className="flex flex-1 flex-col justify-between gap-3 p-5">
      <header className="flex items-center justify-between gap-2">
        <h2 className="font-title text-title-lg text-dark-on-surface">Network Health</h2>
        <button type="button" className={buttonGhost} onClick={() => (user ? onPageChange('serverhealth') : onLogin())}>Details</button>
      </header>
      {appState.healthError && <Alert kind="error">{appState.healthError}</Alert>}
      <div className="flex flex-col divide-y divide-dark-outline-variant">
        {rows.map((row) => {
          const kind = statusKind(row.status);
          return (
            <div className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0" key={row.key}>
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate font-body text-title-md text-dark-on-surface">{row.label}</span>
                <span className="truncate font-mono text-mono-sm tabular-nums text-dark-on-surface-variant" title={row.detail}>{row.detail}</span>
              </div>
              <StatusPill kind={kind}>{healthStatusLabel(row.status)}</StatusPill>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function DataPipelineCard({ appState, live, user, onLogin, onPageChange }) {
  const active = appState.activeSession;
  const writer = appState.health?.services?.writer;
  const writerText = writer?.successful_batches !== undefined
    ? `${writer.successful_batches} ok${writer.failed_batches !== undefined ? ` · ${writer.failed_batches} failed` : ''}`
    : 'Not reported';
  const items = [
    ['Configured tags', appState.tags.length.toLocaleString()],
    ['Active session', active ? (active.well_name || `#${sessionOf(active)}`) : 'None'],
    ['Last telemetry', live.lastMessageAt ? formatRelativeTime(live.lastMessageAt) : 'No live message'],
    ['Writer batches', writerText],
  ];
  return (
    <Panel className="flex flex-col gap-3 p-5">
      <header className="flex items-center justify-between gap-2">
        <h2 className="font-title text-title-lg text-dark-on-surface">Data Pipeline</h2>
        <button type="button" className={buttonGhost} onClick={() => (user ? onPageChange('serverhealth') : onLogin())}>Open</button>
      </header>
      <div className="flex flex-col gap-2.5">
        {items.map(([label, value]) => (
          <div className="flex items-center justify-between gap-2" key={label}>
            <span className="font-body text-body-md text-dark-on-surface-variant">{label}</span>
            <span className="truncate text-right font-mono text-mono-md tabular-nums text-dark-on-surface" title={value}>{value}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function LiveMonitorCard({ resolved, live, user, onLogin, onPageChange }) {
  const keys = ['bitDepth', 'spp', 'hookload', 'torque', 'rop', 'pitVolume'];
  return (
    <Panel className="flex flex-col gap-3 p-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="font-title text-title-lg text-dark-on-surface">Live Telemetry Monitor</h2>
          <StatusPill kind={live.connected ? 'good' : 'bad'}>{live.connected ? 'Live' : 'Offline'}</StatusPill>
        </div>
        <button type="button" className={buttonGhost} onClick={() => (user ? onPageChange('trends') : onLogin())}>
          Open Trends
        </button>
      </header>
      <div className="grid grid-cols-2 gap-2 rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-3">
        {keys.map((key) => {
          const resolution = resolved[key];
          const sample = sampleForResolution(resolution, live.values);
          const status = statusFor(resolution, sample);
          const numeric = numericValue(sample?.value);
          const value = sample ? (numeric !== null ? formatNumber(numeric, 1) : displayValue(sample.value)) : '—';
          return (
            <div className="flex min-w-0 flex-col gap-0.5 rounded border border-dark-outline-variant bg-dark-surface-container-low p-2.5" key={key}>
              <div className="flex items-center justify-between gap-1">
                <span className="truncate font-mono text-mono-sm text-dark-on-surface-variant" title={resolution.def.label}>{resolution.def.label}</span>
                <span className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${status.kind === 'good' ? 'bg-success' : status.kind === 'warn' ? 'bg-warning' : status.kind === 'bad' ? 'bg-error' : 'bg-dark-outline'}`} aria-hidden="true" />
              </div>
              <div className="flex items-baseline gap-1">
                <span className="truncate font-headline text-title-lg tabular-nums text-dark-on-surface">{value}</span>
                <span className="font-mono text-mono-sm text-dark-on-surface-variant">{resolution.unit}</span>
              </div>
            </div>
          );
        })}
      </div>
      <footer className="flex items-center justify-between gap-2 border-t border-dark-outline-variant pt-2">
        <span className="font-body text-body-md text-dark-on-surface-variant">Live WebSocket stream</span>
        <span className="font-mono text-mono-sm text-dark-on-surface-variant">
          {live.lastMessageAt ? `Last message ${formatClock(live.lastMessageAt)}` : 'No telemetry yet'}
        </span>
      </footer>
    </Panel>
  );
}

function AlarmStatusCard({ appState, live, user, onLogin, onPageChange }) {
  const tagByName = useMemo(() => new Map(appState.tags.map((tag) => [tag.tag_name, tag])), [appState.tags]);
  const alerts = useMemo(() => Object.entries(live.values).flatMap(([tagName, sample]) => {
    const tag = tagByName.get(tagName);
    if (!tag || tag.is_active === false) return [];
    const status = sampleStatus(sample, tag);
    return status.kind === 'bad' || status.kind === 'warn' ? [{ tagName, sample, status }] : [];
  }).slice(0, 3), [live.values, tagByName]);
  const liveCount = useMemo(
    () => appState.tags.reduce((count, tag) => count + (live.values[tag.tag_name] ? 1 : 0), 0),
    [appState.tags, live.values],
  );
  const overall = appState.health?.status || 'unknown';
  const overallKind = statusKind(overall);
  return (
    <Panel className="overview-panel flex flex-1 flex-col justify-between gap-3 p-5">
      <header className="flex items-center justify-between gap-2">
        <h2 className="font-title text-title-lg text-dark-on-surface">Alarm Centre</h2>
        <button type="button" className={buttonGhost} onClick={() => (user ? onPageChange('serverhealth') : onLogin())}>Project Server Health</button>
      </header>
      <div className="flex flex-col gap-2.5">
        {alerts.length === 0 ? (
          <div className="flex items-center justify-between gap-3 rounded border border-success/30 bg-success-container/40 px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="inline-block h-2 w-2 rounded-full bg-success" aria-hidden="true" />
              <span className="font-body text-body-md text-dark-on-surface">No active quality or staleness alerts</span>
            </div>
          </div>
        ) : alerts.map((alert) => (
          <div
            key={alert.tagName}
            className={`flex items-center justify-between gap-3 rounded px-3 py-2 ${alert.status.kind === 'bad' ? 'border border-error/40 bg-error-container/30' : 'border border-dark-outline-variant bg-warning-container/40'}`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${alert.status.kind === 'bad' ? 'bg-error' : 'bg-warning'}`} aria-hidden="true" />
              <span className="truncate font-body text-body-md text-dark-on-surface" title={alert.tagName}>{alert.tagName}</span>
            </div>
            <StatusPill kind={alert.status.kind}>{alert.status.text.toUpperCase()}</StatusPill>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="font-body text-body-md text-dark-on-surface-variant">Server cluster</span>
          <StatusPill kind={overallKind}>{healthStatusLabel(overall)}</StatusPill>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="font-body text-body-md text-dark-on-surface-variant">Live tags</span>
          <span className="font-mono text-mono-md tabular-nums text-dark-on-surface">{liveCount.toLocaleString()} / {appState.tags.length.toLocaleString()}</span>
        </div>
      </div>
    </Panel>
  );
}

function ActivityBreakdownPanel({ history, user, range, onRangeChange, embedded = false }) {
  const [hoveredOperation, setHoveredOperation] = useState(null);
  const Wrapper = embedded ? 'div' : Panel;
  const summary = (history?.summary || []).filter((row) => Number(row.seconds) > 0);
  const totalSeconds = summary.reduce((total, row) => total + Number(row.seconds || 0), 0);
  let cursor = 0;
  const slices = summary.map((row) => {
    const meta = OVERVIEW_OPERATION_META[row.operation] || OVERVIEW_OPERATION_META.UNKNOWN;
    const startPct = cursor;
    cursor += (Number(row.seconds) / (totalSeconds || 1)) * 100;
    return { ...row, meta, startPct, endPct: cursor };
  });
  const gradientParts = slices.map((slice) => `${slice.meta.color} ${slice.startPct}% ${slice.endPct}%`);
  const hoveredSlice = slices.find((slice) => slice.operation === hoveredOperation) || null;
  const handleDonutMove = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const radius = Math.hypot(dx, dy);
    if (radius < rect.width * 0.29 || radius > rect.width * 0.52) {
      setHoveredOperation(null);
      return;
    }
    const angle = (Math.atan2(dy, dx) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2);
    const percent = (angle / (Math.PI * 2)) * 100;
    const slice = slices.find((item) => percent >= item.startPct && percent < item.endPct) || slices[slices.length - 1];
    setHoveredOperation(slice?.operation || null);
  };
  return (
    <Wrapper className={`overview-activity-panel ${embedded ? 'is-embedded' : ''}`}>
      <div className="operations-panel-head">
        <div>
          <h3>Activity Breakdown</h3>
        </div>
        <div className="overview-activity-controls">
          <div className="overview-activity-range" role="group" aria-label="Activity breakdown time range">
            {ACTIVITY_RANGE_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                aria-pressed={range === option.key}
                onClick={() => onRangeChange(option.key)}
                className={`overview-activity-range-button ${range === option.key ? 'is-active' : ''}`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {summary.length ? (
        <div className="overview-activity-content">
          <div
            className="overview-activity-donut"
            style={{ background: `conic-gradient(${gradientParts.join(', ')})` }}
            role="img"
            tabIndex={0}
            onMouseMove={handleDonutMove}
            onMouseLeave={() => setHoveredOperation(null)}
            title={hoveredSlice ? `${hoveredSlice.meta.label} · ${formatNumber(hoveredSlice.hours, 1)} recorded hours` : `${formatNumber(totalSeconds / 3600, 1)} recorded hours`}
            aria-label={`Operation time breakdown: ${slices.map((slice) => `${slice.meta.label} ${formatNumber((slice.seconds / totalSeconds) * 100, 1)} percent`).join(', ')}`}
          >
            <span className="overview-activity-hole">
              <span className="overview-activity-hover-value">
                <strong>{hoveredSlice ? `${formatNumber(hoveredSlice.hours, 1)} h` : formatNumber(totalSeconds / 3600, 1)}</strong>
                <small>{hoveredSlice ? hoveredSlice.meta.label : 'recorded hours'}</small>
              </span>
            </span>
          </div>
          <div className="overview-activity-legend">
            {summary.map((row) => {
              const meta = OVERVIEW_OPERATION_META[row.operation] || OVERVIEW_OPERATION_META.UNKNOWN;
              const percent = totalSeconds ? (Number(row.seconds) / totalSeconds) * 100 : 0;
              return (
                <div className="overview-activity-row" key={row.operation}>
                  <span className="overview-activity-dot" style={{ background: meta.color }} />
                  <span className="overview-activity-name">{meta.label}</span>
                  <span className="overview-activity-pct">{formatNumber(percent, 1)}%</span>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="operations-empty">No classified activity recorded in the selected window.</div>
      )}
    </Wrapper>
  );
}

function OperationTimeline({ history }) {
  const start = Date.parse(history?.start_time || '');
  const end = Date.parse(history?.end_time || '');
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const span = end - start;
  const segments = (history?.intervals || []).map((row) => {
    const operation = row.operation === 'TRANSITION' ? 'IDLE' : row.operation;
    const meta = OVERVIEW_OPERATION_META[operation] || OVERVIEW_OPERATION_META.UNKNOWN;
    const from = Math.max(start, Date.parse(row.clipped_started_at || row.started_at || ''));
    const to = Math.min(end, Date.parse(row.clipped_ended_at || row.ended_at || history.end_time || ''));
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null;
    const seconds = (to - from) / 1000;
    return {
      id: row.id, operation, meta, from, to, seconds,
      left: ((from - start) / span) * 100,
      width: ((to - from) / span) * 100,
    };
  }).filter(Boolean).sort((a, b) => a.from - b.from);
  const totals = new Map();
  for (const segment of segments) totals.set(segment.operation, (totals.get(segment.operation) || 0) + segment.seconds);
  const legend = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([operation, seconds]) => ({
    operation, seconds, meta: OVERVIEW_OPERATION_META[operation] || OVERVIEW_OPERATION_META.UNKNOWN,
  }));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => new Date(start + fraction * span).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }));

  return (
    <div className="overview-operation-timeline">
      <div className="overview-operation-timeline-head">
        <div>
          <span className="overview-timeline-kicker">Last 24 Hours</span>
          <h3>Operation Timeline</h3>
        </div>
        <span className="overview-timeline-count">{segments.length} intervals</span>
      </div>
      {segments.length ? (
        <>
          <div className="overview-operation-timeline-track" role="img" aria-label="Operations over the last 24 hours">
            {segments.map((segment) => (
              <span
                key={segment.id}
                className="overview-operation-timeline-segment"
                style={{ left: `${segment.left}%`, width: `${segment.width}%`, background: segment.meta.color }}
                title={`${segment.meta.label} · ${formatDateTime(segment.from)} → ${formatDateTime(segment.to)} · ${overviewDuration(segment.seconds)}`}
              />
            ))}
          </div>
          <div className="overview-operation-timeline-ticks">
            {ticks.map((tick, index) => <span key={`${tick}-${index}`}>{tick}</span>)}
          </div>
          <div className="overview-operation-timeline-legend">
            {legend.map((item) => (
              <span className="overview-operation-timeline-legend-item" key={item.operation}>
                <span className="overview-operation-timeline-dot" style={{ background: item.meta.color }} />
                <span>{item.meta.label}</span>
                <strong>{overviewDuration(item.seconds)}</strong>
              </span>
            ))}
          </div>
        </>
      ) : <div className="overview-operation-timeline-empty">No operation intervals recorded in the last 24 hours.</div>}
    </div>
  );
}

function SummarySection({ todayHistory, todayEnergy }) {
  const summaryByOperation = new Map((todayHistory?.summary || []).map((row) => [row.operation, Number(row.seconds || 0)]));
  const duration = (seconds) => (todayHistory ? `${formatNumber((seconds || 0) / 3600, 1)} h` : '—');
  const drillingSeconds = summaryByOperation.get('DRILLING') || 0;
  const trippingSeconds = (summaryByOperation.get('TRIPPING_IN') || 0) + (summaryByOperation.get('TRIPPING_OUT') || 0);
  const idleSeconds = summaryByOperation.get('IDLE') || 0;
  const meterage = todayHistory?.meterage_drilled_m;
  const power = todayEnergy?.total_consumed_kwh;
  const diesel = todayEnergy?.total_diesel_litres;
  const entries = [
    { label: 'Meterage Drilled', value: meterage === null || meterage === undefined ? '—' : `${formatNumber(meterage, 2)} m` },
    { label: 'Drilling Time', value: duration(drillingSeconds) },
    { label: 'Tripping Time', value: duration(trippingSeconds) },
    { label: 'Idle Time', value: duration(idleSeconds) },
    { label: 'Power Consumed', value: power === null || power === undefined ? '—' : `${formatNumber(power, 1)} kWh` },
    { label: 'Diesel Consumed', value: diesel === null || diesel === undefined ? '—' : `${formatNumber(diesel, 1)} ${todayEnergy?.fuel_unit || 'L'}` },
  ];
  return (
    <section aria-label="Today's summary" className="overview-panel overview-summary-horizontal flex min-w-0 flex-col gap-3">
      <h2 className="font-title text-title-lg text-dark-on-surface text-center">24Hr Rig Summary</h2>
      <div className="overview-summary-horizontal-grid">
        {entries.map((entry) => (
          <div className="overview-summary-horizontal-item" key={entry.label}>
            <span className="overview-summary-label font-body text-label-md text-dark-on-surface-variant">{entry.label}</span>
            <span className="overview-summary-value font-headline text-title-md tabular-nums text-dark-on-surface">{entry.value}</span>
          </div>
        ))}
      </div>
      <OperationTimeline history={todayHistory} />
    </section>
  );
}

export default function OverviewPage({ appState, live, user, onLogin, onPageChange }) {
  const resolved = useMemo(() => resolveRigTags(appState.tags), [appState.tags]);
  const previewNames = useMemo(
    () => [resolved.hookload.tagName, resolved.blockPosition.tagName, resolved.activePower.tagName],
    [resolved.hookload.tagName, resolved.blockPosition.tagName, resolved.activePower.tagName],
  );
  const specs = useMemo(() => ([
    { tagName: resolved.hookload.tagName, label: 'Hookload', unit: resolved.hookload.unit, color: '#F2C45B' },
    { tagName: resolved.blockPosition.tagName, label: 'Block Height', unit: resolved.blockPosition.unit, color: '#65C7EB' },
    { tagName: resolved.activePower.tagName, label: 'Active Power', unit: resolved.activePower.unit, color: '#F48993' },
  ]), [
    resolved.hookload.tagName, resolved.hookload.unit,
    resolved.blockPosition.tagName, resolved.blockPosition.unit,
    resolved.activePower.tagName, resolved.activePower.unit,
  ]);
  const [energy24h, setEnergy24h] = useState(null);
  const [currentOperation, setCurrentOperation] = useState(null);
  const [historySeries, setHistorySeries] = useState(null);
  const [trendLoading, setTrendLoading] = useState(false);
  const [todayHistory, setTodayHistory] = useState(null);
  const [todayEnergy, setTodayEnergy] = useState(null);
  const [activityRange, setActivityRange] = useState('7d');
  const [activityHistory, setActivityHistory] = useState(null);

  useEffect(() => {
    if (!previewNames.length) {
      setHistorySeries(null);
      setTrendLoading(false);
      return undefined;
    }
    let active = true;
    const controller = new AbortController();
    const loadTrend = async () => {
      setTrendLoading((previous) => previous || historySeries === null);
      try {
        const end = new Date();
        const start = new Date(end.getTime() - 30 * 60 * 1000);
        const result = await getAdaptiveTrends({
          tags: previewNames.join(','),
          start_time: start.toISOString(),
          end_time: end.toISOString(),
          max_points: 360,
          mode: 'avg',
          fill_gaps: true,
        }, controller.signal);
        if (!active) return;
        const grouped = {};
        for (const name of previewNames) grouped[name] = [];
        for (const row of result.rows || []) {
          const numeric = numericValue(row.value);
          const stamp = Date.parse(row.time);
          if (numeric !== null && Number.isFinite(stamp) && grouped[row.tag_name]) {
            grouped[row.tag_name].push({ t: stamp, v: numeric });
          }
        }
        for (const name of previewNames) grouped[name].sort((a, b) => a.t - b.t);
        setHistorySeries(grouped);
      } catch (loadError) {
        if (active && loadError.name !== 'AbortError') setHistorySeries({});
      } finally {
        if (active) setTrendLoading(false);
      }
    };
    loadTrend();
    const timer = window.setInterval(loadTrend, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
      controller.abort();
    };
  }, [previewNames]);

  useEffect(() => {
    let active = true;
    const loadOperation = async () => {
      try {
        const result = await api('/api/operations/current');
        if (active) setCurrentOperation(responseData(result));
      } catch (loadError) {
        if (active) setCurrentOperation(null);
      }
    };
    loadOperation();
    const timer = window.setInterval(loadOperation, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const loadEnergy = async () => {
      try {
        const result = await api('/api/energy/dashboard?range=24h', { signal: controller.signal });
        if (active) setEnergy24h(responseData(result));
      } catch (loadError) {
        if (active && loadError.name !== 'AbortError') setEnergy24h(null);
      }
    };
    loadEnergy();
    const timer = window.setInterval(loadEnergy, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
      controller.abort();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const loadDaily = async () => {
      try {
        const end = new Date();
        const summaryStart = new Date(end.getTime() - 24 * 60 * 60 * 1000);
        const [todayHistoryResult, todayEnergyResult] = await Promise.all([
          api(`/api/operations/history?${queryString({ start_time: summaryStart.toISOString(), end_time: end.toISOString(), limit: 1000 })}`, { signal: controller.signal }),
          api(`/api/energy/dashboard?${queryString({ range: 'custom', start_time: summaryStart.toISOString(), end_time: end.toISOString() })}`, { signal: controller.signal }),
        ]);
        if (!active) return;
        setTodayHistory(responseData(todayHistoryResult));
        setTodayEnergy(responseData(todayEnergyResult));
      } catch (loadError) {
        if (active && loadError.name !== 'AbortError') {
          setTodayHistory(null);
          setTodayEnergy(null);
        }
      }
    };
    loadDaily();
    const timer = window.setInterval(loadDaily, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
      controller.abort();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const loadActivity = async () => {
      try {
        const hours = ACTIVITY_RANGE_OPTIONS.find((option) => option.key === activityRange)?.hours || 168;
        const end = new Date();
        const start = new Date(end.getTime() - hours * 60 * 60 * 1000);
        const result = await api(
          `/api/operations/history?${queryString({ start_time: start.toISOString(), end_time: end.toISOString(), limit: 1000 })}`,
          { signal: controller.signal },
        );
        if (active) setActivityHistory(responseData(result));
      } catch (loadError) {
        if (active && loadError.name !== 'AbortError') setActivityHistory(null);
      }
    };
    loadActivity();
    const timer = window.setInterval(loadActivity, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
      controller.abort();
    };
  }, [activityRange]);

  const currentOperationColor = (OVERVIEW_OPERATION_META[currentOperation?.operation] || OVERVIEW_OPERATION_META.UNKNOWN).color;

  return (
    <>
      {appState.tagsLoaded && !appState.tags.length && (
        <Alert kind="info">
          No telemetry tags are configured yet. Import the tag workbook when starting a well session to populate the dashboard.{' '}
          {user ? (user.role === 'admin' || user.role === 'operator' ? (
            <button type="button" className={buttonGhost} onClick={() => onPageChange('well')}>Open Well Session</button>
          ) : null) : (
            <button type="button" className={buttonGhost} onClick={onLogin}>Sign in</button>
          )}
        </Alert>
      )}
      {appState.tagsError && <Alert kind="error">Configured tags could not be loaded: {appState.tagsError}</Alert>}

      <section aria-label="Key drilling parameters" className="grid grid-cols-2 items-stretch gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
        {KPI_CARDS.map((card) => (
          <KpiCard
            key={card.key}
            title={card.title}
            resolution={resolved[card.key]}
            live={live}
            helper={() => card.helper(resolved, live)}
          />
        ))}
        <EnergyEfficiencyCard summary={energy24h} />
      </section>

      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
        <div className="flex flex-col gap-4 lg:col-span-7">
          <article className={`overview-panel ${cardClasses} flex flex-col gap-3.5 p-5`}>
            <header className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <h2 className="font-title text-title-lg text-dark-on-surface">Parameters Trends</h2>
              </div>
              <button type="button" className={buttonGhost} onClick={() => (user ? onPageChange('trends') : onLogin())}>
                Open Trends
                <Icon name="arrow_forward" />
              </button>
            </header>
            <Sparkline
              series={historySeries || {}}
              specs={specs}
              emptyLabel={trendLoading || historySeries === null ? 'Loading last 30 minutes…' : 'No history in the last 30 minutes.'}
            />
          </article>
          <RecentSetupChanges user={user} appState={appState} onPageChange={onPageChange} onLogin={onLogin} />
          <AlarmStatusCard appState={appState} live={live} user={user} onLogin={onLogin} onPageChange={onPageChange} />
        </div>
        <div className="flex flex-col gap-4 lg:col-span-5">
          <Panel className="overview-panel overview-operation-activity-panel" style={{ '--operation-color': currentOperationColor }}>
            <OverviewOperationPanel operation={currentOperation} embedded />
            <div className="overview-operation-activity-divider" />
            <ActivityBreakdownPanel history={activityHistory} user={user} range={activityRange} onRangeChange={setActivityRange} embedded />
          </Panel>
          <OverviewTopDccCamera onPageChange={onPageChange} />
        </div>
      </div>

      <SummarySection todayHistory={todayHistory} todayEnergy={todayEnergy} />
    </>
  );
}
