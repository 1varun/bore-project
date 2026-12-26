import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { api, getAdaptiveTrends, responseData } from '../api';
import {
  Alert,
  Icon,
  LoadingState,
  StatusPill,
  buttonGhost,
  buttonSecondary,
  inputClasses,
} from './ui';
import VerticalTrendChart, { TrendTimeAxis } from './VerticalTrendChart';
import {
  TRACK_COLORS,
  TREND_DEFAULTS,
  TREND_STAT_KEYS,
  resolveRigTags,
  sampleForResolution,
} from '../lib/rigTags';
import {
  dateTimeLocal,
  displayValue,
  formatClock,
  formatDateTime,
  formatNumber,
  numericValue,
  sampleStatus,
} from '../lib/format';

const QUALITY_DOT_CLASS = {
  good: 'bg-success',
  warn: 'bg-warning',
  bad: 'bg-error',
  info: 'bg-info',
  unknown: 'bg-dark-outline',
};

const RANGE_OPTIONS = [
  ['15m', '15m'],
  ['30m', '30m'],
  ['1h', '1h'],
  ['6h', '6h'],
  ['24h', '24h'],
  ['custom', 'Custom'],
];

const STAT_HELPERS = {
  bitDepth: ['rop', (value, unit) => `ROP ${value} ${unit}`],
  spp: ['casingPressure', (value, unit) => `Casing ${value} ${unit}`],
  hookload: ['wob', (value, unit) => `WOB ${value} ${unit}`],
  torque: ['rpm', (value, unit) => `Speed ${value} ${unit}`],
  flowIn: ['flowReturn', (value, unit) => `Return ${value}${unit}`],
  rop: ['bitDepth', (value, unit) => `Depth ${value} ${unit}`],
  pitVolume: ['pitGainLoss', (value, unit) => `Gain / loss ${value} ${unit}`],
  pump1: ['pump2', (value, unit) => `Pump 2 ${value} ${unit}`],
  wob: ['hookload', (value, unit) => `Hookload ${value} ${unit}`],
  rpm: ['torque', (value, unit) => `Torque ${value} ${unit}`],
  blockPosition: ['blockSpeed', (value, unit) => `Velocity ${value} ${unit}`],
  casingPressure: ['spp', (value, unit) => `SPP ${value} ${unit}`],
};

function currentRange(range, appliedCustom) {
  if (range === 'custom') {
    const startMs = new Date(appliedCustom.from).getTime();
    const endMs = new Date(appliedCustom.to).getTime();
    return { startMs, endMs, valid: Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs };
  }
  const minutes = { '15m': 15, '30m': 30, '1h': 60, '6h': 360, '24h': 1440 }[range] || 30;
  const endMs = Date.now();
  return { startMs: endMs - minutes * 60000, endMs, valid: true };
}

function helperText(key, live, resolved) {
  const definition = STAT_HELPERS[key];
  if (!definition) return '';
  const [helperKey, formatter] = definition;
  const helper = resolved[helperKey];
  if (!helper) return '';
  const sample = live.values[helper.tagName];
  if (!sample) return '';
  const numeric = numericValue(sample.value);
  if (numeric === null) return '';
  return formatter(formatNumber(numeric, 1), helper.unit);
}

function StatBox({ resolution, live, resolved }) {
  const tag = resolution?.tag;
  const sample = sampleForResolution(resolution, live.values);
  const status = !resolution?.available
    ? { text: 'No tag', kind: 'unknown' }
    : sample
      ? sampleStatus(sample, tag)
      : { text: 'No data', kind: 'unknown' };
  const numeric = numericValue(sample?.value);
  const value = sample ? (numeric !== null ? formatNumber(numeric, 1) : displayValue(sample.value)) : '—';
  return (
    <article className="trend-stat-box flex min-w-0 flex-col justify-between gap-1.5 rounded-md border-2 border-dark-outline bg-dark-surface-container-low p-3.5">
      <header className="flex flex-wrap items-center justify-between gap-1">
        <h2 className="truncate font-body text-label-lg text-dark-on-surface-variant">{resolution?.def?.label || 'Parameter'}</h2>
        <StatusPill kind={status.kind}>{status.text.toUpperCase()}</StatusPill>
      </header>
      <div className="flex min-w-0 items-baseline gap-1.5">
        <span className="truncate font-headline text-headline-md tabular-nums text-dark-on-surface" title={value}>{value}</span>
        <span className="shrink-0 font-mono text-mono-sm text-dark-on-surface-variant">{resolution?.unit || ''}</span>
      </div>
      <div className="truncate font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">
        {helperText(resolution?.def?.key, live, resolved) || (sample?.observedAt ? `Observed ${formatClock(sample.observedAt)}` : 'Awaiting telemetry')}
      </div>
    </article>
  );
}

function trendKeyToken(key) {
  return `key:${key}`;
}

function trendTagToken(tagName) {
  return `tag:${tagName}`;
}

function catalogParameterToken(parameter) {
  if (!parameter) return '';
  return parameter.is_critical
    ? trendKeyToken(parameter.parameter_key)
    : trendTagToken(parameter.tag_name);
}

function tokenParameterKey(token, catalogByTag) {
  if (!token) return '';
  if (token.startsWith('key:')) return token.slice(4);
  if (token.startsWith('tag:')) return catalogByTag.get(token.slice(4))?.parameter_key || token.slice(4);
  return token;
}

function tokenTagName(token, keyIndex) {
  if (!token) return '';
  if (token.startsWith('key:')) return keyIndex.get(token.slice(4))?.tag_name || '';
  if (token.startsWith('tag:')) return token.slice(4);
  return token;
}

function tokenDisplay(token, keyIndex, tagsByTag) {
  if (token.startsWith('key:')) {
    const key = token.slice(4);
    const entry = keyIndex.get(key);
    return {
      label: entry?.display_name || key,
      unit: entry?.unit || '',
      tagName: entry?.tag_name || '',
      equipment: entry?.equipment || '',
    };
  }
  const tagName = token.startsWith('tag:') ? token.slice(4) : token;
  const tag = tagsByTag.get(tagName);
  return {
    label: tag?.description || tagName,
    unit: tag?.unit || '',
    tagName,
    equipment: tag?.equipment || '',
  };
}

function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function TrendParameterPicker({ slot, trackTokens, keyIndex, parameters, onSelect, onClose }) {
  const [search, setSearch] = useState('');
  const searchRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    searchRef.current?.focus();
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const groups = useMemo(() => {
    const byEquipment = new Map();
    for (const tag of parameters) {
      if (!tag?.tag_name) continue;
      const tier = Number(tag.tier);
      if (tier !== 1 && tier !== 2) continue;
      const equipment = String(tag.equipment || 'Unassigned').trim() || 'Unassigned';
      if (!byEquipment.has(equipment)) byEquipment.set(equipment, []);
      byEquipment.get(equipment).push(tag);
    }
    return [...byEquipment.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([equipment, tags]) => ({
        equipment,
        tags: [...tags].sort((a, b) => String(a.display_name || a.tag_name).localeCompare(String(b.display_name || b.tag_name))),
      }));
  }, [parameters]);

  const query = search.trim().toLowerCase();
  const filteredGroups = useMemo(() => groups.map((group) => ({
    ...group,
    tags: !query ? group.tags : group.tags.filter((tag) => [
      tag.tag_name,
      tag.display_name,
      tag.description,
      tag.parameter_key,
      tag.equipment,
      tag.unit,
    ].filter(Boolean).some((value) => String(value).toLowerCase().includes(query))),
  })).filter((group) => group.tags.length > 0), [groups, query]);

  const usedElsewhere = useMemo(() => new Set(
    trackTokens
      .map((token, index) => (index === slot.slotIndex ? '' : tokenTagName(token, keyIndex)))
      .filter(Boolean),
  ), [trackTokens, slot.slotIndex, keyIndex]);

  const currentName = tokenTagName(trackTokens[slot.slotIndex], keyIndex);
  const parameterCount = filteredGroups.reduce((total, group) => total + group.tags.length, 0);

  return (
    <div
      className="trend-picker-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="trend-picker-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="flex items-start justify-between gap-3 border-b border-dark-outline-variant p-4">
          <div>
            <p className="font-mono text-mono-sm text-dark-on-surface-variant">Tier 1 &amp; Tier 2 · equipment sorted</p>
            <h2 id={titleId} className="font-title text-title-lg text-dark-on-surface">Choose A Parameter</h2>
            <p className="mt-1 font-body text-label-sm text-dark-on-surface-variant">Adding to track {slot.trackIndex + 1}, parameter {slot.slotIndex + 1}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close parameter picker"
            title="Close"
            className="inline-flex shrink-0 items-center justify-center rounded border border-dark-outline bg-dark-surface-container-high p-1.5 text-dark-on-surface transition-colors duration-state-change hover:border-dark-primary hover:bg-dark-surface-container-highest"
          >
            <Icon name="close" />
          </button>
        </header>
        <div className="flex flex-wrap items-center gap-3 border-b border-dark-outline-variant p-3">
          <div className="relative min-w-[16rem] flex-1">
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-title-md text-dark-on-surface-variant" />
            <label htmlFor="trend-parameter-search" className="sr-only">Search all Tier 1 and Tier 2 parameters</label>
            <input
              ref={searchRef}
              id="trend-parameter-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search tag name, description, equipment or unit…"
              className={`${inputClasses} pl-9`}
            />
          </div>
          <span className="font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">
            {parameterCount.toLocaleString()} parameters · {filteredGroups.length} equipment
          </span>
        </div>
        <div className="trend-picker-scroll">
          {!filteredGroups.length ? (
            <p className="px-4 py-5 text-center font-body text-body-md text-dark-on-surface-variant">No Tier 1 or Tier 2 parameters match “{search}”.</p>
          ) : filteredGroups.map((group) => (
            <details className="trend-picker-group" key={group.equipment} open={query ? true : undefined}>
              <summary>
                <span className="font-headline text-title-md text-dark-on-surface">{group.equipment}</span>
                <span className="font-mono text-mono-sm text-dark-on-surface-variant">{group.tags.length} parameters</span>
                <Icon name="expand_more" className="ml-auto text-title-md text-dark-on-surface-variant" />
              </summary>
              <div className="trend-picker-choices">
                {group.tags.map((tag) => {
                  const selected = currentName === tag.tag_name;
                  const unavailable = usedElsewhere.has(tag.tag_name);
                  return (
                    <button
                      key={tag.tag_name}
                      type="button"
                      disabled={unavailable}
                      onClick={() => onSelect(trendTagToken(tag.tag_name))}
                      title={unavailable ? 'Already selected in this track' : tag.tag_name}
                      className={`flex min-w-0 items-start justify-between gap-3 rounded border px-3 py-2 text-left transition-colors duration-state-change ${selected ? 'border-dark-primary bg-dark-surface-container-high' : 'border-dark-outline-variant bg-dark-surface-container-lowest hover:border-dark-primary hover:bg-dark-surface-container'} disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-mono text-mono-md text-dark-on-surface">{tag.tag_name}</span>
                        <span className="block truncate font-body text-label-sm text-dark-on-surface-variant">{tag.display_name || 'No description'}{tag.unit ? ` · ${tag.unit}` : ''}</span>
                      </span>
                      <span className="shrink-0 font-mono text-mono-sm text-dark-on-surface-variant">T{tag.tier}</span>
                    </button>
                  );
                })}
              </div>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

export default function TrendsPage({ appState, live, user, onLogin }) {
  const resolved = useMemo(() => resolveRigTags(appState.tags), [appState.tags]);
  const tagsByTag = useMemo(() => new Map(appState.tags.map((tag) => [tag.tag_name, tag])), [appState.tags]);
  const [range, setRange] = useState('30m');
  const [customFrom, setCustomFrom] = useState(() => dateTimeLocal(new Date(Date.now() - 30 * 60 * 1000)));
  const [customTo, setCustomTo] = useState(() => dateTimeLocal(new Date()));
  const [appliedCustom, setAppliedCustom] = useState(() => ({
    from: dateTimeLocal(new Date(Date.now() - 30 * 60 * 1000)),
    to: dateTimeLocal(new Date()),
  }));
  const [tracks, setTracks] = useState(() => TREND_DEFAULTS.map((keys) => keys.map(trendKeyToken)));
  const [pickerSlot, setPickerSlot] = useState(null);
  const [rowsByTrack, setRowsByTrack] = useState(() => [[], [], []]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rangeInfo, setRangeInfo] = useState(() => {
    const endMs = Date.now();
    return { startMs: endMs - 30 * 60 * 1000, endMs, resolution: null };
  });
  const [refreshKey, setRefreshKey] = useState(0);
  const [statsOpen, setStatsOpen] = useState(true);
  const [statsLocked, setStatsLocked] = useState(false);
  const [trendCatalog, setTrendCatalog] = useState(null);
  const [activePreset, setActivePreset] = useState('');
  const [presetBusy, setPresetBusy] = useState(false);
  const [presetNotice, setPresetNotice] = useState('');

  useEffect(() => {
    if (!statsOpen || statsLocked) return undefined;
    const timer = window.setTimeout(() => setStatsOpen(false), 10000);
    return () => window.clearTimeout(timer);
  }, [statsOpen, statsLocked]);

  const toggleStats = () => {
    setStatsOpen((value) => {
      if (statsLocked && value) {
        setStatsLocked(false);
      }
      return !value;
    });
  };

  const toggleStatsLock = () => {
    if (statsLocked) {
      setStatsLocked(false);
      return;
    }
    setStatsLocked(true);
    setStatsOpen(true);
  };

  useEffect(() => {
    if (!user) {
      setTrendCatalog(null);
      setActivePreset('');
      return undefined;
    }
    let active = true;
    const controller = new AbortController();
    api('/api/trends/parameters', { signal: controller.signal })
      .then((result) => {
        if (active) setTrendCatalog(responseData(result));
      })
      .catch((loadError) => {
        if (!active || loadError.name === 'AbortError') return;
        setError(loadError.message);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [user]);

  const catalogParameters = useMemo(
    () => (Array.isArray(trendCatalog?.parameters) ? trendCatalog.parameters : []),
    [trendCatalog],
  );
  const criticalParameters = useMemo(
    () => catalogParameters
      .filter((parameter) => parameter.is_critical)
      .sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0) || String(a.display_name || '').localeCompare(String(b.display_name || ''))),
    [catalogParameters],
  );
  const trendPresets = useMemo(
    () => (Array.isArray(trendCatalog?.presets) ? trendCatalog.presets : []),
    [trendCatalog],
  );
  const keyIndex = useMemo(
    () => new Map(catalogParameters.map((parameter) => [parameter.parameter_key, parameter])),
    [catalogParameters],
  );
  const catalogByTag = useMemo(
    () => new Map(catalogParameters.map((parameter) => [parameter.tag_name, parameter])),
    [catalogParameters],
  );
  const catalogDefaults = useMemo(
    () => [1, 2, 3].map((trackNumber) => [1, 2, 3].map((slotNumber) => {
      const parameter = catalogParameters.find((item) => Number(item.default_track) === trackNumber && Number(item.default_slot) === slotNumber);
      return parameter ? catalogParameterToken(parameter) : '';
    })),
    [catalogParameters, keyIndex],
  );

  useEffect(() => {
    if (!catalogParameters.length) return;
    if (catalogDefaults.some((row) => row.some(Boolean))) {
      setTracks(catalogDefaults);
      setActivePreset('');
    }
  }, [catalogDefaults, catalogParameters.length]);

  const trackTagNames = useMemo(
    () => tracks.map((slots) => slots.map((token) => tokenTagName(token, keyIndex)).filter(Boolean)),
    [tracks, keyIndex],
  );
  const trackKey = trackTagNames.map((names) => names.join(',')).join('|');
  const hasAnyRows = rowsByTrack.some((rows) => rows.length > 0);
  const currentPresetTracks = useMemo(
    () => tracks.map((row) => row.map((token) => tokenParameterKey(token, catalogByTag))),
    [tracks, catalogByTag],
  );
  const activePresetData = trendPresets.find((preset) => preset.preset_key === activePreset) || null;
  const canEditPresets = user?.role === 'admin' || user?.role === 'operator';
  const presetChanged = Boolean(activePresetData && JSON.stringify(currentPresetTracks) !== JSON.stringify(activePresetData.tracks));

  useEffect(() => {
    if (!user) {
      setRowsByTrack([[], [], []]);
      setLoading(false);
      setError('');
      return undefined;
    }
    let active = true;
    let first = true;
    let retryTimer = null;
    const controller = new AbortController();
    const spec = currentRange(range, appliedCustom);
    if (!spec.valid) {
      setError('End time must be after start time.');
      setRowsByTrack([[], [], []]);
      setLoading(false);
      return undefined;
    }
    const fetchAll = async () => {
      const requestRange = currentRange(range, appliedCustom);
      if (first) setLoading(true);
      try {
        const baseFilters = {
          start_time: new Date(requestRange.startMs).toISOString(),
          end_time: new Date(requestRange.endMs).toISOString(),
        };
        const spanSeconds = (requestRange.endMs - requestRange.startMs) / 1000;
        const longRange = spanSeconds > 3600;
        const trendResults = await Promise.all(trackTagNames.map((names) => {
          if (!names.length) {
            return Promise.resolve({ rows: [], resolution: null, bucketSeconds: null, mode: null, offlineIntervals: [], fallback: null });
          }
          return getAdaptiveTrends({
            ...baseFilters,
            tags: names.join(','),
            // M4's four points per bucket are useful for short ranges, but on
            // 6h/24h views they turn hundreds of points into a thick zigzag band.
            // Use one averaged point per bucket and a lower point cap there.
            max_points: longRange ? 360 : 1200,
            mode: longRange ? 'avg' : 'auto',
            fill_gaps: true,
          }, controller.signal);
        }));
        if (!active) return;
        setRowsByTrack(trendResults.map((result) => result.rows));
        const firstResult = trendResults.find((result) => result.rows.length > 0) || trendResults[0];
        setRangeInfo({
          startMs: requestRange.startMs,
          endMs: requestRange.endMs,
          resolution: firstResult?.resolution || null,
          mode: firstResult?.mode || null,
        });
        setError('');
        if (retryTimer) {
          window.clearTimeout(retryTimer);
          retryTimer = null;
        }
      } catch (requestError) {
        if (!active || requestError.name === 'AbortError') return;
        setError(requestError.message);
        // Keep the last loaded charts while the backend restarts. Retry much
        // sooner than the normal 30-second refresh so a transient 502 heals.
        if (retryTimer) window.clearTimeout(retryTimer);
        retryTimer = window.setTimeout(() => {
          retryTimer = null;
          if (active) fetchAll();
        }, 5000);
      } finally {
        if (first) {
          first = false;
          if (active) setLoading(false);
        }
      }
    };
    fetchAll();
    const timer = window.setInterval(fetchAll, 30000);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
      if (retryTimer) window.clearTimeout(retryTimer);
    };
  }, [user, range, appliedCustom.from, appliedCustom.to, trackKey, refreshKey]);

  const updateTrack = (trackIndex, slotIndex, token) => {
    const chosenName = tokenTagName(token, keyIndex);
    setPresetNotice('');
    setActivePreset((current) => current || (trendPresets.some((preset) => preset.preset_key === 'custom') ? 'custom' : ''));
    setTracks((current) => current.map((track, currentTrackIndex) => {
      if (currentTrackIndex !== trackIndex) return track;
      return track.map((existing, currentSlotIndex) => {
        if (currentSlotIndex === slotIndex) return token;
        return chosenName && tokenTagName(existing, keyIndex) === chosenName ? '' : existing;
      });
    }));
  };

  const chooseTrackParameter = (trackIndex, slotIndex, value) => {
    if (value === '__more__') {
      setPickerSlot({ trackIndex, slotIndex });
      return;
    }
    updateTrack(trackIndex, slotIndex, value);
  };

  const applyCustom = () => {
    const spec = currentRange('custom', { from: customFrom, to: customTo });
    if (!spec.valid) {
      setError('End time must be after start time.');
      return;
    }
    setAppliedCustom({ from: customFrom, to: customTo });
    setRange('custom');
    setRefreshKey((value) => value + 1);
  };

  const applyPreset = (presetKey) => {
    setActivePreset(presetKey);
    setPresetNotice('');
    if (!presetKey) return;
    const preset = trendPresets.find((item) => item.preset_key === presetKey);
    if (!preset) return;
    const nextTracks = [0, 1, 2].map((trackIndex) => [0, 1, 2].map((slotIndex) => {
      const parameterKey = preset.tracks?.[trackIndex]?.[slotIndex];
      const parameter = parameterKey ? keyIndex.get(parameterKey) : null;
      return parameter ? catalogParameterToken(parameter) : '';
    }));
    setTracks(nextTracks);
    setPickerSlot(null);
  };

  const exportCsv = () => {
    const lines = [[
      'track', 'slot', 'parameter_key', 'tag_name', 'display_name', 'description', 'equipment',
      'unit', 'timestamp', 'value', 'status', 'quality_code',
    ]];
    rowsByTrack.forEach((rows, trackIndex) => {
      const slotByTag = new Map();
      (tracks[trackIndex] || []).forEach((token, slotIndex) => {
        const tagName = tokenTagName(token, keyIndex);
        if (tagName && !slotByTag.has(tagName)) slotByTag.set(tagName, slotIndex + 1);
      });
      rows.forEach((row) => {
        const slot = slotByTag.get(row.tag_name);
        if (!slot) return;
        const mapping = catalogByTag.get(row.tag_name) || {};
        const metadata = tagsByTag.get(row.tag_name) || {};
        lines.push([
          trackIndex + 1, slot, mapping.parameter_key || '', row.tag_name || '',
          mapping.display_name || '', mapping.description || metadata.description || '',
          mapping.equipment || metadata.equipment || '', mapping.unit || metadata.unit || '',
          row.time || '', row.value ?? '', row.status || '', row.quality_code ?? '',
        ].map(csvCell).join(','));
      });
    });
    if (lines.length === 1) return;
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `parameter-trends-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const savePreset = async () => {
    if (!activePreset || !presetChanged) return;
    setPresetBusy(true);
    setPresetNotice('');
    setError('');
    try {
      const result = await api(`/api/trends/presets/${encodeURIComponent(activePreset)}`, {
        method: 'PUT',
        body: JSON.stringify({ tracks: currentPresetTracks }),
      });
      const saved = responseData(result);
      setTrendCatalog((current) => {
        if (!current) return current;
        return {
          ...current,
          presets: (current.presets || []).map((preset) => (
            preset.preset_key === activePreset
              ? { ...preset, ...saved, tracks: saved?.tracks || currentPresetTracks }
              : preset
          )),
        };
      });
      setPresetNotice('Saved');
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setPresetBusy(false);
    }
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-4">
      <div className={`dashboard-right-layout flex-1 min-h-0 ${statsOpen ? '' : 'is-sidebar-collapsed'}`}>
        <section className="flex min-h-0 min-w-0 flex-col gap-2.5 rounded-md border-2 border-dark-outline bg-dark-surface-container-low p-3">
          <div className="flex flex-wrap items-center justify-center gap-3 lg:grid lg:grid-cols-[1fr_auto_1fr]">
            <div className="flex flex-wrap items-center justify-center gap-2 lg:flex-nowrap lg:justify-start">
              <span className="shrink-0 font-body text-label-sm font-semibold uppercase tracking-wider text-dark-on-surface-variant">Preset</span>
              <div className="trend-preset-select">
                <Icon name="bookmarks" className="trend-preset-icon text-title-md text-dark-on-surface-variant" />
                <select
                  aria-label="Trend preset"
                  value={activePreset}
                  onChange={(event) => applyPreset(event.target.value)}
                  title="Apply a saved parameter layout"
                >
                  <option value="">Choose…</option>
                  {trendPresets.map((preset) => (
                    <option key={preset.preset_key} value={preset.preset_key}>{preset.label}</option>
                  ))}
                </select>
                <Icon name="expand_more" className="trend-preset-chevron text-title-md text-dark-on-surface-variant" />
              </div>
              {activePreset && (
                <button
                  type="button"
                  onClick={savePreset}
                  disabled={presetBusy || !presetChanged || !canEditPresets}
                  title={!canEditPresets ? 'Changing saved presets requires an admin or operator account.' : presetChanged ? 'Save the current track layout to this preset' : 'This preset already matches the current layout'}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-dark-outline bg-dark-surface-container px-2.5 py-1 font-body text-label-sm font-semibold text-dark-on-surface transition-colors duration-state-change hover:border-dark-primary hover:bg-dark-surface-container-high disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Icon name="save" />
                  {presetBusy ? 'Saving…' : 'Save preset'}
                </button>
              )}
              {presetNotice && <span role="status" className="whitespace-nowrap font-mono text-mono-sm text-success">{presetNotice}</span>}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="font-body text-label-sm font-semibold uppercase tracking-wider text-dark-on-surface-variant">Time Range</span>
              <div role="group" aria-label="Time range" className="flex items-center gap-1 rounded border border-dark-outline-variant bg-dark-surface-container-lowest p-1">
                {RANGE_OPTIONS.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={range === value}
                    onClick={() => setRange(value)}
                    className={`rounded-sm px-2.5 py-1 font-mono text-mono-sm font-semibold transition-colors duration-state-change ${range === value ? 'trend-range-active' : 'text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {range === 'custom' && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 font-mono text-mono-sm text-dark-on-surface-variant">
                    From
                    <input type="datetime-local" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} className={`${inputClasses} w-auto px-2 py-1 font-mono text-mono-sm`} />
                  </label>
                  <label className="flex items-center gap-1.5 font-mono text-mono-sm text-dark-on-surface-variant">
                    To
                    <input type="datetime-local" value={customTo} onChange={(event) => setCustomTo(event.target.value)} className={`${inputClasses} w-auto px-2 py-1 font-mono text-mono-sm`} />
                  </label>
                  <button type="button" className={buttonSecondary} onClick={applyCustom}>Apply</button>
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 lg:justify-self-end">
              <button
                type="button"
                onClick={exportCsv}
                disabled={!user || !hasAnyRows}
                className="trend-action-highlight inline-flex shrink-0 items-center gap-1.5 rounded border border-dark-outline bg-dark-surface-container px-3 py-1.5 font-body text-label-sm text-dark-on-surface transition-colors duration-state-change hover:border-dark-primary hover:bg-dark-surface-container-high disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Icon name="download" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="trend-action-highlight inline-flex shrink-0 items-center gap-1.5 rounded border border-dark-outline bg-dark-surface-container px-3 py-1.5 font-body text-label-sm text-dark-on-surface transition-colors duration-state-change hover:border-dark-primary hover:bg-dark-surface-container-high"
              >
                <Icon name="print" />
                Print
              </button>
            </div>
          </div>

          {!user && (
            <Alert kind="info">
              Telemetry history requires sign-in.{' '}
              <button type="button" className={buttonGhost} onClick={onLogin}>Sign in</button>
            </Alert>
          )}
          {error && (
            <Alert kind="error">
              {error}{' '}
              <button type="button" className={buttonGhost} onClick={() => setRefreshKey((value) => value + 1)}>Retry</button>
            </Alert>
          )}
          {user && (
            <p className="text-center font-mono text-mono-sm font-semibold text-dark-on-surface">
              {range === 'custom' ? 'Custom range' : `Last ${range}`} · {formatDateTime(rangeInfo.startMs)} → {formatClock(rangeInfo.endMs)}
            </p>
          )}

          {user && loading && !hasAnyRows ? (
            <LoadingState label="Loading telemetry history…" />
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-x-auto rounded border-2 border-dark-outline bg-dark-surface-container-lowest">
              <div
                className="grid shrink-0 divide-x-2 divide-dark-outline"
                style={{ gridTemplateColumns: '86px repeat(3, minmax(0, 1fr))', minWidth: 786 }}
              >
                <div className="flex items-center justify-center border-b-2 border-dark-outline bg-dark-surface-container p-2 font-body text-label-sm font-semibold uppercase tracking-wider text-dark-on-surface-variant">
                  Time
                </div>
                {tracks.map((keys, trackIndex) => (
                  <div className="flex min-w-0 flex-col gap-1 border-b-2 border-dark-outline bg-dark-surface-container p-2" key={`track-selectors-${trackIndex}`}>
                    {keys.map((key, slotIndex) => {
                      const parameterTagName = tokenTagName(key, keyIndex);
                      const parameterTag = parameterTagName ? tagsByTag.get(parameterTagName) : null;
                      const parameterSample = parameterTagName ? live.values[parameterTagName] : null;
                      const quality = !parameterTagName
                        ? null
                        : !parameterTag
                          ? { kind: 'bad', text: 'Tag not configured' }
                          : parameterSample
                            ? sampleStatus(parameterSample, parameterTag)
                            : { kind: 'unknown', text: 'No data' };
                      return (
                        <div className="flex items-center gap-1.5" key={`track-${trackIndex}-slot-${slotIndex}`}>
                          <span
                            className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: TRACK_COLORS[trackIndex][slotIndex] }}
                            aria-hidden="true"
                          />
                          <select
                            aria-label={`Track ${trackIndex + 1} parameter ${slotIndex + 1}`}
                            value={key}
                            onChange={(event) => chooseTrackParameter(trackIndex, slotIndex, event.target.value)}
                            className="w-full min-w-0 rounded-sm border border-dark-outline-variant bg-dark-surface-container-lowest px-2 py-1 font-mono text-mono-sm font-semibold text-dark-on-surface focus-visible:border-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary"
                          >
                            <option value="" className="trend-parameter-option" style={{ color: '#D4DAE3', fontSize: '0.926em', fontWeight: 600, paddingLeft: '0.65rem' }}>No parameters</option>
                            <option value="__critical_heading__" disabled className="trend-drilling-group trend-menu-highlight" style={{ color: '#F2C45B', fontSize: '0.98em', fontWeight: 700, paddingLeft: '0', backgroundColor: '#3A2B18' }}>Drilling & Engine Parameters</option>
                            {criticalParameters.map((criticalOption) => {
                              const optionName = criticalOption.tag_name;
                              const usedElsewhere = keys.some((existing, index) => index !== slotIndex && tokenTagName(existing, keyIndex) === optionName);
                              const optionUnit = criticalOption.unit;
                              return (
                                <option key={criticalOption.parameter_key} value={trendKeyToken(criticalOption.parameter_key)} disabled={usedElsewhere} className="trend-drilling-option trend-parameter-option" style={{ color: '#D4DAE3', fontSize: '0.926em', fontWeight: 600, paddingLeft: '0.65rem' }}>
                                  {criticalOption.display_name}{optionUnit ? ` (${optionUnit})` : ''}
                                </option>
                              );
                            })}
                            {key.startsWith('tag:') && (() => {
                              const current = tokenDisplay(key, keyIndex, tagsByTag);
                              return <option value={key} className="trend-parameter-option" style={{ color: '#D4DAE3', fontSize: '0.926em', fontWeight: 600, paddingLeft: '0.65rem' }}>{current.tagName}</option>;
                            })()}
                            <option value="__more__" className="trend-menu-highlight" style={{ color: '#F2C45B', backgroundColor: '#3A2B18', fontWeight: 700, paddingLeft: '0' }}>Choose any parameter</option>
                          </select>
                          {quality && (
                            <span
                              className={`inline-block h-2 w-2 shrink-0 rounded-full ${QUALITY_DOT_CLASS[quality.kind] || QUALITY_DOT_CLASS.unknown}`}
                              role="img"
                              aria-label={`Data quality: ${quality.text}`}
                              title={`Data quality: ${quality.text}`}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              <div
                className="grid min-h-0 flex-1 divide-x-2 divide-dark-outline"
                style={{ gridTemplateColumns: '86px repeat(3, minmax(0, 1fr))', gridTemplateRows: 'minmax(0, 1fr)', minWidth: 786 }}
              >
                <div className="flex min-h-0 flex-col bg-dark-surface-container-lowest p-2">
                  <TrendTimeAxis rangeStart={rangeInfo.startMs} rangeEnd={rangeInfo.endMs} height="100%" />
                </div>
                {tracks.map((keys, trackIndex) => (
                  <div className="flex min-h-0 min-w-0 flex-col bg-dark-surface-container-lowest p-2" key={`track-chart-${trackIndex}`}>
                    {user ? (
                      <VerticalTrendChart
                        rows={rowsByTrack[trackIndex] || []}
                        tags={trackTagNames[trackIndex]}
                        tagMetadata={appState.tags}
                        colors={TRACK_COLORS[trackIndex]}
                        height="100%"
                        showTimeAxis={false}
                        rangeStart={rangeInfo.startMs}
                        rangeEnd={rangeInfo.endMs}
                      />
                    ) : (
                      <div className="flex h-full min-h-0 flex-col items-center justify-center gap-2 rounded border border-dashed border-dark-outline-variant text-center">
                        <Icon name="lock" className="text-[28px] text-dark-outline" />
                        <span className="font-body text-body-md text-dark-on-surface-variant">Sign in to load this track</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <aside
          aria-label="Live Parameter Stats"
          className={statsOpen
            ? 'flex min-w-0 flex-col gap-3'
            : 'flex min-w-0 self-start flex-col items-center gap-2 rounded-md border-2 border-dark-outline bg-dark-surface-container-low p-3'}
        >
          <div className={`flex w-full items-center gap-2 ${statsOpen ? 'justify-between' : 'justify-center'}`}>
            {statsOpen && (
              <h2 className="font-body text-label-sm font-semibold uppercase tracking-wider text-dark-on-surface-variant">Live Parameter Stats</h2>
            )}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleStats}
                aria-expanded={statsOpen}
                aria-label={statsOpen ? 'Collapse live parameter stats' : 'Expand live parameter stats'}
                title={statsOpen ? 'Collapse live stats' : 'Expand live stats'}
                className="inline-flex items-center justify-center rounded border border-dark-outline bg-dark-surface-container-high p-1 text-dark-on-surface transition-colors duration-state-change hover:border-dark-primary hover:bg-dark-surface-container-highest"
              >
                <Icon name={statsOpen ? 'chevron_right' : 'chevron_left'} />
              </button>
              <button
                type="button"
                onClick={toggleStatsLock}
                aria-pressed={statsLocked}
                aria-label={statsLocked ? 'Unlock live parameter stats auto-collapse' : 'Lock live parameter stats open'}
                title={statsLocked ? 'Unlock stats auto-collapse' : 'Keep stats open'}
                className={`inline-flex items-center justify-center rounded border border-dark-outline bg-dark-surface-container-high p-1 text-dark-on-surface transition-colors duration-state-change hover:border-dark-primary hover:bg-dark-surface-container-highest ${statsLocked ? 'trend-stats-lock-active' : ''}`}
              >
                <Icon name={statsLocked ? 'lock' : 'lock_open'} />
              </button>
            </div>
          </div>
          {statsOpen ? (
            <div className="grid grid-cols-2 gap-3">
              {TREND_STAT_KEYS.map((key) => (
                <StatBox key={key} resolution={resolved[key]} live={live} resolved={resolved} />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1 py-1">
              <Icon name="monitor_heart" className="text-title-md text-dark-on-surface-variant" />
              <span className="font-mono text-mono-sm text-dark-on-surface-variant">Stats</span>
            </div>
          )}
        </aside>
      </div>

      {pickerSlot && (
        <TrendParameterPicker
          slot={pickerSlot}
          trackTokens={tracks[pickerSlot.trackIndex] || []}
          keyIndex={keyIndex}
          parameters={catalogParameters}
          onSelect={(token) => {
            updateTrack(pickerSlot.trackIndex, pickerSlot.slotIndex, token);
            setPickerSlot(null);
          }}
          onClose={() => setPickerSlot(null)}
        />
      )}
    </section>
  );
}
