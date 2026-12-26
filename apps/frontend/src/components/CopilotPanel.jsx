import React, { useEffect, useRef, useState } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import { api, API_BASE, authToken, responseData } from '../api';
import { formatDateTime, formatNumber } from '../lib/format';
import { Alert, Icon, StatusPill, buttonPrimary, buttonSecondary } from './ui';
import RigAiWelcome from './RigAiWelcome';

echarts.use([LineChart, GridComponent, TooltipComponent, SVGRenderer]);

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

function CitationText({ text, sources, onOpenSource }) {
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

export function CopilotChart({ chart }) {
  if (!chart) return null;
  if (chart.type === 'number') {
    return (
      <div className="copilot-number-chart" style={{ '--copilot-chart-color': chart.color || '#65C7EB' }}>
        <span className="copilot-chart-label">{chart.title}</span>
        <strong>{chart.display || '—'}<small>{chart.unit || ''}</small></strong>
      </div>
    );
  }
  const points = chart.series || [];
  if (!points.length) {
    return <div className="copilot-chart-empty">No chart data was found for this range.</div>;
  }
  const dates = points.map((point) => Date.parse(point.time)).filter(Number.isFinite);
  const span = dates.length ? Math.max(...dates) - Math.min(...dates) : 0;
  const color = chart.color || '#65C7EB';
  const integer = Boolean(chart.integer);
  const option = {
    animation: false,
    grid: { left: 48, right: 16, top: 18, bottom: 28 },
    tooltip: {
      trigger: 'axis',
      formatter: (items) => {
        const item = items?.[0];
        if (!item) return '';
        return `${formatDateTime(item.value[0])}<br/><strong>${formatNumber(item.value[1], integer ? 0 : 2)} ${chart.unit || ''}</strong> ${chart.title || ''}`;
      },
    },
    xAxis: {
      type: 'time',
      axisLabel: {
        color: '#8fa0b5', fontSize: 9, fontFamily: 'Geist Mono, monospace', hideOverlap: true,
        formatter: (value) => new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }),
      },
      axisLine: { lineStyle: { color: '#304155' } },
      axisTick: { show: false },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      scale: true,
      axisLabel: { color: '#8fa0b5', fontSize: 9, fontFamily: 'Geist Mono, monospace', formatter: (value) => formatNumber(value, integer ? 0 : 1) },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: '#223144', type: 'dashed' } },
    },
    series: [{
      name: chart.title,
      type: 'line',
      smooth: 0.18,
      showSymbol: points.length === 1,
      symbolSize: 5,
      data: points.map((point) => [point.time, point.value]),
      lineStyle: { width: 2, color },
      itemStyle: { color },
      areaStyle: { color, opacity: 0.12 },
    }],
  };
  return (
    <div className="copilot-chart">
      <div className="copilot-chart-head">
        <strong>{chart.title}</strong>
        {chart.subtitle && <span>{chart.subtitle}</span>}
      </div>
      <ReactEChartsCore
        echarts={echarts}
        option={option}
        style={{ height: 220, width: '100%' }}
        opts={{ renderer: 'svg' }}
        notMerge
        lazyUpdate
      />
    </div>
  );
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

export default function CopilotPanel({ open, onClose, user, onLogin }) {
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pdf, setPdf] = useState(null);
  const abortRef = useRef(null);
  const messagesRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) window.setTimeout(() => inputRef.current?.focus(), 100);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === 'Escape' && !pdf) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, pdf, onClose]);

  const showLatestTurnTop = () => {
    const container = messagesRef.current;
    if (!container) return;
    const turns = container.querySelectorAll('.copilot-turn');
    const latestTurn = turns[turns.length - 1];
    if (!latestTurn) {
      container.scrollTop = 0;
      return;
    }
    const tail = container.querySelector('.copilot-message-tail');
    if (tail) {
      const room = Math.max(0, container.clientHeight - latestTurn.getBoundingClientRect().height - 12);
      tail.style.height = `${room}px`;
    }
    const containerTop = container.getBoundingClientRect().top;
    const turnTop = latestTurn.getBoundingClientRect().top;
    container.scrollTop = Math.max(0, container.scrollTop + turnTop - containerTop - 4);
  };

  useEffect(() => {
    if (!open) return undefined;
    const frame = window.requestAnimationFrame(showLatestTurnTop);
    return () => window.cancelAnimationFrame(frame);
  }, [open, messages.length]);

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
      setPdf({ url: `${API_BASE}${data.url}#page=${source.page}`, title: `${source.manual_name} · page ${source.page}` });
    } catch (openError) {
      setError(openError.message);
    }
  };

  const ask = async (promptValue) => {
    const prompt = (promptValue ?? question).trim();
    if (!prompt || busy || !user) return;
    const token = authToken();
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setError('');
    setQuestion('');
    setMessages((current) => [...current, {
      id, question: prompt, answer: '', sources: [], chart: null,
      state: 'searching', error: '', route: null,
    }]);
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await fetch(`${API_BASE}/api/copilot/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          messages: [
            ...messages.slice(-8).flatMap((message) => [
              { role: 'user', content: message.question },
              ...(message.answer ? [{ role: 'assistant', content: message.answer }] : []),
            ]),
            { role: 'user', content: prompt },
          ],
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        let detail = `RigAI request failed (${response.status}).`;
        try {
          const body = await response.json();
          detail = body.detail || body.error || detail;
        } catch { /* keep generic detail */ }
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
      patchMessage(id, (message) => (message.state === 'searching' || message.state === 'generating' ? { state: 'done' } : message));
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

  const stop = () => {
    abortRef.current?.abort();
  };

  if (!open) return null;

  return (
    <aside className="copilot-drawer is-open" aria-label="RigAI">
      <header className="copilot-drawer-head">
        <div className="copilot-header-top">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/logo.png"
              alt=""
              aria-hidden="true"
              className="h-9 w-9 shrink-0 rounded border border-dark-outline-variant object-cover"
            />
            <strong>RigAI</strong>
          </div>
          <div className="copilot-header-actions">
            <button
              type="button"
              className="copilot-clear-button"
              title="Clear Chat"
              aria-label="Clear Chat"
              disabled={!messages.length && !busy}
              onClick={() => {
                abortRef.current?.abort();
                abortRef.current = null;
                setBusy(false);
                setMessages([]);
                setError('');
                setPdf(null);
                setQuestion('');
              }}
            >
              Clear Chat
            </button>
            <button type="button" className="copilot-icon-button copilot-close-button" title="Close Window" aria-label="Close Window" onClick={onClose}>
              <span>Close Window</span>
            </button>
          </div>
        </div>
      </header>

      <div className="copilot-chat-body">
        {!user ? (
          <div className="copilot-signin">
            <Icon name="lock" />
            <strong>Sign in to ask the rig</strong>
            <p>RigAI can search equipment manuals and query live rig data. Sign in to continue.</p>
            <button type="button" className={buttonSecondary} onClick={onLogin}>Sign in</button>
          </div>
        ) : (
          <>
            {error && <Alert kind="error">{error}</Alert>}
            <div className="assistant-messages copilot-messages" ref={messagesRef}>
              {!messages.length ? (
                <RigAiWelcome busy={busy} onAsk={ask} />
              ) : messages.map((message) => (
                <article className="assistant-turn copilot-turn" key={message.id}>
                  <div className="assistant-question"><Icon name="person" /><span>{message.question}</span></div>
                  <div className="assistant-answer">
                    {(message.state === 'searching' || message.state === 'generating') && !message.answer && (
                      <div className="assistant-progress"><span className="assistant-spinner" />{message.route === 'data' ? 'Fetching rig data…' : 'Searching manuals and rig data…'}</div>
                    )}
                    {message.answer && (
                      <div className="assistant-answer-text">
                        <CitationText text={message.answer} sources={message.sources} onOpenSource={openSource} />
                      </div>
                    )}
                    {message.chart && <CopilotChart chart={message.chart} />}
                    {message.state === 'empty' && !message.chart && <Alert kind="info">No data matched this question. Try a metric and time range, for example “SPM trend for last 30 min”.</Alert>}
                    {message.state === 'error' && <Alert kind="error">{message.error}</Alert>}
                    {message.state === 'stopped' && <Alert kind="info">Answer stopped. Retrieved data or sources remain available above.</Alert>}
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
              {messages.length > 0 && <div className="copilot-message-tail" aria-hidden="true" />}
            </div>
            <div className="assistant-composer copilot-composer">
              <div className="assistant-input-row">
                <textarea
                  ref={inputRef}
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); ask(); } }}
                  placeholder="Ask about rig data or manuals…"
                  rows={2}
                  disabled={busy}
                  aria-label="Ask RigAI"
                />
                {busy ? (
                  <button type="button" className={buttonSecondary} onClick={stop}><Icon name="stop_circle" />Stop</button>
                ) : (
                  <button type="button" className={`${buttonPrimary} copilot-ask-button`} onClick={() => ask()} disabled={!question.trim()}><Icon name="send" />Ask</button>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {pdf && (
        <div className="assistant-pdf-backdrop copilot-pdf-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setPdf(null); }}>
          <section className="assistant-pdf-drawer" role="dialog" aria-modal="true" aria-label={pdf.title}>
            <header className="assistant-pdf-head">
              <div className="min-w-0"><span className="energy-panel-kicker">Cited manual</span><strong>{pdf.title}</strong></div>
              <button type="button" className={buttonSecondary} onClick={() => setPdf(null)}><Icon name="close" />Close</button>
            </header>
            <iframe title={pdf.title} src={pdf.url} className="assistant-pdf-frame" />
          </section>
        </div>
      )}
    </aside>
  );
}
