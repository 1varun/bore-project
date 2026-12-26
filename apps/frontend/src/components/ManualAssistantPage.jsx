import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api, API_BASE, authToken, responseData } from '../api';
import { Alert, EmptyState, Icon, LoadingState, Panel, StatusPill, buttonPrimary, buttonSecondary } from './ui';
import { CopilotChart } from './CopilotPanel';
import RigAiWelcome from './RigAiWelcome';

function topLevelFolder(value) {
  return String(value || '').split(/[\\/]/).map((part) => part.trim()).filter(Boolean)[0] || '';
}

function parseSseBlock(block) {
  let event = 'message';
  const dataLines = [];
  for (const rawLine of block.split('\n')) {
    if (rawLine.startsWith('event:')) event = rawLine.slice(6).trim();
    else if (rawLine.startsWith('data:')) dataLines.push(rawLine.slice(5).trim());
  }
  if (!dataLines.length) return null;
  try {
    return { event, data: JSON.parse(dataLines.join('\n')) };
  } catch {
    return null;
  }
}

function CitationAnswer({ text, sources, onOpenSource }) {
  if (!text) return null;
  const pattern = /\[([^\[\]\n]+?),\s*(?:p\.?|page)\s*(\d+)\]/gi;
  const parts = [];
  let last = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const reference = match[1].trim();
    const page = Number(match[2]);
    const source = sources.find((item) => item.page === page && (item.relative_path === reference || item.manual_name === reference));
    if (source) {
      parts.push(
        <button
          key={`${match.index}-${page}`}
          type="button"
          className="assistant-citation"
          onClick={() => onOpenSource(source)}
          title={`Open ${source.manual_name}, page ${page}`}
        >
          [{reference}, p. {page}]
        </button>,
      );
    } else {
      parts.push(match[0]);
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function SourceCard({ source, index, onOpen }) {
  return (
    <button type="button" className="assistant-source-card" onClick={() => onOpen(source)} title="Open cited manual page">
      <span className="assistant-source-index">{String(index + 1).padStart(2, '0')}</span>
      <span className="min-w-0 flex-1 text-left">
        <strong className="assistant-source-title">{source.manual_name}</strong>
        <span className="assistant-source-meta">{source.category || 'Manuals'} · Page {source.page}</span>
        <span className="assistant-source-snippet">{source.content}</span>
      </span>
      <Icon name="open_in_full" className="assistant-source-open" />
    </button>
  );
}

export default function ManualAssistantPage({ user }) {
  const [status, setStatus] = useState(null);
  const [filters, setFilters] = useState({ categories: [], manuals: [] });
  const [category, setCategory] = useState('');
  const [manualId, setManualId] = useState('');
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pdf, setPdf] = useState(null);
  const abortRef = useRef(null);
  const lastTurnRef = useRef(null);
  const lastScrolledIdRef = useRef(null);

  const loadMeta = async () => {
    try {
      const [statusResult, filterResult] = await Promise.all([
        api('/api/assistant/status'),
        api('/api/assistant/filters'),
      ]);
      setStatus(responseData(statusResult));
      setFilters(responseData(filterResult) || { categories: [], manuals: [] });
    } catch (loadError) {
      setError(loadError.message);
    }
  };

  useEffect(() => {
    if (user) loadMeta();
    return () => abortRef.current?.abort();
  }, [user]);

  useEffect(() => {
    const lastMessage = messages[messages.length - 1];
    if (!lastMessage || lastMessage.id === lastScrolledIdRef.current) return;
    lastScrolledIdRef.current = lastMessage.id;
    lastTurnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [messages]);

  const topLevelCategories = useMemo(() => {
    const folders = new Set((filters.categories || []).map(topLevelFolder).filter(Boolean));
    return Array.from(folders).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [filters.categories]);

  const selectedCategories = useMemo(
    () => (category ? (filters.categories || []).filter((item) => topLevelFolder(item) === category) : []),
    [category, filters.categories],
  );

  const filteredManuals = useMemo(
    () => (category ? filters.manuals.filter((manual) => topLevelFolder(manual.category) === category) : filters.manuals),
    [category, filters.manuals],
  );

  const patchMessage = (id, patch) => {
    setMessages((current) => current.map((message) => (
      message.id === id ? { ...message, ...(typeof patch === 'function' ? patch(message) : patch) } : message
    )));
  };

  const openSource = async (source) => {
    try {
      setError('');
      const result = await api(`/api/assistant/documents/${encodeURIComponent(source.id)}/ticket`, { method: 'POST' });
      const data = responseData(result);
      setPdf({
        url: `${API_BASE}${data.url}#page=${source.page}`,
        title: `${source.manual_name} · page ${source.page}`,
      });
    } catch (openError) {
      setError(openError.message);
    }
  };

  const stopAnswer = () => {
    abortRef.current?.abort();
  };

  const clearChat = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setMessages([]);
    setQuestion('');
    setError('');
    setPdf(null);
    lastScrolledIdRef.current = null;
  };

  const ask = async (overrideQuestion = null) => {
    const prompt = (overrideQuestion ?? question).trim();
    if (!prompt || busy) return;
    setError('');
    setQuestion('');
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const newMessage = {
      id, question: prompt, answer: '', sources: [], retrieval: null, chart: null, route: null, state: 'searching', error: '',
    };
    setMessages((current) => [...current, newMessage]);
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const token = authToken();
      const response = await fetch(`${API_BASE}/api/copilot/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          messages: [{ role: 'user', content: prompt }],
          categories: selectedCategories,
          doc_ids: manualId ? [manualId] : [],
          top_k: 6,
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        let detail = `RigAI request failed (${response.status}).`;
        try {
          const body = await response.json();
          detail = body.detail || body.error || detail;
        } catch { /* keep generic detail */ }
        if (response.status === 401) {
          window.localStorage.removeItem('boreline.auth.token');
          window.dispatchEvent(new Event('boreline-auth-expired'));
        }
        throw new Error(detail);
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finished = false;
      while (!finished) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary;
        while ((boundary = buffer.indexOf('\n\n')) >= 0) {
          const event = parseSseBlock(buffer.slice(0, boundary));
          buffer = buffer.slice(boundary + 2);
          if (!event) continue;
          if (event.event === 'plan') {
            patchMessage(id, { route: event.data.route });
          } else if (event.event === 'retrieval') {
            patchMessage(id, {
              sources: event.data.sources || [],
              retrieval: event.data,
              state: (event.data.sources || []).length ? 'generating' : 'empty',
            });
          } else if (event.event === 'token') {
            patchMessage(id, (message) => ({ answer: message.answer + (event.data.text || ''), state: 'generating' }));
          } else if (event.event === 'chart') {
            patchMessage(id, { chart: event.data });
          } else if (event.event === 'done') {
            finished = true;
            patchMessage(id, (message) => ({
              answer: event.data.answer || message.answer,
              state: event.data.empty && !message.answer && !message.chart ? 'empty' : 'done',
            }));
          } else if (event.event === 'error') {
            finished = true;
            patchMessage(id, { state: 'error', error: event.data.message || 'RigAI request failed.' });
          }
        }
      }
    } catch (requestError) {
      if (requestError.name === 'AbortError') {
        patchMessage(id, { state: 'stopped' });
      } else {
        setError(requestError.message);
        patchMessage(id, { state: 'error', error: requestError.message });
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  if (!user) return <EmptyState icon="menu_book" title="RigAI Assistant">Sign in to ask questions about rig data and manuals.</EmptyState>;

  const index = status?.index;
  const models = status?.models;
  const answerReady = Boolean(models?.answer_model_available && models?.embedding_model_available);
  const generating = messages.some((message) => message.state === 'generating');

  return (
    <section className="assistant-page flex min-h-0 flex-1 flex-col gap-3">
      <div className="assistant-status-strip">
        <div className="assistant-status-main">
          <span className="assistant-status-icon"><Icon name="menu_book" /></span>
          <div>
            <strong>RigAI Assistant</strong>
            <span>{index ? `${index.documents} manuals · ${index.total_pages.toLocaleString()} pages · ${index.total_chunks.toLocaleString()} indexed passages` : 'Loading manual index…'}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill kind={answerReady ? 'good' : 'unknown'}>{answerReady ? 'MODELS READY' : 'MODEL SETUP PENDING'}</StatusPill>
          <button type="button" className={buttonSecondary} onClick={clearChat} disabled={!messages.length && !busy} title="Clear Chat"><Icon name="delete_sweep" />Clear Chat</button>
          <button type="button" className={buttonSecondary} onClick={loadMeta} title="Refresh assistant status"><Icon name="refresh" />Refresh</button>
        </div>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      <div className="assistant-layout">
        <Panel className="assistant-chat-panel flex min-w-0 flex-col gap-3 p-4">
          <div className="assistant-chat-head">
            <div>
              <span className="energy-panel-kicker">Rig data + manuals</span>
              <h3 className="font-title text-title-lg text-dark-on-surface">Ask RigAI About Drilling Data Or Manuals</h3>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {generating && (
                <span className="assistant-stream-indicator" role="status" aria-live="polite">
                  <span className="assistant-spinner" />
                  AI is responding…
                </span>
              )}
              <span className="assistant-session-note"><Icon name="history" /> Browser-session questions only</span>
            </div>
          </div>

          <div className="assistant-composer">
            <div className="assistant-filters">
              <select aria-label="Filter manuals by folder or system" value={category} onChange={(event) => { setCategory(event.target.value); setManualId(''); }}>
                <option value="">All folders / systems</option>
                {topLevelCategories.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
              <select aria-label="Filter by manual" value={manualId} onChange={(event) => setManualId(event.target.value)}>
                <option value="">All manuals</option>
                {filteredManuals.map((manual) => <option key={manual.id} value={manual.id}>{manual.relative_path}</option>)}
              </select>
              {!answerReady && <span className="assistant-model-note">Ollama models are not installed yet — retrieval works, answer generation is pending.</span>}
            </div>
            <div className="assistant-input-row">
              <textarea
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); ask(); } }}
                placeholder="Ask about rig data, service intervals, torque settings, procedures, faults…"
                rows={2}
                disabled={busy}
                aria-label="Ask RigAI about rig data or manuals"
              />
              {busy ? (
                <button type="button" className={buttonSecondary} onClick={stopAnswer}><Icon name="stop_circle" />Stop</button>
              ) : (
                <button type="button" className={buttonPrimary} onClick={() => ask()} disabled={!question.trim()}><Icon name="send" />Ask</button>
              )}
            </div>
            <p className="assistant-disclaimer"><Icon name="info" />Fast data answers use rig telemetry; manual answers cite indexed pages. Verify safety-critical details.</p>
          </div>

          <div className="assistant-messages">
            {!messages.length ? (
              <RigAiWelcome busy={busy} onAsk={ask} />
            ) : messages.map((message, messageIndex) => (
              <article
                className="assistant-turn"
                key={message.id}
                ref={messageIndex === messages.length - 1 ? lastTurnRef : null}
              >
                <div className="assistant-question"><Icon name="person" /><span>{message.question}</span></div>
                <div className="assistant-answer">
                  {message.state === 'searching' && <div className="assistant-progress"><span className="assistant-spinner" />Searching manual passages…</div>}
                  {message.state === 'generating' && <div className="assistant-progress assistant-progress-generating"><span className="assistant-spinner" />AI is responding…</div>}
                  {message.answer && <div className="assistant-answer-text"><CitationAnswer text={message.answer} sources={message.sources} onOpenSource={openSource} /></div>}
                    {message.chart && <CopilotChart chart={message.chart} />}
                  {message.state === 'empty' && <Alert kind="info">No data or manual passages matched. Try different keywords or a time range.</Alert>}
                  {message.state === 'error' && <Alert kind="error">{message.error}</Alert>}
                  {message.state === 'stopped' && <Alert kind="info">Answer stopped. Retrieved sources remain available below.</Alert>}
                  {message.retrieval && message.retrieval.retrieval_mode === 'keyword' && message.retrieval.embedding_error && (
                    <p className="assistant-mode-note">Semantic search unavailable — showing keyword matches only.</p>
                  )}
                  {message.sources.length > 0 && (
                    <div className="assistant-sources">
                      <div className="assistant-sources-head"><span>Sources</span><span>{message.sources.length} retrieved</span></div>
                      {message.sources.map((source, index) => (
                        <SourceCard key={`${source.id}-${source.page}-${index}`} source={source} index={index} onOpen={openSource} />
                      ))}
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>

        </Panel>

        <aside className="assistant-side flex min-w-0 flex-col gap-3">
          <Panel className="assistant-index-card flex flex-col gap-3 p-4">
            <div className="energy-panel-heading"><span className="energy-panel-kicker">Index health</span><h3 className="font-title text-title-lg text-dark-on-surface">Manual Library</h3></div>
            {status ? (
              <>
                <div className="assistant-index-grid">
                  <span><strong>{index.searchable_documents}</strong> searchable</span>
                  <span><strong>{index.total_chunks.toLocaleString()}</strong> passages</span>
                  <span><strong>{index.embedded_chunks.toLocaleString()}</strong> embedded</span>
                  <span><strong>{index.zero_chunk_documents}</strong> zero-chunk</span>
                </div>
                <div className="assistant-model-state">
                  <span className={`assistant-dot ${models.ollama_reachable ? 'is-on' : 'is-off'}`} />
                  <span>{models.ollama_reachable ? 'Ollama reachable' : 'Ollama offline'}</span>
                  <span className="assistant-model-sep">·</span>
                  <span>{answerReady ? 'Answer model ready' : 'Models pending setup'}</span>
                </div>
                <p className="assistant-index-note">{index.empty_pages.toLocaleString()} pages had no extractable text. Scanned/drawing-only PDFs are not searchable.</p>
              </>
            ) : <LoadingState label="Reading manual index…" />}
          </Panel>
          <Panel className="assistant-side-card flex flex-col gap-2 p-4">
            <span className="energy-panel-kicker">Good to know</span>
            <p>Search combines keyword matching with semantic embeddings from all indexed manual passages.</p>
            <p>Open a source to view the PDF at the cited page. Manuals never leave the project server.</p>
          </Panel>
        </aside>
      </div>

      {pdf && (
        <div className="assistant-pdf-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setPdf(null); }}>
          <section className="assistant-pdf-drawer" role="dialog" aria-modal="true" aria-label={pdf.title}>
            <header className="assistant-pdf-head">
              <div className="min-w-0"><span className="energy-panel-kicker">Cited manual</span><strong>{pdf.title}</strong></div>
              <button type="button" className={buttonSecondary} onClick={() => setPdf(null)}><Icon name="close" />Close</button>
            </header>
            <iframe title={pdf.title} src={pdf.url} className="assistant-pdf-frame" />
          </section>
        </div>
      )}
    </section>
  );
}
