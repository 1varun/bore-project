import React, { useState, useRef, useEffect } from 'react';
import htm from 'htm';
import { constrainDiagramPan } from './diagramPan.js';

const html = htm.bind(React.createElement);

const LINE_IDLE = '#475569';
const LINE_PRESSURE = '#f59e0b';
const LINE_HIGH = '#ef4444';
const LINE_RETURN = '#38bdf8';

function Pipe({ d, active, returnActive, highPressure, dashed = false }) {
  const stroke = highPressure ? LINE_HIGH : active ? LINE_PRESSURE : returnActive ? LINE_RETURN : LINE_IDLE;
  const isFlowing = active || returnActive;
  return html`
    <g>
      <path
        d=${d}
        fill="none"
        stroke=${stroke}
        strokeWidth=${isFlowing ? '2.8' : '1.6'}
        strokeDasharray=${dashed && !isFlowing ? '5 4' : undefined}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      ${isFlowing &&
      html`
        <path
          d=${d}
          fill="none"
          stroke=${highPressure ? '#fecaca' : active ? '#fef08a' : '#bae6fd'}
          strokeWidth="1.8"
          strokeDasharray="7 9"
          className="flow-animate"
          strokeLinejoin="round"
        />
      `}
    </g>
  `;
}

function ClampSection({
  x,
  y,
  w = 104,
  tagA,
  tagB,
  flowA = '10L/lim.8',
  flowB = '10L/lim.6.5',
  reliefA = '210b',
  reliefB = '100b',
  title,
  telemetry,
  selectedTag,
  onSelectTag,
  onToggleSov,
  simMode,
}) {
  const onA = Boolean(telemetry.sov[tagA]);
  const onB = Boolean(telemetry.sov[tagB]);
  const selA = selectedTag === tagA;
  const selB = selectedTag === tagB;

  return html`
    <g transform=${`translate(${x}, ${y})`}>
      <rect x="0" y="0" width=${w} height="162" rx="4" fill="#0f172a" stroke="#334155" strokeWidth="1.1" />
      <text x=${w / 2} y="-7" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontWeight="700" fontFamily="monospace">
        ${title}
      </text>

      <!-- Ports A & B -->
      <circle cx="28" cy="0" r="3" fill=${onA ? LINE_PRESSURE : '#64748b'} />
      <circle cx=${w - 28} cy="0" r="3" fill=${onB ? LINE_PRESSURE : '#64748b'} />
      <text x="19" y="11" fill="#cbd5e1" fontSize="8.5" fontFamily="monospace">A</text>
      <text x=${w - 22} y="11" fill="#cbd5e1" fontSize="8.5" fontFamily="monospace">B</text>
      <text x="6" y="21" fill="#64748b" fontSize="7" fontFamily="monospace">${flowA}</text>
      <text x=${w - 6} y="21" textAnchor="end" fill="#64748b" fontSize="7" fontFamily="monospace">${flowB}</text>

      <!-- Secondary Reliefs -->
      <rect x="10" y="26" width=${w - 20} height="16" rx="2" fill="#1e293b" stroke="#475569" strokeWidth="0.9" />
      <text x=${w / 2} y="37" textAnchor="middle" fill="#94a3b8" fontSize="7.3" fontFamily="monospace">
        A:${reliefA} | B:${reliefB}
      </text>

      <!-- 4/3 Directional Spool Symbol -->
      <g transform=${`translate(${(w - 50) / 2}, 48)`}>
        <rect x="0" y="0" width="50" height="54" fill="#020617" stroke="#64748b" strokeWidth="1.1" />
        <line x1="0" y1="18" x2="50" y2="18" stroke="#475569" strokeWidth="0.8" />
        <line x1="0" y1="36" x2="50" y2="36" stroke="#475569" strokeWidth="0.8" />
        <!-- A energized -->
        <line x1="12" y1="15" x2="12" y2="3" stroke=${onA ? '#22c55e' : '#64748b'} strokeWidth="1.4" />
        <line x1="38" y1="3" x2="38" y2="15" stroke=${onA ? '#38bdf8' : '#64748b'} strokeWidth="1.4" />
        <!-- Center neutral -->
        <line x1="12" y1="21" x2="12" y2="27" stroke="#64748b" strokeWidth="1.3" />
        <line x1="38" y1="21" x2="38" y2="27" stroke="#64748b" strokeWidth="1.3" />
        <line x1="8" y1="27" x2="16" y2="27" stroke="#64748b" strokeWidth="1.3" />
        <line x1="34" y1="27" x2="42" y2="27" stroke="#64748b" strokeWidth="1.3" />
        <!-- B energized -->
        <line x1="12" y1="51" x2="38" y2="39" stroke=${onB ? '#22c55e' : '#64748b'} strokeWidth="1.4" />
        <line x1="38" y1="51" x2="12" y2="39" stroke=${onB ? '#38bdf8' : '#64748b'} strokeWidth="1.4" />
      </g>

      <!-- SOV A (Close) -->
      <g
        transform="translate(5, 110)"
        style=${{ cursor: 'pointer' }}
        onMouseDown=${(e) => e.stopPropagation()}
        onClick=${(e) => {
          e.stopPropagation();
          onSelectTag(tagA, 'SOV');
          if (simMode) onToggleSov(tagA);
        }}
      >
        <rect
          width=${w - 10}
          height="21"
          rx="3.5"
          fill=${onA ? '#14532d' : '#1e293b'}
          stroke=${selA ? '#38bdf8' : onA ? '#22c55e' : '#475569'}
          strokeWidth=${selA ? '2' : '1.1'}
        />
        <circle cx="9" cy="10.5" r="3.4" fill=${onA ? '#22c55e' : '#475569'} />
        <text x="17" y="14" fill=${onA ? '#dcfce7' : '#cbd5e1'} fontSize="9.2" fontWeight="700" fontFamily="monospace">${tagA}</text>
        <text x=${w - 15} y="14" textAnchor="end" fill=${onA ? '#4ade80' : '#64748b'} fontSize="7.5" fontWeight="700" fontFamily="monospace">
          ${onA ? 'ON' : 'CLS'}
        </text>
      </g>

      <!-- SOV B (Open) -->
      <g
        transform="translate(5, 135)"
        style=${{ cursor: 'pointer' }}
        onMouseDown=${(e) => e.stopPropagation()}
        onClick=${(e) => {
          e.stopPropagation();
          onSelectTag(tagB, 'SOV');
          if (simMode) onToggleSov(tagB);
        }}
      >
        <rect
          width=${w - 10}
          height="21"
          rx="3.5"
          fill=${onB ? '#14532d' : '#1e293b'}
          stroke=${selB ? '#38bdf8' : onB ? '#22c55e' : '#475569'}
          strokeWidth=${selB ? '2' : '1.1'}
        />
        <circle cx="9" cy="10.5" r="3.4" fill=${onB ? '#22c55e' : '#475569'} />
        <text x="17" y="14" fill=${onB ? '#dcfce7' : '#cbd5e1'} fontSize="9.2" fontWeight="700" fontFamily="monospace">${tagB}</text>
        <text x=${w - 15} y="14" textAnchor="end" fill=${onB ? '#4ade80' : '#64748b'} fontSize="7.5" fontWeight="700" fontFamily="monospace">
          ${onB ? 'ON' : 'OPN'}
        </text>
      </g>
    </g>
  `;
}

function SingleSovBadge({ x, y, w = 104, h = 30, tag, label, active, selectedTag, onSelectTag, onToggleSov, simMode, warnActive = false }) {
  const isSelected = selectedTag === tag;
  const fill = active ? (warnActive ? '#451a03' : '#14532d') : '#1e293b';
  const stroke = isSelected ? '#38bdf8' : active ? (warnActive ? '#f59e0b' : '#22c55e') : '#475569';
  const dot = active ? (warnActive ? '#f59e0b' : '#22c55e') : '#64748b';
  const stateCol = active ? (warnActive ? '#fcd34d' : '#4ade80') : '#64748b';

  return html`
    <g
      transform=${`translate(${x}, ${y})`}
      style=${{ cursor: 'pointer' }}
      onMouseDown=${(e) => e.stopPropagation()}
      onClick=${(e) => {
        e.stopPropagation();
        onSelectTag(tag, 'SOV');
        if (simMode) onToggleSov(tag);
      }}
    >
      <rect width=${w} height=${h} rx="4" fill=${fill} stroke=${stroke} strokeWidth=${isSelected ? '2' : '1.2'} />
      <circle cx="11" cy=${h / 2} r="4" fill=${dot} />
      <text x="20" y=${h / 2 - 2} fill=${active ? '#f8fafc' : '#e2e8f0'} fontSize="9.5" fontWeight="700" fontFamily="monospace">${tag}</text>
      <text x="20" y=${h / 2 + 9} fill=${active ? '#cbd5e1' : '#94a3b8'} fontSize="7.2" fontFamily="monospace">${label}</text>
      <text x=${w - 7} y=${h / 2 + 3} textAnchor="end" fill=${stateCol} fontSize="8.5" fontWeight="800" fontFamily="monospace">
        ${active ? 'ON' : 'OFF'}
      </text>
    </g>
  `;
}

function PressureSwitchBadge({
  x,
  y,
  w = 96,
  tag,
  active,
  setpoint,
  kind = 'status',
  activeText,
  normalText,
  selectedTag,
  onSelectTag,
  onTogglePs,
  simMode,
}) {
  const isSelected = selectedTag === tag;
  const isFault = kind === 'fault' && active;
  const isTripped = kind !== 'fault' && active;

  const bg = isFault ? '#450a0a' : isTripped ? '#052e16' : '#0f172a';
  const stroke = isSelected ? '#38bdf8' : isFault ? '#ef4444' : isTripped ? '#22c55e' : '#475569';
  const labelColor = isFault ? '#fca5a5' : isTripped ? '#4ade80' : '#64748b';
  const stateText = isFault ? (activeText || 'CLOGGED!') : isTripped ? (activeText || 'TRIPPED') : (normalText || 'NORMAL');

  return html`
    <g
      transform=${`translate(${x}, ${y})`}
      style=${{ cursor: 'pointer' }}
      onMouseDown=${(e) => e.stopPropagation()}
      onClick=${(e) => {
        e.stopPropagation();
        onSelectTag(tag, 'PS');
        if (simMode) onTogglePs(tag);
      }}
    >
      <rect
        width=${w}
        height="32"
        rx="4.5"
        fill=${bg}
        stroke=${stroke}
        strokeWidth=${isSelected ? '2.2' : '1.3'}
        className=${isFault ? 'pulse-alarm' : ''}
      />
      <rect x="5" y="6" width="16" height="20" rx="2" fill="#1e293b" stroke=${stroke} strokeWidth="1" />
      <text x="13" y="19" textAnchor="middle" fill=${stroke} fontSize="7.5" fontWeight="700" fontFamily="monospace">PS</text>
      <text x="26" y="12.5" fill="#e2e8f0" fontSize="8.5" fontWeight="700" fontFamily="monospace">${tag}</text>
      <text x="26" y="25" fill=${labelColor} fontSize="7.8" fontWeight="800" fontFamily="monospace">${stateText}</text>
      ${setpoint &&
      html`
        <text x=${w - 5} y="12.5" textAnchor="end" fill="#64748b" fontSize="7" fontFamily="monospace">${setpoint}</text>
      `}
    </g>
  `;
}

function TempTransducerBadge({ x, y, tag, value, selectedTag, onSelectTag }) {
  const isSelected = selectedTag === tag;
  const val = Number(value || 0);
  const isHigh = val >= 80;
  const isCooling = val >= 70;
  const isHeating = val < 20;
  const border = isSelected ? '#38bdf8' : isHigh ? '#ef4444' : isCooling ? '#f59e0b' : isHeating ? '#38bdf8' : '#22c55e';
  const textCol = isHigh ? '#fca5a5' : isCooling ? '#fde68a' : isHeating ? '#7dd3fc' : '#86efac';

  return html`
    <g
      transform=${`translate(${x}, ${y})`}
      style=${{ cursor: 'pointer' }}
      onMouseDown=${(e) => e.stopPropagation()}
      onClick=${(e) => {
        e.stopPropagation();
        onSelectTag(tag, 'PT');
      }}
    >
      <rect width="124" height="36" rx="5" fill="#0b1120" stroke=${border} strokeWidth=${isSelected ? '2.2' : '1.4'} className=${isHigh ? 'pulse-alarm' : ''} />
      <circle cx="15" cy="18" r="8" fill="#1e293b" stroke=${border} strokeWidth="1.1" />
      <text x="15" y="20.5" textAnchor="middle" fill=${border} fontSize="7.5" fontWeight="700" fontFamily="monospace">TT</text>
      <text x="28" y="13" fill="#94a3b8" fontSize="8.5" fontWeight="700" fontFamily="monospace">${tag}</text>
      <text x="28" y="28" fill=${textCol} fontSize="11.5" fontWeight="800" fontFamily="monospace">${val.toFixed(1)} °C</text>
      <text x="118" y="13" textAnchor="end" fill=${textCol} fontSize="7" fontWeight="700" fontFamily="monospace">
        ${isHigh ? 'HI-ALM' : isCooling ? 'COOL' : isHeating ? 'HEAT' : 'OK'}
      </text>
    </g>
  `;
}

function ClampCylinder({ x, y, w = 136, h = 26, activeClose, activeOpen, flipped = false, label }) {
  const shift = activeClose ? 12 : activeOpen ? -8 : 0;
  const dir = flipped ? -1 : 1;
  const pistonX = flipped ? w * 0.52 - shift : w * 0.48 + shift;
  const rodStart = pistonX + (flipped ? 0 : 9);
  const rodEnd = flipped ? -18 - shift : w + 18 + shift;

  return html`
    <g transform=${`translate(${x}, ${y})`}>
      <rect x="0" y="0" width=${w} height=${h} rx="2" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.4" />
      <rect x=${pistonX} y="3" width="9" height=${h - 6} fill=${activeClose || activeOpen ? '#f59e0b' : '#64748b'} />
      <line x1=${rodStart} y1=${h / 2} x2=${rodEnd} y2=${h / 2} stroke="#cbd5e1" strokeWidth="4" />
      <rect x=${rodEnd - (flipped ? 6 : 0)} y=${h / 2 - 7} width="6" height="14" rx="1" fill="#94a3b8" />
      ${label &&
      html`<text x=${w / 2} y="-6" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">${label}</text>`}
      ${dir === 0 && null}
    </g>
  `;
}

export default function AvphSvgDiagram({
  telemetry,
  selectedTag,
  onSelectTag,
  onToggleSov,
  onTogglePs,
  simMode,
  opcConnected,
  showLabels = true,
}) {
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 });
  const [dragging, setDragging] = useState(false);
  const [exchangerFanOn, setExchangerFanOn] = useState(false);
  const dragRef = useRef(null);
  const canvasRef = useRef(null);

  const svgScale = Math.max(1, transform.scale);
  const contentScale = Math.min(1, transform.scale);

  const updateTransform = (nextTransform) => {
    setTransform((current) => {
      const next = typeof nextTransform === 'function' ? nextTransform(current) : nextTransform;
      return constrainDiagramPan(next, canvasRef.current);
    });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const handleWheel = (event) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const zoomDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        const factor = Math.exp(-zoomDelta * 0.003);
        updateTransform((current) => ({
          ...current,
          scale: Math.min(2.8, Math.max(0.45, current.scale * factor)),
        }));
        return;
      }
      event.preventDefault();
      const horizontalDelta = event.shiftKey ? (event.deltaX || event.deltaY) : event.deltaX;
      const verticalDelta = event.shiftKey ? 0 : event.deltaY;
      canvas.scrollLeft += horizontalDelta;
      canvas.scrollTop += verticalDelta;
    };
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, []);

  const sov = telemetry.sov;
  const pt = telemetry.pt;
  const ps = telemetry.ps;

  const oilTemp = Number(pt.STC20S ?? 45);
  const heaterOn = oilTemp < 20;
  const tempHighAlarm = oilTemp >= 80;

  useEffect(() => {
    if (oilTemp >= 70) setExchangerFanOn(true);
    else if (oilTemp <= 60) setExchangerFanOn(false);
  }, [oilTemp]);

  const cutOffActive = Boolean(sov.Y1AS);
  const hpuPressurized = !cutOffActive;
  const plantActive = ['Y1AS', 'Y2AS', 'Y2BS', 'Y3AS', 'Y3BS', 'Y4AS', 'Y4BS', 'Y5AS', 'Y5BS', 'Y6AS', 'Y6BS'].some((id) => sov[id]);

  const handleMouseDown = (e) => {
    if (e.button !== 0) return;
    setDragging(true);
    dragRef.current = { clientX: e.clientX, clientY: e.clientY };
  };

  const handleMouseMove = (e) => {
    if (!dragRef.current) return;
    const deltaX = e.clientX - dragRef.current.clientX;
    const deltaY = e.clientY - dragRef.current.clientY;
    dragRef.current = { clientX: e.clientX, clientY: e.clientY };
    updateTransform((current) => ({
      ...current,
      x: current.x + deltaX,
      y: current.y + deltaY,
    }));
  };

  const handleMouseUp = () => {
    setDragging(false);
    dragRef.current = null;
  };

  const zoomToPreset = (preset) => {
    if (canvasRef.current) {
      canvasRef.current.scrollLeft = 0;
      canvasRef.current.scrollTop = 0;
    }
    if (preset === 'fit') updateTransform({ x: 0, y: 0, scale: 1 });
    if (preset === 'plant') updateTransform({ x: 20, y: 10, scale: 1.55 });
    if (preset === 'brake') updateTransform({ x: -1850, y: 10, scale: 1.85 });
    if (preset === 'hpu') updateTransform({ x: 10, y: -950, scale: 1.65 });
  };

  return html`
    <div className="w-full h-full bg-slate-950 flex flex-col overflow-hidden select-none rounded-xl border border-slate-800">
      <!-- Top Slim Pan/Zoom & Sheet Selector Toolbar -->
      <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-0.5 bg-slate-900/90 border-b border-slate-800 text-[10px]">
        <div className="flex flex-wrap items-center gap-1">
          <button onClick=${() => updateTransform((t) => ({ ...t, scale: Math.min(2.8, t.scale * 1.08) }))} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono">+</button>
          <button onClick=${() => updateTransform((t) => ({ ...t, scale: Math.max(0.45, t.scale * 0.925) }))} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono">-</button>
          <span className="px-1 text-slate-400 font-mono">${Math.round(transform.scale * 100)}%</span>
          <div className="w-px h-3 bg-slate-700 mx-0.5"></div>
          <button onClick=${() => zoomToPreset('fit')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 font-medium">
            Fit Sheet (50011436)
          </button>
          <button onClick=${() => zoomToPreset('plant')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1">
            <span className=${`w-1.5 h-1.5 rounded-full ${plantActive ? 'bg-emerald-400' : 'bg-slate-600'}`}></span>
            Clamps &amp; Distributor (05)
          </button>
          <button onClick=${() => zoomToPreset('hpu')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1">
            <span className=${`w-1.5 h-1.5 rounded-full ${hpuPressurized ? 'bg-amber-400' : 'bg-slate-600'}`}></span>
            HPU &amp; Cooling (11)
          </button>
        </div>
        <div
          role="status"
          aria-label=${simMode ? 'SIMULATION MODE ACTIVE' : `OPC VALUES READ-ONLY: ${opcConnected ? 'LIVE' : 'DOWN'}`}
          className="ml-auto flex h-5 w-[220px] shrink-0 items-center justify-end gap-1.5 whitespace-nowrap font-mono text-[10px]"
        >
          ${simMode
            ? html`<span className="text-emerald-400">SIMULATION MODE ACTIVE</span>`
            : html`
                <span className="text-sky-300">OPC VALUES • READ-ONLY</span>
                <span className=${`inline-flex items-center gap-1 px-1 py-0 rounded border font-bold ${
                  opcConnected
                    ? 'bg-emerald-950/60 border-emerald-600/60 text-emerald-300'
                    : 'bg-red-950/60 border-red-600/60 text-red-300'
                }`}>
                  <span className=${`w-1.5 h-1.5 rounded-full ${opcConnected ? 'bg-emerald-400' : 'bg-red-400'}`}></span>
                  ${opcConnected ? 'LIVE' : 'DOWN'}
                </span>
              `}
        </div>
      </div>

      <div ref=${canvasRef} data-hydraulic-diagram-viewport className="relative flex-1 min-h-0 overflow-auto">
        <svg
          viewBox="0 0 1380 1240"
          className=${`block ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          style=${{ width: `${svgScale * 100}%`, height: `${svgScale * 100}%`, transition: 'width 160ms ease-in-out, height 160ms ease-in-out' }}
          onMouseDown=${handleMouseDown}
          onMouseMove=${handleMouseMove}
          onMouseUp=${handleMouseUp}
          onMouseLeave=${handleMouseUp}
        >
          <defs>
            <pattern id="avph-grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#0f172a" strokeWidth="1" />
            </pattern>
          </defs>

          <g transform=${`translate(${transform.x / svgScale}, ${transform.y / svgScale}) scale(${contentScale})`}>
            <rect x="0" y="0" width="1380" height="1240" fill="#030712" />
            <rect x="0" y="0" width="1380" height="1240" fill="url(#avph-grid)" />

            <!-- ===================================================================== -->
            <!-- SHEET 1: 50011436 — VERTICAL PIPE HANDLER (HYDRAULIC PLANT)           -->
            <!-- ===================================================================== -->
            <g>
              <rect x="20" y="20" width="1340" height="1195" rx="8" fill="#070d1a" stroke="#1e293b" strokeWidth="2" />
              <text x="38" y="44" fill="#38bdf8" fontSize="13" fontWeight="800" fontFamily="monospace">
                SHEET 50011436 — VERTICAL PIPE HANDLER (AVPH) • HYDRAULIC PLANT
              </text>

              <!-- 1. UPPER CLAMP (2x Ø90xØ40x100) -->
              <rect x="38" y="58" width="510" height="142" rx="6" fill="#0b1120" stroke="#334155" />
              <text x="293" y="77" textAnchor="middle" fill="#e2e8f0" fontSize="11" fontWeight="700" fontFamily="monospace">
                UPPER CLAMP (2x Ø90xØ40x100 • 1/2" SAE 6000)
              </text>

              <!-- Upper Left Half-Clamp -->
              <${ClampCylinder} x=${76} y=${98} w=${136} h=${26} activeClose=${hpuPressurized && sov.Y2AS} activeOpen=${hpuPressurized && sov.Y2BS} label="UPPER LEFT" />
              <rect x="76" y="142" width="46" height="22" rx="3" fill="#0f172a" stroke="#475569" />
              <text x="99" y="156" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">13 CV</text>
              <text x="165" y="156" fill="#64748b" fontSize="7.5" fontFamily="monospace">22 Flange</text>

              <!-- Upper Right Half-Clamp -->
              <${ClampCylinder} x=${370} y=${98} w=${136} h=${26} activeClose=${hpuPressurized && sov.Y5AS} activeOpen=${hpuPressurized && sov.Y5BS} flipped=${true} label="UPPER RIGHT" />
              <rect x="460" y="142" width="46" height="22" rx="3" fill="#0f172a" stroke="#475569" />
              <text x="483" y="156" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">13 CV</text>
              <text x="380" y="156" fill="#64748b" fontSize="7.5" fontFamily="monospace">22 Flange</text>

              <!-- 2. SPINNER CLAMP (Ø32xØ20x70) + Check Valve Block 12 -->
              <rect x="562" y="58" width="320" height="142" rx="6" fill="#0b1120" stroke="#334155" />
              <text x="722" y="77" textAnchor="middle" fill="#e2e8f0" fontSize="10.5" fontWeight="700" fontFamily="monospace">
                SPINNER CLAMP (Ø32xØ20x70 • 3/8" BSPP)
              </text>
              <${ClampCylinder} x=${584} y=${96} w=${124} h=${24} activeClose=${hpuPressurized && sov.Y6AS} activeOpen=${hpuPressurized && sov.Y6BS} />
              <rect x="742" y="92" width="122" height="58" rx="4" fill="#0f172a" stroke="#475569" />
              <text x="803" y="108" textAnchor="middle" fill="#cbd5e1" fontSize="8" fontWeight="700" fontFamily="monospace">BLOCK (12) OLEOBI</text>
              <text x="803" y="122" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">C1/V1 • C2/V2 (3/8")</text>
              <text x="803" y="136" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">Piloted Check Lock</text>
              <${Pipe} d="M 708 103 L 742 103" active=${hpuPressurized && sov.Y6AS} returnActive=${hpuPressurized && sov.Y6BS} />
              <${Pipe} d="M 708 115 L 742 115" active=${hpuPressurized && sov.Y6BS} returnActive=${hpuPressurized && sov.Y6AS} />

              <!-- 3. LOWER CLAMP (2x Ø90xØ40x100) -->
              <rect x="38" y="212" width="510" height="142" rx="6" fill="#0b1120" stroke="#334155" />
              <text x="293" y="231" textAnchor="middle" fill="#e2e8f0" fontSize="11" fontWeight="700" fontFamily="monospace">
                LOWER CLAMP (2x Ø90xØ40x100 • 1/2" SAE 6000)
              </text>

              <!-- Lower Left Half-Clamp -->
              <${ClampCylinder} x=${76} y=${252} w=${136} h=${26} activeClose=${hpuPressurized && sov.Y3AS} activeOpen=${hpuPressurized && sov.Y3BS} label="LOWER LEFT" />
              <rect x="76" y="296" width="46" height="22" rx="3" fill="#0f172a" stroke="#475569" />
              <text x="99" y="310" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">13 CV</text>
              <text x="165" y="310" fill="#64748b" fontSize="7.5" fontFamily="monospace">22 Flange</text>

              <!-- Lower Right Half-Clamp -->
              <${ClampCylinder} x=${370} y=${252} w=${136} h=${26} activeClose=${hpuPressurized && sov.Y4AS} activeOpen=${hpuPressurized && sov.Y4BS} flipped=${true} label="LOWER RIGHT" />
              <rect x="460" y="296" width="46" height="22" rx="3" fill="#0f172a" stroke="#475569" />
              <text x="483" y="310" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">13 CV</text>
              <text x="380" y="310" fill="#64748b" fontSize="7.5" fontFamily="monospace">22 Flange</text>

              <!-- Hydraulic Lines from Distributor (05) to Clamps & Pressure Switches -->
              <!-- Y2 Upper Left (ports at x=283, x=331, y=492) -->
              <${Pipe} d="M 283 492 L 283 185 L 99 185 L 99 164" active=${hpuPressurized && sov.Y2AS} returnActive=${hpuPressurized && sov.Y2BS} />
              <${Pipe} d="M 331 492 L 331 192 L 195 192 L 195 124" active=${hpuPressurized && sov.Y2BS} returnActive=${hpuPressurized && sov.Y2AS} />

              <!-- Y3 Lower Left (ports at x=395, x=443, y=492) -->
              <${Pipe} d="M 395 492 L 395 344 L 99 344 L 99 318" active=${hpuPressurized && sov.Y3AS} returnActive=${hpuPressurized && sov.Y3BS} />
              <${Pipe} d="M 443 492 L 443 336 L 195 336 L 195 278" active=${hpuPressurized && sov.Y3BS} returnActive=${hpuPressurized && sov.Y3AS} />

              <!-- Y4 Lower Right (ports at x=507, x=555, y=492) -->
              <${Pipe} d="M 507 492 L 507 344 L 483 344 L 483 318" active=${hpuPressurized && sov.Y4AS} returnActive=${hpuPressurized && sov.Y4BS} />
              <${Pipe} d="M 555 492 L 555 326 L 385 326 L 385 278" active=${hpuPressurized && sov.Y4BS} returnActive=${hpuPressurized && sov.Y4AS} />

              <!-- Y5 Upper Right (ports at x=619, x=667, y=492) -->
              <${Pipe} d="M 619 492 L 619 370 L 535 370 L 535 182 L 483 182 L 483 164" active=${hpuPressurized && sov.Y5AS} returnActive=${hpuPressurized && sov.Y5BS} />
              <${Pipe} d="M 667 492 L 667 360 L 548 360 L 548 172 L 385 172 L 385 124" active=${hpuPressurized && sov.Y5BS} returnActive=${hpuPressurized && sov.Y5AS} />

              <!-- Y6 Spinner Clamp (ports at x=731, x=779, y=492) -->
              <${Pipe} d="M 731 492 L 731 150 L 775 150" active=${hpuPressurized && sov.Y6AS} returnActive=${hpuPressurized && sov.Y6BS} />
              <${Pipe} d="M 779 492 L 779 160 L 828 160 L 828 150" active=${hpuPressurized && sov.Y6BS} returnActive=${hpuPressurized && sov.Y6AS} />

              <!-- 4. CLAMP PRESSURE SWITCHES (Item 14: PXA4GE-70/400 CELLA) -->
              <rect x="562" y="212" width="320" height="142" rx="6" fill="#0b1120" stroke="#334155" />
              <text x="722" y="231" textAnchor="middle" fill="#cbd5e1" fontSize="10" fontWeight="700" fontFamily="monospace">
                CLAMP PRESSURE SWITCHES (14 • CELLA)
              </text>
              <${PressureSwitchBadge} x=${574} y=${244} w=${96} tag="SP21S" active=${ps.SP21S} setpoint="150b" activeText="CLAMPED" normalText="OPEN" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${PressureSwitchBadge} x=${676} y=${244} w=${96} tag="SP22S" active=${ps.SP22S} setpoint="150b" activeText="CLAMPED" normalText="OPEN" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${PressureSwitchBadge} x=${778} y=${244} w=${96} tag="SP23S" active=${ps.SP23S} setpoint="150b" activeText="CLAMPED" normalText="OPEN" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${PressureSwitchBadge} x=${574} y=${286} w=${96} tag="SP24S" active=${ps.SP24S} setpoint="150b" activeText="CLAMPED" normalText="OPEN" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${PressureSwitchBadge} x=${676} y=${286} w=${96} tag="SP25S" active=${ps.SP25S} setpoint="100b" activeText="CLAMPED" normalText="OPEN" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <text x="722" y="340" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">
                SP21S..24S: 140–150 bar | SP25S: 90–100 bar
              </text>

              <!-- 5. DISTRIBUTOR (Item 5: HAWE PSV4S1/280-3) -->
              <g>
                <rect x="38" y="446" width="800" height="258" rx="6" fill="#0b1120" stroke="#334155" strokeWidth="1.5" strokeDasharray="6 3" />
                <text x="52" y="465" fill="#38bdf8" fontSize="11" fontWeight="700" fontFamily="monospace">
                  DISTRIBUTOR (5) — HAWE PSV4S1/280-3 [Inlet Relief: 280 bar • 63 L/min]
                </text>

                <!-- Inlet Section -->
                <rect x="52" y="492" width="84" height="162" rx="4" fill="#0f172a" stroke="#475569" />
                <text x="94" y="510" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontWeight="700" fontFamily="monospace">INLET</text>
                <text x="94" y="526" textAnchor="middle" fill="#f59e0b" fontSize="8" fontFamily="monospace">280 bar</text>
                <text x="94" y="540" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">63 L/min</text>
                <text x="94" y="575" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">P: 3/4"</text>
                <text x="94" y="591" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">R: 3/4"</text>
                <text x="94" y="607" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">LS: 1/4"</text>
                <text x="94" y="623" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">T: 1/4"</text>
                <text x="94" y="644" textAnchor="middle" fill=${cutOffActive ? '#f59e0b' : '#4ade80'} fontSize="7.5" fontWeight="700" fontFamily="monospace">
                  ${cutOffActive ? 'UNLOADED' : 'LIVE P'}
                </text>

                <!-- Section 1: Cut-Off Y1AS -->
                <g transform="translate(144, 492)">
                  <rect width="102" height="162" rx="4" fill="#0f172a" stroke="#334155" />
                  <text x="51" y="-7" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontWeight="700" fontFamily="monospace">CUT-OFF</text>
                  <text x="51" y="14" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">A Plugged (X)</text>
                  <text x="51" y="27" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">63L/1'-63L/1'</text>
                  <rect x="26" y="48" width="50" height="54" fill="#020617" stroke="#64748b" strokeWidth="1.1" />
                  <line x1="26" y1="66" x2="76" y2="66" stroke="#475569" strokeWidth="0.8" />
                  <line x1="26" y1="84" x2="76" y2="84" stroke="#475569" strokeWidth="0.8" />
                  <line x1="38" y1="70" x2="38" y2="80" stroke="#64748b" strokeWidth="1.3" />
                  <line x1="64" y1="70" x2="64" y2="80" stroke="#64748b" strokeWidth="1.3" />
                  <line x1="38" y1="100" x2="64" y2="87" stroke=${cutOffActive ? '#f59e0b' : '#64748b'} strokeWidth="1.4" />
                  <line x1="64" y1="100" x2="38" y2="87" stroke=${cutOffActive ? '#38bdf8' : '#64748b'} strokeWidth="1.4" />
                  <${SingleSovBadge} x=${4} y=${118} w=${94} h=${34} tag="Y1AS" label="Cut-Off" active=${sov.Y1AS} warnActive=${true} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                </g>

                <!-- Sections 2–6 -->
                <${ClampSection} x=${255} y=${492} tagA="Y2AS" tagB="Y2BS" title="UP LEFT" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <${ClampSection} x=${367} y=${492} tagA="Y3AS" tagB="Y3BS" title="LOW LEFT" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <${ClampSection} x=${479} y=${492} tagA="Y4AS" tagB="Y4BS" title="LOW RIGHT" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <${ClampSection} x=${591} y=${492} tagA="Y5AS" tagB="Y5BS" title="UP RIGHT" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <${ClampSection} x=${703} y=${492} tagA="Y6AS" tagB="Y6BS" flowA="3L/lim1.5" flowB="3L/lim1" reliefA="150b" reliefB="100b" title="SPINNER" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />

                <!-- Return Check Valve 10 (0.35 bar) -->
                <rect x="64" y="666" width="176" height="24" rx="3" fill="#0f172a" stroke="#475569" />
                <text x="152" y="681" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">
                  10: CHECK VALVE 3/4" (0.35 BAR)
                </text>
              </g>

              <!-- 6. ROTATING JOINT (4 WAY) + HP FILTER (16-23) + HEAT EXCHANGER (15) -->
              <g>
                <!-- Rotating Joint Box -->
                <rect x="900" y="58" width="440" height="296" rx="6" fill="#0b1120" stroke="#334155" />
                <text x="1120" y="77" textAnchor="middle" fill="#cbd5e1" fontSize="10.5" fontWeight="700" fontFamily="monospace">
                  ROTATING JOINT (4-WAY) & QUICK COUPLINGS
                </text>
                <circle cx="1010" cy="182" r="46" fill="#0f172a" stroke="#64748b" strokeWidth="1.5" />
                <text x="1010" y="177" textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700" fontFamily="monospace">ROTATING</text>
                <text x="1010" y="190" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">JOINT</text>
                <text x="1010" y="203" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">(4 WAY)</text>
                <text x="1120" y="128" fill="#94a3b8" fontSize="8" fontFamily="monospace">A: 1/4" LS (3/8" BSPP)</text>
                <text x="1120" y="152" fill="#38bdf8" fontSize="8" fontFamily="monospace">B: 5/8" Return R (1/2" BSPP)</text>
                <text x="1120" y="176" fill="#f59e0b" fontSize="8" fontFamily="monospace">C: 1/2" Supply P (1/2" BSPP)</text>
                <text x="1120" y="200" fill="#94a3b8" fontSize="8" fontFamily="monospace">D: 1/4" Drain T (3/8" BSPP)</text>
                <text x="1120" y="232" fill="#64748b" fontSize="7.5" fontFamily="monospace">Quick Couplings (FASTER):</text>
                <text x="1120" y="246" fill="#64748b" fontSize="7.5" fontFamily="monospace">1-2-3-4 (1/4") • 6-7-8-9 (3/4")</text>
                <text x="1120" y="260" fill="#64748b" fontSize="7.5" fontFamily="monospace">18-19-20-21 (1/2")</text>
                <text x="1120" y="294" fill="#cbd5e1" fontSize="7.8" fontFamily="monospace">50Hz: 39.3 L/min @ 250 bar</text>
                <text x="1120" y="308" fill="#cbd5e1" fontSize="7.8" fontFamily="monospace">60Hz: 47.5 L/min @ 250 bar</text>

                <!-- HP Filter 16-23 + SP30S -->
                <rect x="900" y="370" width="212" height="165" rx="6" fill="#0b1120" stroke=${ps.SP30S ? '#ef4444' : '#334155'} />
                <text x="1006" y="390" textAnchor="middle" fill="#cbd5e1" fontSize="9.5" fontWeight="700" fontFamily="monospace">HP FILTER (16-23)</text>
                <text x="1006" y="405" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">FHP.065.3.B.A.G2 (3/4")</text>
                <polygon points="1006,418 1030,438 1006,458 982,438" fill="#0f172a" stroke=${ps.SP30S ? '#ef4444' : '#f59e0b'} strokeWidth="1.4" />
                <line x1="986" y1="438" x2="1026" y2="438" stroke="#64748b" strokeDasharray="3 2" />
                <${PressureSwitchBadge} x=${936} y=${482} w=${140} tag="SP30S" active=${ps.SP30S} kind="fault" activeText="CLOGGED!" normalText="OK" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />

                <!-- Heat Exchanger 15 + M5S + Check 17 -->
                <rect x="1126" y="370" width="214" height="165" rx="6" fill="#0b1120" stroke=${exchangerFanOn ? '#f59e0b' : '#334155'} />
                <text x="1233" y="390" textAnchor="middle" fill="#cbd5e1" fontSize="9.5" fontWeight="700" fontFamily="monospace">HEAT EXCHANGER (15)</text>
                <text x="1233" y="405" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">HPAX-12 EMMEGI • 6b Bypass (17)</text>
                <rect x="1162" y="422" width="54" height="44" rx="3" fill="#0f172a" stroke=${exchangerFanOn ? '#f59e0b' : '#64748b'} />
                <line x1="1168" y1="428" x2="1210" y2="460" stroke="#64748b" strokeWidth="1.2" />
                <line x1="1168" y1="460" x2="1210" y2="428" stroke="#64748b" strokeWidth="1.2" />
                <circle cx="1264" cy="444" r="21" fill="#0f172a" stroke=${exchangerFanOn ? '#22c55e' : '#64748b'} strokeWidth="1.5" />
                <text x="1264" y="447" textAnchor="middle" fill=${exchangerFanOn ? '#4ade80' : '#94a3b8'} fontSize="8.5" fontWeight="700" fontFamily="monospace">M5S</text>
                <text x="1233" y="494" textAnchor="middle" fill=${exchangerFanOn ? '#4ade80' : '#64748b'} fontSize="8" fontWeight="700" fontFamily="monospace">
                  FAN M5S: ${exchangerFanOn ? 'RUNNING' : 'STANDBY'}
                </text>
                <text x="1233" y="514" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">
                  17: Check 3/4" 6 BAR Bypass
                </text>
              </g>

              <!-- Piping between HPU, Filter, Rotating Joint, and Distributor -->
              <${Pipe} d="M 970 760 L 970 535" active=${hpuPressurized} />
              <${Pipe} d="M 970 370 L 970 320 L 900 320 L 900 578 L 838 578" active=${hpuPressurized} />
              <${Pipe} d="M 838 625 L 876 625 L 876 260 L 900 260" returnActive=${plantActive || cutOffActive} />
              <${Pipe} d="M 1010 228 L 1010 355 L 860 355 L 860 760" returnActive=${plantActive || cutOffActive} />
              <${Pipe} d="M 1233 760 L 1233 535" active=${true} />

              <!-- 7. HYDRAULIC POWER UNIT (Item 11) -->
              <g>
                <rect x="38" y="742" width="1302" height="452" rx="6" fill="#0b1120" stroke="#334155" strokeWidth="1.5" strokeDasharray="7 3" />
                <text x="54" y="764" fill="#38bdf8" fontSize="11.5" fontWeight="800" fontFamily="monospace">
                  HYDRAULIC POWER UNIT (11) — 01170566 [7.5 kW • 80 L OIL TANK • R14D 280 bar • R15D 250 bar]
                </text>

                <!-- Hand Pump (Emergency/Test R14D) -->
                <rect x="58" y="788" width="150" height="145" rx="5" fill="#0f172a" stroke="#475569" />
                <text x="133" y="808" textAnchor="middle" fill="#cbd5e1" fontSize="9" fontWeight="700" fontFamily="monospace">HAND PUMP (R14D)</text>
                <circle cx="133" cy="852" r="20" fill="#020617" stroke="#64748b" strokeWidth="1.4" />
                <polygon points="133,834 127,846 139,846" fill="#94a3b8" />
                <line x1="100" y1="852" x2="113" y2="852" stroke="#94a3b8" strokeWidth="2" />
                <text x="133" y="892" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">1/4" Line to P</text>
                <text x="133" y="910" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">Relief: R14D 280 bar</text>

                <!-- Motor M (7.5 kW 1450 RPM) + Tandem Pumps (28cc + 26.5cc) -->
                <rect x="228" y="788" width="380" height="236" rx="5" fill="#0f172a" stroke="#475569" />
                <text x="418" y="808" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                  ELECTRIC MOTOR & TANDEM PUMPS
                </text>
                <circle cx="310" cy="852" r="24" fill="#020617" stroke="#22c55e" strokeWidth="1.8" />
                <text x="310" y="856" textAnchor="middle" fill="#4ade80" fontSize="13" fontWeight="800" fontFamily="monospace">M</text>
                <text x="310" y="890" textAnchor="middle" fill="#cbd5e1" fontSize="8" fontFamily="monospace">7.5 kW • 1450 RPM</text>

                <!-- 28cc Variable Piston Pump -->
                <circle cx="430" cy="852" r="22" fill="#020617" stroke=${hpuPressurized ? '#f59e0b' : '#64748b'} strokeWidth="1.6" />
                <line x1="406" y1="874" x2="454" y2="830" stroke="#94a3b8" strokeWidth="1.4" />
                <text x="430" y="889" textAnchor="middle" fill="#f59e0b" fontSize="8" fontWeight="700" fontFamily="monospace">28cc LS PUMP</text>
                <text x="430" y="903" textAnchor="middle" fill="#94a3b8" fontSize="7.2" fontFamily="monospace">39.3/47.5 L/min</text>

                <!-- 26.5cc Cooling Pump -->
                <circle cx="536" cy="852" r="19" fill="#020617" stroke="#38bdf8" strokeWidth="1.5" />
                <text x="536" y="889" textAnchor="middle" fill="#38bdf8" fontSize="8" fontWeight="700" fontFamily="monospace">26.5cc COOL</text>
                <text x="536" y="903" textAnchor="middle" fill="#94a3b8" fontSize="7.2" fontFamily="monospace">37.2/45 L/min</text>

                <!-- R15D & R14D Valve Blocks -->
                <rect x="244" y="924" width="164" height="84" rx="4" fill="#020617" stroke="#475569" />
                <text x="326" y="942" textAnchor="middle" fill="#f59e0b" fontSize="8.5" fontWeight="700" fontFamily="monospace">R15D: 250 BAR</text>
                <text x="326" y="958" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">Cutting Pressure Pump</text>
                <text x="326" y="974" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">LS Port 3/8" • Gauge MP</text>
                <text x="326" y="990" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">5.5 kW Hydro Power</text>

                <rect x="424" y="924" width="168" height="84" rx="4" fill="#020617" stroke="#475569" />
                <text x="508" y="942" textAnchor="middle" fill="#ef4444" fontSize="8.5" fontWeight="700" fontFamily="monospace">R14D: 280 BAR</text>
                <text x="508" y="958" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">HPU Pressure Limitation</text>
                <text x="508" y="974" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">P (3/4") • P1 (3/4")</text>
                <text x="508" y="990" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">10 BAR Check • L1/L2/L3</text>

                <!-- Return Filter SP20S + Drying Gel + Charging Cap -->
                <rect x="628" y="788" width="320" height="236" rx="5" fill="#0f172a" stroke="#475569" />
                <text x="788" y="808" textAnchor="middle" fill="#cbd5e1" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                  RETURN FILTER & TANK ACCESSORIES
                </text>
                <${PressureSwitchBadge} x=${644} y=${826} w=${142} tag="SP20S" active=${ps.SP20S} kind="fault" activeText="CLOGGED!" normalText="OK (12µm)" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
                <${PressureSwitchBadge} x=${794} y=${826} w=${140} tag="SL1S" active=${ps.SL1S} activeText="LEVEL OK" normalText="LOW LVL" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />

                <text x="646" y="886" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">• T1 / T2 (3/4") -> 1" Return (12my)</text>
                <text x="646" y="904" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">• Visual Level & Dial Thermometer</text>
                <text x="646" y="922" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">• Air Filter Drying Gel (Remote)</text>
                <text x="646" y="940" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">• Charging Cap • Spare 1/2" S / DR</text>

                <!-- Tank Heater EH3S + Temp Transmitter STC20S -->
                <rect x="644" y="958" width="136" height="50" rx="4" fill=${heaterOn ? '#451a03' : '#020617'} stroke=${heaterOn ? '#f59e0b' : '#475569'} />
                <text x="712" y="978" textAnchor="middle" fill=${heaterOn ? '#fde68a' : '#94a3b8'} fontSize="8.5" fontWeight="700" fontFamily="monospace">
                  HEATER EH3S
                </text>
                <text x="712" y="994" textAnchor="middle" fill=${heaterOn ? '#fbbf24' : '#64748b'} fontSize="7.5" fontFamily="monospace">
                  ${heaterOn ? 'HEATING (<20°C)' : 'OFF (≥20°C)'}
                </text>

                <${TempTransducerBadge} x=${794} y=${964} tag="STC20S" value=${oilTemp} selectedTag=${selectedTag} onSelectTag=${onSelectTag} />

                <!-- 80L Oil Tank Bottom Bar + STC20S Thresholds Table -->
                <rect x="58" y="1040" width="890" height="134" rx="5" fill="#020617" stroke="#334155" />
                <text x="76" y="1064" fill="#38bdf8" fontSize="10" fontWeight="700" fontFamily="monospace">
                  OIL TANK: 80 LITRI (ACTUAL) — TEMPERATURE INTERVENTION THRESHOLDS (STC20S)
                </text>
                <g transform="translate(76, 1080)" fontSize="8.5" fontFamily="monospace">
                  <rect x="0" y="0" width="195" height="32" rx="4" fill=${heaterOn ? '#1e3a8a' : '#0f172a'} stroke=${heaterOn ? '#38bdf8' : '#334155'} />
                  <text x="97" y="20" textAnchor="middle" fill="#cbd5e1">20°C — STOP HEATER (EH3S)</text>

                  <rect x="210" y="0" width="210" height="32" rx="4" fill="#0f172a" stroke="#334155" />
                  <text x="315" y="20" textAnchor="middle" fill="#cbd5e1">60°C — STOP EXCHANGER</text>

                  <rect x="435" y="0" width="215" height="32" rx="4" fill=${exchangerFanOn ? '#451a03' : '#0f172a'} stroke=${exchangerFanOn ? '#f59e0b' : '#334155'} />
                  <text x="542" y="20" textAnchor="middle" fill=${exchangerFanOn ? '#fde68a' : '#cbd5e1'}>70°C — START EXCHANGER (M5S)</text>

                  <rect x="665" y="0" width="195" height="32" rx="4" fill=${tempHighAlarm ? '#450a0a' : '#0f172a'} stroke=${tempHighAlarm ? '#ef4444' : '#334155'} />
                  <text x="762" y="20" textAnchor="middle" fill=${tempHighAlarm ? '#fca5a5' : '#cbd5e1'}>80°C — HIGH TEMP OIL</text>
                </g>
                <text x="76" y="1146" fill="#64748b" fontSize="8" fontFamily="monospace">
                  HPU Pump Outlets: P1 (3/4") / P (3/8") and Return T (1/2") feed Winch Disk Brake Circuit (50011480) →
                </text>

                <!-- HPU Connections to Winch Disk Brake (50011480) -->
                <rect x="970" y="788" width="350" height="386" rx="5" fill="#0f172a" stroke="#334155" />
                <text x="1145" y="810" textAnchor="middle" fill="#cbd5e1" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                  PLANT SETTINGS & TIE-IN SUMMARY
                </text>
                <g transform="translate(988, 826)" fontSize="8" fontFamily="monospace" fill="#94a3b8">
                  <text x="0" y="14">SP21S (Upper Left Clamp) ...... 150 bar</text>
                  <text x="0" y="34">SP22S (Lower Left Clamp) ...... 150 bar</text>
                  <text x="0" y="54">SP23S (Lower Right Clamp) ..... 150 bar</text>
                  <text x="0" y="74">SP24S (Upper Right Clamp) ..... 150 bar</text>
                  <text x="0" y="94">SP25S (Spinner Clamp) ......... 100 bar</text>
                  <text x="0" y="114" fill="#ef4444">R14D (HPU Pressure Limit) ..... 280 bar</text>
                  <text x="0" y="134" fill="#f59e0b">R15D (Cutting Pressure Pump) .. 250 bar</text>
                  <line x1="0" y1="152" x2="314" y2="152" stroke="#1e293b" />
                  <text x="0" y="172" fill="#cbd5e1">Rotating Joint A-D: 3/8" BSPP</text>
                  <text x="0" y="190" fill="#cbd5e1">Rotating Joint B-C: 1/2" BSPP</text>
                  <text x="0" y="216" fill="#64748b">Winch Brake Tie-In:</text>
                  <text x="0" y="234" fill="#f59e0b">• P Supply (3/8" Hose) → Sheet 50011480</text>
                  <text x="0" y="252" fill="#38bdf8">• T Return (1/2" Hose) ← Sheet 50011480</text>
                </g>
              </g>
            </g>

            <!-- Off-sheet P/T tie-ins to the winch brake diagram -->
            <${Pipe} d="M 1320 1020 L 1354 1020" active=${hpuPressurized} />
            <${Pipe} d="M 1320 1052 L 1354 1052" returnActive=${true} dashed=${true} />
            <circle cx="1355" cy="1020" r="3.5" fill="#f59e0b" stroke="#fef3c7" strokeWidth="0.8" />
            <circle cx="1355" cy="1052" r="3.5" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="0.8" />

          </g>
        </svg>
      </div>

      <!-- Bottom Slim Legend Bar -->
      <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-0.5 bg-slate-900/90 border-t border-slate-800 text-[10px] font-mono text-slate-300">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-amber-400 inline-block rounded"></span> Pressurized</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-red-500 inline-block rounded"></span> Alarm / High</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-sky-400 inline-block rounded"></span> Return / Drain</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-slate-600 inline-block rounded"></span> Idle</span>
        </div>
        <span className="text-slate-500">Click any SOV, Pressure Switch, or STC20S in Simulation Mode to test circuit response</span>
      </div>
    </div>
  `;
}

export function AvphBrakeSvgDiagram({
  telemetry,
  selectedTag,
  onSelectTag,
  onToggleSov,
  onTogglePs,
  simMode,
  opcConnected,
  showLabels = true,
}) {
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 });
  const [dragging, setDragging] = useState(false);
  const [manuMode, setManuMode] = useState(false);
  const [handPumpActive, setHandPumpActive] = useState(false);
  const dragRef = useRef(null);
  const canvasRef = useRef(null);
  const svgScale = Math.max(1, transform.scale);
  const contentScale = Math.min(1, transform.scale);
  const updateTransform = (nextTransform) => {
    setTransform((current) => {
      const next = typeof nextTransform === 'function' ? nextTransform(current) : nextTransform;
      return constrainDiagramPan(next, canvasRef.current);
    });
  };
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const handleWheel = (event) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const zoomDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        const factor = Math.exp(-zoomDelta * 0.003);
        updateTransform((current) => ({
          ...current,
          scale: Math.min(2.8, Math.max(0.45, current.scale * factor)),
        }));
        return;
      }
      event.preventDefault();
      const horizontalDelta = event.shiftKey ? (event.deltaX || event.deltaY) : event.deltaX;
      const verticalDelta = event.shiftKey ? 0 : event.deltaY;
      canvas.scrollLeft += horizontalDelta;
      canvas.scrollTop += verticalDelta;
    };
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, []);

  const sov = telemetry.sov;
  const ps = telemetry.ps;
  const brakeSolenoidsEnergized = Boolean(sov.Y65 && sov.Y66);
  const ropeUnwindTripped = Boolean(ps.SP70 || ps.SP71);
  const autoBrakeCommanded = !ropeUnwindTripped && !manuMode && brakeSolenoidsEnergized;
  const manualBrakeCommanded = !ropeUnwindTripped && manuMode && handPumpActive;
  const brakeReleaseCommanded = autoBrakeCommanded || manualBrakeCommanded;
  const brakePressureConfirmed = Boolean(ps.SP65 && ps.SP66) || manualBrakeCommanded;
  const brakeReleased = brakeReleaseCommanded && brakePressureConfirmed;
  const brakeReleasePending = brakeReleaseCommanded && !brakePressureConfirmed;
  const brakeActive = Boolean(sov.Y65 || sov.Y66 || ps.SP65 || ps.SP66 || ps.SP70 || ps.SP71);
  const brakeGaugeBar = brakePressureConfirmed ? 215 : 0;
  const brakeStateLabel = ropeUnwindTripped
    ? 'LIMIT TRIP — MOTOR STOP'
    : brakeReleased
      ? 'BRAKE RELEASED'
      : brakeReleasePending
        ? 'RELEASE CMD — NO PRESSURE'
        : brakePressureConfirmed
          ? 'PRESSURE PRESENT — CHECK CMD'
          : 'BRAKE APPLIED';

  const handleMouseDown = (e) => {
    if (e.button !== 0) return;
    setDragging(true);
    dragRef.current = { clientX: e.clientX, clientY: e.clientY };
  };
  const handleMouseMove = (e) => {
    if (!dragRef.current) return;
    const deltaX = e.clientX - dragRef.current.clientX;
    const deltaY = e.clientY - dragRef.current.clientY;
    dragRef.current = { clientX: e.clientX, clientY: e.clientY };
    updateTransform((current) => ({
      ...current,
      x: current.x + deltaX,
      y: current.y + deltaY,
    }));
  };
  const handleMouseUp = () => {
    setDragging(false);
    dragRef.current = null;
  };
  const zoomToPreset = (preset) => {
    if (canvasRef.current) {
      canvasRef.current.scrollLeft = 0;
      canvasRef.current.scrollTop = 0;
    }
    if (preset === 'fit') updateTransform({ x: 0, y: 0, scale: 1 });
  };

  return html`
    <div className="w-full h-full bg-slate-950 flex flex-col overflow-hidden select-none rounded-xl border border-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-0.5 bg-slate-900/90 border-b border-slate-800 text-[10px]">
        <div className="flex flex-wrap items-center gap-1">
          <button onClick=${() => updateTransform((t) => ({ ...t, scale: Math.min(2.8, t.scale * 1.08) }))} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono">+</button>
          <button onClick=${() => updateTransform((t) => ({ ...t, scale: Math.max(0.45, t.scale * 0.925) }))} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono">-</button>
          <span className="px-1 text-slate-400 font-mono">${Math.round(transform.scale * 100)}%</span>
          <div className="w-px h-3 bg-slate-700 mx-0.5"></div>
          <button onClick=${() => zoomToPreset('fit')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 font-medium flex items-center gap-1">
            <span className=${`w-1.5 h-1.5 rounded-full ${brakeActive ? 'bg-emerald-400' : 'bg-slate-600'}`}></span>
            Fit Sheet (50011480)
          </button>
        </div>
        <div
          role="status"
          aria-label=${simMode ? 'SIMULATION MODE ACTIVE' : `OPC VALUES READ-ONLY: ${opcConnected ? 'LIVE' : 'DOWN'}`}
          className="ml-auto flex h-5 w-[220px] shrink-0 items-center justify-end gap-1.5 whitespace-nowrap font-mono text-[10px]"
        >
          ${simMode
            ? html`<span className="text-emerald-400">SIMULATION MODE ACTIVE</span>`
            : html`
                <span className="text-sky-300">OPC VALUES • READ-ONLY</span>
                <span className=${`inline-flex items-center gap-1 px-1 py-0 rounded border font-bold ${
                  opcConnected
                    ? 'bg-emerald-950/60 border-emerald-600/60 text-emerald-300'
                    : 'bg-red-950/60 border-red-600/60 text-red-300'
                }`}>
                  <span className=${`w-1.5 h-1.5 rounded-full ${opcConnected ? 'bg-emerald-400' : 'bg-red-400'}`}></span>
                  ${opcConnected ? 'LIVE' : 'DOWN'}
                </span>
              `}
        </div>
      </div>

      <div ref=${canvasRef} data-hydraulic-diagram-viewport className="relative flex-1 min-h-0 overflow-auto">
        <svg
          viewBox="0 0 800 1240"
          className=${`block ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          style=${{ width: `${svgScale * 100}%`, height: `${svgScale * 100}%`, transition: 'width 160ms ease-in-out, height 160ms ease-in-out' }}
          onMouseDown=${handleMouseDown}
          onMouseMove=${handleMouseMove}
          onMouseUp=${handleMouseUp}
          onMouseLeave=${handleMouseUp}
        >
          <defs>
            <pattern id="avph-brake-grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#0f172a" strokeWidth="1" />
            </pattern>
          </defs>

          <g transform=${`translate(${transform.x / svgScale}, ${transform.y / svgScale}) scale(${contentScale})`}>
            <rect x="0" y="0" width="800" height="1240" fill="#030712" />
            <rect x="0" y="0" width="800" height="1240" fill="url(#avph-brake-grid)" />
            <g transform="translate(-1360, 0)">
            <!-- ===================================================================== -->
            <!-- SHEET 2: 50011480 — WINCH DISK BRAKE HYDRAULIC DIAGRAM                -->
            <!-- ===================================================================== -->
            <g>
              <rect x="1380" y="20" width="760" height="1195" rx="8" fill="#070d1a" stroke="#1e293b" strokeWidth="2" />
              <text x="1398" y="44" fill="#38bdf8" fontSize="13" fontWeight="800" fontFamily="monospace">
                SHEET 50011480 — WINCH DISK BRAKE HYDRAULIC DIAGRAM
              </text>

              <!-- 1. PARKING BRAKES (PASSIVE SAFETY BRAKES) -->
              <rect x="1595" y="64" width="290" height="136" rx="6" fill="#0b1120" stroke=${brakeReleased ? '#22c55e' : ropeUnwindTripped ? '#ef4444' : '#f59e0b'} strokeWidth="1.5" />
              <text x="1740" y="84" textAnchor="middle" fill="#e2e8f0" fontSize="10.5" fontWeight="700" fontFamily="monospace">
                PARKING BRAKES (PASSIVE SAFETY)
              </text>
              <text x="1740" y="99" textAnchor="middle" fill="#64748b" fontSize="7.8" fontFamily="monospace">
                MIN. OPENING: 200 BAR • MAX: 220 BAR
              </text>
              <!-- Dual Caliper Symbol -->
              <g transform="translate(1665, 114)">
                <rect x="0" y="0" width="60" height="24" rx="2" fill="#0f172a" stroke=${brakeReleased ? '#22c55e' : ropeUnwindTripped ? '#ef4444' : '#f59e0b'} />
                <rect x="90" y="0" width="60" height="24" rx="2" fill="#0f172a" stroke=${brakeReleased ? '#22c55e' : ropeUnwindTripped ? '#ef4444' : '#f59e0b'} />
                <line x1="60" y1="12" x2="90" y2="12" stroke="#cbd5e1" strokeWidth="4" />
                <text x="30" y="15" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">SPR</text>
                <text x="120" y="15" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">SPR</text>
              </g>
              <rect
                x="1635"
                y="154"
                width="210"
                height="28"
                rx="4"
                fill=${brakeReleased ? '#052e16' : ropeUnwindTripped ? '#450a0a' : brakeReleasePending ? '#451a03' : '#0f172a'}
                stroke=${brakeReleased ? '#22c55e' : ropeUnwindTripped ? '#ef4444' : brakeReleasePending ? '#f59e0b' : '#64748b'}
              />
              <text
                x="1740"
                y="172"
                textAnchor="middle"
                fill=${brakeReleased ? '#4ade80' : ropeUnwindTripped ? '#fca5a5' : brakeReleasePending ? '#fde68a' : '#cbd5e1'}
                fontSize="8.5"
                fontWeight="800"
                fontFamily="monospace"
              >
                ${brakeStateLabel}
              </text>

              <!-- 2. ROPE UNWIND LIMIT SWITCH (Item 11) + SP70 / SP71 (Item 7) -->
              <rect x="1900" y="64" width="224" height="172" rx="6" fill="#0b1120" stroke=${ropeUnwindTripped ? '#ef4444' : '#334155'} />
              <text x="2012" y="83" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                ROPE UNWIND LIMIT (11)
              </text>
              <text x="2012" y="96" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">
                DF5/3-BC-17-CB • MOTOR STOP
              </text>
              <${PressureSwitchBadge} x=${1914} y=${108} w=${196} tag="SP70" active=${ps.SP70} setpoint="100b" activeText="LIMIT TRIPPED" normalText="NORMAL" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${PressureSwitchBadge} x=${1914} y=${148} w=${196} tag="SP71" active=${ps.SP71} setpoint="100b" activeText="LIMIT TRIPPED" normalText="NORMAL" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <rect x="1924" y="184" width="176" height="48" rx="4" fill="#0f172a" stroke=${ropeUnwindTripped ? '#ef4444' : '#475569'} />
              <text x="2012" y="198" textAnchor="middle" fill="#cbd5e1" fontSize="8" fontWeight="700" fontFamily="monospace">
                END STROKE 3-WAY (11)
              </text>
              <rect x="1940" y="202" width="66" height="22" rx="3" fill=${ropeUnwindTripped ? '#0f172a' : '#14532d'} stroke=${ropeUnwindTripped ? '#475569' : '#22c55e'} />
              <text x="1973" y="216" textAnchor="middle" fill=${ropeUnwindTripped ? '#64748b' : '#4ade80'} fontSize="7.5" fontWeight="700" fontFamily="monospace">P→T</text>
              <rect x="2018" y="202" width="66" height="22" rx="3" fill=${ropeUnwindTripped ? '#450a0a' : '#0f172a'} stroke=${ropeUnwindTripped ? '#ef4444' : '#475569'} />
              <text x="2051" y="216" textAnchor="middle" fill=${ropeUnwindTripped ? '#fca5a5' : '#64748b'} fontSize="7.5" fontWeight="700" fontFamily="monospace">A→P</text>
              <text x="2012" y="232" textAnchor="middle" fill=${ropeUnwindTripped ? '#ef4444' : '#64748b'} fontSize="6.8" fontWeight=${ropeUnwindTripped ? '700' : '400'} fontFamily="monospace">
                ${ropeUnwindTripped ? 'MOTOR STOP / BRAKE INTERLOCK' : '1/4" P FROM SUPPLY • B TO T'}
              </text>

              <!-- 3. EMERGENCY VALVES C66 (8-9) & C67 (10-9) + CAUTION -->
              <rect x="1398" y="64" width="184" height="198" rx="6" fill="#0b1120" stroke="#334155" />
              <text x="1490" y="83" textAnchor="middle" fill="#cbd5e1" fontSize="9.5" fontWeight="700" fontFamily="monospace">EMERGENCY DESCENT</text>
              <rect x="1410" y="96" width="76" height="44" rx="3" fill="#0f172a" stroke="#475569" />
              <text x="1448" y="114" textAnchor="middle" fill="#e2e8f0" fontSize="8.5" fontWeight="700" fontFamily="monospace">C66 (8-9)</text>
              <text x="1448" y="129" textAnchor="middle" fill="#64748b" fontSize="7" fontFamily="monospace">3WMM6A5X</text>
              <rect x="1494" y="96" width="76" height="44" rx="3" fill="#0f172a" stroke="#475569" />
              <text x="1532" y="114" textAnchor="middle" fill="#e2e8f0" fontSize="8.5" fontWeight="700" fontFamily="monospace">C67 (10-9)</text>
              <text x="1532" y="129" textAnchor="middle" fill="#64748b" fontSize="7" fontFamily="monospace">FT288/2-03</text>
              <text x="1490" y="164" textAnchor="middle" fill="#94a3b8" fontSize="7.3" fontFamily="monospace">Use C66 + C67 together</text>
              <text x="1490" y="178" textAnchor="middle" fill="#94a3b8" fontSize="7.3" fontFamily="monospace">for emergency load descent.</text>
              <text x="1490" y="196" textAnchor="middle" fill="#f59e0b" fontSize="7.2" fontFamily="monospace">NORMALLY CLOSED !!</text>
              <text x="1490" y="210" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">Rigid tube 1/4" / 3/8" to tank</text>

              <!-- CAUTION BOX -->
              <rect x="1398" y="276" width="290" height="100" rx="6" fill="#1c1917" stroke="#f59e0b" strokeDasharray="5 3" />
              <text x="1414" y="297" fill="#fbbf24" fontSize="10" fontWeight="800" fontFamily="monospace">CAUTION:</text>
              <text x="1414" y="314" fill="#fde68a" fontSize="7.8" fontFamily="monospace">SWITCH IN MANUAL MODE ONLY FOR</text>
              <text x="1414" y="328" fill="#fde68a" fontSize="7.8" fontFamily="monospace">DESCENT LOADING IN EMERGENCY PHASE.</text>
              <text x="1414" y="342" fill="#fde68a" fontSize="7.8" fontFamily="monospace">AT THE END OF OPERATION RE-SWITCH</text>
              <text x="1414" y="356" fill="#fde68a" fontSize="7.8" fontFamily="monospace">ALWAYS IN AUTOMATIC MODE.</text>

              <!-- 4. GAUGE A65 (4), ISOLATION C68 (5), PRESSURE SWITCHES SP65 & SP66 (7) -->
              <rect x="1704" y="236" width="420" height="156" rx="6" fill="#0b1120" stroke="#334155" />
              <text x="1914" y="256" textAnchor="middle" fill="#cbd5e1" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                NEGATIVE BRAKE DETECTION & GAUGE (A65 • C68 • SP65/66)
              </text>
              <!-- Gauge A65 -->
              <circle cx="1760" cy="308" r="24" fill="#0f172a" stroke=${brakePressureConfirmed ? '#22c55e' : '#64748b'} strokeWidth="1.5" />
              <line x1="1760" y1="308" x2=${brakePressureConfirmed ? 1775 : 1746} y2=${brakePressureConfirmed ? 295 : 320} stroke="#f59e0b" strokeWidth="2" />
              <text x="1760" y="348" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontWeight="700" fontFamily="monospace">A65: ${brakeGaugeBar} bar</text>
              <text x="1760" y="362" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">C68 (5) Open</text>

              <${PressureSwitchBadge} x=${1830} y=${286} w=${136} tag="SP65" active=${ps.SP65} setpoint="100b" activeText="BRAKE OFF" normalText="BRAKE ON" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${PressureSwitchBadge} x=${1976} y=${286} w=${136} tag="SP66" active=${ps.SP66} setpoint="100b" activeText="BRAKE OFF" normalText="BRAKE ON" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <text x="1972" y="346" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">
                Item 7: PXA4GE-40/160 CELLA (100 bar)
              </text>
              <text x="1972" y="362" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">
                ON / OFF Detection of Negative Brake
              </text>

              <!-- 5. 3-WAY BALL VALVE C65 (6) [MANU / AUTO] -->
              <rect x="1595" y="424" width="290" height="86" rx="6" fill="#0b1120" stroke=${manuMode ? '#f59e0b' : '#334155'} />
              <text x="1740" y="444" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                3-WAY SELECTOR VALVE C65 (6 • 3/8")
              </text>
              <g
                transform="translate(1635, 458)"
                style=${{ cursor: simMode ? 'pointer' : 'default' }}
                onMouseDown=${(e) => e.stopPropagation()}
                onClick=${(e) => {
                  e.stopPropagation();
                  if (simMode) setManuMode((mode) => !mode);
                }}
              >
                <rect width="210" height="36" rx="5" fill="#0f172a" stroke=${manuMode ? '#f59e0b' : '#22c55e'} strokeWidth="1.4" />
                <rect x="4" y="4" width="98" height="28" rx="3" fill=${manuMode ? '#b45309' : 'transparent'} />
                <text x="53" y="22" textAnchor="middle" fill=${manuMode ? '#ffffff' : '#64748b'} fontSize="9" fontWeight="800" fontFamily="monospace">MANU</text>
                <rect x="108" y="4" width="98" height="28" rx="3" fill=${!manuMode ? '#15803d' : 'transparent'} />
                <text x="157" y="22" textAnchor="middle" fill=${!manuMode ? '#ffffff' : '#64748b'} fontSize="9" fontWeight="800" fontFamily="monospace">AUTO</text>
              </g>

              <!-- Pipes around Brakes, C65, Hand Pump, and Solenoid Block -->
              <${Pipe} d="M 1740 200 L 1690 200 L 1690 424 L 1590 424 L 1590 520 L 1740 520 L 1740 510" active=${brakeReleaseCommanded} />
              <${Pipe} d="M 1690 310 L 1736 310" active=${brakePressureConfirmed} />
              <${Pipe} d="M 1690 310 L 1720 310 L 1720 274 L 1900 274 L 1900 286" active=${brakePressureConfirmed} />
              <${Pipe} d="M 1900 274 L 2044 274 L 2044 286" active=${brakePressureConfirmed} />
              <circle cx="1690" cy="310" r="3" fill=${brakePressureConfirmed ? '#f59e0b' : '#64748b'} />
              <circle cx="1720" cy="274" r="3" fill=${brakePressureConfirmed ? '#f59e0b' : '#64748b'} />
              <${Pipe} d="M 1595 467 L 1500 467 L 1500 580" active=${manualBrakeCommanded} />

              <!-- 6. HAND PUMP (3: OMFB PMS12/3+VS, 3 LITRI) -->
              <rect x="1398" y="580" width="230" height="295" rx="6" fill="#0b1120" stroke="#334155" />
              <text x="1513" y="600" textAnchor="middle" fill="#cbd5e1" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                HAND PUMP (3) — OMFB
              </text>
              <text x="1513" y="614" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">
                PMS12/3+VS (12 cm³/p • 3 L Tank)
              </text>
              <circle cx="1470" cy="672" r="22" fill="#0f172a" stroke=${manualBrakeCommanded ? '#f59e0b' : '#64748b'} strokeWidth="1.5" />
              <polygon points="1470,652 1463,665 1477,665" fill="#94a3b8" />
              <text x="1470" y="710" textAnchor="middle" fill="#cbd5e1" fontSize="8" fontFamily="monospace">C70 Pump</text>
              <text x="1558" y="666" textAnchor="middle" fill="#ef4444" fontSize="8.5" fontWeight="700" fontFamily="monospace">R65</text>
              <text x="1558" y="680" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">220 Bar</text>
              <text x="1558" y="710" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">C69 Release</text>
              <rect x="1420" y="732" width="186" height="44" rx="4" fill="#020617" stroke="#475569" />
              <text x="1513" y="758" textAnchor="middle" fill="#38bdf8" fontSize="8.5" fontWeight="700" fontFamily="monospace">3 LITRI RESERVOIR</text>

              ${simMode &&
              html`
                <g
                  transform="translate(1420, 796)"
                  style=${{ cursor: 'pointer' }}
                  onMouseDown=${(e) => e.stopPropagation()}
                  onClick=${(e) => {
                    e.stopPropagation();
                    setHandPumpActive((active) => !active);
                  }}
                >
                  <rect width="186" height="34" rx="4" fill=${handPumpActive ? '#b45309' : '#1e293b'} stroke=${handPumpActive ? '#f59e0b' : '#475569'} />
                  <text x="93" y="21" textAnchor="middle" fill="#f8fafc" fontSize="8.5" fontWeight="700" fontFamily="monospace">
                    ${handPumpActive ? 'BLEED C69 (0 bar)' : 'PUMP C70 (220 bar)'}
                  </text>
                </g>
              `}

              <!-- 7. PRESSURE INTENSIFIER (2: OB.7274.00.00 OLEOBI) -->
              <rect x="1644" y="745" width="224" height="195" rx="6" fill="#0b1120" stroke="#334155" />
              <text x="1756" y="765" textAnchor="middle" fill="#cbd5e1" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                INTENSIFIER (2) — OLEOBI
              </text>
              <text x="1756" y="780" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">
                OB.7274.00.00 • 3/8" BSP
              </text>
              <rect x="1668" y="794" width="176" height="80" rx="4" fill="#0f172a" stroke=${brakeReleased ? '#f59e0b' : '#475569'} />
              <text x="1756" y="816" textAnchor="middle" fill="#f59e0b" fontSize="11" fontWeight="800" fontFamily="monospace">RAPP. = 1:2</text>
              <text x="1756" y="836" textAnchor="middle" fill="#cbd5e1" fontSize="8.2" fontFamily="monospace">R66: 110 Bar • R67: 8 L/min</text>
              <text x="1756" y="856" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">Max Intensified: 220 bar</text>
              <text x="1700" y="925" fill="#94a3b8" fontSize="8" fontFamily="monospace">AL (In)</text>
              <text x="1792" y="925" fill="#94a3b8" fontSize="8" fontFamily="monospace">B (Drain)</text>
              <text x="1834" y="834" fill="#f59e0b" fontSize="8" fontWeight="700" fontFamily="monospace">AH</text>

              <!-- P supply route to End Stroke 11 stays outside the pressure indicator panel -->
              <${Pipe} d="M 1765 940 L 1765 965 L 2130 965 L 2130 232 L 2106 232" active=${brakeReleaseCommanded} />
              <circle cx="1765" cy="940" r="3" fill=${brakeReleaseCommanded ? '#f59e0b' : '#64748b'} />
              <text x="1773" y="980" fill="#f59e0b" fontSize="7.5" fontFamily="monospace">P SUPPLY 3/8" ← HPU (50011436)</text>

              <!-- 8. SOLENOID VALVE BLOCK (1: OLEOBI, Y65 & Y66) -->
              <rect x="1886" y="560" width="238" height="380" rx="6" fill="#0b1120" stroke="#334155" />
              <${Pipe} d="M 1868 830 L 1898 830 L 1898 630 L 1916 630" active=${brakeReleaseCommanded} />
              <circle cx="1916" cy="630" r="3" fill=${brakeReleaseCommanded ? '#f59e0b' : '#64748b'} />
              <${Pipe} d="M 1916 644 L 1880 644 L 1880 990 L 1815 990" returnActive=${true} dashed=${true} />
              <circle cx="1815" cy="990" r="3" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="0.8" />
              <text x="1822" y="1005" fill="#38bdf8" fontSize="7.5" fontFamily="monospace">T RETURN 1/2" → HPU (50011436)</text>
              <${Pipe} d="M 1916 644 L 1880 644 L 1880 990 L 1815 990" returnActive=${true} dashed=${true} />
              <circle cx="1815" cy="990" r="3" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="0.8" />
              <${Pipe} d="M 1885 467 L 2120 467 L 2120 612 L 2070 612 L 2070 620" active=${autoBrakeCommanded} />
              <circle cx="2070" cy="620" r="3" fill=${autoBrakeCommanded ? '#f59e0b' : '#64748b'} />
              <text x="2005" y="582" textAnchor="middle" fill="#38bdf8" fontSize="9.8" fontWeight="700" fontFamily="monospace">
                SOLENOID BLOCK (1) — OLEOBI
              </text>
              <text x="2005" y="597" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">
                SOLENOID VALVE ON/OFF BRAKE
              </text>
              <text x="1912" y="622" fill="#f59e0b" fontSize="8" fontFamily="monospace">P (3/8")</text>
              <text x="1924" y="644" fill="#38bdf8" fontSize="8" fontFamily="monospace">T (3/8")</text>
              <text x="2080" y="622" fill="#22c55e" fontSize="8" fontFamily="monospace">B (3/8")</text>

              <!-- Dual 3/2 Symbols -->
              ${[
                { tag: 'Y65', x: 1900, active: sov.Y65 },
                { tag: 'Y66', x: 2012, active: sov.Y66 },
              ].map(
                (v) => html`
                  <g key=${v.tag} transform=${`translate(${v.x}, 662)`}>
                    <rect x="12" y="0" width="76" height="44" fill="#020617" stroke="#64748b" />
                    <line x1="50" y1="0" x2="50" y2="44" stroke="#475569" />
                    <line x1="25" y1="38" x2="38" y2="6" stroke=${v.active ? '#22c55e' : '#64748b'} strokeWidth="1.4" />
                    <line x1="62" y1="6" x2="76" y2="38" stroke=${!v.active ? '#38bdf8' : '#64748b'} strokeWidth="1.4" />
                    <${SingleSovBadge} x=${0} y=${56} w=${100} h=${36} tag=${v.tag} label="On/Off Brake" active=${v.active} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                  </g>
                `
              )}

              <text x="2005" y="790" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">
                Redundant Fail-Safe Brake Valves:
              </text>
              <text x="2005" y="806" textAnchor="middle" fill=${brakeSolenoidsEnergized ? '#4ade80' : '#f59e0b'} fontSize="8" fontWeight="700" fontFamily="monospace">
                ${brakeSolenoidsEnergized ? 'Y65 + Y66 ENERGIZED' : 'BOTH RELEASE VALVES REQUIRED'}
              </text>
              <text x="2005" y="822" textAnchor="middle" fill=${brakePressureConfirmed ? '#4ade80' : '#f59e0b'} fontSize="7.5" fontFamily="monospace">
                SP65 / SP66: ${brakePressureConfirmed ? 'PRESSURE CONFIRMED' : 'NOT CONFIRMED'}
              </text>
              <text x="2005" y="838" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">
                Port P: 3/8" from Intensifier AH
              </text>
              <text x="2005" y="854" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">
                Port B: 3/8" to C65 AUTO
              </text>
              <text x="2005" y="870" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">
                Port T: 3/8" Return to HPU T
              </text>

              <!-- 9. TITLE BLOCK (Bottom Right) -->
              <g transform="translate(1398, 1068)">
                <rect x="0" y="0" width="726" height="126" fill="#0b1120" stroke="#334155" strokeWidth="1.4" />
                <line x1="0" y1="42" x2="726" y2="42" stroke="#334155" />
                <line x1="0" y1="84" x2="726" y2="84" stroke="#334155" />
                <line x1="250" y1="0" x2="250" y2="126" stroke="#334155" />
                <line x1="505" y1="0" x2="505" y2="84" stroke="#334155" />

                <text x="16" y="27" fill="#38bdf8" fontSize="14" fontWeight="800" fontFamily="monospace">DRILLMEC</text>
                <text x="266" y="16" fill="#64748b" fontSize="8" fontFamily="monospace">MACCHINA TIPO</text>
                <text x="266" y="33" fill="#e2e8f0" fontSize="12" fontWeight="700" fontFamily="monospace">VERTICAL PIPE HANDLER (AVPH)</text>
                <text x="520" y="16" fill="#64748b" fontSize="8" fontFamily="monospace">NOTE / L.P.</text>
                <text x="520" y="33" fill="#e2e8f0" fontSize="10.5" fontFamily="monospace">019820203 / 019822038</text>

                <text x="16" y="68" fill="#94a3b8" fontSize="10.5" fontFamily="monospace">DIGITAL HYDRAULIC TWIN</text>
                <text x="266" y="58" fill="#64748b" fontSize="8" fontFamily="monospace">DRAWN / CHECKED</text>
                <text x="266" y="75" fill="#cbd5e1" fontSize="10" fontFamily="monospace">RIZZI / QUEIROLO (2019–2020)</text>
                <text x="520" y="58" fill="#64748b" fontSize="8" fontFamily="monospace">OPC TAG MAPPING</text>
                <text x="520" y="75" fill="#22c55e" fontSize="10.5" fontWeight="700" fontFamily="monospace">
                  ${showLabels ? '6 TAGS' : 'ACTIVE'}
                </text>

                <text x="16" y="110" fill="#e2e8f0" fontSize="11.5" fontWeight="700" fontFamily="monospace">WINCH DISK BRAKE</text>
                <text x="488" y="110" textAnchor="middle" fill="#38bdf8" fontSize="14" fontWeight="800" fontFamily="monospace">
                  50011480
                </text>
              </g>
            </g>
            </g>
          </g>
        </svg>
      </div>

      <!-- Bottom Slim Legend Bar -->
      <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-0.5 bg-slate-900/90 border-t border-slate-800 text-[10px] font-mono text-slate-300">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-amber-400 inline-block rounded"></span> Pressurized</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-red-500 inline-block rounded"></span> Alarm / High</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-sky-400 inline-block rounded"></span> Return / Drain</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-slate-600 inline-block rounded"></span> Idle</span>
        </div>
        <span className="text-slate-500">Click Y65/Y66, SP65/SP66/SP70/SP71, or C65 MANU/AUTO &amp; Hand Pump in Simulation Mode</span>
      </div>
    </div>
  `;
}
