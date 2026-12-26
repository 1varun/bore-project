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
  formatNumber,
  numericValue,
  sampleStatus,
} from '../lib/format';

const EQUIPMENT_NAMES = {
  DWW: 'Drawworks',
  ETD: 'Top Drive',
  MP1: 'Mud Pump 1',
  MP2: 'Mud Pump 2',
  MP3: 'Mud Pump 3',
  GS1: 'Engine 1',
  GS2: 'Engine 2',
  GS3: 'Engine 3',
  GS4: 'Engine 4',
  BU1: 'Blower 1',
  BU2: 'Blower 2',
  VPH: 'Vertical Pipe Handler',
};

function humanizeTagName(tag) {
  let name = tag.tag_name || '';
  const equipment = (tag.equipment || '').trim();
  if (equipment && name.toUpperCase().startsWith(`${equipment.toUpperCase()}_`)) {
    name = name.slice(equipment.length + 1);
  }
  let direction = '';
  const directionMatch = name.match(/_RunHours(Backward|Forward|BWD|FWD)$/i);
  if (directionMatch) {
    const dir = directionMatch[1].toUpperCase();
    direction = dir === 'BWD' || dir === 'BACKWARD' ? 'Backward' : 'Forward';
    name = name.slice(0, -directionMatch[0].length);
  } else {
    name = name.replace(/_?RunHours$/i, '');
  }
  name = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return direction ? `${name || 'Run hours'} · ${direction}` : (name || 'Run hours');
}

function sampleForTag(tag, liveValues) {
  const live = liveValues?.[tag.tag_name];
  if (live) return live;
  if (tag.current_value === null || tag.current_value === undefined) return null;
  return {
    value: tag.current_value,
    quality: tag.quality_code,
    observedAt: tag.current_observed_at,
    tier: tag.logging_tier,
  };
}

function equipmentName(equipment) {
  return EQUIPMENT_NAMES[equipment] || equipment || 'Unassigned';
}

function SummaryTile({ label, value, detail, icon }) {
  return (
    <Panel className="runhours-summary-tile relative flex min-w-0 flex-col items-center justify-center gap-0.5 p-4 text-center">
      <Icon name={icon} className="runhours-summary-icon absolute right-3 top-3 text-title-md text-dark-on-surface-variant" />
      <span className="runhours-summary-label font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant">{label}</span>
      <div className="runhours-summary-value mt-0.5 font-headline text-headline-lg tabular-nums text-dark-on-surface">{value}</div>
      <div className="runhours-summary-detail mt-0.5 truncate font-mono text-mono-sm text-dark-on-surface-variant" title={detail}>{detail}</div>
    </Panel>
  );
}

function RunHourTag({ tag, liveValues, maxHours }) {
  const sample = tag.is_active ? sampleForTag(tag, liveValues) : null;
  const value = numericValue(sample?.value);
  const status = !tag.is_active
    ? { kind: 'unknown', text: 'Inactive' }
    : sample ? sampleStatus(sample, tag) : { kind: 'unknown', text: 'No data' };
  const label = humanizeTagName(tag);
  const displayValue = value === null ? '—' : formatNumber(value, 1);
  const width = value !== null && maxHours > 0 ? Math.max(2, Math.min(100, (value / maxHours) * 100)) : 0;
  return (
    <article className={`flex min-w-0 flex-col rounded border p-3 ${tag.is_active ? 'border-dark-outline-variant bg-dark-surface-container-lowest' : 'border-dark-outline-variant bg-dark-surface-container-low opacity-50'}`} title={tag.tag_name}>
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 break-words font-body text-label-lg text-dark-on-surface">{label}</span>
        <StatusPill kind={status.kind} dot={tag.is_active}>{tag.is_active ? status.text.toUpperCase() : 'INACTIVE'}</StatusPill>
      </div>
      <div className="mt-3 flex items-baseline gap-1">
        <span className="font-headline text-headline-md tabular-nums text-dark-on-surface">{displayValue}</span>
        <span className="font-mono text-mono-sm text-dark-on-surface-variant">h</span>
      </div>
      <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-dark-surface-container-high" aria-hidden="true">
        {width > 0 && <div className="h-full rounded-full bg-accent" style={{ width: `${width}%` }} />}
      </div>
      <span className="mt-2 truncate font-mono text-[10px] text-dark-on-surface-variant" title={tag.tag_name}>{tag.tag_name}</span>
    </article>
  );
}

export default function RunHoursPage({ live }) {
  const [tags, setTags] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [valueSort, setValueSort] = useState('desc');
  const [selectedEquipment, setSelectedEquipment] = useState('all');

  useEffect(() => {
    let active = true;
    let first = true;
    const load = async () => {
      if (first) setLoading(true);
      try {
        const result = await api('/api/run-hours');
        if (!active) return;
        const list = responseData(result);
        setTags(Array.isArray(list) ? list : []);
        setError('');
      } catch (loadError) {
        if (active) setError(loadError.message);
      } finally {
        if (active) {
          setLoading(false);
          first = false;
        }
      }
    };
    load();
    const timer = window.setInterval(load, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [refreshKey]);

  const groups = useMemo(() => {
    const byEquipment = new Map();
    for (const tag of tags) {
      const equipment = (tag.equipment || 'Unassigned').trim() || 'Unassigned';
      if (!byEquipment.has(equipment)) byEquipment.set(equipment, []);
      byEquipment.get(equipment).push(tag);
    }
    return [...byEquipment.entries()]
      .map(([equipment, groupTags]) => {
        const activeCount = groupTags.filter((tag) => tag.is_active).length;
        const values = groupTags
          .filter((tag) => tag.is_active)
          .map((tag) => numericValue(sampleForTag(tag, live?.values)?.value))
          .filter((value) => value !== null);
        const maxHours = values.length ? Math.max(...values) : 0;
        const sortedTags = [...groupTags].sort((a, b) => {
          const activeOrder = Number(b.is_active) - Number(a.is_active);
          if (activeOrder) return activeOrder;
          const aValue = numericValue(sampleForTag(a, live?.values)?.value);
          const bValue = numericValue(sampleForTag(b, live?.values)?.value);
          if (aValue === null && bValue === null) return a.tag_name.localeCompare(b.tag_name);
          if (aValue === null) return 1;
          if (bValue === null) return -1;
          const valueOrder = valueSort === 'asc' ? aValue - bValue : bValue - aValue;
          return valueOrder || a.tag_name.localeCompare(b.tag_name);
        });
        return {
          equipment,
          tags: sortedTags,
          activeCount,
          maxHours,
        };
      })
      .sort((a, b) => {
        const aActive = a.activeCount > 0 ? 1 : 0;
        const bActive = b.activeCount > 0 ? 1 : 0;
        return bActive - aActive || b.tags.length - a.tags.length || a.equipment.localeCompare(b.equipment);
      });
  }, [tags, live?.values, valueSort]);

  const visibleGroup = selectedEquipment === 'all' ? null : (groups.find((group) => group.equipment === selectedEquipment) || groups[0] || null);
  const visibleGroups = selectedEquipment === 'all' ? groups : (visibleGroup ? [visibleGroup] : []);
  const effectiveSelection = selectedEquipment === 'all' ? 'all' : (visibleGroup?.equipment || 'all');
  const activeTags = tags.filter((tag) => tag.is_active);
  const inactiveTags = tags.filter((tag) => !tag.is_active);

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="runhours-header flex flex-wrap items-center justify-end gap-3">
        <div className="runhours-header-controls flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 font-mono text-mono-sm text-dark-on-surface-variant">
            <span>Sort values</span>
            <select
              aria-label="Sort run-hour tags by value"
              value={valueSort}
              onChange={(event) => setValueSort(event.target.value)}
              className="rounded border border-dark-outline-variant bg-dark-surface-container-lowest px-2 py-1 font-mono text-mono-sm text-dark-on-surface focus-visible:border-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary"
            >
              <option value="desc">High → Low</option>
              <option value="asc">Low → High</option>
            </select>
          </label>
          <StatusPill kind={live?.connected ? 'good' : 'unknown'}>{live?.connected ? 'LIVE' : 'SNAPSHOT'}</StatusPill>
          <button
            type="button"
            className={buttonSecondary}
            onClick={() => setRefreshKey((value) => value + 1)}
            disabled={loading}
          >
            <Icon name="refresh" />
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && <Alert kind="error">Could not load run hours: {error}</Alert>}

      {loading && !tags.length ? (
        <LoadingState label="Loading run-hour counters…" />
      ) : !tags.length ? (
        <EmptyState icon="timer" title="No hour tags found">
          No configured tag names contain “hour”.
        </EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SummaryTile label="Equipment groups" value={groups.length.toLocaleString()} detail="Grouped by equipment" icon="precision_manufacturing" />
            <SummaryTile label="Run-hour tags" value={tags.length.toLocaleString()} detail={`${activeTags.length} active · ${inactiveTags.length} inactive`} icon="timer" />
          </div>

          <div className="flex flex-col items-center gap-2">
            <span className="font-body text-label-sm font-semibold uppercase tracking-wider text-dark-on-surface-variant">Choose equipment</span>
            <div role="group" aria-label="Choose equipment" className="runhours-equipment-selector">
              <button
                type="button"
                aria-pressed={effectiveSelection === 'all'}
                onClick={() => setSelectedEquipment('all')}
                className={`runhours-equipment-choice ${effectiveSelection === 'all' ? 'is-selected' : ''}`}
                title="Show run-hour tags for all equipment"
              >
                <span className="runhours-equipment-code">ALL</span>
                <span className="runhours-equipment-name">All equipment</span>
              </button>
              {groups.map((group) => {
                const selected = effectiveSelection === group.equipment;
                return (
                  <button
                    key={group.equipment}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedEquipment(group.equipment)}
                    className={`runhours-equipment-choice ${selected ? 'is-selected' : ''}`}
                    title={`${equipmentName(group.equipment)} · ${group.tags.length} run-hour tag${group.tags.length === 1 ? '' : 's'}`}
                  >
                    <span className="runhours-equipment-code">{group.equipment}</span>
                    <span className="runhours-equipment-name">{equipmentName(group.equipment)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className={`runhours-groups ${selectedEquipment === 'all' ? '' : 'is-single'}`}>
            {visibleGroups.map((group) => (
              <Panel className="runhours-group flex min-w-0 flex-col gap-3 p-4" key={group.equipment}>
                <div className="flex min-w-0 flex-col items-center gap-1 text-center">
                  <h3 className="font-title text-title-lg text-dark-on-surface">{equipmentName(group.equipment)}</h3>
                  <p className="font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">
                    {equipmentName(group.equipment) !== group.equipment && (
                      <span className="mr-2">{group.equipment}</span>
                    )}
                    {group.tags.length} tag{group.tags.length === 1 ? '' : 's'} · {group.activeCount} active
                  </p>
                </div>
                <div className="runhours-tag-grid">
                  {group.tags.map((tag) => (
                    <RunHourTag key={tag.tag_name} tag={tag} liveValues={live?.values} maxHours={group.maxHours} />
                  ))}
                </div>
              </Panel>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
