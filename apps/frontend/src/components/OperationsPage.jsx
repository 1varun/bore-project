import React, { useEffect, useState } from 'react';
import { api, responseData } from '../api';
import { Alert, EmptyState, Icon, LoadingState, Panel, StatusPill } from './ui';
import { formatDateTime, formatNumber, formatRelativeTime } from '../lib/format';
import { OPERATION_COLORS } from '../lib/operationPalette';

const OPERATION_META = {
  DRILLING: { label: 'Drilling', tone: 'good', color: OPERATION_COLORS.DRILLING },
  CIRCULATING: { label: 'Circulating', tone: 'info', color: OPERATION_COLORS.CIRCULATING },
  REAMING: { label: 'Reaming', tone: 'good', color: OPERATION_COLORS.REAMING },
  BACKREAMING: { label: 'Backreaming', tone: 'good', color: OPERATION_COLORS.BACKREAMING },
  TRIPPING_IN: { label: 'Tripping In', tone: 'info', color: OPERATION_COLORS.TRIPPING_IN },
  TRIPPING_OUT: { label: 'Tripping Out', tone: 'info', color: OPERATION_COLORS.TRIPPING_OUT },
  CASING: { label: 'Casing', tone: 'warn', color: OPERATION_COLORS.CASING },
  IDLE: { label: 'InSlip', tone: 'unknown', color: OPERATION_COLORS.IDLE },
  TRANSITION: { label: 'Transition', tone: 'warn', color: OPERATION_COLORS.TRANSITION },
  UNKNOWN: { label: 'Unknown', tone: 'bad', color: OPERATION_COLORS.UNKNOWN },
};

function metaFor(operation) {
  return OPERATION_META[operation] || OPERATION_META.UNKNOWN;
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (total < 60) return `${total}s`;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m ${total % 60}s`;
}

function SignalChip({ label, active }) {
  return (
    <span className={`operations-signal ${active ? 'is-active' : ''}`}>
      <span className="operations-signal-dot" />
      {label}
    </span>
  );
}

export default function OperationsPage({ user }) {
  const [current, setCurrent] = useState(null);
  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const end = new Date();
        const start = new Date(end.getTime() - 24 * 60 * 60 * 1000);
        const [currentResult, historyResult] = await Promise.all([
          api('/api/operations/current'),
          api(`/api/operations/history?start_time=${encodeURIComponent(start.toISOString())}&end_time=${encodeURIComponent(end.toISOString())}&limit=100`),
        ]);
        if (!active) return;
        setCurrent(responseData(currentResult));
        setHistory(responseData(historyResult));
        setError('');
      } catch (loadError) {
        if (active) setError(loadError.message);
      } finally {
        if (active) setLoading(false);
      }
    };
    if (!user) {
      setLoading(false);
      setCurrent(null);
      setHistory(null);
      return undefined;
    }
    load();
    const timer = window.setInterval(load, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [user]);

  if (!user) return <EmptyState icon="timeline" title="Rig Operations">Sign in to view derived operation history.</EmptyState>;
  if (loading && !current && !history) return <LoadingState label="Loading rig operation state…" />;

  const meta = metaFor(current?.operation);
  const signals = current?.evidence?.signals || {};
  const evidenceRows = history?.summary || [];

  return (
    <section className="operations-page flex min-h-0 flex-1 flex-col gap-4">
      {error && <Alert kind="error">Could not load operation state: {error}</Alert>}

      <Panel className="operations-current-panel" style={{ '--operation-color': meta.color }}>
        <div className="operations-current-top">
          <div>
            <span className="operations-kicker">Current Rig Operation</span>
            <h2 className="operations-current-name">{meta.label}</h2>
            <span className="operations-current-code">{current?.operation || 'UNKNOWN'}</span>
          </div>
          <div className="operations-current-side">
            <StatusPill kind={meta.tone}>{current?.source === 'MANUAL' ? 'MANUAL' : 'DERIVED'}</StatusPill>
            <span className="operations-confidence">
              {current ? `${formatNumber((current.confidence || 0) * 100, 0)}% confidence` : 'No state yet'}
            </span>
          </div>
        </div>
        <div className="operations-current-meta">
          <span><Icon name="schedule" /> Started {current ? formatDateTime(current.started_at) : '—'}</span>
          <span><Icon name="timer" /> {current ? formatDuration(current.duration_seconds) : '—'} · since {current ? formatRelativeTime(current.started_at) : '—'}</span>
          <span><Icon name="history" /> Updated {new Date().toLocaleTimeString('en-GB', { hour12: false })}</span>
        </div>
        <div className="operations-reason">{current?.reason || 'Awaiting classifier data.'}</div>
        <div className="operations-signals">
          <SignalChip label="Pump" active={signals.pump_on} />
          <SignalChip label="Rotation" active={signals.rotation_on} />
          <SignalChip label="WOB" active={signals.wob_on} />
          <SignalChip label="ROP" active={signals.rop_on} />
          <SignalChip label="Block moving" active={signals.block_moving} />
          <SignalChip label="Bit down" active={signals.bit_depth_down} />
          <SignalChip label="Bit up" active={signals.bit_depth_up} />
        </div>
      </Panel>

      <div className="operations-main-grid">
        <Panel className="operations-summary-panel">
          <div className="operations-panel-head">
            <div>
              <span className="operations-kicker">Last 24 hours</span>
              <h3>Time By Operation</h3>
            </div>
            <span className="operations-panel-note">{history?.start_time ? `${formatDateTime(history.start_time).slice(11, 16)} → ${formatDateTime(history.end_time).slice(11, 16)}` : ''}</span>
          </div>
          {evidenceRows.length ? (
            <div className="operations-summary-list">
              {evidenceRows.map((row) => {
                const rowMeta = metaFor(row.operation);
                const totalSeconds = evidenceRows.reduce((sum, item) => sum + Number(item.seconds || 0), 0) || 1;
                return (
                  <div className="operations-summary-row" key={row.operation}>
                    <span className="operations-summary-dot" style={{ background: rowMeta.color }} />
                    <span className="operations-summary-name">{rowMeta.label}</span>
                    <span className="operations-summary-bar"><span style={{ width: `${Math.max(1, (row.seconds / totalSeconds) * 100)}%`, background: rowMeta.color }} /></span>
                    <span className="operations-summary-value">{formatNumber(row.hours, 2)} h</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="operations-empty">No operation intervals recorded for the last 24 hours.</div>
          )}
        </Panel>

        <Panel className="operations-history-panel">
          <div className="operations-panel-head">
            <div>
              <span className="operations-kicker">Last 24 hours</span>
              <h3>Operation History</h3>
            </div>
            <span className="operations-panel-note">{history?.intervals?.length || 0} intervals</span>
          </div>
          {history?.intervals?.length ? (
            <div className="operations-history-scroll">
              <table className="operations-history-table">
                <thead>
                  <tr>
                    <th>Operation</th>
                    <th>Started</th>
                    <th>Ended</th>
                    <th>Duration</th>
                    <th>Confidence</th>
                  </tr>
                </thead>
                <tbody>
                  {history.intervals.map((interval) => {
                    const rowMeta = metaFor(interval.operation);
                    return (
                      <tr key={interval.id}>
                        <td><span className="operations-table-op" style={{ '--op-color': rowMeta.color }}><span />{rowMeta.label}</span></td>
                        <td>{formatDateTime(interval.clipped_started_at || interval.started_at)}</td>
                        <td>{interval.ended_at ? formatDateTime(interval.clipped_ended_at || interval.ended_at) : 'Now'}</td>
                        <td>{formatDuration(interval.duration_seconds)}</td>
                        <td>{formatNumber((interval.confidence || 0) * 100, 0)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="operations-empty">No classified intervals yet. The monitoring worker starts automatically.</div>
          )}
        </Panel>
      </div>

      <p className="operations-footnote">
        Derived from critical drilling parameters using {current?.rule_version || 'rig-operation-v1'}. Power-slip signals are not used.
      </p>
    </section>
  );
}
