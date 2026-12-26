import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, apiBlob, responseData } from '../api';
import {
  Alert,
  EmptyState,
  Field,
  Icon,
  LoadingState,
  Panel,
  StatusPill,
  buttonDanger,
  buttonPrimary,
  buttonSecondary,
  inputClasses,
} from './ui';
import ModbusParameterChart from './ModbusParameterChart';
import {
  formatDateTime,
  formatNumber,
  formatRelativeTime,
  numericValue,
} from '../lib/format';

const REGISTER_TYPES = {
  holding: { label: 'Holding register', short: 'Holding register', fc: 3 },
  input: { label: 'Input register', short: 'Input register', fc: 4 },
  coil: { label: 'Coil', short: 'Coil', fc: 1 },
  discrete: { label: 'Discrete input', short: 'Discrete input', fc: 2 },
};

const REGISTER_DATA_TYPES = [
  { value: 'uint16', label: 'UInt16' },
  { value: 'int16', label: 'Int16' },
  { value: 'uint32', label: 'UInt32' },
  { value: 'int32', label: 'Int32' },
  { value: 'float32', label: 'Float32 (ABCD)' },
  { value: 'uint32_swapped', label: 'UInt32 (CDAB)' },
  { value: 'int32_swapped', label: 'Int32 (CDAB)' },
  { value: 'float32_swapped', label: 'Float32 (CDAB)' },
];

const BIT_DATA_TYPES = [{ value: 'bool', label: 'Boolean (On / Off)' }];
const DATA_TYPE_LABELS = Object.fromEntries([...REGISTER_DATA_TYPES, ...BIT_DATA_TYPES].map((item) => [item.value, item.label]));
const CHART_COLORS = ['#F2C45B', '#65C7EB', '#F48993', '#89D4A8', '#C7A7F2', '#F0A46B', '#7FC8C3', '#D8D98D'];

let parameterSequence = 0;

function makeParameter() {
  parameterSequence += 1;
  return {
    clientId: `parameter-${parameterSequence}`,
    name: '',
    unit: '',
    register_type: 'holding',
    address: '',
    data_type: 'uint16',
    scale: '1',
    offset: '0',
  };
}

function emptyForm() {
  return {
    name: '',
    host: '',
    port: '502',
    unit_id: '1',
    poll_interval_seconds: '2',
    timeout_seconds: '2',
    parameters: [makeParameter()],
  };
}

function sourceToForm(source, parameters) {
  return {
    name: source.name || '',
    host: source.host || '',
    port: String(source.port ?? 502),
    unit_id: String(source.unit_id ?? 1),
    poll_interval_seconds: String(source.poll_interval_seconds ?? 2),
    timeout_seconds: String(source.timeout_seconds ?? 2),
    parameters: (parameters || []).map((parameter) => {
      parameterSequence += 1;
      return {
        clientId: `parameter-${parameterSequence}`,
        name: parameter.name || '',
        unit: parameter.unit || '',
        register_type: parameter.register_type || 'holding',
        address: String(parameter.address ?? ''),
        data_type: parameter.data_type || 'uint16',
        scale: String(parameter.scale ?? 1),
        offset: String(parameter.value_offset ?? parameter.offset ?? 0),
      };
    }),
  };
}

function formToPayload(form) {
  const name = form.name.trim();
  const host = form.host.trim();
  if (!name) throw new Error('Give this Modbus source a name.');
  if (!host) throw new Error('Enter the Modbus device host or IP address.');
  const numeric = (raw, label) => {
    const text = String(raw ?? '').trim();
    if (!text) throw new Error(`${label} is required.`);
    const value = Number(text);
    if (!Number.isFinite(value)) throw new Error(`${label} must be a number.`);
    return value;
  };
  const port = numeric(form.port, 'Port');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port must be a whole number between 1 and 65535.');
  const unitId = numeric(form.unit_id, 'Unit ID');
  if (!Number.isInteger(unitId) || unitId < 0 || unitId > 255) throw new Error('Unit ID must be a whole number between 0 and 255.');
  const poll = numeric(form.poll_interval_seconds, 'Poll interval');
  if (poll < 0.2 || poll > 3600) throw new Error('Poll interval must be between 0.2 and 3600 seconds.');
  const timeout = numeric(form.timeout_seconds, 'Timeout');
  if (timeout < 0.1 || timeout > 60) throw new Error('Timeout must be between 0.1 and 60 seconds.');
  if (!form.parameters.length) throw new Error('Add at least one parameter to the register map.');
  const names = new Set();
  const parameters = form.parameters.map((parameter, index) => {
    const paramName = parameter.name.trim();
    if (!paramName) throw new Error(`Parameter ${index + 1} needs a name.`);
    const key = paramName.toLocaleLowerCase();
    if (names.has(key)) throw new Error(`Parameter names must be unique — "${paramName}" is duplicated.`);
    names.add(key);
    const address = numeric(parameter.address, `${paramName}: address`);
    if (!Number.isInteger(address) || address < 0 || address > 65535) throw new Error(`${paramName}: enter a whole address between 0 and 65535.`);
    const scale = numeric(parameter.scale, `${paramName}: scale`);
    const offset = numeric(parameter.offset, `${paramName}: offset`);
    return {
      name: paramName,
      unit: parameter.unit.trim(),
      register_type: parameter.register_type,
      address,
      data_type: parameter.data_type,
      scale,
      offset,
    };
  });
  return {
    name,
    host,
    port,
    unit_id: unitId,
    poll_interval_seconds: poll,
    timeout_seconds: timeout,
    parameters,
  };
}

function sourcePhase(source) {
  if (!source) return { kind: 'unknown', text: 'NOT CONFIGURED' };
  if (source.recording) return { kind: 'good', text: 'RECORDING' };
  if (source.last_test_ok) return { kind: 'info', text: 'TESTED · READY' };
  return { kind: 'unknown', text: 'NOT TESTED' };
}

function SourceSummary({ source, onEdit, onDelete, busy }) {
  const phase = sourcePhase(source);
  const testDetails = source.last_test_message || 'Run Test connection after saving the configuration.';
  return (
    <Panel className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="inline-flex shrink-0 items-center justify-center rounded border border-dark-outline bg-dark-surface-container-high p-2 text-dark-primary">
            <Icon name="sensors" className="text-headline-md" />
          </span>
          <div className="min-w-0">
            <span className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">Modbus TCP source</span>
            <h3 className="mt-0.5 break-words font-title text-title-lg text-dark-on-surface">{source.name}</h3>
            <p className="mt-1 break-words font-mono text-mono-sm text-dark-on-surface-variant">
              {source.host}:{source.port} · Unit {source.unit_id} · Poll {formatNumber(source.poll_interval_seconds, 1)}s · Timeout {formatNumber(source.timeout_seconds, 1)}s
            </p>
          </div>
        </div>
        <StatusPill kind={phase.kind}>{phase.text}</StatusPill>
      </div>

      <div className="modbus-meta-grid">
        <div className="modbus-meta-item">
          <span>Connection test</span>
          <strong className={source.last_test_ok ? 'text-success' : 'text-warning'}>{source.last_test_ok ? 'Passed' : 'Pending'}</strong>
          <small title={testDetails}>{source.last_test_at ? `${formatRelativeTime(source.last_test_at)} · ${testDetails}` : testDetails}</small>
        </div>
        <div className="modbus-meta-item">
          <span>Last poll</span>
          <strong>{source.last_poll_at ? formatRelativeTime(source.last_poll_at) : 'Never'}</strong>
          <small>{source.last_poll_at ? formatDateTime(source.last_poll_at) : 'No poll recorded yet'}</small>
        </div>
        <div className="modbus-meta-item">
          <span>Last good sample</span>
          <strong>{source.last_success_at ? formatRelativeTime(source.last_success_at) : 'None'}</strong>
          <small>{source.last_success_at ? formatDateTime(source.last_success_at) : 'Start recording to collect samples'}</small>
        </div>
        <div className="modbus-meta-item">
          <span>Recording</span>
          <strong className={source.recording ? 'text-success' : ''}>{source.recording ? 'Running' : 'Stopped'}</strong>
          <small>{source.recording ? (source.recording_started_at ? `Since ${formatDateTime(source.recording_started_at)}` : 'Active') : (source.recording_stopped_at ? `Stopped ${formatDateTime(source.recording_stopped_at)}` : 'Not started')}</small>
        </div>
      </div>

      {source.last_error && <Alert kind="error">Last poll error: {source.last_error}</Alert>}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" className={buttonSecondary} onClick={onEdit} disabled={busy}>
          <Icon name="edit" />
          Edit configuration
        </button>
        <button type="button" className={buttonDanger} onClick={onDelete} disabled={busy}>
          <Icon name="delete" />
          Remove source
        </button>
      </div>
    </Panel>
  );
}

function ParameterCard({ parameter, points, recording }) {
  const value = numericValue(parameter.latest_value);
  const isBoolean = parameter.data_type === 'bool';
  const latestTime = parameter.latest_time;
  const color = CHART_COLORS[(Number(parameter.id) || 0) % CHART_COLORS.length];
  const display = value === null
    ? '—'
    : isBoolean ? (value >= 0.5 ? 'On' : 'Off') : formatNumber(value, 2);
  const register = REGISTER_TYPES[parameter.register_type] || REGISTER_TYPES.holding;
  const status = value === null
    ? { kind: 'unknown', text: 'WAITING' }
    : recording ? { kind: 'good', text: 'LIVE' } : { kind: 'unknown', text: 'LAST SAMPLE' };

  return (
    <article className="modbus-parameter-card">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="break-words font-title text-title-md text-dark-on-surface">{parameter.name}</h4>
          <p className="mt-1 font-mono text-[10px] text-dark-on-surface-variant">
            {register.short} · FC{register.fc} · Address {parameter.address} · {DATA_TYPE_LABELS[parameter.data_type] || parameter.data_type}
          </p>
        </div>
        <StatusPill kind={status.kind}>{status.text}</StatusPill>
      </header>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className="modbus-live-value font-headline tabular-nums text-dark-on-surface">{display}</span>
          {!isBoolean && parameter.unit && <span className="font-mono text-mono-sm text-dark-on-surface-variant">{parameter.unit}</span>}
        </div>
        <div className="text-right font-mono text-[10px] text-dark-on-surface-variant">
          {latestTime ? (
            <>
              <div>Updated {formatDateTime(latestTime)}</div>
              <div>{formatRelativeTime(latestTime)}</div>
            </>
          ) : (
            <div>No samples yet</div>
          )}
        </div>
      </div>
      <ModbusParameterChart points={points} color={color} unit={parameter.unit || ''} isBoolean={isBoolean} />
    </article>
  );
}

export default function ModbusIngestPage() {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [dirty, setDirty] = useState(false);
  const formInitialized = useRef(false);

  const applyStatus = useCallback((data, initial = false) => {
    setStatus(data);
    if (!formInitialized.current) {
      formInitialized.current = true;
      setForm(data.source ? sourceToForm(data.source, data.parameters) : emptyForm());
      setEditing(!data.source);
    }
    if (initial) setLoading(false);
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      const result = await api('/api/modbus/status');
      applyStatus(responseData(result));
      setError('');
    } catch (loadError) {
      setError(loadError.message);
      setLoading(false);
    }
  }, [applyStatus]);

  useEffect(() => {
    loadStatus();
    const timer = window.setInterval(loadStatus, 2000);
    return () => window.clearInterval(timer);
  }, [loadStatus]);

  const source = status?.source || null;
  const parameters = status?.parameters || [];
  const history = status?.history || [];
  const historyByParameter = useMemo(() => {
    const map = new Map();
    for (const row of history) {
      if (!map.has(row.parameter_id)) map.set(row.parameter_id, []);
      map.get(row.parameter_id).push([row.time, row.value]);
    }
    return map;
  }, [history]);

  const hasSamples = parameters.some((parameter) => Number(parameter.sample_count) > 0);
  const busyAny = Boolean(busy);
  const canTest = Boolean(source && !source.recording && !editing && !dirty && !busyAny && parameters.length);
  const canStart = Boolean(source && source.last_test_ok && !source.recording && !editing && !dirty && !busyAny && parameters.length);
  const canStop = Boolean(source?.recording && !busyAny);
  const startHint = !source
    ? 'Save a Modbus source and test its connection first.'
    : editing || dirty
      ? 'Save or cancel your configuration changes first.'
      : !source.last_test_ok
        ? 'Run Test connection successfully first.'
        : source.recording ? 'Recording is already running.'
          : 'Start recording live Modbus values.';

  const markDirty = (updater) => {
    setForm(updater);
    setDirty(true);
    setNotice(null);
  };

  const updateField = (key, value) => markDirty((current) => ({ ...current, [key]: value }));
  const updateParameter = (clientId, key, value) => markDirty((current) => ({
    ...current,
    parameters: current.parameters.map((parameter) => {
      if (parameter.clientId !== clientId) return parameter;
      const next = { ...parameter, [key]: value };
      if (key === 'register_type') {
        if (value === 'coil' || value === 'discrete') next.data_type = 'bool';
        else if (parameter.data_type === 'bool') next.data_type = 'uint16';
      }
      return next;
    }),
  }));
  const addParameter = () => markDirty((current) => ({ ...current, parameters: [...current.parameters, makeParameter()] }));
  const removeParameter = (clientId) => markDirty((current) => ({
    ...current,
    parameters: current.parameters.length > 1
      ? current.parameters.filter((parameter) => parameter.clientId !== clientId)
      : current.parameters,
  }));

  const handleSave = async (event) => {
    event.preventDefault();
    setBusy('save');
    setNotice(null);
    try {
      const payload = formToPayload(form);
      const result = await api('/api/modbus/source', { method: 'PUT', body: JSON.stringify(payload) });
      const data = responseData(result);
      setStatus(data);
      formInitialized.current = true;
      setForm(sourceToForm(data.source, data.parameters));
      setEditing(false);
      setDirty(false);
      setNotice({ kind: 'success', text: data.source.last_test_ok ? 'Source saved.' : 'Source saved. Test the connection to enable Start recording.' });
    } catch (saveError) {
      setNotice({ kind: 'error', text: saveError.message });
    } finally {
      setBusy('');
    }
  };

  const handleTest = async () => {
    setBusy('test');
    setNotice(null);
    try {
      const result = await api('/api/modbus/source/test', { method: 'POST' });
      const data = responseData(result);
      setStatus(data);
      setNotice(data.test?.ok
        ? { kind: 'success', text: `${data.test.message} ${data.test.latency_ms ? `(${formatNumber(data.test.latency_ms, 0)} ms)` : ''}`.trim() }
        : { kind: 'error', text: data.test?.message || 'Connection test failed.' });
    } catch (testError) {
      setNotice({ kind: 'error', text: testError.message });
    } finally {
      setBusy('');
    }
  };

  const handleStart = async () => {
    setBusy('start');
    setNotice(null);
    try {
      const result = await api('/api/modbus/recording/start', { method: 'POST' });
      applyStatus(responseData(result));
      setNotice({ kind: 'success', text: 'Recording started. Live values will appear after the first poll.' });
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
      const result = await api('/api/modbus/recording/stop', { method: 'POST' });
      applyStatus(responseData(result));
      setNotice({ kind: 'success', text: 'Recording stopped. Recorded samples are still available for chart and CSV export.' });
    } catch (stopError) {
      setNotice({ kind: 'error', text: stopError.message });
    } finally {
      setBusy('');
    }
  };

  const handleDelete = async () => {
    if (!source) return;
    if (!window.confirm(`Remove “${source.name}” and its recorded samples? This also stops recording.`)) return;
    setBusy('delete');
    setNotice(null);
    try {
      const result = await api('/api/modbus/source', { method: 'DELETE' });
      const data = responseData(result);
      setStatus(data);
      formInitialized.current = true;
      setForm(emptyForm());
      setEditing(true);
      setDirty(false);
      setNotice({ kind: 'success', text: 'Modbus source removed.' });
    } catch (deleteError) {
      setNotice({ kind: 'error', text: deleteError.message });
    } finally {
      setBusy('');
    }
  };

  const handleEdit = () => {
    if (!source) return;
    setForm(sourceToForm(source, parameters));
    setEditing(true);
    setDirty(false);
    setNotice(null);
  };

  const handleCancel = () => {
    setForm(source ? sourceToForm(source, parameters) : emptyForm());
    setEditing(!source);
    setDirty(false);
    setNotice(null);
  };

  const handleExport = async () => {
    setBusy('export');
    setNotice(null);
    try {
      const blob = await apiBlob('/api/modbus/export.csv');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
      link.href = url;
      link.download = `modbus_ingest_${stamp}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice({ kind: 'success', text: 'CSV export downloaded.' });
    } catch (exportError) {
      setNotice({ kind: 'error', text: exportError.message });
    } finally {
      setBusy('');
    }
  };

  if (loading && !status) {
    return <LoadingState label="Loading Modbus source…" />;
  }

  const phase = sourcePhase(source);
  const showingForm = editing || !source;

  return (
    <section className="modbus-page flex min-h-0 flex-1 flex-col gap-4">
      <div className="modbus-no-print flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-title text-title-lg text-dark-on-surface">Modbus Data Source</h2>
          <p className="font-mono text-mono-sm text-dark-on-surface-variant">
            Configure one Modbus TCP source, test the connection, then start or stop recording.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <StatusPill kind={phase.kind}>{phase.text}</StatusPill>
          <button type="button" className={buttonSecondary} onClick={handleTest} disabled={!canTest}
            title={!source ? 'Save a Modbus source first.' : source.recording ? 'Stop recording before testing the connection.' : editing || dirty ? 'Save or cancel your configuration changes first.' : 'Test reading all configured registers.'}>
            <Icon name="network_check" />
            {busy === 'test' ? 'Testing…' : 'Test connection'}
          </button>
          <button type="button" className={buttonPrimary} onClick={handleStart} disabled={!canStart} title={startHint}>
            <Icon name="play_arrow" fill />
            {busy === 'start' ? 'Starting…' : 'Start recording'}
          </button>
          <button type="button" className={buttonSecondary} onClick={handleStop} disabled={!canStop} title={source?.recording ? 'Stop recording samples.' : 'Recording is not running.'}>
            <Icon name="stop_circle" />
            {busy === 'stop' ? 'Stopping…' : 'Stop recording'}
          </button>
        </div>
      </div>

      {error && <Alert kind="error" className="modbus-no-print">Could not load Modbus status: {error}</Alert>}
      {notice && <Alert kind={notice.kind} className="modbus-no-print">{notice.text}</Alert>}

      {showingForm ? (
        <Panel className="modbus-no-print flex flex-col gap-4 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-title text-title-lg text-dark-on-surface">{source ? 'Edit Modbus source' : 'Add Modbus source'}</h3>
              <p className="mt-1 font-mono text-mono-sm text-dark-on-surface-variant">
                Only one Modbus source can be configured at a time. Save it, then test the connection to unlock recording.
              </p>
            </div>
            <StatusPill kind="unknown">SINGLE SOURCE</StatusPill>
          </div>

          <form className="flex flex-col gap-4" onSubmit={handleSave}>
            <div className="modbus-source-fields">
              <Field label="Source name">
                <input className={inputClasses} value={form.name} onChange={(event) => updateField('name', event.target.value)} placeholder="e.g. Rig Floor Modbus" autoComplete="off" />
              </Field>
              <Field label="Host / IP address">
                <input className={inputClasses} value={form.host} onChange={(event) => updateField('host', event.target.value)} placeholder="e.g. 192.168.1.50" autoComplete="off" spellCheck="false" />
              </Field>
              <Field label="TCP port">
                <input className={inputClasses} type="number" min="1" max="65535" value={form.port} onChange={(event) => updateField('port', event.target.value)} />
              </Field>
              <Field label="Unit ID">
                <input className={inputClasses} type="number" min="0" max="255" value={form.unit_id} onChange={(event) => updateField('unit_id', event.target.value)} />
              </Field>
              <Field label="Poll interval (s)">
                <input className={inputClasses} type="number" min="0.2" max="3600" step="0.1" value={form.poll_interval_seconds} onChange={(event) => updateField('poll_interval_seconds', event.target.value)} />
              </Field>
              <Field label="Timeout (s)">
                <input className={inputClasses} type="number" min="0.1" max="60" step="0.1" value={form.timeout_seconds} onChange={(event) => updateField('timeout_seconds', event.target.value)} />
              </Field>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dark-outline-variant pt-4">
              <div>
                <h4 className="font-title text-title-md text-dark-on-surface">Register Map</h4>
                <p className="mt-0.5 font-mono text-mono-sm text-dark-on-surface-variant">Define the parameters this source will read. Addresses are zero-based Modbus PDU addresses.</p>
              </div>
              <button type="button" className={buttonSecondary} onClick={addParameter}>
                <Icon name="add" />
                Add parameter
              </button>
            </div>

            <div className="overflow-x-auto rounded border border-dark-outline-variant">
              <table className="modbus-register-table">
                <thead>
                  <tr>
                    <th>Parameter name</th>
                    <th>Unit</th>
                    <th>Register type</th>
                    <th>Address</th>
                    <th>Data type</th>
                    <th>Scale</th>
                    <th>Offset</th>
                    <th aria-label="Remove" />
                  </tr>
                </thead>
                <tbody>
                  {form.parameters.map((parameter) => {
                    const isBit = parameter.register_type === 'coil' || parameter.register_type === 'discrete';
                    return (
                      <tr key={parameter.clientId}>
                        <td className="modbus-param-name-cell">
                          <input className="modbus-table-input" value={parameter.name} onChange={(event) => updateParameter(parameter.clientId, 'name', event.target.value)} placeholder="e.g. Standpipe pressure" aria-label="Parameter name" />
                        </td>
                        <td>
                          <input className="modbus-table-input modbus-unit-input" value={parameter.unit} onChange={(event) => updateParameter(parameter.clientId, 'unit', event.target.value)} placeholder="bar" aria-label="Parameter unit" />
                        </td>
                        <td>
                          <select className="modbus-table-input" value={parameter.register_type} onChange={(event) => updateParameter(parameter.clientId, 'register_type', event.target.value)} aria-label="Register type">
                            {Object.entries(REGISTER_TYPES).map(([value, meta]) => (
                              <option key={value} value={value}>{meta.label} (FC{meta.fc})</option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input className="modbus-table-input modbus-number-input" type="number" min="0" max="65535" value={parameter.address} onChange={(event) => updateParameter(parameter.clientId, 'address', event.target.value)} placeholder="0" aria-label="Register address" />
                        </td>
                        <td>
                          <select className="modbus-table-input" value={parameter.data_type} onChange={(event) => updateParameter(parameter.clientId, 'data_type', event.target.value)} aria-label="Data type" disabled={isBit}>
                            {(isBit ? BIT_DATA_TYPES : REGISTER_DATA_TYPES).map((item) => (
                              <option key={item.value} value={item.value}>{item.label}</option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input className="modbus-table-input modbus-number-input" type="number" step="any" value={parameter.scale} onChange={(event) => updateParameter(parameter.clientId, 'scale', event.target.value)} aria-label="Scale" disabled={isBit} />
                        </td>
                        <td>
                          <input className="modbus-table-input modbus-number-input" type="number" step="any" value={parameter.offset} onChange={(event) => updateParameter(parameter.clientId, 'offset', event.target.value)} aria-label="Offset" disabled={isBit} />
                        </td>
                        <td>
                          <button type="button" className="modbus-remove-row" onClick={() => removeParameter(parameter.clientId)} disabled={form.parameters.length <= 1} title="Remove parameter" aria-label="Remove parameter">
                            <Icon name="delete" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-3xl font-mono text-mono-sm text-dark-on-surface-variant">
                Coils/discrete inputs are Boolean. For registers, choose the data type that matches the device; 32-bit “CDAB” options swap word order.
                Saving a changed register map clears its old samples. Start recording only after a successful connection test.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {source && (
                  <button type="button" className={buttonSecondary} onClick={handleCancel} disabled={busyAny}>
                    Cancel
                  </button>
                )}
                <button type="submit" className={buttonPrimary} disabled={busyAny}>
                  <Icon name="save" />
                  {busy === 'save' ? 'Saving…' : 'Save source'}
                </button>
              </div>
            </div>
          </form>
        </Panel>
      ) : (
        <SourceSummary source={source} onEdit={handleEdit} onDelete={handleDelete} busy={busyAny} />
      )}

      {source && parameters.length > 0 && (
        <div className="modbus-print-area flex flex-col gap-3">
          <div className="modbus-print-only modbus-print-header">
            <h1>Modbus Ingest — Live Parameter Charts</h1>
            <p>{source.name} · {source.host}:{source.port} · Unit {source.unit_id}</p>
            <p>Generated {formatDateTime(new Date())} · {parameters.length} parameter{parameters.length === 1 ? '' : 's'}</p>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="font-title text-title-lg text-dark-on-surface">Live Modbus Parameters</h3>
              <p className="mt-1 font-mono text-mono-sm text-dark-on-surface-variant">
                Latest recorded values and recent sample history · refreshed every 2 seconds
              </p>
            </div>
            <div className="modbus-no-print flex flex-wrap items-center gap-2">
              <button type="button" className={buttonSecondary} onClick={() => window.print()}>
                <Icon name="print" />
                Print chart
              </button>
              <button type="button" className={buttonSecondary} onClick={handleExport} disabled={busyAny || !hasSamples} title={hasSamples ? 'Download all recorded Modbus samples as CSV.' : 'Start recording to generate CSV samples.'}>
                <Icon name="download" />
                {busy === 'export' ? 'Exporting…' : 'Export CSV'}
              </button>
            </div>
          </div>
          <div className="modbus-parameter-grid">
            {parameters.map((parameter) => (
              <ParameterCard
                key={parameter.id}
                parameter={parameter}
                points={historyByParameter.get(parameter.id) || []}
                recording={Boolean(source.recording)}
              />
            ))}
          </div>
        </div>
      )}

      {source && parameters.length === 0 && (
        <EmptyState icon="sensors" title="No Modbus parameters configured">
          Add at least one parameter to the register map to begin recording.
        </EmptyState>
      )}
    </section>
  );
}
