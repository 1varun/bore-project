import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, responseData } from '../api';
import { Icon } from './ui';
import './network-status.css';

const REFRESH_INTERVAL_MS = 30000;
const DEFAULT_SELECTED_IP = '192.168.1.212';

const GROUP_ICONS = {
  'DCC HMI': 'desktop_windows',
  'Talkback System': 'record_voice_over',
  'Camera System': 'videocam',
  'Server System': 'dns',
  'Virtual Machines': 'cloud_queue',
  'NAS System': 'storage',
  'UPS System': 'battery_charging_full',
};

const RANGES = [
  { id: '3h', label: '3h', title: 'Last 3 hours', seconds: 10800 },
  { id: '30h', label: '30h', title: 'Last 30 hours', seconds: 108000 },
  { id: '10d', label: '10d', title: 'Last 10 days', seconds: 864000 },
  { id: '1y', label: '1y', title: 'Last year', seconds: 31104000 },
];

const STATUS_LABELS = {
  up: 'Operational',
  degraded: 'Degraded',
  down: 'Down',
  unknown: 'Unknown',
};

const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function formatTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return timeFormatter.format(date);
}

function formatMs(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const number = Number(value);
  if (number >= 100) return `${Math.round(number)} ms`;
  return `${number.toFixed(1)} ms`;
}

function formatPct(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return `${Number(value).toFixed(digits)}%`;
}

function compactPct(numerator, denominator) {
  if (!denominator) return '0%';
  return `${((numerator / denominator) * 100).toFixed(1)}%`;
}

function groupIcon(name) {
  return GROUP_ICONS[name] || 'hub';
}

/**
 * Pack group cards into balanced columns so a small server group is not left
 * under a short column by a row-based CSS grid. Card height is dominated by its
 * asset count, so use that as the weight and find the best assignment for the
 * seven inventory groups. Columns stay in first-appearance order for predictable
 * left-to-right reading.
 */
function buildMasonryColumns(groups, availableColumns) {
  if (!groups.length) return [];
  const columnCount = Math.max(1, Math.min(availableColumns, groups.length));
  if (columnCount === 1) return [groups];

  const weights = groups.map((group) => 64 + group.assets.length * 46);
  let best = null;
  const loads = Array(columnCount).fill(0);
  const assignment = Array(groups.length).fill(0);

  const search = (index, highestColumn) => {
    if (index === groups.length) {
      const maxLoad = Math.max(...loads);
      const imbalance = loads.reduce((total, load) => total + (maxLoad - load) ** 2, 0);
      if (!best || maxLoad < best.maxLoad || (maxLoad === best.maxLoad && imbalance < best.imbalance)) {
        best = { maxLoad, imbalance, assignment: assignment.slice() };
      }
      return;
    }
    const lastCandidate = Math.min(columnCount - 1, highestColumn + 1);
    for (let column = 0; column <= lastCandidate; column += 1) {
      assignment[index] = column;
      loads[column] += weights[index];
      search(index + 1, Math.max(highestColumn, column));
      loads[column] -= weights[index];
    }
  };

  search(0, -1);
  const columns = Array.from({ length: columnCount }, () => []);
  groups.forEach((group, index) => columns[best.assignment[index]].push(group));
  return columns.filter((column) => column.length > 0);
}

function Kpi({ icon, label, value, unit, detail, accent, detailTone = '' }) {
  return (
    <article className="ns-kpi" style={{ '--ns-accent': accent }}>
      <div className="ns-kpi-top">
        <span className="ns-kpi-label">{label}</span>
        <span className="ns-kpi-icon"><Icon name={icon} /></span>
      </div>
      <strong className="ns-kpi-value">
        {value}
        {unit && <small>{unit}</small>}
      </strong>
      <span className={`ns-kpi-detail ${detailTone}`} title={detail}>{detail}</span>
    </article>
  );
}

function GroupCard({ group, selectedId, onSelect }) {
  const issues = [];
  if (group.down) issues.push({ count: group.down, label: 'offline', tone: 'is-bad' });
  if (group.degraded) issues.push({ count: group.degraded, label: 'degraded', tone: 'is-warn' });
  if (group.unknown) issues.push({ count: group.unknown, label: 'waiting', tone: '' });
  const onlinePct = group.total ? (group.online / group.total) * 100 : 0;

  return (
    <article className="ns-group-card" data-status={group.status}>
      <div className="ns-group-head">
        <div className="ns-group-id">
          <span className="ns-group-icon"><Icon name={groupIcon(group.name)} /></span>
          <div className="ns-group-title">
            <h4 className="ns-group-name">{group.name}</h4>
            <div className="ns-group-meta">
              <span><strong>{group.online}</strong> / {group.total} online</span>
              {issues.map((issue) => (
                <span key={issue.label} className={issue.tone}>· {issue.count} {issue.label}</span>
              ))}
            </div>
          </div>
        </div>
        <a
          className="ns-group-link"
          href={group.smoke_url}
          target="_blank"
          rel="noreferrer"
          title={`Open ${group.name} in SmokePing`}
        >
          <Icon name="show_chart" />
          <span>SmokePing</span>
          <Icon name="open_in_new" />
        </a>
      </div>
      <div className="ns-group-meter" aria-hidden="true"><span style={{ width: `${onlinePct}%` }} /></div>
      <div className="ns-asset-list">
        {group.assets.map((asset) => {
          const extraChecks = asset.checks.filter((check) => check.type !== 'ping');
          const extraDown = extraChecks.some((check) => check.status !== 'up');
          let latencyText = formatMs(asset.ping_ms);
          if (asset.status === 'down') latencyText = 'OFFLINE';
          else if (asset.status === 'unknown') latencyText = 'WAITING';
          return (
            <button
              key={asset.id}
              type="button"
              className="ns-asset"
              data-status={asset.status}
              aria-pressed={selectedId === asset.id}
              onClick={() => onSelect(asset.id)}
              title={`${asset.name} · ${asset.ip} · ${STATUS_LABELS[asset.status] || asset.status}`}
            >
              <span className="ns-asset-dot" aria-hidden="true" />
              <span className="ns-asset-text">
                <span className="ns-asset-name">{asset.name}</span>
                <span className="ns-asset-ip">{asset.ip}</span>
              </span>
              {extraChecks.length > 0 && (
                <span className={`ns-asset-tag ${extraDown ? 'is-bad' : ''}`} title="Also checked by an HTTP monitor">
                  WEB
                </span>
              )}
              <span className="ns-asset-latency">{latencyText}</span>
            </button>
          );
        })}
      </div>
    </article>
  );
}

function AttentionPanel({ attention, onFocus }) {
  return (
    <section className={`ns-card ${attention.length ? 'is-alert' : ''}`} aria-labelledby="ns-attention-title">
      <div className="ns-card-head">
        <div>
          <span className="ns-section-kicker">Needs attention</span>
          <h3 className="ns-card-title" id="ns-attention-title">
            {attention.length ? `${attention.length} failing check${attention.length === 1 ? '' : 's'}` : 'All checks passing'}
          </h3>
          <p className="ns-card-subtitle">Uptime Kuma service checks that are not UP.</p>
        </div>
        <span className={`ns-count-pill ${attention.length ? 'is-bad' : 'is-good'}`}>
          {attention.length ? `${attention.length} DOWN` : 'CLEAR'}
        </span>
      </div>
      {attention.length > 0 ? (
        <div className="ns-attention-list">
          {attention.map((item) => (
            <button
              key={`${item.id}-${item.name}`}
              type="button"
              className="ns-alert-item"
              data-status={item.status}
              onClick={() => item.ip && onFocus(item.ip)}
              disabled={!item.ip}
              title={item.ip ? `Show ${item.asset_name} in SmokePing lens` : 'Check in Kuma'}
            >
              <span className="ns-alert-icon">
                <Icon name={item.kind === 'ping' ? 'wifi_off' : 'public_off'} />
              </span>
              <span className="ns-alert-body">
                <span className="ns-alert-name">{item.asset_name}</span>
                <span className="ns-alert-meta">
                  {item.group}{item.ip ? ` · ${item.ip}` : ''} · {item.label}
                </span>
                <span className="ns-alert-reason">
                  {item.message} · since {formatTime(item.since)}
                </span>
              </span>
              {item.ip && <Icon name="chevron_right" className="ns-alert-chevron" />}
            </button>
          ))}
        </div>
      ) : (
        <div className="ns-all-clear">
          <Icon name="task_alt" />
          <span>No failing checks in the latest Uptime Kuma snapshot.</span>
        </div>
      )}
    </section>
  );
}

function SourcesPanel({ data }) {
  const kumaOk = Boolean(data.sources?.kuma?.ok);
  const smokeOk = Boolean(data.sources?.smokeping?.ok);
  const kumaUrl = data.sources?.kuma?.status_page_url;
  const smokeUrl = data.sources?.smokeping?.url || '/smokeping/smokeping.cgi';
  const { summary } = data;

  return (
    <section className="ns-card" aria-labelledby="ns-sources-title">
      <div className="ns-card-head">
        <div>
          <span className="ns-section-kicker">Telemetry sources</span>
          <h3 className="ns-card-title" id="ns-sources-title">What this view is built on</h3>
          <p className="ns-card-subtitle">Two services, one operational picture.</p>
        </div>
      </div>
      <div className="ns-source-list">
        <div className="ns-source-row">
          <span className={`ns-source-dot ${kumaOk ? '' : 'is-bad'}`} aria-hidden="true" />
          <div>
            <p className="ns-source-name">Uptime Kuma</p>
            <p className="ns-source-detail">
              {summary.checks_total} active checks · 60 s interval · ping + HTTP heartbeats
            </p>
            <a className="ns-source-link" href={kumaUrl} target="_blank" rel="noreferrer">
              Open public status page <Icon name="open_in_new" />
            </a>
          </div>
          <span className={`ns-source-state ${kumaOk ? '' : 'is-bad'}`}>{kumaOk ? 'CONNECTED' : 'STALE'}</span>
        </div>
        <div className="ns-source-row">
          <span className={`ns-source-dot ${smokeOk ? '' : 'is-bad'}`} aria-hidden="true" />
          <div>
            <p className="ns-source-name">SmokePing</p>
            <p className="ns-source-detail">
              {data.sources?.smokeping?.probe || 'ICMP (FPing)'} · {data.sources?.smokeping?.interval_seconds || 60} s cadence · {data.sources?.smokeping?.vantage_point || 'INServer-NG7'}
            </p>
            <a className="ns-source-link" href={smokeUrl} target="_blank" rel="noreferrer">
              Open native SmokePing <Icon name="open_in_new" />
            </a>
          </div>
          <span className={`ns-source-state ${smokeOk ? '' : 'is-bad'}`}>{smokeOk ? 'CONNECTED' : 'UNAVAILABLE'}</span>
        </div>
      </div>
    </section>
  );
}

export default function NetworkHealthPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(DEFAULT_SELECTED_IP);
  const [activeGroup, setActiveGroup] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [range, setRange] = useState('3h');
  const [graphFailed, setGraphFailed] = useState(false);
  const [availableColumns, setAvailableColumns] = useState(4);
  const sequence = useRef(0);
  const lensRef = useRef(null);
  const groupsGridRef = useRef(null);

  const load = useCallback(async (force = false) => {
    const current = sequence.current + 1;
    sequence.current = current;
    if (force) setRefreshing(true);
    try {
      const result = await api(`/api/network/status${force ? '?refresh=true' : ''}`);
      if (sequence.current !== current) return;
      setData(responseData(result));
      setError('');
    } catch (requestError) {
      if (sequence.current !== current) return;
      setError(requestError?.message || 'Network status could not be loaded.');
    } finally {
      if (sequence.current === current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    load(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') load(false);
    }, REFRESH_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') load(false);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  const allAssets = useMemo(() => (data ? data.groups.flatMap((group) => group.assets) : []), [data]);

  useEffect(() => {
    if (!data || allAssets.length === 0) return;
    if (allAssets.some((asset) => asset.id === selectedId)) return;
    const preferred = allAssets.find((asset) => asset.ip === DEFAULT_SELECTED_IP)
      || allAssets.find((asset) => asset.status === 'down')
      || allAssets[0];
    if (preferred) setSelectedId(preferred.id);
  }, [allAssets, data, selectedId]);

  const selectedAsset = useMemo(
    () => allAssets.find((asset) => asset.id === selectedId) || null,
    [allAssets, selectedId],
  );

  // End each SmokePing-on-demand graph at the snapshot minute so the URL (and
  // therefore the graph) changes at most once a minute during auto-refresh.
  const graphEnd = data?.generated_at
    ? Math.floor(new Date(data.generated_at).getTime() / 1000 / 60) * 60
    : 0;

  useEffect(() => {
    setGraphFailed(false);
  }, [selectedId, range, graphEnd]);

  const filteredGroups = useMemo(() => {
    if (!data) return [];
    const query = searchText.trim().toLowerCase();
    return data.groups
      .filter((group) => activeGroup === 'all' || group.name === activeGroup)
      .map((group) => {
        if (!query) return group;
        const assets = group.assets.filter((asset) => (
          asset.name.toLowerCase().includes(query)
          || asset.ip.includes(query)
          || group.name.toLowerCase().includes(query)
          || asset.checks.some((check) => check.label.toLowerCase().includes(query))
        ));
        return assets.length ? { ...group, assets } : null;
      })
      .filter(Boolean);
  }, [activeGroup, data, searchText]);

  const effectiveColumns = Math.min(availableColumns, Math.max(filteredGroups.length, 1));
  const masonryColumns = useMemo(
    () => buildMasonryColumns(filteredGroups, effectiveColumns),
    [effectiveColumns, filteredGroups],
  );

  useEffect(() => {
    if (!data) return undefined;
    const grid = groupsGridRef.current;
    if (!grid) return undefined;
    const columnGap = 12.5;
    const minColumnWidth = 270;
    const updateColumns = () => {
      const width = grid.clientWidth;
      if (!width) return;
      const fittingColumns = Math.max(1, Math.floor((width + columnGap) / (minColumnWidth + columnGap)));
      setAvailableColumns(Math.min(4, fittingColumns));
    };
    updateColumns();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateColumns) : null;
    observer?.observe(grid);
    window.addEventListener('resize', updateColumns);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateColumns);
    };
  }, [data]);

  const focusAsset = useCallback((ip) => {
    setSelectedId(ip);
    lensRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  if (loading && !data) {
    return (
      <section className="ns-page">
        <div className="ns-loading-card">
          <Icon name="lan" />
          <span>Reading Uptime Kuma heartbeats and SmokePing inventory…</span>
        </div>
      </section>
    );
  }

  if (!data) {
    return (
      <section className="ns-page">
        <div className="ns-loading-card">
          <Icon name="cloud_off" />
          <span>{error || 'Network status is unavailable.'}</span>
          <button type="button" className="ns-btn is-primary" onClick={() => load(true)}>
            <Icon name="refresh" />
            Try again
          </button>
        </div>
      </section>
    );
  }

  const { summary, attention } = data;
  const groupsNeedingAttention = summary.groups_total - summary.groups_up;
  const allGroupsHealthy = groupsNeedingAttention === 0;
  const systemDetailTone = summary.assets_down || summary.assets_degraded ? 'is-warn' : 'is-good';
  const checksDetailTone = summary.checks_down ? 'is-warn' : 'is-good';
  const groupsDetailTone = allGroupsHealthy ? 'is-good' : 'is-warn';
  const smokeOk = Boolean(data.sources?.smokeping?.ok);
  const kumaOk = Boolean(data.sources?.kuma?.ok);
  const rangeInfo = RANGES.find((item) => item.id === range) || RANGES[0];
  // SmokePing's Ajax mode generates the requested graph on demand from its RRD
  // instead of depending on a pre-warmed static cache PNG that could be stale.
  const smokeTarget = selectedAsset ? `${selectedAsset.group_key}.${selectedAsset.smoke_target_key}` : '';
  const smokeUrlBase = data.sources?.smokeping?.url || '/smokeping/smokeping.cgi';
  const graphSrc = smokeTarget && graphEnd
    ? `${smokeUrlBase}?displaymode=a;start=${graphEnd - rangeInfo.seconds};end=${graphEnd};target=${encodeURIComponent(smokeTarget)}`
    : '';
  const snapshotTime = formatTime(data.generated_at);
  const statusLabel = STATUS_LABELS[selectedAsset?.status] || 'Unknown';
  const stripGroups = data.groups;
  const affectedGroups = data.groups.filter((group) => group.status !== 'up').map((group) => group.name);
  const issueSummary = allGroupsHealthy
    ? 'All groups operational'
    : `${affectedGroups[0]}${affectedGroups.length > 1 ? ` +${affectedGroups.length - 1}` : ''} needs attention`;

  return (
    <section className="ns-page" aria-label="HMI network status">
      <header className="ns-hero">
        <div className="ns-hero-copy">
          <p className="ns-kicker">
            <span className={`ns-live-dot ${data.stale ? 'is-stale' : ''}`} aria-hidden="true" />
            Live network operations
            <span className="ns-kicker-sep">/</span>
            Uptime Kuma + SmokePing
          </p>
          <h2 className="ns-title">HMI Network Status</h2>
          <p className="ns-subtitle">
            Operational view of {summary.assets_total} rig systems across {summary.groups_total} groups, combining Uptime Kuma heartbeats with SmokePing path latency from the monitoring host.
          </p>
        </div>
        <div className="ns-hero-actions">
          <div className="ns-stamp">
            {data.stale ? 'STALE SNAPSHOT' : 'SNAPSHOT'}
            <strong>{snapshotTime} IST</strong>
            <span className="ns-kicker-sep">·</span>
            auto-refresh 30 s
          </div>
          <button type="button" className="ns-btn is-primary" onClick={() => load(true)} disabled={refreshing}>
            <Icon name="refresh" className={refreshing ? 'ns-spin' : ''} />
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
          <a className="ns-btn" href={data.sources?.smokeping?.url || '/smokeping/smokeping.cgi'} target="_blank" rel="noreferrer">
            <Icon name="show_chart" />
            SmokePing
            <Icon name="open_in_new" />
          </a>
          <a className="ns-btn" href={data.sources?.kuma?.status_page_url} target="_blank" rel="noreferrer">
            <Icon name="monitor_heart" />
            Kuma status
            <Icon name="open_in_new" />
          </a>
        </div>
      </header>

      {error && (
        <div className={`ns-stale-banner ${data ? '' : 'is-error'}`} role="alert">
          <span>{error} Showing the last successful snapshot.</span>
          <button type="button" className="ns-error-retry" onClick={() => load(true)}>Retry</button>
        </div>
      )}
      {data.stale && !error && (
        <div className="ns-stale-banner" role="status">
          <span>Showing the last successful snapshot. A live refresh from Uptime Kuma failed.</span>
          <button type="button" className="ns-error-retry" onClick={() => load(true)}>Retry live refresh</button>
        </div>
      )}
      {data.warnings?.map((warning) => (
        <div className="ns-stale-banner" role="status" key={warning}>{warning}</div>
      ))}

      <div className="ns-kpi-grid" aria-label="Network status summary">
        <Kpi
          icon="lan"
          label="Systems online"
          value={summary.assets_online}
          unit={`/ ${summary.assets_total}`}
          detail={`${summary.assets_down} offline · ${compactPct(summary.assets_online, summary.assets_total)} online`}
          detailTone={systemDetailTone}
          accent={summary.assets_down || summary.assets_degraded ? '#ef9690' : '#77c59a'}
        />
        <Kpi
          icon="fact_check"
          label="Checks passing"
          value={summary.checks_up}
          unit={`/ ${summary.checks_total}`}
          detail={`${summary.checks_down} failing · ${summary.checks_unknown} pending`}
          detailTone={checksDetailTone}
          accent={summary.checks_down ? '#d6b16a' : '#77c59a'}
        />
        <Kpi
          icon="hub"
          label="Groups healthy"
          value={summary.groups_up}
          unit={`/ ${summary.groups_total}`}
          detail={issueSummary}
          detailTone={groupsDetailTone}
          accent={allGroupsHealthy ? '#77c59a' : '#d6b16a'}
        />
        <Kpi
          icon="verified"
          label="Avg uptime · 24 h"
          value={formatPct(summary.avg_uptime_24h_pct)}
          detail="Across all service checks"
          accent="#ad9bea"
        />
        <Kpi
          icon="speed"
          label="Median ping"
          value={summary.median_ping_ms === null || summary.median_ping_ms === undefined ? '—' : Number(summary.median_ping_ms).toFixed(1)}
          unit={summary.median_ping_ms === null || summary.median_ping_ms === undefined ? '' : 'ms'}
          detail="Uptime Kuma ICMP probes · 60 s"
          accent="#e0ba7a"
        />
      </div>

      <article className="ns-card ns-lens-card" ref={lensRef} aria-labelledby="ns-lens-title">
        <div className="ns-lens-head">
          <div>
            <span className="ns-section-kicker">SmokePing latency lens</span>
            <div className="ns-selected-title">
              <h3 className="ns-selected-name" id="ns-lens-title">{selectedAsset?.name || 'Select a system'}</h3>
              {selectedAsset && <span className="ns-selected-ip">{selectedAsset.ip}</span>}
            </div>
            {selectedAsset && <span className="ns-selected-group">{selectedAsset.group}</span>}
          </div>
          {selectedAsset && (
            <span className="ns-status-badge" data-status={selectedAsset.status}>{statusLabel}</span>
          )}
        </div>

        {selectedAsset ? (
          <div className="ns-lens-body">
            <div className="ns-lens-side">
              <div className="ns-lens-stats">
                <div className="ns-lens-stat">
                  <span className="ns-lens-stat-label">Ping RTT · Kuma</span>
                  <span className="ns-lens-stat-value">
                    {selectedAsset.status === 'down' ? 'No reply' : formatMs(selectedAsset.ping_ms)}
                  </span>
                </div>
                <div className="ns-lens-stat">
                  <span className="ns-lens-stat-label">Uptime · 24 h</span>
                  <span className="ns-lens-stat-value">{formatPct(selectedAsset.uptime_24h_pct)}</span>
                </div>
                <div className="ns-lens-stat">
                  <span className="ns-lens-stat-label">Last heartbeat</span>
                  <span className="ns-lens-stat-value">{formatTime(selectedAsset.last_check)} IST</span>
                </div>
              </div>

              {selectedAsset.checks?.length > 0 && (
                <div className="ns-checks-row" aria-label={`Checks for ${selectedAsset.name}`}>
                  {selectedAsset.checks.map((check) => {
                    const value = check.status === 'up' ? formatMs(check.ping_ms) : (check.status === 'down' ? 'DOWN' : 'WAIT');
                    return (
                      <span key={check.id} className="ns-check-pill" data-status={check.status}>
                        <span className="ns-check-pill-dot" aria-hidden="true" />
                        {check.label} · {value}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="ns-lens-chart">
              <div className="ns-chart-top">
                <div>
                  <span className="ns-section-kicker">SmokePing history</span>
                  <h4 className="ns-chart-title">Round-trip time &amp; packet loss</h4>
                </div>
                <div className="ns-range-tabs" role="group" aria-label="SmokePing graph time range">
                  {RANGES.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="ns-range-tab"
                      aria-pressed={range === item.id}
                      onClick={() => setRange(item.id)}
                      title={item.title}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ns-chart-frame" aria-busy={!smokeOk}>
                {!smokeOk || graphFailed || !graphSrc ? (
                  <div className="ns-chart-message">
                    <Icon name="signal_cellular_alt_off" />
                    <span>
                      {smokeOk
                        ? 'SmokePing graph is not available for this selection yet.'
                        : 'SmokePing is not reachable from the monitoring service.'}
                    </span>
                  </div>
                ) : (
                  <a
                    href={selectedAsset.smoke_url}
                    target="_blank"
                    rel="noreferrer"
                    title={`Open ${selectedAsset.name} in SmokePing`}
                  >
                    <img
                      key={`${selectedAsset.id}-${range}-${graphEnd}`}
                      src={graphSrc}
                      alt={`SmokePing ${rangeInfo.title} latency graph for ${selectedAsset.name} (${selectedAsset.ip})`}
                      loading="lazy"
                      onError={() => setGraphFailed(true)}
                    />
                  </a>
                )}
              </div>
              <p className="ns-chart-caption">
                Measured from {data.sources?.smokeping?.vantage_point || 'INServer-NG7 · 192.168.1.100'} · {data.sources?.smokeping?.probe || 'ICMP (FPing)'} · every {data.sources?.smokeping?.interval_seconds || 60} s · click the graph to open its native SmokePing page.
              </p>
            </div>
          </div>
        ) : (
          <p className="ns-section-note">Choose a system card below to inspect its checks and latency history.</p>
        )}
      </article>

      <div className="ns-toolbar">
        <div className="ns-section-head">
          <span className="ns-section-kicker">System groups</span>
          <h3 className="ns-section-title">Fleet health</h3>
          <p className="ns-section-note">
            {summary.groups_up} of {summary.groups_total} groups fully operational · select a system below to load its SmokePing history
          </p>
        </div>
        <label className="ns-search">
          <Icon name="search" />
          <input
            type="search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Search name, IP or group…"
            aria-label="Search network systems"
          />
          {searchText && (
            <button type="button" className="ns-search-clear" onClick={() => setSearchText('')} aria-label="Clear search">
              <Icon name="close" />
            </button>
          )}
        </label>
      </div>

      <div className="ns-filter-row" role="group" aria-label="Filter by system group">
        <button
          type="button"
          className="ns-chip"
          aria-pressed={activeGroup === 'all'}
          onClick={() => setActiveGroup('all')}
        >
          All systems
          <span className="ns-chip-count">{summary.assets_total}</span>
        </button>
        {stripGroups.map((group) => (
          <button
            key={group.name}
            type="button"
            className="ns-chip"
            aria-pressed={activeGroup === group.name}
            onClick={() => setActiveGroup(activeGroup === group.name ? 'all' : group.name)}
          >
            <span className="ns-chip-dot" data-status={group.status} aria-hidden="true" />
            {group.name}
            <span className="ns-chip-count">{group.up}/{group.total}</span>
          </button>
        ))}
      </div>

      <div
        ref={groupsGridRef}
        className="ns-groups-grid"
        style={{ '--ns-cols': effectiveColumns }}
      >
        {filteredGroups.length > 0 ? masonryColumns.map((column, columnIndex) => (
          <div className="ns-masonry-column" key={`masonry-${columnIndex}`}>
            {column.map((group) => (
              <GroupCard key={group.name} group={group} selectedId={selectedId} onSelect={focusAsset} />
            ))}
          </div>
        )) : (
          <div className="ns-empty-filter">
            <Icon name="search_off" />
            <span>No systems match “{searchText}” in this group.</span>
            <button type="button" className="ns-btn" onClick={() => { setSearchText(''); setActiveGroup('all'); }}>
              Clear filters
            </button>
          </div>
        )}
      </div>

      <div className="ns-lower-grid">
        <AttentionPanel attention={attention} onFocus={focusAsset} />
        <SourcesPanel data={data} />
      </div>

      <p className="ns-footnote">
        Availability: Uptime Kuma ping and HTTP heartbeats. Latency history: SmokePing ICMP from the single monitoring host · {kumaOk && smokeOk ? 'Both telemetry sources reachable.' : 'One or more telemetry sources are degraded.'} This page measures path and service health, not per-client Ignition session or rendering latency.
      </p>
    </section>
  );
}
