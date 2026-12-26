import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { api, queryString, responseData } from '../api';
import {
  Alert,
  EmptyState,
  Icon,
  LoadingState,
  Panel,
  buttonGhost,
  buttonPrimary,
  buttonSecondary,
  inputClasses,
} from './ui';
import {
  asArray,
  formatDateTime,
  formatRelativeTime,
  formatValue,
  numericValue,
} from '../lib/format';

const HISTORY_LIMIT = 5000;

function valueText(value, unit) {
  const text = formatValue(value, 2);
  return unit && numericValue(value) !== null ? `${text} ${unit}` : text;
}

function directionStyle(oldValue, newValue) {
  const before = numericValue(oldValue);
  const after = numericValue(newValue);
  if (before !== null && after !== null && after !== before) {
    return after > before
      ? { icon: 'arrow_upward', className: 'text-warning' }
      : { icon: 'arrow_downward', className: 'text-success' };
  }
  if (String(oldValue) !== String(newValue)) {
    return { icon: 'arrow_forward', className: 'text-info' };
  }
  return { icon: 'remove', className: 'text-dark-on-surface-variant' };
}

function eventLabel(eventType) {
  if (eventType === 'baseline') return 'Baseline';
  if (eventType === 'change') return 'Changed';
  if (eventType === 'current') return 'Current';
  return eventType ? String(eventType).replace(/_/g, ' ') : 'Record';
}

function TagHistoryDialog({ tag, onClose }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const closeRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setRows([]);
    setError('');
    setLoading(true);
    setHasMore(false);
    setNextOffset(0);
    const query = queryString({
      tag_name: tag.tag_name,
      exclude_unreachable: true,
      limit: HISTORY_LIMIT,
      offset: 0,
    });
    api(`/api/setup-history?${query}`, { signal: controller.signal })
      .then((result) => {
        if (!active) return;
        const pageRows = asArray(responseData(result));
        setRows(pageRows);
        setHasMore(Boolean(result.has_more));
        setNextOffset(Number(result.next_offset ?? pageRows.length));
      })
      .catch((loadError) => {
        if (!active || loadError.name === 'AbortError') return;
        setError(loadError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [tag.tag_name]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const loadMore = async () => {
    setLoadingMore(true);
    setError('');
    try {
      const query = queryString({
        tag_name: tag.tag_name,
        exclude_unreachable: true,
        limit: HISTORY_LIMIT,
        offset: nextOffset,
      });
      const result = await api(`/api/setup-history?${query}`);
      const pageRows = asArray(responseData(result));
      setRows((current) => [...current, ...pageRows]);
      setHasMore(Boolean(result.has_more));
      setNextOffset(Number(result.next_offset ?? nextOffset + pageRows.length));
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div
      className="setup-dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="setup-dialog-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="flex items-start justify-between gap-3 border-b border-dark-outline-variant p-4">
          <div className="min-w-0">
            <p className="font-mono text-mono-sm text-dark-on-surface-variant">{tag.equipment} · full change log</p>
            <h2 id={titleId} className="break-words font-title text-title-lg text-dark-on-surface">{tag.tag_name}</h2>
            <p className="mt-1 font-body text-label-sm text-dark-on-surface-variant">
              {tag.description || 'No description'}{tag.unit ? ` · ${tag.unit}` : ''}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close full history"
            title="Close"
            className="inline-flex shrink-0 items-center justify-center rounded border border-dark-outline bg-dark-surface-container-high p-1.5 text-dark-on-surface transition-colors duration-state-change hover:border-dark-primary hover:bg-dark-surface-container-highest"
          >
            <Icon name="close" />
          </button>
        </header>

        <div className="setup-history-scroll">
          {loading && !rows.length ? (
            <LoadingState label="Loading full change log…" />
          ) : error && !rows.length ? (
            <div className="p-4">
              <Alert kind="error">{error}</Alert>
            </div>
          ) : !rows.length ? (
            <EmptyState icon="history" title="No setup history">No change-log entries are recorded for this tag.</EmptyState>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-dark-outline-variant bg-dark-surface-container">
                  {['Changed at', 'Event', 'Previous value', 'Value'].map((heading) => (
                    <th key={heading} scope="col" className="px-4 py-2 font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-outline-variant">
                {rows.map((row) => (
                  <tr key={row.id ?? `${row.tag_name}-${row.observed_at}`} className="hover:bg-dark-surface-container">
                    <td className="whitespace-nowrap px-4 py-2 font-mono text-mono-sm tabular-nums text-dark-on-surface">
                      {formatDateTime(row.observed_at)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2">
                      <span className={`font-mono text-mono-sm ${row.event_type === 'change' ? 'text-info' : 'text-dark-on-surface-variant'}`}>
                        {eventLabel(row.event_type)}
                      </span>
                    </td>
                    <td className="px-4 py-2 font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">{valueText(row.old_value, tag.unit)}</td>
                    <td className="px-4 py-2 font-mono text-mono-sm font-semibold tabular-nums text-dark-on-surface">{valueText(row.new_value, tag.unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-dark-outline-variant p-3">
          <span className="font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">
            {rows.length.toLocaleString()} {rows.length === 1 ? 'entry' : 'entries'} loaded{hasMore ? '' : ' · complete'}
          </span>
          {hasMore && (
            <button type="button" className={buttonSecondary} onClick={loadMore} disabled={loadingMore || loading}>
              {loadingMore ? 'Loading…' : 'Load older entries'}
            </button>
          )}
          {error && rows.length > 0 && <span className="font-body text-label-sm text-error">{error}</span>}
        </footer>
      </section>
    </div>
  );
}

export default function SetupChangeLogPage({ user, onLogin }) {
  const [latestChanges, setLatestChanges] = useState([]);
  const [equipment, setEquipment] = useState([]);
  const [selectedEquipment, setSelectedEquipment] = useState('');
  const [tags, setTags] = useState([]);
  const [tagSearch, setTagSearch] = useState('');
  const [tagSort, setTagSort] = useState('latest');
  const [historyTag, setHistoryTag] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [tagsLoading, setTagsLoading] = useState(false);
  const [error, setError] = useState('');
  const [tagsError, setTagsError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!user) {
      setLatestChanges([]);
      setEquipment([]);
      setSelectedEquipment('');
      setLoaded(false);
      setLoading(false);
      setError('');
      return undefined;
    }
    let active = true;
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      try {
        const [latestResult, equipmentResult] = await Promise.all([
          api('/api/setup/latest-changes?limit=10', { signal: controller.signal }),
          api('/api/setup/equipment', { signal: controller.signal }),
        ]);
        if (!active) return;
        setLatestChanges(asArray(responseData(latestResult)));
        setEquipment(asArray(responseData(equipmentResult)));
        setError('');
        setLoaded(true);
      } catch (loadError) {
        if (!active || loadError.name === 'AbortError') return;
        setError(loadError.message);
        setLoaded(true);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    const timer = window.setInterval(load, 60000);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [user, refreshKey]);

  useEffect(() => {
    if (!equipment.length) {
      setSelectedEquipment('');
      return;
    }
    setSelectedEquipment((current) => {
      if (current && equipment.some((item) => item.equipment === current)) return current;
      return (equipment.find((item) => item.setup_tag_count > 0) || equipment[0]).equipment;
    });
  }, [equipment]);

  useEffect(() => {
    setTagSearch('');
  }, [selectedEquipment]);

  useEffect(() => {
    if (!user || !selectedEquipment) {
      setTags([]);
      setTagsLoading(false);
      setTagsError('');
      return undefined;
    }
    let active = true;
    const controller = new AbortController();
    setTags([]);
    setTagsLoading(true);
    setTagsError('');
    api(`/api/setup/equipment/${encodeURIComponent(selectedEquipment)}/tags`, { signal: controller.signal })
      .then((result) => {
        if (!active) return;
        setTags(asArray(responseData(result)));
      })
      .catch((loadError) => {
        if (!active || loadError.name === 'AbortError') return;
        setTagsError(loadError.message);
      })
      .finally(() => {
        if (active) setTagsLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [user, selectedEquipment, refreshKey]);

  const selectedMeta = useMemo(
    () => equipment.find((item) => item.equipment === selectedEquipment) || null,
    [equipment, selectedEquipment],
  );

  const orderedTags = useMemo(() => {
    const next = [...tags];
    if (tagSort === 'default') {
      return next.sort((a, b) => a.tag_name.localeCompare(b.tag_name));
    }
    const latestTime = (tag) => Date.parse(tag.recent_values?.[0]?.observed_at || '') || 0;
    return next.sort((a, b) => latestTime(b) - latestTime(a) || a.tag_name.localeCompare(b.tag_name));
  }, [tags, tagSort]);

  const visibleTags = useMemo(() => {
    const query = tagSearch.trim().toLowerCase();
    if (!query) return orderedTags;
    return orderedTags.filter((tag) => [
      tag.tag_name,
      tag.description,
      tag.tag_type,
    ].filter(Boolean).some((value) => String(value).toLowerCase().includes(query)));
  }, [orderedTags, tagSearch]);

  if (!user) {
    return (
      <Panel className="p-5">
        <EmptyState icon="lock" title="Sign in to view setup history">
          The setup-change log is available to signed-in users.
          <button type="button" className={`${buttonPrimary} mt-3`} onClick={onLogin}>Sign in</button>
        </EmptyState>
      </Panel>
    );
  }

  return (
    <section className="setup-page">
      {error && (
        <Alert kind="error">
          {error}{' '}
          <button type="button" className={buttonGhost} onClick={() => setRefreshKey((value) => value + 1)}>Retry</button>
        </Alert>
      )}

      {loading && !loaded ? (
        <LoadingState label="Loading setup history…" />
      ) : (
        <>
          <div className="setup-top-grid">
          <Panel className="overflow-hidden">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-dark-outline-variant px-4 py-3">
              <div>
                <h2 className="font-title text-title-lg text-dark-on-surface">Latest Setup Value Changes</h2>
                <p className="font-mono text-mono-sm text-dark-on-surface-variant">The 10 most recently changed Tier 3 setup values</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">{latestChanges.length} changes</span>
                <button type="button" className={buttonSecondary} onClick={() => setRefreshKey((value) => value + 1)} disabled={loading}>
                  <Icon name="refresh" />
                  {loading ? 'Refreshing…' : 'Refresh'}
                </button>
              </div>
            </header>
            <div className="setup-latest-table-scroll overflow-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-dark-outline-variant bg-dark-surface-container">
                    {['Tag', 'Latest value', 'Previous value', 'Changed'].map((heading) => (
                      <th key={heading} scope="col" className={`px-4 py-2 font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant ${heading !== 'Tag' ? 'text-right' : ''}`}>
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-dark-outline-variant">
                  {latestChanges.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-5 text-center font-body text-body-md text-dark-on-surface-variant">
                        No setup value changes have been recorded yet.
                      </td>
                    </tr>
                  ) : latestChanges.map((row) => {
                    const direction = directionStyle(row.old_value, row.new_value);
                    return (
                      <tr key={row.id} className="hover:bg-dark-surface-container">
                        <td className="px-4 py-2">
                          <div className="font-mono text-mono-sm text-dark-on-surface" title={row.tag_name}>{row.tag_name}</div>
                          <div className="truncate font-body text-label-sm text-dark-on-surface-variant" title={row.description || ''}>
                            {row.equipment ? `${row.equipment} · ` : ''}{row.description || 'No description'}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-right">
                          <span className="inline-flex items-center gap-1.5 font-mono text-mono-md tabular-nums text-dark-on-surface">
                            <Icon name={direction.icon} className={`text-title-md ${direction.className}`} />
                            {valueText(row.new_value, row.unit)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-right font-mono text-mono-md tabular-nums text-dark-on-surface-variant">{valueText(row.old_value, row.unit)}</td>
                        <td className="whitespace-nowrap px-4 py-2 text-right">
                          <div className="font-mono text-mono-sm tabular-nums text-dark-on-surface">{formatDateTime(row.observed_at)}</div>
                          <div className="font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">{formatRelativeTime(row.observed_at)}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel className="overflow-hidden">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-dark-outline-variant px-4 py-3">
              <div>
                <h2 className="font-title text-title-lg text-dark-on-surface">Equipment</h2>
                <p className="font-mono text-mono-sm text-dark-on-surface-variant">All equipment names from opc_tags</p>
              </div>
              <span className="font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">{equipment.length} equipment</span>
            </header>
            <div className="setup-equipment-list flex flex-wrap gap-2 p-3">
              {equipment.map((item) => {
                const selected = item.equipment === selectedEquipment;
                return (
                  <button
                    key={item.equipment}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedEquipment(item.equipment)}
                    className={`inline-flex items-center gap-2 rounded border px-2.5 py-1.5 font-body text-label-lg transition-colors duration-state-change ${selected ? 'border-dark-primary bg-dark-surface-container-high text-dark-on-surface' : 'border-dark-outline-variant bg-dark-surface-container-lowest text-dark-on-surface-variant hover:border-dark-primary hover:text-dark-on-surface'}`}
                  >
                    <span>{item.equipment}</span>
                    <span className="font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">{item.setup_tag_count}</span>
                  </button>
                );
              })}
            </div>
          </Panel>

          </div>

          <Panel className="setup-tags-panel flex min-h-0 flex-1 flex-col overflow-hidden">
            <header className="setup-tags-header border-b border-dark-outline-variant px-4 py-3">
              <div className="min-w-0">
                <h2 className="font-title text-title-lg text-dark-on-surface">
                  {selectedEquipment ? `${selectedEquipment} setup tags` : 'Setup tags'}
                </h2>
                <p className="font-mono text-mono-sm text-dark-on-surface-variant">
                  Last three recorded values with their changed time{selectedMeta?.setup_tag_count ? ` · ${selectedMeta.setup_tag_count} setup tags` : ''}
                </p>
              </div>
              <div className="relative setup-tag-search">
                <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-title-md text-dark-on-surface-variant" />
                <label htmlFor="setup-tag-filter" className="sr-only">Filter setup tags</label>
                <input
                  id="setup-tag-filter"
                  type="search"
                  value={tagSearch}
                  onChange={(event) => setTagSearch(event.target.value)}
                  placeholder="Filter setup tags by name or description…"
                  className={`${inputClasses} pl-9`}
                />
              </div>
              <label className="setup-tag-sort flex items-center gap-1.5 font-mono text-mono-sm text-dark-on-surface-variant">
                <span>Sort</span>
                <select
                  aria-label="Sort setup tags"
                  value={tagSort}
                  onChange={(event) => setTagSort(event.target.value)}
                  className="rounded border border-dark-outline-variant bg-dark-surface-container-lowest px-2 py-1 font-mono text-mono-sm text-dark-on-surface focus-visible:border-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary"
                >
                  <option value="default">Default</option>
                  <option value="latest">Latest changed</option>
                </select>
              </label>
            </header>

            {tagsError && (
              <div className="p-4">
                <Alert kind="error">{tagsError}</Alert>
              </div>
            )}

            {tagsLoading && !tags.length ? (
              <LoadingState label="Loading setup tags…" />
            ) : !tags.length ? (
              <div className="p-5">
                <EmptyState icon="tune" title="No setup tags">
                  {selectedEquipment ? `${selectedEquipment} has no active Tier 3 setup tags.` : 'Choose an equipment to view its setup tags.'}
                </EmptyState>
              </div>
            ) : visibleTags.length === 0 ? (
              <div className="p-5">
                <EmptyState icon="search" title="No matching setup tags">
                  No tags for {selectedEquipment} match “{tagSearch}”.
                </EmptyState>
              </div>
            ) : (
              <div className="setup-tag-list">
                {visibleTags.map((tag) => (
                  <div className="flex flex-col gap-2 px-4 py-3" key={tag.tag_name}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="break-words font-mono text-mono-md text-dark-on-surface" title={tag.tag_name}>{tag.tag_name}</h3>
                        <p className="mt-0.5 break-words font-body text-label-sm text-dark-on-surface-variant">{tag.description || 'No description'}</p>
                      </div>
                      <button
                        type="button"
                        className="inline-flex shrink-0 items-center gap-1.5 rounded border border-dark-outline bg-dark-surface-container px-2.5 py-1.5 font-body text-label-sm text-dark-on-surface transition-colors duration-state-change hover:border-dark-primary hover:bg-dark-surface-container-high"
                        onClick={() => setHistoryTag(tag)}
                        title={`View full change log for ${tag.tag_name}`}
                      >
                        <Icon name="history" />
                        Full log{tag.history_count > 0 ? ` (${tag.history_count})` : ''}
                      </button>
                    </div>
                    {tag.recent_values?.length ? (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {tag.recent_values.slice(0, 3).map((entry, index) => {
                          const label = entry.event_type === 'current'
                            ? 'Current observation'
                            : index === 0 ? 'Latest value' : index === 1 ? 'Previous value' : 'Earlier value';
                          return (
                            <div
                              key={`${tag.tag_name}-${entry.id ?? entry.observed_at}`}
                              className={`flex min-w-0 flex-col gap-1 rounded border px-3 py-2 ${index === 0 ? 'border-dark-primary bg-dark-surface-container-high' : 'border-dark-outline-variant bg-dark-surface-container-lowest'}`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant">{label}</span>
                                <span className="font-mono text-mono-sm text-dark-on-surface-variant">{eventLabel(entry.event_type)}</span>
                              </div>
                              <div className="truncate font-headline text-title-md tabular-nums text-dark-on-surface" title={valueText(entry.new_value, tag.unit)}>
                                {valueText(entry.new_value, tag.unit)}
                              </div>
                              <div className="font-mono text-mono-sm tabular-nums text-dark-on-surface-variant" title={formatDateTime(entry.observed_at)}>
                                {formatDateTime(entry.observed_at)}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="font-mono text-mono-sm text-dark-on-surface-variant">No setup values recorded yet.</p>
                    )}
                  </div>
                ))}
              </div>
            )}
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-dark-outline-variant px-4 py-2.5 font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">
              <span>{visibleTags.length.toLocaleString()} of {tags.length.toLocaleString()} setup tags shown</span>
              {tagSearch && <button type="button" className={buttonGhost} onClick={() => setTagSearch('')}>Clear filter</button>}
            </footer>
          </Panel>
        </>
      )}

      {historyTag && <TagHistoryDialog tag={historyTag} onClose={() => setHistoryTag(null)} />}
    </section>
  );
}
