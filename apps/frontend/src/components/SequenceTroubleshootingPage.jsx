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
import SequencePhotoModal from './SequencePhotoViewer';
import {
  formatDateTime,
  formatNumber,
  formatRelativeTime,
  numericValue,
  sampleStatus,
} from '../lib/format';

const EQUIPMENT_NAMES = {
  DWW: 'Drawworks',
  ETD: 'Top Drive',
  MP1: 'Mud Pump 1',
  MP2: 'Mud Pump 2',
  MP3: 'Mud Pump 3',
  VPH: 'Vertical Pipe Handler',
};

const EMPTY_PHOTO_ENTRY = { details: [], steps: [], interlocks: [] };

function equipmentName(equipment) {
  return EQUIPMENT_NAMES[equipment] || equipment || 'Unassigned';
}

function photoKey(equipment, sequenceKey) {
  return `${equipment}::${sequenceKey}`;
}

function sampleForTag(tag, liveValues) {
  if (!tag || !tag.is_active) return null;
  const live = liveValues?.[tag.tag_name];
  if (live) return live;
  if (tag.value === null || tag.value === undefined) return null;
  return {
    value: tag.value,
    quality: tag.quality_code,
    observedAt: tag.observed_at,
    tier: tag.logging_tier,
  };
}

function stepValue(tag, liveValues) {
  return numericValue(sampleForTag(tag, liveValues)?.value);
}

function hasErrorRecord(sequence, liveValues) {
  if (!sequence?.is_active) return false;
  const value = stepValue(sequence.error, liveValues);
  return value !== null && value !== 0;
}

function SummaryTile({ label, value, detail, icon }) {
  return (
    <Panel className="sequence-summary-tile flex min-w-0 items-start justify-between gap-3 p-3.5">
      <div className="min-w-0">
        <span className="font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant">{label}</span>
        <div className="mt-1 truncate font-headline text-headline-md tabular-nums text-dark-on-surface">{value}</div>
        <div className="mt-0.5 truncate font-mono text-mono-sm text-dark-on-surface-variant" title={detail}>{detail}</div>
      </div>
      <Icon name={icon} className="mt-0.5 text-title-md text-dark-on-surface-variant" />
    </Panel>
  );
}

function StepPanel({ label, role, tag, liveValues, photoEntry, onViewInterlock }) {
  const sample = sampleForTag(tag, liveValues);
  const value = numericValue(sample?.value);
  const isInactive = !tag?.is_active;
  const status = isInactive
    ? { kind: 'unknown', text: 'Inactive' }
    : sample ? sampleStatus(sample, tag) : { kind: 'unknown', text: 'No data' };
  const isFailure = role === 'error' && value !== null && value !== 0;
  const hasPhoto = value !== null && (photoEntry?.interlocks || []).some((photo) => photo.step === value);
  const valueTone = isFailure ? 'text-error' : role === 'actual' && value !== null && value !== 0 ? 'text-accent' : 'text-dark-on-surface';

  return (
    <div className={`sequence-step-panel ${role === 'error' ? 'is-error' : 'is-actual'} ${isFailure ? 'has-failure' : ''}`}>
      <div className="sequence-step-head">
        <span className="sequence-step-label">{label}</span>
        <StatusPill kind={status.kind} dot={Boolean(sample)}>{status.text.toUpperCase()}</StatusPill>
      </div>
      <div className="sequence-step-value-row">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className={`sequence-step-value font-headline tabular-nums ${valueTone}`}>
            {value === null ? '—' : formatNumber(value, 0)}
          </span>
          {value !== null && <span className="font-mono text-mono-sm text-dark-on-surface-variant">step</span>}
        </div>
        <button
          type="button"
          className={`sequence-photo-button ${hasPhoto ? 'has-photo' : ''}`}
          disabled={value === null}
          onClick={() => onViewInterlock(role, value)}
          title={value === null ? 'No step value available' : `View interlock photo for step ${value}`}
        >
          <Icon name="photo_camera" />
          <span>Interlock</span>
        </button>
      </div>
      <div className="sequence-step-time">
        <span>{sample?.observedAt ? `Updated ${formatDateTime(sample.observedAt)}` : 'No timestamp'}</span>
        {sample?.observedAt && <span>· {formatRelativeTime(sample.observedAt)}</span>}
      </div>
      <span className="sequence-step-tag" title={tag?.tag_name || 'Missing step tag'}>{tag?.tag_name || 'Tag not configured'}</span>
    </div>
  );
}

function SequenceCard({ sequence, liveValues, photoEntry, onViewGallery, onViewInterlock }) {
  const errorValue = stepValue(sequence.error, liveValues);
  const actualValue = stepValue(sequence.actual, liveValues);
  const isInactive = !sequence.is_active;
  const hasFailure = errorValue !== null && errorValue !== 0;
  const status = isInactive
    ? { kind: 'unknown', text: 'INACTIVE' }
    : hasFailure ? { kind: 'warn', text: 'FAILURE RECORDED' } : { kind: 'good', text: 'ACTIVE' };
  const galleryCount = (photoEntry?.details?.length || 0) + (photoEntry?.steps?.length || 0);

  let summary;
  if (isInactive) {
    summary = 'Sequence tags are inactive in the tag catalogue.';
  } else {
    const current = actualValue === null
      ? 'Actual step unavailable'
      : actualValue === 0 ? 'No active step reported' : `Currently at step ${formatNumber(actualValue, 0)}`;
    const failure = errorValue === null
      ? 'Error step unavailable'
      : errorValue === 0 ? 'No failure recorded' : `Last failed at step ${formatNumber(errorValue, 0)}`;
    summary = `${current} · ${failure}`;
  }

  return (
    <Panel as="article" className="sequence-card flex min-w-0 flex-col gap-3 p-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="break-words font-title text-title-md text-dark-on-surface">{sequence.sequence_name}</h4>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-mono-sm text-dark-on-surface-variant">
            <span>{sequence.sequence_key}</span>
            <span className="text-dark-outline">·</span>
            <span className="sequence-card-equipment">{equipmentName(sequence.equipment)}</span>
          </div>
        </div>
        <StatusPill kind={status.kind}>{status.text}</StatusPill>
      </header>
      <div className="sequence-step-grid">
        <StepPanel
          label="Actual step"
          role="actual"
          tag={sequence.actual}
          liveValues={liveValues}
          photoEntry={photoEntry}
          onViewInterlock={onViewInterlock}
        />
        <StepPanel
          label="Err step"
          role="error"
          tag={sequence.error}
          liveValues={liveValues}
          photoEntry={photoEntry}
          onViewInterlock={onViewInterlock}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dark-outline-variant pt-3">
        <p className="min-w-0 flex-1 font-body text-body-md text-dark-on-surface-variant">{summary}</p>
        <button
          type="button"
          className="sequence-gallery-button"
          onClick={() => onViewGallery(sequence)}
          title={`View all step photos for ${sequence.sequence_name}`}
        >
          <Icon name="photo_library" />
          <span>All step photos</span>
          {galleryCount > 0 && <span className="sequence-photo-count">{galleryCount}</span>}
        </button>
      </div>
    </Panel>
  );
}

export default function SequenceTroubleshootingPage({ live }) {
  const [sequences, setSequences] = useState([]);
  const [photoItems, setPhotoItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [photoWarning, setPhotoWarning] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [lastLoaded, setLastLoaded] = useState(null);
  const [selectedEquipment, setSelectedEquipment] = useState('all');
  const [photoModal, setPhotoModal] = useState(null);

  useEffect(() => {
    let active = true;
    let first = true;
    const load = async () => {
      if (first) setLoading(true);
      try {
        const [statusResult, photosResult] = await Promise.all([
          api('/api/sequence-status'),
          api('/api/sequence-photos').catch(() => null),
        ]);
        if (!active) return;
        const statusData = responseData(statusResult);
        setSequences(Array.isArray(statusData?.sequences) ? statusData.sequences : []);
        if (photosResult) {
          const photoData = responseData(photosResult);
          setPhotoItems(Array.isArray(photoData?.items) ? photoData.items : []);
          setPhotoWarning('');
        } else {
          setPhotoWarning('Sequence photos could not be loaded. Step status is still current.');
        }
        setLastLoaded(new Date());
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

  const photoMap = useMemo(
    () => new Map(photoItems.map((item) => [photoKey(item.equipment, item.sequence_key), item])),
    [photoItems],
  );

  const groups = useMemo(() => {
    const map = new Map();
    for (const sequence of sequences) {
      const equipment = sequence.equipment || 'Unassigned';
      if (!map.has(equipment)) map.set(equipment, []);
      map.get(equipment).push(sequence);
    }
    return [...map.entries()]
      .map(([equipment, groupSequences]) => ({ equipment, sequences: groupSequences }))
      .sort((a, b) => a.equipment.localeCompare(b.equipment));
  }, [sequences]);

  const visibleGroups = selectedEquipment === 'all'
    ? groups
    : groups.filter((group) => group.equipment === selectedEquipment);

  const activeSequences = sequences.filter((sequence) => sequence.is_active);
  const failingSequences = sequences.filter((sequence) => hasErrorRecord(sequence, live?.values));
  const currentEntry = photoModal
    ? photoMap.get(photoKey(photoModal.sequence.equipment, photoModal.sequence.sequence_key)) || EMPTY_PHOTO_ENTRY
    : EMPTY_PHOTO_ENTRY;

  let modalContent = null;
  if (photoModal?.type === 'gallery') {
    const sequence = photoModal.sequence;
    const photoCount = currentEntry.details.length + currentEntry.steps.length;
    modalContent = (
      <SequencePhotoModal
        title={`${sequence.sequence_name} · All step photos`}
        subtitle={`${equipmentName(sequence.equipment)} · ${sequence.sequence_key} · ${photoCount} photo${photoCount === 1 ? '' : 's'}`}
        sections={[
          { label: 'Sequence details', items: currentEntry.details },
          { label: 'Step detail photos', items: currentEntry.steps },
        ]}
        emptyMessage={`No detail photos have been added for this sequence yet.`}
        pathHint={`data/sequence_photos/${sequence.equipment}/${sequence.sequence_key}/steps/`}
        onClose={() => setPhotoModal(null)}
      />
    );
  } else if (photoModal?.type === 'interlock') {
    const sequence = photoModal.sequence;
    const roleLabel = photoModal.role === 'actual' ? 'Actual step' : 'Err step';
    const matches = currentEntry.interlocks.filter((photo) => photo.step === photoModal.step);
    modalContent = (
      <SequencePhotoModal
        title={`${sequence.sequence_name} · Interlock photo`}
        subtitle={`${equipmentName(sequence.equipment)} · ${roleLabel} · step ${formatNumber(photoModal.step, 0)}`}
        sections={[{ label: `Step ${formatNumber(photoModal.step, 0)} interlock`, items: matches }]}
        emptyMessage={`No interlock photo has been added for step ${formatNumber(photoModal.step, 0)} in this sequence yet.`}
        pathHint={`data/sequence_photos/${sequence.equipment}/${sequence.sequence_key}/interlocks/${photoModal.step}.jpg`}
        onClose={() => setPhotoModal(null)}
      />
    );
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="sequence-status-title font-title text-title-lg text-dark-on-surface">Equipment Sequence Status</h2>
          <p className="font-mono text-mono-sm text-dark-on-surface-variant">
            Equipment-wise actual step and last error step · choose an equipment to focus
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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

      {error && <Alert kind="error">Could not load sequence status: {error}</Alert>}
      {photoWarning && <Alert kind="warning">{photoWarning}</Alert>}

      {loading && !sequences.length ? (
        <LoadingState label="Loading equipment sequences…" />
      ) : !sequences.length ? (
        <EmptyState icon="account_tree" title="No sequence step tags found">
          No configured sequence actual/error step tags were found.
        </EmptyState>
      ) : (
        <>
          <div className="sequence-stats-grid">
            <SummaryTile label="Equipment groups" value={groups.length.toLocaleString()} detail="Sorted by equipment code" icon="precision_manufacturing" />
            <SummaryTile label="Sequences" value={sequences.length.toLocaleString()} detail={`${activeSequences.length} active · ${sequences.length - activeSequences.length} inactive`} icon="account_tree" />
            <SummaryTile label="Error records" value={failingSequences.length.toLocaleString()} detail="Last failed step recorded" icon="rule" />
            <SummaryTile
              label="Last refreshed"
              value={lastLoaded ? formatDateTime(lastLoaded).split(' ')[1] : '—'}
              detail={lastLoaded ? `${formatRelativeTime(lastLoaded)} · auto refresh 30s` : 'Loading…'}
              icon="schedule"
            />
          </div>

          <div className="flex flex-col items-center gap-2">
            <span className="font-body text-label-sm font-semibold uppercase tracking-wider text-dark-on-surface-variant">Choose equipment</span>
            <div role="group" aria-label="Choose equipment" className="runhours-equipment-selector">
              <button
                type="button"
                aria-pressed={selectedEquipment === 'all'}
                onClick={() => setSelectedEquipment('all')}
                className={`runhours-equipment-choice ${selectedEquipment === 'all' ? 'is-selected' : ''}`}
              >
                <span className="runhours-equipment-code">ALL</span>
                <span className="runhours-equipment-name">All equipment</span>
              </button>
              {groups.map((group) => {
                const selected = selectedEquipment === group.equipment;
                return (
                  <button
                    key={group.equipment}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedEquipment(group.equipment)}
                    className={`runhours-equipment-choice ${selected ? 'is-selected' : ''}`}
                    title={`${equipmentName(group.equipment)} · ${group.sequences.length} sequence${group.sequences.length === 1 ? '' : 's'}`}
                  >
                    <span className="runhours-equipment-code">{group.equipment}</span>
                    <span className="runhours-equipment-name sequence-equipment-choice-name">{equipmentName(group.equipment)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="sequence-groups">
            {visibleGroups.map((group) => {
              const groupErrorCount = group.sequences.filter((sequence) => hasErrorRecord(sequence, live?.values)).length;
              return (
                <section className="sequence-equipment-group" key={group.equipment}>
                  <header className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex min-w-0 items-baseline gap-2">
                      <h3 className="sequence-equipment-title font-title text-title-lg text-dark-on-surface">{equipmentName(group.equipment)}</h3>
                      {equipmentName(group.equipment) !== group.equipment && (
                        <span className="sequence-equipment-code font-mono text-mono-sm text-dark-on-surface-variant">{group.equipment}</span>
                      )}
                    </div>
                    <span className="font-mono text-mono-sm tabular-nums text-dark-on-surface-variant">
                      {group.sequences.length} sequence{group.sequences.length === 1 ? '' : 's'}
                      {groupErrorCount > 0 ? ` · ${groupErrorCount} with error record` : ''}
                    </span>
                  </header>
                  <div className="sequence-grid">
                    {group.sequences.map((sequence) => (
                      <SequenceCard
                        key={`${sequence.equipment}:${sequence.sequence_key}`}
                        sequence={sequence}
                        liveValues={live?.values}
                        photoEntry={photoMap.get(photoKey(sequence.equipment, sequence.sequence_key)) || EMPTY_PHOTO_ENTRY}
                        onViewGallery={(target) => setPhotoModal({ type: 'gallery', sequence: target })}
                        onViewInterlock={(role, step) => setPhotoModal({ type: 'interlock', sequence, role, step })}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}
      {modalContent}
    </section>
  );
}
