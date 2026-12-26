import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, responseData } from '../api';
import {
  Alert,
  EmptyState,
  Field,
  Icon,
  LoadingState,
  Panel,
  StatusPill,
  buttonPrimary,
  buttonSecondary,
  inputClasses,
} from './ui';
import {
  formatDateTime,
  formatNumber,
  formatRelativeTime,
} from '../lib/format';

const MAX_PARAMETERS = 100;

const PROTOCOLS = {
  modbus: {
    label: 'Modbus TCP',
    icon: 'lan',
    description: 'Publish selected live values through a Modbus TCP server using a float32 register map.',
    details: 'Holding or input registers · 2 registers per parameter · external clients read the live map.',
  },
  witsml: {
    label: 'WITSML 1.4.1.1',
    icon: 'description',
    description: 'Push selected live values as WITSML log XML to an HTTP endpoint at a fixed interval.',
    details: 'HTTP POST · one WITSML log document per send · optional basic authentication.',
  },
};

function defaultModbusConfig() {
  return {
    register_type: 'holding',
    unit_id: '1',
    start_address: '0',
    word_order: 'ABCD',
    update_interval_seconds: '1',
  };
}

function defaultWitsmlConfig() {
  return {
    endpoint_url: '',
    well_name: '',
    wellbore_name: '',
    log_name: 'Boreline Live Log',
    send_interval_seconds: '5',
    timeout_seconds: '10',
    username: '',
    password: '',
  };
}

function groupCatalog(catalog) {
  const map = new Map();
  for (const tag of catalog) {
    const equipment = (tag.equipment || 'Unassigned').trim() || 'Unassigned';
    if (!map.has(equipment)) map.set(equipment, []);
    map.get(equipment).push(tag);
  }
  return [...map.entries()]
    .map(([equipment, tags]) => ({
      equipment,
      tags: [...tags].sort((a, b) => a.tag_name.localeCompare(b.tag_name)),
    }))
    .sort((a, b) => {
      if (a.equipment === 'Unassigned') return 1;
      if (b.equipment === 'Unassigned') return -1;
      return a.equipment.localeCompare(b.equipment);
    });
}

function validateModbusConfig(form, count) {
  const start = Number(form.start_address);
  if (String(form.start_address).trim() === '' || !Number.isInteger(start) || start < 0 || start > 65535) {
    return 'Start address must be a whole number between 0 and 65535.';
  }
  if (start + count * 2 - 1 > 65535) {
    return 'This register map does not fit below address 65535. Lower the start address or select fewer parameters.';
  }
  const unit = Number(form.unit_id);
  if (String(form.unit_id).trim() === '' || !Number.isInteger(unit) || unit < 0 || unit > 255) {
    return 'Unit ID must be a whole number between 0 and 255.';
  }
  const interval = Number(form.update_interval_seconds);
  if (!Number.isFinite(interval) || interval < 0.5 || interval > 3600) {
    return 'Update interval must be between 0.5 and 3600 seconds.';
  }
  if (!['holding', 'input'].includes(form.register_type)) return 'Choose a register type.';
  if (!['ABCD', 'CDAB'].includes(form.word_order)) return 'Choose a word order.';
  return '';
}

function validateWitsmlConfig(form) {
  let url;
  try {
    url = new URL(form.endpoint_url.trim());
  } catch {
    return 'Enter a valid HTTP or HTTPS WITSML endpoint URL.';
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) {
    return 'Enter a valid HTTP or HTTPS WITSML endpoint URL.';
  }
  for (const [key, label] of [['well_name', 'Well name'], ['wellbore_name', 'Wellbore name'], ['log_name', 'Log name']]) {
    if (!form[key].trim()) return `${label} is required.`;
  }
  const interval = Number(form.send_interval_seconds);
  if (!Number.isFinite(interval) || interval < 1 || interval > 3600) {
    return 'Send interval must be between 1 and 3600 seconds.';
  }
  const timeout = Number(form.timeout_seconds);
  if (!Number.isFinite(timeout) || timeout < 1 || timeout > 120) {
    return 'Request timeout must be between 1 and 120 seconds.';
  }
  if (form.username.trim() && !form.password) {
    return 'Enter a password for the WITSML username, or leave both blank.';
  }
  return '';
}

function ProtocolCard({ value, active, onClick }) {
  const meta = PROTOCOLS[value];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`egress-protocol-card ${active ? 'is-selected' : ''}`}
    >
      <span className="egress-protocol-icon"><Icon name={meta.icon} className="text-headline-md" /></span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block font-title text-title-lg text-dark-on-surface">{meta.label}</span>
        <span className="mt-1 block font-body text-body-md text-dark-on-surface-variant">{meta.description}</span>
        <span className="mt-2 block font-mono text-[10px] leading-4 text-dark-on-surface-variant">{meta.details}</span>
      </span>
      <span className={`egress-protocol-radio ${active ? 'is-selected' : ''}`} aria-hidden="true">
        {active && <Icon name="check" />}
      </span>
    </button>
  );
}

function ParameterRow({ tag, checked, disabled, onToggle, unsupported }) {
  return (
    <label className={`egress-parameter-row ${checked ? 'is-selected' : ''} ${disabled && !checked ? 'is-disabled' : ''}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={() => onToggle(tag.tag_name)}
        aria-label={`Select ${tag.tag_name}`}
      />
      <span className="egress-parameter-copy">
        <span className="egress-parameter-name">{tag.tag_name}</span>
        {tag.description && tag.description !== tag.tag_name && (
          <span className="egress-parameter-description">{tag.description}</span>
        )}
      </span>
      <span className="egress-parameter-meta">
        {tag.unit && <span>{tag.unit}</span>}
        <span className="egress-kind-badge">{tag.value_kind || 'numeric'}</span>
        {unsupported && <span className="egress-unsupported">Not supported by Modbus</span>}
      </span>
    </label>
  );
}

function registerRange(status) {
  if (!status?.config) return '';
  const start = Number(status.config.start_address || 0);
  return `${start}–${start + status.parameters.length * 2 - 1}`;
}

function RegisterMapTable({ status }) {
  if (status.protocol !== 'modbus') return null;
  const start = Number(status.config.start_address || 0);
  return (
    <details className="egress-map-details">
      <summary>
        <span>Register Map</span>
        <span>{status.parameters.length} parameter{status.parameters.length === 1 ? '' : 's'} · addresses {registerRange(status)}</span>
        <Icon name="expand_more" />
      </summary>
      <div className="overflow-x-auto">
        <table className="egress-map-table">
          <thead>
            <tr>
              <th>Register addresses</th>
              <th>Parameter</th>
              <th>Equipment</th>
              <th>Unit</th>
              <th>Encoding</th>
            </tr>
          </thead>
          <tbody>
            {status.parameters.map((parameter, index) => {
              const address = start + index * 2;
              return (
                <tr key={parameter.tag_name}>
                  <td className="font-mono">{address}–{address + 1}</td>
                  <td>{parameter.name || parameter.tag_name}</td>
                  <td>{parameter.equipment || '—'}</td>
                  <td>{parameter.unit || '—'}</td>
                  <td className="font-mono text-mono-sm text-dark-on-surface-variant">Float32 · {status.config.word_order}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Meta({ label, children, detail }) {
  return (
    <div className="egress-meta-item">
      <span>{label}</span>
      <strong>{children}</strong>
      {detail && <small title={detail}>{detail}</small>}
    </div>
  );
}

function EgressSummary({ status, onStop, onResume, onChangeSetup, busy, notice }) {
  const protocol = status.protocol;
  const meta = PROTOCOLS[protocol];
  const config = status.config || {};
  const running = status.running;
  const host = typeof window !== 'undefined' && window.location.hostname ? window.location.hostname : 'this server';
  const modbusPort = status.modbus_port || 5020;
  const lastError = status.last_error;
  return (
    <div className="flex flex-col gap-4">
      {notice && <Alert kind={notice.kind}>{notice.text}</Alert>}
      <Panel className="flex flex-col gap-4 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="inline-flex shrink-0 items-center justify-center rounded border border-dark-outline bg-dark-surface-container-high p-2 text-dark-primary">
              <Icon name={meta.icon} className="text-headline-md" />
            </span>
            <div className="min-w-0">
              <span className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">Telemetry egress</span>
              <h3 className="mt-0.5 font-title text-title-lg text-dark-on-surface">{meta.label}</h3>
              <p className="mt-1 break-words font-mono text-mono-sm text-dark-on-surface-variant">
                {status.parameters.length} parameter{status.parameters.length === 1 ? '' : 's'} · {running ? 'sending data' : 'stopped'}
              </p>
            </div>
          </div>
          <StatusPill kind={running ? 'good' : 'unknown'}>{running ? 'SENDING DATA' : 'STOPPED'}</StatusPill>
        </div>

        <div className="egress-meta-grid">
          {protocol === 'modbus' ? (
            <>
              <Meta label="Modbus endpoint" detail="Modbus TCP clients connect to this endpoint on the backend host.">{host}:{modbusPort}</Meta>
              <Meta label="Register type" detail={`Function code ${config.register_type === 'input' ? 4 : 3}`}>{config.register_type === 'input' ? 'Input' : 'Holding'} · FC{config.register_type === 'input' ? 4 : 3}</Meta>
              <Meta label="Unit ID · Word order" detail="Each parameter uses two 32-bit float registers.">{config.unit_id} · {config.word_order}</Meta>
              <Meta label="Address range · Refresh" detail="The server refreshes its register values from live tag data.">{registerRange(status)} · {formatNumber(config.update_interval_seconds, 1)}s</Meta>
            </>
          ) : (
            <>
              <Meta label="WITSML endpoint" detail={config.endpoint_url}>{config.endpoint_url}</Meta>
              <Meta label="Well · Wellbore">{config.well_name} · {config.wellbore_name}</Meta>
              <Meta label="Log name · Interval">{config.log_name} · {formatNumber(config.send_interval_seconds, 1)}s</Meta>
              <Meta label="Request timeout · Auth">{formatNumber(config.timeout_seconds, 1)}s · {config.username ? `Basic (${config.username})` : 'None'}</Meta>
            </>
          )}
        </div>

        <div className="egress-meta-grid">
          <Meta label="Last attempt" detail={status.last_attempt_at ? formatDateTime(status.last_attempt_at) : 'No attempt recorded yet.'}>{status.last_attempt_at ? formatRelativeTime(status.last_attempt_at) : 'Never'}</Meta>
          <Meta label={protocol === 'modbus' ? 'Last register refresh' : 'Last successful send'} detail={status.last_sent_at ? formatDateTime(status.last_sent_at) : 'No successful send yet.'}>{status.last_sent_at ? formatRelativeTime(status.last_sent_at) : 'Never'}</Meta>
          <Meta label={protocol === 'modbus' ? 'Refresh cycles' : 'Payloads sent'}>{formatNumber(status.sent_count, 0)}</Meta>
          <Meta label="Last HTTP status" detail={protocol === 'modbus' ? 'Not applicable for the Modbus TCP server.' : 'HTTP response from the WITSML target.'}>{protocol === 'witsml' ? (status.last_status_code ?? '—') : '—'}</Meta>
        </div>

        {lastError && <Alert kind="error">Last error: {lastError}</Alert>}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-dark-outline-variant pt-4">
          <button type="button" className={buttonSecondary} onClick={onChangeSetup} disabled={busy || running}
            title={running ? 'Stop sending data before changing setup.' : 'Clear this setup and choose a format again.'}>
            <Icon name="tune" />
            Change setup
          </button>
          {running ? (
            <button type="button" className={buttonSecondary} onClick={onStop} disabled={busy}>
              <Icon name="stop_circle" />
              {busy === 'stop' ? 'Stopping…' : 'Stop sending data'}
            </button>
          ) : (
            <button type="button" className={buttonPrimary} onClick={onResume} disabled={busy}>
              <Icon name="play_arrow" fill />
              {busy === 'resume' ? 'Starting…' : 'Start sending data'}
            </button>
          )}
        </div>
      </Panel>

      <RegisterMapTable status={status} />
      <Panel className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="font-title text-title-lg text-dark-on-surface">Selected Parameters</h3>
            <p className="mt-1 font-mono text-mono-sm text-dark-on-surface-variant">Sorted equipment-wise · {status.parameters.length} of {MAX_PARAMETERS} maximum</p>
          </div>
          <StatusPill kind="info">{protocol === 'modbus' ? 'FLOAT32 REGISTER MAP' : 'WITSML LOG CURVES'}</StatusPill>
        </div>
        {status.parameters.length ? (
          <div className="egress-selected-list">
            {status.parameters.map((parameter, index) => (
              <div className="egress-selected-row" key={parameter.tag_name}>
                <span className="egress-selected-index">{String(index + 1).padStart(2, '0')}</span>
                <span className="min-w-0 flex-1">
                  <strong>{parameter.tag_name}</strong>
                  <small>{parameter.description && parameter.description !== parameter.tag_name ? parameter.description : 'No description'}</small>
                </span>
                <span className="shrink-0 font-mono text-mono-sm text-dark-on-surface-variant">{parameter.equipment || '—'}{parameter.unit ? ` · ${parameter.unit}` : ''}</span>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon="list" title="No saved parameters">This setup has no selected parameters.</EmptyState>
        )}
      </Panel>
    </div>
  );
}

export default function ModbusWitsmlEgressPage() {
  const [status, setStatus] = useState(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState('');
  const [catalog, setCatalog] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const [protocol, setProtocol] = useState(null);
  const [step, setStep] = useState('choose');
  const [selected, setSelected] = useState(new Set());
  const [search, setSearch] = useState('');
  const [equipmentFilter, setEquipmentFilter] = useState('all');
  const [expanded, setExpanded] = useState(new Set());
  const [modbusForm, setModbusForm] = useState(defaultModbusConfig);
  const [witsmlForm, setWitsmlForm] = useState(defaultWitsmlConfig);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);
  const initializedExpanded = useRef(false);

  const applyStatus = useCallback((data) => setStatus(data), []);

  const loadStatus = useCallback(async () => {
    try {
      const result = await api('/api/egress/status');
      applyStatus(responseData(result));
      setStatusError('');
    } catch (loadError) {
      setStatusError(loadError.message);
      setStatusLoading(false);
    } finally {
      setStatusLoading(false);
    }
  }, [applyStatus]);

  useEffect(() => {
    loadStatus();
    const timer = window.setInterval(loadStatus, 2000);
    return () => window.clearInterval(timer);
  }, [loadStatus]);

  useEffect(() => {
    let active = true;
    api('/api/tags/configured')
      .then((result) => {
        if (!active) return;
        const list = responseData(result);
        setCatalog(Array.isArray(list) ? list : []);
        setCatalogError('');
      })
      .catch((loadError) => {
        if (active) setCatalogError(loadError.message);
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });
    return () => { active = false; };
  }, []);

  const groupedCatalog = useMemo(() => groupCatalog(catalog), [catalog]);
  const tagMap = useMemo(() => new Map(catalog.map((tag) => [tag.tag_name, tag])), [catalog]);
  const selectedParameters = useMemo(() => groupedCatalog.flatMap((group) => group.tags).filter((tag) => selected.has(tag.tag_name)), [groupedCatalog, selected]);

  useEffect(() => {
    if (!initializedExpanded.current && groupedCatalog.length) {
      initializedExpanded.current = true;
      setExpanded(new Set([groupedCatalog[0].equipment]));
    }
  }, [groupedCatalog]);

  const visibleGroups = useMemo(() => {
    const query = search.trim().toLowerCase();
    return groupedCatalog
      .filter((group) => equipmentFilter === 'all' || group.equipment === equipmentFilter)
      .map((group) => {
        const equipmentMatches = query && group.equipment.toLowerCase().includes(query);
        const tags = query && !equipmentMatches
          ? group.tags.filter((tag) => tag.tag_name.toLowerCase().includes(query) || (tag.description || '').toLowerCase().includes(query))
          : group.tags;
        return { ...group, tags };
      })
      .filter((group) => group.tags.length > 0);
  }, [groupedCatalog, search, equipmentFilter]);

  const selectionCount = selected.size;
  const limitReached = selectionCount >= MAX_PARAMETERS;
  const queryActive = Boolean(search.trim()) || equipmentFilter !== 'all';
  const isExpanded = (equipment) => queryActive || expanded.has(equipment);

  const toggleExpanded = (equipment) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(equipment)) next.delete(equipment);
      else next.add(equipment);
      return next;
    });
  };

  const expandAll = () => setExpanded(new Set(groupedCatalog.map((group) => group.equipment)));
  const collapseAll = () => setExpanded(new Set());

  const chooseProtocol = (nextProtocol) => {
    setProtocol(nextProtocol);
    setStep('choose');
    setNotice(null);
    if (nextProtocol === 'modbus') {
      const removedText = [...selected].filter((name) => tagMap.get(name)?.value_kind === 'text');
      if (removedText.length) {
        setSelected((current) => {
          const next = new Set(current);
          removedText.forEach((name) => next.delete(name));
          return next;
        });
        setNotice({ kind: 'info', text: `${removedText.length} text parameter${removedText.length === 1 ? ' was' : 's were'} removed because Modbus TCP egress uses numeric registers.` });
      }
    }
  };

  const toggleTag = (tagName) => {
    const tag = tagMap.get(tagName);
    if (tag && protocol === 'modbus' && tag.value_kind === 'text') return;
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(tagName)) next.delete(tagName);
      else if (next.size < MAX_PARAMETERS) next.add(tagName);
      return next;
    });
    setNotice(null);
  };

  const clearSelection = () => {
    setSelected(new Set());
    setNotice(null);
  };

  const confirmSelection = () => {
    if (!protocol || !selectionCount) return;
    setStep('configure');
    setNotice(null);
  };

  const updateModbus = (key, value) => setModbusForm((current) => ({ ...current, [key]: value }));
  const updateWitsml = (key, value) => setWitsmlForm((current) => ({ ...current, [key]: value }));

  const modbusError = validateModbusConfig(modbusForm, selectedParameters.length);
  const witsmlError = validateWitsmlConfig(witsmlForm);
  const configError = protocol === 'modbus' ? modbusError : witsmlError;
  const canStart = Boolean(protocol && selectedParameters.length && !configError && !busy);

  const startPayload = () => ({
    protocol,
    parameters: selectedParameters.map((tag) => tag.tag_name),
    config: protocol === 'modbus' ? modbusForm : witsmlForm,
  });

  const handleStartSend = async (event) => {
    event.preventDefault();
    if (!canStart) return;
    setBusy('start');
    setNotice(null);
    try {
      const result = await api('/api/egress/start', { method: 'POST', body: JSON.stringify(startPayload()) });
      const data = responseData(result);
      setStatus(data);
      setStep('choose');
      setNotice({ kind: 'success', text: `${PROTOCOLS[protocol].label} egress started.` });
    } catch (startError) {
      setNotice({ kind: 'error', text: startError.message });
    } finally {
      setBusy('');
    }
  };

  const handleStop = async () => {
    setBusy('stop');
    setNotice(null);
    try {
      const result = await api('/api/egress/stop', { method: 'POST' });
      setStatus(responseData(result));
      setNotice({ kind: 'success', text: 'Sending stopped. The saved setup is still available to start again.' });
    } catch (stopError) {
      setNotice({ kind: 'error', text: stopError.message });
    } finally {
      setBusy('');
    }
  };

  const handleResume = async () => {
    setBusy('resume');
    setNotice(null);
    try {
      const result = await api('/api/egress/resume', { method: 'POST' });
      setStatus(responseData(result));
      setNotice({ kind: 'success', text: 'Sending started again.' });
    } catch (resumeError) {
      setNotice({ kind: 'error', text: resumeError.message });
    } finally {
      setBusy('');
    }
  };

  const handleChangeSetup = async () => {
    if (!status?.configured) return;
    if (status.running) return;
    if (!window.confirm('Clear the saved egress setup and choose a format again?')) return;
    setBusy('reset');
    setNotice(null);
    try {
      const result = await api('/api/egress/configuration', { method: 'DELETE' });
      setStatus(responseData(result));
      setProtocol(null);
      setStep('choose');
      setSelected(new Set());
      setSearch('');
      setEquipmentFilter('all');
      setExpanded(new Set());
      setModbusForm(defaultModbusConfig());
      setWitsmlForm(defaultWitsmlConfig());
      setNotice({ kind: 'success', text: 'Egress setup cleared. Choose a format to begin again.' });
    } catch (resetError) {
      setNotice({ kind: 'error', text: resetError.message });
    } finally {
      setBusy('');
    }
  };

  if (statusLoading && !status) {
    return <LoadingState label="Loading egress setup…" />;
  }

  const configured = Boolean(status?.configured);
  const configuredSummary = (
    <EgressSummary
      status={status}
      onStop={handleStop}
      onResume={handleResume}
      onChangeSetup={handleChangeSetup}
      busy={busy}
      notice={notice}
    />
  );

  return (
    <section className="egress-page flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-title text-title-lg text-dark-on-surface">Telemetry Egress</h2>
          <p className="font-mono text-mono-sm text-dark-on-surface-variant">
            Choose a format, select up to {MAX_PARAMETERS} equipment-sorted parameters, configure the target and start sending.
          </p>
        </div>
        {configured && <StatusPill kind={status.running ? 'good' : 'unknown'}>{status.running ? 'SENDING DATA' : 'STOPPED'}</StatusPill>}
      </div>

      {statusError && <Alert kind="error">Could not load egress status: {statusError}</Alert>}

      {configured ? configuredSummary : (
        <>
          {notice && <Alert kind={notice.kind}>{notice.text}</Alert>}

          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <span className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">Step 1</span>
                <h3 className="mt-0.5 font-title text-title-lg text-dark-on-surface">How Should Data Be Sent?</h3>
              </div>
              <span className="font-mono text-mono-sm text-dark-on-surface-variant">Choose one format</span>
            </div>
            <div className="egress-protocol-grid">
              {Object.keys(PROTOCOLS).map((value) => (
                <ProtocolCard key={value} value={value} active={protocol === value} onClick={() => chooseProtocol(value)} />
              ))}
            </div>
          </div>

          {!protocol ? (
            <Panel className="flex min-h-[10rem] items-center justify-center p-5">
              <EmptyState icon="output" title="Select a send format above">
                The complete parameter catalogue will appear here once you choose Modbus TCP or WITSML.
              </EmptyState>
            </Panel>
          ) : step === 'choose' ? (
            <Panel className="flex flex-col gap-4 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">Step 2</span>
                  <h3 className="mt-0.5 font-title text-title-lg text-dark-on-surface">Select Parameters</h3>
                  <p className="mt-1 font-mono text-mono-sm text-dark-on-surface-variant">
                    Sorted equipment-wise. Search or expand an equipment group. Select {selected.size ? `${selected.size} of ` : ''}{MAX_PARAMETERS} maximum.
                  </p>
                </div>
                <div className={`egress-count-pill ${limitReached ? 'is-limit' : ''}`}>
                  <Icon name="checklist" />
                  {selected.size} / {MAX_PARAMETERS}
                </div>
              </div>

              {catalogError && <Alert kind="error">Could not load the parameter catalogue: {catalogError}</Alert>}

              <div className="egress-filter-row">
                <label className="egress-search-box">
                  <Icon name="search" />
                  <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search parameter name, description or equipment…" aria-label="Search parameters" />
                </label>
                <label className="egress-equipment-select">
                  <span>Equipment</span>
                  <select value={equipmentFilter} onChange={(event) => setEquipmentFilter(event.target.value)} aria-label="Filter by equipment">
                    <option value="all">All equipment ({groupedCatalog.length})</option>
                    {groupedCatalog.map((group) => (
                      <option key={group.equipment} value={group.equipment}>{group.equipment} ({group.tags.length})</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-mono-sm text-dark-on-surface-variant">
                  {visibleGroups.length} equipment group{visibleGroups.length === 1 ? '' : 's'} shown · {visibleGroups.reduce((total, group) => total + group.tags.length, 0)} parameter{visibleGroups.reduce((total, group) => total + group.tags.length, 0) === 1 ? '' : 's'}
                </span>
                <div className="flex items-center gap-2">
                  <button type="button" className="egress-text-button" onClick={expandAll}>Expand all</button>
                  <button type="button" className="egress-text-button" onClick={collapseAll}>Collapse all</button>
                </div>
              </div>

              {catalogLoading ? (
                <LoadingState label="Loading parameter catalogue…" />
              ) : visibleGroups.length === 0 ? (
                <EmptyState icon="search_off" title="No parameters match">Try a different search term or equipment filter.</EmptyState>
              ) : (
                <div className="egress-group-list">
                  {visibleGroups.map((group) => {
                    const groupSelected = group.tags.filter((tag) => selected.has(tag.tag_name)).length;
                    const open = isExpanded(group.equipment);
                    return (
                      <div className="egress-group" key={group.equipment}>
                        <button type="button" className="egress-group-toggle" aria-expanded={open} onClick={() => toggleExpanded(group.equipment)}>
                          <Icon name={open ? 'expand_more' : 'chevron_right'} />
                          <strong>{group.equipment}</strong>
                          <span>{group.tags.length} parameter{group.tags.length === 1 ? '' : 's'}</span>
                          {groupSelected > 0 && <span className="egress-group-selected">{groupSelected} selected</span>}
                          <span className="egress-group-hint">{open ? 'Hide' : 'Show'}</span>
                        </button>
                        {open && (
                          <div className="egress-group-rows">
                            {group.tags.map((tag) => {
                              const checked = selected.has(tag.tag_name);
                              const unsupported = protocol === 'modbus' && tag.value_kind === 'text';
                              const disabled = unsupported || (!checked && limitReached);
                              return (
                                <ParameterRow
                                  key={tag.tag_name}
                                  tag={tag}
                                  checked={checked}
                                  disabled={disabled}
                                  onToggle={toggleTag}
                                  unsupported={unsupported}
                                />
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-dark-outline-variant pt-4">
                <div className="min-w-0">
                  {limitReached && <p className="font-mono text-mono-sm text-warning">Maximum reached — deselect a parameter to choose another.</p>}
                  {selected.size > 0 && !limitReached && <p className="font-mono text-mono-sm text-dark-on-surface-variant">{selected.size} selected · you can choose {MAX_PARAMETERS - selected.size} more.</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {selected.size > 0 && (
                    <button type="button" className={buttonSecondary} onClick={clearSelection} disabled={Boolean(busy)}>
                      <Icon name="clear_all" />
                      Clear selection
                    </button>
                  )}
                  <button type="button" className={buttonPrimary} onClick={confirmSelection} disabled={selected.size === 0 || busy}>
                    <Icon name="arrow_forward" />
                    Confirm parameter selection
                  </button>
                </div>
              </div>
            </Panel>
          ) : (
            <form className="flex flex-col gap-4" onSubmit={handleStartSend}>
              <Panel className="flex flex-col gap-4 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <button type="button" className={buttonSecondary} onClick={() => { setStep('choose'); setNotice(null); }} disabled={Boolean(busy)} aria-label="Back to parameter selection">
                      <Icon name="arrow_back" />
                      Parameters
                    </button>
                    <div>
                      <span className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">Step 3 · {PROTOCOLS[protocol].label}</span>
                      <h3 className="mt-0.5 font-title text-title-lg text-dark-on-surface">Configure {protocol === 'modbus' ? 'The Modbus Server' : 'The WITSML Target'}</h3>
                      <p className="mt-1 font-mono text-mono-sm text-dark-on-surface-variant">{selected.size} selected parameter{selected.size === 1 ? '' : 's'} · complete the fields to enable sending.</p>
                    </div>
                  </div>
                  <StatusPill kind="info">{selected.size} PARAMETERS</StatusPill>
                </div>

                {protocol === 'modbus' ? (
                  <>
                    <div className="egress-config-grid">
                      <Field label="Register type">
                        <select className={inputClasses} value={modbusForm.register_type} onChange={(event) => updateModbus('register_type', event.target.value)}>
                          <option value="holding">Holding registers (FC3)</option>
                          <option value="input">Input registers (FC4)</option>
                        </select>
                      </Field>
                      <Field label="Unit ID">
                        <input className={inputClasses} type="number" min="0" max="255" value={modbusForm.unit_id} onChange={(event) => updateModbus('unit_id', event.target.value)} />
                      </Field>
                      <Field label="Start address">
                        <input className={inputClasses} type="number" min="0" max="65535" value={modbusForm.start_address} onChange={(event) => updateModbus('start_address', event.target.value)} />
                      </Field>
                      <Field label="Word order">
                        <select className={inputClasses} value={modbusForm.word_order} onChange={(event) => updateModbus('word_order', event.target.value)}>
                          <option value="ABCD">ABCD (high word first)</option>
                          <option value="CDAB">CDAB (swapped word order)</option>
                        </select>
                      </Field>
                      <Field label="Update interval (s)">
                        <input className={inputClasses} type="number" min="0.5" max="3600" step="0.1" value={modbusForm.update_interval_seconds} onChange={(event) => updateModbus('update_interval_seconds', event.target.value)} />
                      </Field>
                    </div>

                    <div className="egress-endpoint-box">
                      <span className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">Modbus TCP endpoint</span>
                      <strong className="mt-1 block font-mono text-title-md text-dark-on-surface">
                        {typeof window !== 'undefined' ? window.location.hostname : 'this server'}:{status?.modbus_port || 5020}
                      </strong>
                      <p className="mt-1 font-mono text-mono-sm text-dark-on-surface-variant">
                        Selected Parameters are exposed as contiguous IEEE-754 float32 values (2 registers each), starting at the address below.
                        Missing tag values are encoded as NaN.
                      </p>
                    </div>

                    <details className="egress-map-details">
                      <summary>
                        <span>Register preview</span>
                        <span>{selected.size} parameter{selected.size === 1 ? '' : 's'} · {modbusError ? 'address range unavailable' : `addresses ${Number(modbusForm.start_address)}–${Number(modbusForm.start_address) + selected.size * 2 - 1}`}</span>
                        <Icon name="expand_more" />
                      </summary>
                      <div className="overflow-x-auto">
                        <table className="egress-map-table">
                          <thead><tr><th>Address</th><th>Parameter</th><th>Equipment</th><th>Unit</th><th>Encoding</th></tr></thead>
                          <tbody>
                            {selectedParameters.map((tag, index) => {
                              const base = Number(modbusForm.start_address);
                              return (
                                <tr key={tag.tag_name}>
                                  <td className="font-mono">{Number.isFinite(base) ? `${base + index * 2}–${base + index * 2 + 1}` : '—'}</td>
                                  <td>{tag.name || tag.tag_name}</td>
                                  <td>{tag.equipment || '—'}</td>
                                  <td>{tag.unit || '—'}</td>
                                  <td className="font-mono text-mono-sm text-dark-on-surface-variant">Float32 · {modbusForm.word_order}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  </>
                ) : (
                  <>
                    <div className="egress-config-grid">
                      <Field label="Target URL" className="egress-field-wide">
                        <input className={inputClasses} value={witsmlForm.endpoint_url} onChange={(event) => updateWitsml('endpoint_url', event.target.value)} placeholder="https://witsml.example.com/store" autoComplete="off" spellCheck="false" />
                      </Field>
                      <Field label="Well name">
                        <input className={inputClasses} value={witsmlForm.well_name} onChange={(event) => updateWitsml('well_name', event.target.value)} placeholder="Well name" />
                      </Field>
                      <Field label="Wellbore name">
                        <input className={inputClasses} value={witsmlForm.wellbore_name} onChange={(event) => updateWitsml('wellbore_name', event.target.value)} placeholder="Wellbore name" />
                      </Field>
                      <Field label="Log name">
                        <input className={inputClasses} value={witsmlForm.log_name} onChange={(event) => updateWitsml('log_name', event.target.value)} placeholder="Boreline Live Log" />
                      </Field>
                      <Field label="Send interval (s)">
                        <input className={inputClasses} type="number" min="1" max="3600" step="1" value={witsmlForm.send_interval_seconds} onChange={(event) => updateWitsml('send_interval_seconds', event.target.value)} />
                      </Field>
                      <Field label="Request timeout (s)">
                        <input className={inputClasses} type="number" min="1" max="120" step="1" value={witsmlForm.timeout_seconds} onChange={(event) => updateWitsml('timeout_seconds', event.target.value)} />
                      </Field>
                      <Field label="Username (optional)">
                        <input className={inputClasses} value={witsmlForm.username} onChange={(event) => updateWitsml('username', event.target.value)} autoComplete="off" />
                      </Field>
                      <Field label="Password (optional)">
                        <input className={inputClasses} type="password" value={witsmlForm.password} onChange={(event) => updateWitsml('password', event.target.value)} autoComplete="new-password" />
                      </Field>
                    </div>
                    <div className="egress-endpoint-box">
                      <span className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">WITSML payload</span>
                      <strong className="mt-1 block font-title text-title-md text-dark-on-surface">WITSML 1.4.1.1 log XML · HTTP POST</strong>
                      <p className="mt-1 font-mono text-mono-sm text-dark-on-surface-variant">
                        Each send posts one timestamped log row with the selected parameters as log curves. Use the endpoint’s full URL including any required path.
                      </p>
                    </div>
                  </>
                )}

                {configError && <Alert kind="warning">{configError}</Alert>}

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-dark-outline-variant pt-4">
                  <button type="button" className={buttonSecondary} onClick={() => { setStep('choose'); setNotice(null); }} disabled={Boolean(busy)}>
                    Back to parameters
                  </button>
                  <button type="submit" className={buttonPrimary} disabled={!canStart}>
                    <Icon name="play_arrow" fill />
                    {busy === 'start' ? 'Starting…' : 'Start sending data'}
                  </button>
                </div>
                {!configError && (
                  <p className="text-right font-mono text-mono-sm text-success">Configuration is valid — Start sending data is ready.</p>
                )}
              </Panel>
              {notice && <Alert kind={notice.kind}>{notice.text}</Alert>}
            </form>
          )}
        </>
      )}
    </section>
  );
}
