import React, { useEffect, useState } from 'react';
import { api, responseData } from '../api';
import { Alert, Icon, LoadingState, Panel, StatusPill, buttonPrimary, buttonSecondary } from './ui';
import { isPrivilegedAdmin } from '../lib/privilegedAdmin';

export default function ManualAdminPage({ user }) {
  const isPrivilegedAdminUser = isPrivilegedAdmin(user);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState('');
  const [starting, setStarting] = useState(false);

  const load = async () => {
    try {
      const result = await api('/api/assistant/admin/status');
      setData(responseData(result));
      setActionError('');
    } catch (error) {
      setActionError(error.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isPrivilegedAdminUser) return undefined;
    load();
    const timer = window.setInterval(load, 3000);
    return () => window.clearInterval(timer);
  }, [isPrivilegedAdminUser]);

  const startIndex = async (force) => {
    if (force && !window.confirm('Rebuild the entire manual index? Every PDF will be reprocessed and embedded again.')) return;
    setStarting(true);
    setActionError('');
    try {
      await api('/api/assistant/admin/index', {
        method: 'POST',
        body: JSON.stringify({ force }),
      });
      await load();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setStarting(false);
    }
  };

  if (!isPrivilegedAdminUser) {
    return <Alert kind="error">Rig AI Assistant Admin is available only to the varun or aboveall administrator accounts.</Alert>;
  }
  if (loading && !data) return <LoadingState label="Reading Rig AI Assistant status…" />;

  const index = data?.index;
  const models = data?.models;
  const job = data?.job || {};
  const running = job.status === 'running';
  const embeddingReady = Boolean(models?.embedding_model_available);
  const answerReady = Boolean(models?.answer_model_available);
  const modelsReady = embeddingReady && answerReady;

  return (
    <section className="assistant-admin-page flex min-h-0 flex-1 flex-col gap-3">
      <div className="assistant-status-strip">
        <div className="assistant-status-main">
          <span className="assistant-status-icon"><Icon name="settings_suggest" /></span>
          <div>
            <strong>Rig AI Assistant Admin</strong>
            <span>Index maintenance and local model readiness</span>
          </div>
        </div>
        <StatusPill kind={modelsReady ? 'good' : 'unknown'}>{modelsReady ? 'READY' : 'MODEL SETUP NEEDED'}</StatusPill>
      </div>

      {actionError && <Alert kind="error">{actionError}</Alert>}

      <div className="assistant-admin-grid">
        <Panel className="assistant-admin-card flex flex-col gap-3 p-4">
          <div className="energy-panel-heading"><span className="energy-panel-kicker">Index health</span><h3 className="font-title text-title-lg text-dark-on-surface">Manual Library coverage</h3></div>
          {index ? (
            <div className="assistant-admin-metrics">
              <span><strong>{index.documents}</strong><small>manuals</small></span>
              <span><strong>{index.searchable_documents}</strong><small>searchable</small></span>
              <span><strong>{index.total_pages.toLocaleString()}</strong><small>pages</small></span>
              <span><strong>{index.total_chunks.toLocaleString()}</strong><small>passages</small></span>
              <span><strong>{index.embedded_chunks.toLocaleString()}</strong><small>embedded</small></span>
              <span><strong>{index.zero_chunk_documents}</strong><small>zero-chunk</small></span>
            </div>
          ) : <p>No index status available.</p>}
          {index && (
            <p className="assistant-admin-note">
              Embedding model: <code>{index.embedding_model || 'not recorded'}</code> · {index.categories} manual folders ·
              {' '}{index.empty_pages.toLocaleString()} pages without extractable text · {index.duplicate_manual_names} duplicate manual names.
            </p>
          )}
        </Panel>

        <Panel className="assistant-admin-card flex flex-col gap-3 p-4">
          <div className="energy-panel-heading"><span className="energy-panel-kicker">Local models</span><h3 className="font-title text-title-lg text-dark-on-surface">Ollama Readiness</h3></div>
          <div className="assistant-admin-model-list">
            <div><span className={`assistant-dot ${models?.ollama_reachable ? 'is-on' : 'is-off'}`} />Ollama service <strong>{models?.ollama_reachable ? 'reachable' : 'offline'}</strong></div>
            <div><span className={`assistant-dot ${embeddingReady ? 'is-on' : 'is-off'}`} />Embedding model <code>{models?.embedding_model || 'nomic-embed-text'}</code> <strong>{embeddingReady ? 'ready' : 'missing'}</strong></div>
            <div><span className={`assistant-dot ${answerReady ? 'is-on' : 'is-off'}`} />Answer model <code>{models?.answer_model || 'llama3.2'}</code> <strong>{answerReady ? 'ready' : 'missing'}</strong></div>
          </div>
          {!modelsReady && (
            <div className="assistant-admin-setup">
              <strong>When server internet is available</strong>
              <code>docker compose up -d ollama</code>
              <code>docker compose exec ollama ollama pull nomic-embed-text</code>
              <code>docker compose exec ollama ollama pull llama3.2</code>
              <span>Then refresh this page and run Index / update if needed.</span>
            </div>
          )}
        </Panel>
      </div>

      <Panel className="assistant-admin-card flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="energy-panel-heading">
            <span className="energy-panel-kicker">Index operations</span>
            <h3 className="font-title text-title-lg text-dark-on-surface">Update Indexed Manuals</h3>
            <p className="assistant-admin-note">Incremental skips unchanged PDFs. Rebuild reprocesses every manual and embedding.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={buttonSecondary} onClick={() => startIndex(false)} disabled={running || starting || !embeddingReady || !models?.ollama_reachable}>
              <Icon name="sync" />Index / update
            </button>
            <button type="button" className={buttonPrimary} onClick={() => startIndex(true)} disabled={running || starting || !embeddingReady || !models?.ollama_reachable}>
              <Icon name="rebuild" />Rebuild entire index
            </button>
          </div>
        </div>
        <div className="assistant-admin-job">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span><span className={`assistant-dot ${running ? 'is-busy' : job.status === 'failed' ? 'is-off' : job.status === 'completed' ? 'is-on' : ''}`} />Job status: <strong>{job.status || 'idle'}</strong>{job.force ? ' · full rebuild' : ''}</span>
            <span>{running ? `${job.progress || 0}%` : job.finished_at ? `Finished ${job.finished_at}` : ''}</span>
          </div>
          {running && (
            <>
              <div className="assistant-admin-progress"><span style={{ width: `${Math.min(100, Math.max(0, job.progress || 0))}%` }} /></div>
              <p className="assistant-admin-note">{job.current || 0}/{job.total || 0} · {job.filename || 'Scanning manuals…'}</p>
            </>
          )}
          {job.error && <Alert kind="error">Index job failed: {job.error}</Alert>}
          {job.result && (
            <p className="assistant-admin-note">Indexed {job.result.indexed} · skipped {job.result.skipped} · removed {job.result.removed} · empty pages {job.result.empty_pages} · garbled pages {job.result.garbled_pages}.</p>
          )}
        </div>
      </Panel>

      <Panel className="assistant-admin-card flex min-h-0 flex-1 flex-col gap-3 p-4">
        <div className="energy-panel-heading"><span className="energy-panel-kicker">Unsearchable material</span><h3 className="font-title text-title-lg text-dark-on-surface">Zero-Chunk Manuals</h3></div>
        <p className="assistant-admin-note">These PDFs contain no extractable text passages (typically scanned or drawing-only documents). The assistant cannot answer from them until OCR is added.</p>
        <div className="assistant-admin-zero-list">
          {(data?.zero_chunk_manuals || []).map((item) => (
            <div key={item.relative_path} className="assistant-admin-zero-row">
              <span className="min-w-0"><strong>{item.manual_name}</strong><small>{item.category || 'Manuals'}</small></span>
              <span>{item.page_count} pages · {item.empty_pages} empty · {item.garbled_pages} garbled</span>
            </div>
          ))}
          {!data?.zero_chunk_manuals?.length && <p>All indexed manuals have searchable passages.</p>}
        </div>
      </Panel>
    </section>
  );
}
