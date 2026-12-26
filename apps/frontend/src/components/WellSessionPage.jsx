import React, { useRef, useState } from 'react';
import { api, responseData } from '../api';
import {
  Alert,
  EmptyState,
  Field,
  Icon,
  Panel,
  StatusPill,
  buttonDanger,
  buttonPrimary,
  buttonSecondary,
  inputClasses,
} from './ui';
import { formatDateTime, nameOf, sessionOf } from '../lib/format';

function Detail({ label, value }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="font-body text-label-sm uppercase tracking-wider text-dark-on-surface-variant">{label}</span>
      <strong className="truncate font-mono text-mono-md text-dark-on-surface" title={value ?? undefined}>{value ?? '—'}</strong>
    </div>
  );
}

const MAX_GTO_PDF_BYTES = 50 * 1024 * 1024;

async function validateGtoPdf(file) {
  if (!file) return '';
  if (!file.name.toLowerCase().endsWith('.pdf')) return 'GTO upload accepts PDF files only.';
  if (file.size > MAX_GTO_PDF_BYTES) return 'GTO PDF must be 50 MB or smaller.';
  const header = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  const signature = String.fromCharCode(...header);
  if (signature !== '%PDF-') return 'The selected file is not a valid PDF document.';
  return '';
}

async function uploadGtoPdf(wellId, file) {
  const formData = new FormData();
  formData.append('file', file, file.name);
  const result = await api(`/api/wells/${wellId}/gto/upload`, {
    method: 'POST',
    body: formData,
  });
  return responseData(result) || {};
}

export default function WellSessionPage({ appState, user }) {
  const [form, setForm] = useState({ well_name: '', location: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [startGtoFile, setStartGtoFile] = useState(null);
  const [activeGtoFile, setActiveGtoFile] = useState(null);
  const [gtoBusy, setGtoBusy] = useState(false);
  const startGtoInput = useRef(null);
  const activeGtoInput = useRef(null);
  const active = appState.activeSession;
  const status = appState.status;
  const canOperate = !user || user.role === 'admin' || user.role === 'operator';
  const isRunning = status?.running === true || Boolean(active);
  const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const chooseGtoFile = (setter) => async (event) => {
    const file = event.target.files?.[0] || null;
    setError('');
    if (!file) {
      setter(null);
      return;
    }
    const validation = await validateGtoPdf(file);
    if (validation) {
      setter(null);
      setError(validation);
      event.target.value = '';
      return;
    }
    setter(file);
  };


  const start = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api('/api/wells/start', {
        method: 'POST',
        body: JSON.stringify({ ...form, populate_from_excel: false }),
      });
      const data = responseData(result);
      let gtoLabel = '';
      if (startGtoFile && data?.well?.id) {
        try {
          const uploaded = await uploadGtoPdf(data.well.id, startGtoFile);
          gtoLabel = uploaded?.gto?.stored_filename
            ? ` · GTO saved as ${uploaded.gto.stored_filename}`
            : ' · GTO uploaded';
          setStartGtoFile(null);
          if (startGtoInput.current) startGtoInput.current.value = '';
        } catch (uploadError) {
          setError(`Well started, but GTO upload failed: ${uploadError.message}`);
        }
      }
      setNotice(`Well started · ${nameOf(data?.well)} · ${data?.tag_count ?? 0} tags${gtoLabel}`);
      await appState.refresh();
    } catch (startError) {
      setError(startError.message);
      if (startError.code === 'WELL_ALREADY_RUNNING') await appState.refresh();
    } finally {
      setBusy(false);
    }
  };

  const end = async () => {
    if (!active || !window.confirm(`End the active well "${nameOf(active)}"?`)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api('/api/wells/end', { method: 'POST', body: JSON.stringify({ session_id: sessionOf(active) }) });
      setNotice(`Session ${sessionOf(active)} ended.`);
      await appState.refresh();
    } catch (endError) {
      setError(endError.message);
    } finally {
      setBusy(false);
    }
  };

  const uploadActiveGto = async () => {
    if (!active?.well_id || !activeGtoFile) return;
    setGtoBusy(true);
    setError('');
    setNotice('');
    try {
      const uploaded = await uploadGtoPdf(active.well_id, activeGtoFile);
      setNotice(`${nameOf(active)} · GTO saved as ${uploaded?.gto?.stored_filename || 'PDF'}`);
      setActiveGtoFile(null);
      if (activeGtoInput.current) activeGtoInput.current.value = '';
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setGtoBusy(false);
    }
  };

  return (
    <section className="flex flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <p className="font-body text-body-md text-dark-on-surface-variant">Start or end an ingestion session. Only one well can be active at a time.</p>
      </div>

      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
        <Panel className="flex flex-col gap-4 p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">Current ingestion</p>
              <h2 className={`well-session-name ${active ? 'is-active' : ''} mt-1 font-headline text-headline-md text-dark-on-surface`}>{active ? nameOf(active) : 'No active well'}</h2>
            </div>
            <StatusPill kind={active ? 'good' : 'unknown'}>{active ? 'RUNNING' : 'STOPPED'}</StatusPill>
          </div>

          {active ? (
            <>
              <div className="grid grid-cols-2 gap-x-4 gap-y-4 border-y border-dark-outline-variant py-4">
                <Detail label="Session" value={sessionOf(active)} />
                <Detail label="Started" value={formatDateTime(active.started_at)} />
                <Detail label="Tags" value={active.tag_count} />
                <Detail label="Location" value={active.location} />
              </div>
              {canOperate && (
                <div className="flex flex-col gap-2 border-t border-dark-outline-variant pt-4">
                  <div>
                    <h3 className="font-body text-label-lg text-dark-on-surface">Upload GTO PDF</h3>
                    <p className="mt-0.5 font-mono text-mono-sm text-dark-on-surface-variant">
                      Optional · PDF only · saved under the active well name
                    </p>
                  </div>
                  <input
                    ref={activeGtoInput}
                    type="file"
                    accept=".pdf,application/pdf"
                    aria-label="Upload GTO PDF for active well"
                    onChange={chooseGtoFile(setActiveGtoFile)}
                    disabled={gtoBusy || busy}
                    className={inputClasses}
                  />
                  {activeGtoFile && (
                    <p className="font-mono text-mono-sm text-dark-on-surface-variant">
                      Selected: {activeGtoFile.name} · {(activeGtoFile.size / 1024).toFixed(0)} KB
                    </p>
                  )}
                  <button
                    type="button"
                    className={`${buttonSecondary} w-full`}
                    onClick={uploadActiveGto}
                    disabled={!activeGtoFile || gtoBusy || busy}
                  >
                    <Icon name="upload_file" />
                    {gtoBusy ? 'Uploading…' : 'Upload GTO PDF'}
                  </button>
                </div>
              )}
              {canOperate ? (
                <button type="button" className={`${buttonDanger} w-full`} disabled={busy || gtoBusy} onClick={end}>
                  <Icon name="stop_circle" />
                  {busy ? 'Working…' : 'End active well'}
                </button>
              ) : (
                <Alert kind="info">Your role has read-only access to session status.</Alert>
              )}
            </>
          ) : (
            <EmptyState icon="play_circle" title="Ingestion is stopped">Start A Well to begin data ingestion.</EmptyState>
          )}
          {appState.refreshError && <Alert kind="error">Session status could not be refreshed: {appState.refreshError}</Alert>}
        </Panel>

        <Panel className="p-5 lg:col-span-7">
          {canOperate ? (
            <form className="flex flex-col gap-4" onSubmit={start}>
              <div>
                <p className="font-mono text-mono-sm uppercase tracking-wider text-dark-on-surface-variant">New session</p>
                <h2 className="mt-1 font-headline text-headline-md text-dark-on-surface">Start A Well</h2>
                <p className="mt-1 font-body text-label-lg text-dark-on-surface-variant">
                  Uses the existing configured tags{status?.opc_tag_count != null ? ` (${Number(status.opc_tag_count).toLocaleString()})` : ''}.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
                <Field label="Well name">
                  <input className={inputClasses} required value={form.well_name} onChange={update('well_name')} disabled={isRunning} />
                </Field>
                <Field label="Location">
                  <input className={inputClasses} value={form.location} onChange={update('location')} disabled={isRunning} />
                </Field>
                <Field label="GTO PDF (optional)" className="sm:col-span-2">
                  <input
                    ref={startGtoInput}
                    type="file"
                    accept=".pdf,application/pdf"
                    onChange={chooseGtoFile(setStartGtoFile)}
                    disabled={isRunning || busy}
                    className={inputClasses}
                  />
                  <span className="font-mono text-mono-sm text-dark-on-surface-variant">
                    PDF only · optional · saved in data/gto by well name
                    {startGtoFile ? ` · ${startGtoFile.name}` : ''}
                  </span>
                </Field>
              </div>

              <button
                type="submit"
                className={`${buttonPrimary} w-full`}
                disabled={busy || isRunning || !status || !form.well_name.trim()}
              >
                {busy ? 'Starting…' : !status ? 'Loading ingestion status…' : 'Start well and ingestion'}
              </button>
            </form>
          ) : (
            <EmptyState icon="lock" title="Read-only access">Your account can view session status but cannot start or end wells.</EmptyState>
          )}
        </Panel>
      </div>
    </section>
  );
}
