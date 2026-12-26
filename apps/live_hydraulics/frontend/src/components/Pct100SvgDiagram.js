import React, { useState, useRef, useEffect } from 'react';
import htm from 'htm';
import { constrainDiagramPan } from './diagramPan.js';
import { PCT100_DATA } from '../data/pct100Schema.js';

const html = htm.bind(React.createElement);

// Helper colors for hydraulic lines
const LINE_IDLE = '#475569';
const LINE_PRESSURE = '#f59e0b';
const LINE_HIGH = '#ef4444';
const LINE_RETURN = '#38bdf8';
const LINE_PILOT = '#64748b';

function ValveSection({
  x,
  y,
  tagA,
  tagB,
  flowA,
  flowB,
  reliefA,
  reliefB,
  label,
  telemetry,
  selectedTag,
  onSelectTag,
  onToggleSov,
  simMode,
}) {
  const onA = Boolean(telemetry.sov[tagA]);
  const onB = Boolean(telemetry.sov[tagB]);
  const isSelA = selectedTag === tagA;
  const isSelB = selectedTag === tagB;

  return html`
    <g transform=${`translate(${x}, ${y})`}>
      <!-- Section Housing -->
      <rect x="0" y="0" width="96" height="156" rx="4" fill="#0f172a" stroke="#334155" strokeWidth="1.2" />
      <!-- Function Label Header -->
      <text x="48" y="-8" textAnchor="middle" fill="#94a3b8" fontSize="9.5" fontWeight="600" fontFamily="monospace">
        ${label}
      </text>

      <!-- Ports A & B top -->
      <circle cx="26" cy="0" r="3" fill=${onA ? LINE_PRESSURE : '#64748b'} />
      <circle cx="70" cy="0" r="3" fill=${onB ? LINE_PRESSURE : '#64748b'} />
      <text x="19" y="11" fill="#cbd5e1" fontSize="9" fontFamily="monospace">A</text>
      <text x="74" y="11" fill="#cbd5e1" fontSize="9" fontFamily="monospace">B</text>
      <text x="6" y="21" fill="#64748b" fontSize="7.5" fontFamily="monospace">${flowA}</text>
      <text x="58" y="21" fill="#64748b" fontSize="7.5" fontFamily="monospace">${flowB}</text>

      <!-- Internal Reliefs R...A / R...B -->
      <rect x="12" y="26" width="72" height="18" rx="2" fill="#1e293b" stroke="#475569" strokeWidth="0.9" />
      <text x="48" y="38" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">${reliefB}</text>
      <rect x="12" y="48" width="72" height="18" rx="2" fill="#1e293b" stroke="#475569" strokeWidth="0.9" />
      <text x="48" y="60" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">${reliefA}</text>

      <!-- 4/3 Directional Spool Symbol -->
      <g transform="translate(22, 74)">
        <rect x="0" y="0" width="52" height="58" fill="#020617" stroke="#64748b" strokeWidth="1.1" />
        <line x1="0" y1="19" x2="52" y2="19" stroke="#475569" strokeWidth="0.9" />
        <line x1="0" y1="39" x2="52" y2="39" stroke="#475569" strokeWidth="0.9" />
        <!-- Top box (A energized) -->
        <line x1="12" y1="16" x2="12" y2="3" stroke=${onA ? '#22c55e' : '#64748b'} strokeWidth="1.4" />
        <line x1="40" y1="3" x2="40" y2="16" stroke=${onA ? '#38bdf8' : '#64748b'} strokeWidth="1.4" />
        <!-- Center box (neutral) -->
        <line x1="12" y1="22" x2="12" y2="27" stroke="#64748b" strokeWidth="1.4" />
        <line x1="40" y1="22" x2="40" y2="27" stroke="#64748b" strokeWidth="1.4" />
        <line x1="8" y1="27" x2="16" y2="27" stroke="#64748b" strokeWidth="1.4" />
        <line x1="36" y1="27" x2="44" y2="27" stroke="#64748b" strokeWidth="1.4" />
        <!-- Bottom box (B energized) -->
        <line x1="12" y1="55" x2="40" y2="42" stroke=${onB ? '#22c55e' : '#64748b'} strokeWidth="1.4" />
        <line x1="40" y1="55" x2="12" y2="42" stroke=${onB ? '#38bdf8' : '#64748b'} strokeWidth="1.4" />
      </g>

      <!-- Bottom Solenoid Coils (SOV A & B) -->
      <g
        transform="translate(4, 162)"
        style=${{ cursor: 'pointer' }}
        onClick=${(e) => {
          e.stopPropagation();
          onSelectTag(tagA, 'SOV');
          if (simMode) onToggleSov(tagA);
        }}
      >
        <rect
          x="0"
          y="0"
          width="88"
          height="21"
          rx="4"
          fill=${onA ? '#14532d' : '#1e293b'}
          stroke=${isSelA ? '#38bdf8' : onA ? '#22c55e' : '#475569'}
          strokeWidth=${isSelA ? '2' : '1.2'}
        />
        <circle cx="11" cy="10.5" r="4" fill=${onA ? '#22c55e' : '#475569'} />
        <text x="20" y="14" fill=${onA ? '#dcfce7' : '#cbd5e1'} fontSize="10" fontWeight="700" fontFamily="monospace">
          ${tagA}
        </text>
        <text x="82" y="14" textAnchor="end" fill=${onA ? '#4ade80' : '#64748b'} fontSize="8.5" fontWeight="700" fontFamily="monospace">
          ${onA ? 'ON' : 'OFF'}
        </text>
      </g>

      <g
        transform="translate(4, 187)"
        style=${{ cursor: 'pointer' }}
        onClick=${(e) => {
          e.stopPropagation();
          onSelectTag(tagB, 'SOV');
          if (simMode) onToggleSov(tagB);
        }}
      >
        <rect
          x="0"
          y="0"
          width="88"
          height="21"
          rx="4"
          fill=${onB ? '#14532d' : '#1e293b'}
          stroke=${isSelB ? '#38bdf8' : onB ? '#22c55e' : '#475569'}
          strokeWidth=${isSelB ? '2' : '1.2'}
        />
        <circle cx="11" cy="10.5" r="4" fill=${onB ? '#22c55e' : '#475569'} />
        <text x="20" y="14" fill=${onB ? '#dcfce7' : '#cbd5e1'} fontSize="10" fontWeight="700" fontFamily="monospace">
          ${tagB}
        </text>
        <text x="82" y="14" textAnchor="end" fill=${onB ? '#4ade80' : '#64748b'} fontSize="8.5" fontWeight="700" fontFamily="monospace">
          ${onB ? 'ON' : 'OFF'}
        </text>
      </g>
    </g>
  `;
}

function PressureTransducerBadge({ x, y, tag, value, unit = 'bar', warnHigh = 250, selectedTag, onSelectTag }) {
  const isSelected = selectedTag === tag;
  const isHigh = value >= warnHigh;
  const isPressurized = value >= 15;
  const borderColor = isSelected ? '#38bdf8' : isHigh ? '#ef4444' : isPressurized ? '#f59e0b' : '#475569';
  const textColor = isHigh ? '#fca5a5' : isPressurized ? '#fde68a' : '#94a3b8';

  return html`
    <g
      transform=${`translate(${x}, ${y})`}
      style=${{ cursor: 'pointer' }}
      onClick=${(e) => {
        e.stopPropagation();
        onSelectTag(tag, 'PT');
      }}
    >
      <rect
        x="0"
        y="0"
        width="92"
        height="34"
        rx="5"
        fill="#0b1120"
        stroke=${borderColor}
        strokeWidth=${isSelected ? '2.2' : '1.4'}
      />
      <!-- PT Symbol Circle -->
      <circle cx="13" cy="17" r="7" fill="#1e293b" stroke=${borderColor} strokeWidth="1.1" />
      <text x="13" y="19.5" textAnchor="middle" fill=${borderColor} fontSize="7.5" fontWeight="700" fontFamily="monospace">
        PT
      </text>
      <text x="25" y="12" fill="#94a3b8" fontSize="8.5" fontWeight="700" fontFamily="monospace">
        ${tag}
      </text>
      <text x="25" y="27" fill=${textColor} fontSize="11.5" fontWeight="800" fontFamily="monospace">
        ${Number(value).toFixed(1)} ${unit}
      </text>
    </g>
  `;
}

function PressureSwitchBadge({ x, y, tag, active, setpoint, kind = 'status', selectedTag, onSelectTag, onTogglePs, simMode }) {
  const isSelected = selectedTag === tag;
  const isFault = kind === 'fault' && active;
  const isTripped = kind !== 'fault' && active;

  const bg = isFault ? '#450a0a' : isTripped ? '#052e16' : '#0f172a';
  const stroke = isSelected ? '#38bdf8' : isFault ? '#ef4444' : isTripped ? '#22c55e' : '#475569';
  const labelColor = isFault ? '#fca5a5' : isTripped ? '#4ade80' : '#64748b';
  const stateText = isFault ? 'CLOGGED!' : isTripped ? 'TRIPPED' : 'NORMAL';

  return html`
    <g
      transform=${`translate(${x}, ${y})`}
      style=${{ cursor: 'pointer' }}
      onClick=${(e) => {
        e.stopPropagation();
        onSelectTag(tag, 'PS');
        if (simMode) onTogglePs(tag);
      }}
    >
      <rect
        x="0"
        y="0"
        width="94"
        height="32"
        rx="5"
        fill=${bg}
        stroke=${stroke}
        strokeWidth=${isSelected ? '2.2' : '1.3'}
        className=${isFault ? 'pulse-alarm' : ''}
      />
      <rect x="5" y="6" width="16" height="20" rx="2" fill="#1e293b" stroke=${stroke} strokeWidth="1" />
      <text x="13" y="19" textAnchor="middle" fill=${stroke} fontSize="7.5" fontWeight="700" fontFamily="monospace">
        PS
      </text>
      <text x="26" y="12" fill="#cbd5e1" fontSize="8.5" fontWeight="700" fontFamily="monospace">
        ${tag}
      </text>
      <text x="26" y="25" fill=${labelColor} fontSize="8.5" fontWeight="800" fontFamily="monospace">
        ${stateText}
      </text>
      <text x="89" y="12" textAnchor="end" fill="#64748b" fontSize="7" fontFamily="monospace">
        ${setpoint}b
      </text>
    </g>
  `;
}

function SingleSovBadge({ x, y, tag, label, active, selectedTag, onSelectTag, onToggleSov, simMode }) {
  const isSelected = selectedTag === tag;
  return html`
    <g
      transform=${`translate(${x}, ${y})`}
      style=${{ cursor: 'pointer' }}
      onClick=${(e) => {
        e.stopPropagation();
        onSelectTag(tag, 'SOV');
        if (simMode) onToggleSov(tag);
      }}
    >
      <rect
        x="0"
        y="0"
        width="104"
        height="30"
        rx="5"
        fill=${active ? '#14532d' : '#1e293b'}
        stroke=${isSelected ? '#38bdf8' : active ? '#22c55e' : '#475569'}
        strokeWidth=${isSelected ? '2' : '1.3'}
      />
      <circle cx="12" cy="15" r="4.5" fill=${active ? '#22c55e' : '#64748b'} />
      <text x="22" y="13" fill=${active ? '#dcfce7' : '#e2e8f0'} fontSize="9.5" fontWeight="700" fontFamily="monospace">
        ${tag}
      </text>
      <text x="22" y="24" fill=${active ? '#86efac' : '#94a3b8'} fontSize="7.5" fontFamily="monospace">
        ${label}
      </text>
      <text x="97" y="18" textAnchor="end" fill=${active ? '#4ade80' : '#64748b'} fontSize="8.5" fontWeight="800" fontFamily="monospace">
        ${active ? 'ON' : 'OFF'}
      </text>
    </g>
  `;
}

function Pipe({ d, active, returnActive, highPressure, label }) {
  const stroke = highPressure ? LINE_HIGH : active ? LINE_PRESSURE : returnActive ? LINE_RETURN : LINE_IDLE;
  const isFlowing = active || returnActive;
  return html`
    <g>
      <path d=${d} fill="none" stroke=${stroke} strokeWidth=${isFlowing ? '3' : '1.8'} strokeLinejoin="round" strokeLinecap="round" />
      ${isFlowing &&
      html`
        <path
          d=${d}
          fill="none"
          stroke=${active ? '#fef08a' : '#bae6fd'}
          strokeWidth="2"
          strokeDasharray="8 10"
          className="flow-animate"
          strokeLinejoin="round"
        />
      `}
      ${label &&
      html`
        <text fill="#64748b" fontSize="8" fontFamily="monospace">${label}</text>
      `}
    </g>
  `;
}

function CylinderSymbol({ x, y, w = 130, h = 28, activeA, activeB, vertical = false, label }) {
  const shift = activeA ? 14 : activeB ? -10 : 0;
  if (vertical) {
    return html`
      <g transform=${`translate(${x}, ${y})`}>
        <rect x="0" y="0" width=${h} height=${w} rx="2" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.5" />
        <rect x="3" y=${w * 0.45 - shift} width=${h - 6} height="10" fill=${activeA || activeB ? '#f59e0b' : '#64748b'} />
        <line x1=${h / 2} y1=${w * 0.45 - shift} x2=${h / 2} y2=${-22 - shift} stroke="#cbd5e1" strokeWidth="4" />
        ${label &&
        html`<text x=${h / 2} y=${w + 14} textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">${label}</text>`}
      </g>
    `;
  }
  return html`
    <g transform=${`translate(${x}, ${y})`}>
      <rect x="0" y="0" width=${w} height=${h} rx="2" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.5" />
      <rect x=${w * 0.42 + shift} y="3" width="10" height=${h - 6} fill=${activeA || activeB ? '#f59e0b' : '#64748b'} />
      <line x1=${w * 0.42 + shift + 10} y1=${h / 2} x2=${w + 22 + shift} y2=${h / 2} stroke="#cbd5e1" strokeWidth="4" />
      ${label &&
      html`<text x=${w / 2} y=${-6} textAnchor="middle" fill="#cbd5e1" fontSize="9" fontWeight="700" fontFamily="monospace">${label}</text>`}
    </g>
  `;
}

export default function Pct100SvgDiagram({
  telemetry,
  selectedTag,
  onSelectTag,
  onToggleSov,
  onTogglePs,
  simMode,
  opcConnected,
  showLabels,
}) {
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 });
  const [dragging, setDragging] = useState(false);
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
  const mainPressurized = pt.SC410 > 12;
  const mobileEnabled = mainPressurized && sov.Y420;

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
    if (preset === 'fixed') updateTransform({ x: 240, y: 40, scale: 1.45 });
    if (preset === 'mobile') updateTransform({ x: -480, y: 20, scale: 1.25 });
  };

  return html`
    <div className="w-full h-full bg-slate-950 flex flex-col overflow-hidden select-none rounded-xl border border-slate-800">
      <!-- Top Slim Pan/Zoom Toolbar -->
      <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-0.5 bg-slate-900/90 border-b border-slate-800 text-[10px]">
        <div className="flex items-center gap-1">
          <button onClick=${() => updateTransform((t) => ({ ...t, scale: Math.min(2.8, t.scale * 1.08) }))} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono">+</button>
          <button onClick=${() => updateTransform((t) => ({ ...t, scale: Math.max(0.45, t.scale * 0.925) }))} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono">-</button>
          <span className="px-1 text-slate-400 font-mono">${Math.round(transform.scale * 100)}%</span>
          <div className="w-px h-3 bg-slate-700 mx-0.5"></div>
          <button onClick=${() => zoomToPreset('fit')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 font-medium">Fit All</button>
          <button onClick=${() => zoomToPreset('fixed')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-300">Fixed Frame</button>
          <button onClick=${() => zoomToPreset('mobile')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-300">Mobile Frame</button>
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
        viewBox="0 0 1800 1120"
        className=${`block ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        style=${{ width: `${svgScale * 100}%`, height: `${svgScale * 100}%`, transition: 'width 160ms ease-in-out, height 160ms ease-in-out' }}
        onMouseDown=${handleMouseDown}
        onMouseMove=${handleMouseMove}
        onMouseUp=${handleMouseUp}
        onMouseLeave=${handleMouseUp}
      >
        <defs>
          <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#0f172a" strokeWidth="1" />
          </pattern>
        </defs>

        <g transform=${`translate(${transform.x / svgScale}, ${transform.y / svgScale}) scale(${contentScale})`}>
          <!-- Blueprint Background -->
          <rect x="0" y="0" width="1800" height="1120" fill="#030712" />
          <rect x="0" y="0" width="1800" height="1120" fill="url(#grid)" />

          <!-- Outer Engineering Border -->
          <rect x="14" y="14" width="1772" height="1092" fill="none" stroke="#1e293b" strokeWidth="2" />

          <!-- Fixed Frame vs Mobile Frame Divider -->
          <line x1="635" y1="24" x2="635" y2="1085" stroke="#334155" strokeWidth="2" strokeDasharray="10 6" />
          <rect x="505" y="1062" width="260" height="22" rx="4" fill="#0f172a" stroke="#334155" />
          <text x="625" y="1077" textAnchor="end" fill="#94a3b8" fontSize="10" fontWeight="700" fontFamily="monospace">
            ◄ FIXED FRAME
          </text>
          <circle cx="635" cy="1073" r="4" fill="#38bdf8" />
          <text x="645" y="1077" textAnchor="start" fill="#94a3b8" fontSize="10" fontWeight="700" fontFamily="monospace">
            MOBILE FRAME ►
          </text>

          <!-- ========================================================= -->
          <!-- MAIN SUPPLY P & RETURN R BUSES (Bottom)                    -->
          <!-- ========================================================= -->
          <!-- Quick Couplings Labels -->
          <g transform="translate(24, 965)">
            <text x="0" y="12" fill="#f59e0b" fontSize="11" fontWeight="700" fontFamily="monospace">P (1.1/4")</text>
            <text x="0" y="56" fill="#38bdf8" fontSize="11" fontWeight="700" fontFamily="monospace">R (1.1/2")</text>
            <text x="0" y="92" fill="#64748b" fontSize="10" fontFamily="monospace">Dr (3/4")</text>
          </g>

          <!-- Main Supply Pipe P: Couplings -> Filter 15 -> Check -> SC410 -> Fixed 01 & Prop 34 & Mobile 02 -->
          <${Pipe} d="M 92 973 L 345 973 L 345 935 L 130 935 L 130 855" active=${mainPressurized} highPressure=${pt.SC410 > 255} />
          <${Pipe} d="M 345 935 L 555 935 L 555 885" active=${mainPressurized} />
          <${Pipe} d="M 555 935 L 705 935 L 705 855" active=${mobileEnabled} />

          <!-- Main Return Pipe R -->
          <${Pipe} d="M 92 1018 L 735 1018 L 735 855" returnActive=${mainPressurized} />
          <${Pipe} d="M 155 1018 L 155 855" returnActive=${mainPressurized} />
          <${Pipe} d="M 585 1018 L 585 885" returnActive=${mobileEnabled} />

          <!-- Drain Line Dr -->
          <path d="M 92 1052 L 1660 1052 L 1660 950" fill="none" stroke="#334155" strokeWidth="1.4" strokeDasharray="5 4" />

          <!-- Filter (15) & Clogging Indicator SP400 (14) -->
          <g transform="translate(150, 954)">
            <polygon points="0,19 18,0 36,19 18,38" fill="#0f172a" stroke=${ps.SP400 ? '#ef4444' : '#94a3b8'} strokeWidth="1.5" />
            <line x1="18" y1="3" x2="18" y2="35" stroke="#64748b" strokeDasharray="3 2" />
            <text x="18" y="50" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">FILTER (15)</text>
          </g>
          <${PressureSwitchBadge}
            x=${105}
            y=${918}
            tag="SP400"
            active=${ps.SP400}
            setpoint="5.0"
            kind="fault"
            selectedTag=${selectedTag}
            onSelectTag=${onSelectTag}
            onTogglePs=${onTogglePs}
            simMode=${simMode}
          />

          <!-- Main Pressure Transducer SC410 (07) -->
          <${PressureTransducerBadge}
            x=${235}
            y=${982}
            tag="SC410"
            value=${pt.SC410}
            warnHigh=${255}
            selectedTag=${selectedTag}
            onSelectTag=${onSelectTag}
          />

          <!-- Proportional Main Supply Valve (34) HAWE PSV6B1/350-5 + Y420 -->
          <g transform="translate(525, 845)">
            <rect x="0" y="0" width="98" height="60" rx="4" fill="#0f172a" stroke="#475569" strokeWidth="1.3" />
            <text x="49" y="14" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontWeight="700" fontFamily="monospace">
              VALVE (34) PSV6B1
            </text>
            <text x="49" y="26" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">
              LS SUPPLY / 350 BAR
            </text>
            <${SingleSovBadge}
              x=${-3}
              y=${34}
              tag="Y420"
              label="Mobile Enable"
              active=${sov.Y420}
              selectedTag=${selectedTag}
              onSelectTag=${onSelectTag}
              onToggleSov=${onToggleSov}
              simMode=${simMode}
            />
          </g>

          <!-- ========================================================= -->
          <!-- FIXED FRAME DISTRIBUTOR (01) HAWE PSV4S1/250-3            -->
          <!-- ========================================================= -->
          <g>
            <rect x="75" y="640" width="445" height="225" rx="6" fill="#070d1a" stroke="#334155" strokeWidth="1.5" strokeDasharray="6 3" />
            <text x="90" y="658" fill="#38bdf8" fontSize="11" fontWeight="700" fontFamily="monospace">
              FIXED FRAME DISTRIBUTOR (01) — HAWE PSV4S1/250-3 [R400: 250 bar]
            </text>
            <!-- Gauge A400 (13) -->
            <circle cx="105" cy="705" r="14" fill="#0f172a" stroke="#64748b" strokeWidth="1.3" />
            <line x1="105" y1="705" x2="114" y2="696" stroke="#f59e0b" strokeWidth="1.5" />
            <text x="105" y="730" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">A400</text>
            <text x="105" y="741" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">R400:250b</text>

            <${ValveSection}
              x=${138}
              y=${684}
              tagA="Y401A"
              tagB="Y401B"
              flowA="40L"
              flowB="25L"
              reliefA="R401A:100b"
              reliefB="R401B:200b"
              label="TONG IN/OUT"
              telemetry=${telemetry}
              selectedTag=${selectedTag}
              onSelectTag=${onSelectTag}
              onToggleSov=${onToggleSov}
              simMode=${simMode}
            />
            <${ValveSection}
              x=${262}
              y=${684}
              tagA="Y403A"
              tagB="Y403B"
              flowA="16L"
              flowB="16L"
              reliefA="R403A:200b"
              reliefB="R403B:200b"
              label="ROTATION"
              telemetry=${telemetry}
              selectedTag=${selectedTag}
              onSelectTag=${onSelectTag}
              onToggleSov=${onToggleSov}
              simMode=${simMode}
            />
            <${ValveSection}
              x=${386}
              y=${684}
              tagA="Y402A"
              tagB="Y402B"
              flowA="16L"
              flowB="16L"
              reliefA="R402A:80b"
              reliefB="R402B:140b"
              label="TONG UP/DN"
              telemetry=${telemetry}
              selectedTag=${selectedTag}
              onSelectTag=${onSelectTag}
              onToggleSov=${onToggleSov}
              simMode=${simMode}
            />
          </g>

          <!-- ========================================================= -->
          <!-- FIXED FRAME ACTUATORS                                     -->
          <!-- ========================================================= -->

          <!-- 1. TONG IN/OUT (2x Ø80xØ45x250) -->
          <g>
            <rect x="38" y="34" width="292" height="275" rx="6" fill="#070d1a" stroke="#1e293b" />
            <text x="184" y="52" textAnchor="middle" fill="#e2e8f0" fontSize="11.5" fontWeight="700" fontFamily="monospace">
              TONG IN / OUT (2x Ø80xØ45x250)
            </text>
            <!-- Pipes from Y401A/B (164, 208) -->
            <${Pipe} d="M 164 684 L 164 630 L 64 630 L 64 115 L 118 115" active=${sov.Y401A} returnActive=${sov.Y401B} />
            <${Pipe} d="M 208 684 L 208 620 L 82 620 L 82 140 L 180 140" active=${sov.Y401B} returnActive=${sov.Y401A} />
            <!-- Branch to second cylinder -->
            <${Pipe} d="M 64 218 L 118 218" active=${sov.Y401A} returnActive=${sov.Y401B} />
            <${Pipe} d="M 82 243 L 180 243" active=${sov.Y401B} returnActive=${sov.Y401A} />

            <!-- Overcenter blocks 05 -->
            <rect x="118" y="100" width="90" height="48" rx="3" fill="#0f172a" stroke="#475569" />
            <text x="163" y="120" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">05: R401B2 / A2</text>
            <text x="163" y="135" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">OVERCENTER 1.3x</text>
            <${CylinderSymbol} x=${118} y=${66} w=${130} h=${24} activeA=${sov.Y401A} activeB=${sov.Y401B} />

            <rect x="118" y="204" width="90" height="48" rx="3" fill="#0f172a" stroke="#475569" />
            <text x="163" y="224" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">05: R401B1 / A1</text>
            <text x="163" y="239" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">OVERCENTER 1.3x</text>
            <${CylinderSymbol} x=${118} y=${170} w=${130} h=${24} activeA=${sov.Y401A} activeB=${sov.Y401B} />
          </g>

          <!-- 2. COLUMN ROTATION (Motor + Manifold 03) -->
          <g>
            <rect x="38" y="330" width="292" height="275" rx="6" fill="#070d1a" stroke="#1e293b" />
            <text x="184" y="348" textAnchor="middle" fill="#e2e8f0" fontSize="11.5" fontWeight="700" fontFamily="monospace">
              COLUMN ROTATION (Manifold 03)
            </text>
            <${Pipe} d="M 288 684 L 288 625 L 138 625 L 138 440" active=${sov.Y403A} returnActive=${sov.Y403B} />
            <${Pipe} d="M 332 684 L 332 612 L 222 612 L 222 440" active=${sov.Y403B} returnActive=${sov.Y403A} />

            <!-- Manifold 03 -->
            <rect x="115" y="438" width="130" height="128" rx="4" fill="#0f172a" stroke="#475569" />
            <text x="180" y="456" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">OB.4208.00 (03)</text>
            <text x="180" y="476" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">R403A1/B1: 40 bar</text>
            <text x="180" y="492" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">R403A2/B2: 70 bar</text>

            <!-- Hydraulic Motor Circle -->
            <circle cx="180" cy="395" r="26" fill="#0f172a" stroke=${sov.Y403A || sov.Y403B ? '#f59e0b' : '#94a3b8'} strokeWidth="2" />
            <polygon points="180,371 174,383 186,383" fill=${sov.Y403A ? '#22c55e' : '#64748b'} />
            <polygon points="180,419 174,407 186,407" fill=${sov.Y403B ? '#22c55e' : '#64748b'} />
            <text x="180" y="399" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="700" fontFamily="monospace">
              ${sov.Y403A ? 'CW ↻' : sov.Y403B ? 'CCW ↺' : 'M'}
            </text>
          </g>

          <!-- 3. TONG UP/DOWN (Ø80xØ45x1000) -->
          <g>
            <rect x="350" y="330" width="265" height="275" rx="6" fill="#070d1a" stroke="#1e293b" />
            <text x="482" y="348" textAnchor="middle" fill="#e2e8f0" fontSize="11.5" fontWeight="700" fontFamily="monospace">
              TONG UP / DOWN (Ø80xØ45x1000)
            </text>
            <${Pipe} d="M 412 684 L 412 520 L 468 520" active=${sov.Y402A} returnActive=${sov.Y402B} />
            <${Pipe} d="M 456 684 L 456 545 L 516 545" active=${sov.Y402B} returnActive=${sov.Y402A} />

            <${CylinderSymbol} x=${465} y=${395} w=${135} h=${34} vertical=${true} activeA=${sov.Y402A} activeB=${sov.Y402B} />
            <text x="422" y="425" textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="monospace">R402B1 (04)</text>
            <text x="422" y="437" textAnchor="end" fill="#64748b" fontSize="7.5" fontFamily="monospace">170 bar</text>
            <text x="422" y="495" textAnchor="end" fill="#64748b" fontSize="7.5" fontFamily="monospace">Piloted Check (10)</text>
          </g>

          <!-- ========================================================= -->
          <!-- MOBILE FRAME DISTRIBUTOR (02) HAWE PSV6S1/250-5           -->
          <!-- ========================================================= -->
          <g>
            <rect x="655" y="640" width="945" height="232" rx="6" fill="#070d1a" stroke="#334155" strokeWidth="1.5" strokeDasharray="6 3" />
            <text x="670" y="658" fill="#38bdf8" fontSize="11" fontWeight="700" fontFamily="monospace">
              MOBILE FRAME DISTRIBUTOR (02) — HAWE PSV6S1/250-5 [R420: 250 bar]
            </text>

            <!-- Remote Gauges A421A / A422A -->
            <g transform="translate(745, 945)">
              <circle cx="0" cy="0" r="13" fill="#0f172a" stroke="#64748b" strokeWidth="1.2" />
              <line x1="0" y1="0" x2="7" y2="-7" stroke="#f59e0b" strokeWidth="1.4" />
              <text x="20" y="-2" fill="#cbd5e1" fontSize="8.5" fontFamily="monospace">A421A (19)</text>
              <text x="20" y="9" fill="#64748b" fontSize="7.5" fontFamily="monospace">R421C 0-175b</text>
            </g>
            <g transform="translate(895, 945)">
              <circle cx="0" cy="0" r="13" fill="#0f172a" stroke="#64748b" strokeWidth="1.2" />
              <line x1="0" y1="0" x2="7" y2="-7" stroke="#f59e0b" strokeWidth="1.4" />
              <text x="20" y="-2" fill="#cbd5e1" fontSize="8.5" fontFamily="monospace">A422A (35)</text>
              <text x="20" y="9" fill="#64748b" fontSize="7.5" fontFamily="monospace">R422C 0-210b</text>
            </g>

            <!-- 8 Mobile Sections (x starts at 680, step 112) -->
            <${ValveSection} x=${680} y=${684} tagA="Y421A" tagB="Y421B" flowA="160L" flowB="80L" reliefA="R421A:180b" reliefB="R421B:180b" label="LOWER CLAMP" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
            <${ValveSection} x=${792} y=${684} tagA="Y422A" tagB="Y422B" flowA="160L" flowB="80L" reliefA="R422A:180b" reliefB="R422B:180b" label="UPPER CLAMP" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
            <${ValveSection} x=${904} y=${684} tagA="Y423A" tagB="Y423B" flowA="120L" flowB="120L" reliefA="R423A:210b" reliefB="R423B:210b" label="MAKE/BREAK" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
            <${ValveSection} x=${1016} y=${684} tagA="Y424A" tagB="Y424B" flowA="160L" flowB="160L" reliefA="R424A:210b" reliefB="R424B:210b" label="SPIN MOTORS" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
            <${ValveSection} x=${1128} y=${684} tagA="Y425A" tagB="Y425B" flowA="63L" flowB="40L" reliefA="R425A:180b" reliefB="R425B:150b" label="SPINNER GRIP" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
            <${ValveSection} x=${1240} y=${684} tagA="Y405A" tagB="Y405B" flowA="3L" flowB="3L" reliefA="R405A:200b" reliefB="R405B:200b" label="TONG VERT." telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
            <${ValveSection} x=${1352} y=${684} tagA="Y432A" tagB="Y432B" flowA="6L" flowB="6L" reliefA="R432A:50b" reliefB="R432B:50b" label="TOOL JOINT" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
            <${ValveSection} x=${1464} y=${684} tagA="Y433A" tagB="Y433B" flowA="3L" flowB="3L" reliefA="R433A:100b" reliefB="R433B:100b" label="MUD SAVER" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
          </g>

          <!-- ========================================================= -->
          <!-- MOBILE FRAME ACTUATORS                                    -->
          <!-- ========================================================= -->

          <!-- 4. UPPER CLAMP (2x Ø200xØ149x142) -->
          <g>
            <rect x="655" y="34" width="268" height="255" rx="6" fill="#070d1a" stroke="#1e293b" />
            <text x="789" y="52" textAnchor="middle" fill="#e2e8f0" fontSize="11.5" fontWeight="700" fontFamily="monospace">
              UPPER CLAMP (2x Ø200xØ149x142)
            </text>
            <!-- Pipes from Y422A/B (818, 862) -->
            <${Pipe} d="M 818 684 L 818 575 L 910 575 L 910 198 L 835 198" active=${mobileEnabled && sov.Y422A} returnActive=${mobileEnabled && sov.Y422B} highPressure=${mobileEnabled && pt.SC422A > 320} />
            <${Pipe} d="M 862 684 L 862 590 L 920 590 L 920 225 L 835 225" active=${mobileEnabled && sov.Y422B} returnActive=${mobileEnabled && sov.Y422A} />

            <!-- Opposing Clamp Cylinders -->
            <${CylinderSymbol} x=${672} y=${92} w=${95} h=${24} activeA=${mobileEnabled && sov.Y422A} activeB=${mobileEnabled && sov.Y422B} />
            <${CylinderSymbol} x=${800} y=${92} w=${95} h=${24} activeA=${mobileEnabled && sov.Y422B} activeB=${mobileEnabled && sov.Y422A} />

            <!-- Intensifier 11 -->
            <rect x="745" y="176" width="92" height="58" rx="3" fill="#0f172a" stroke="#475569" />
            <text x="791" y="193" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">INTENSIFIER (11)</text>
            <text x="791" y="207" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">R422D1:175b | D2:8L</text>
            <text x="791" y="221" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">RATIO 1:2</text>

            <${PressureTransducerBadge} x=${670} y=${132} tag="SC422A" value=${pt.SC422A} warnHigh=${350} selectedTag=${selectedTag} onSelectTag=${onSelectTag} />
            <${PressureSwitchBadge} x=${745} y=${246} tag="SP422B" active=${ps.SP422B} setpoint="150" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
          </g>

          <!-- 5. LOWER CLAMP (2x Ø200xØ149x142) -->
          <g>
            <rect x="655" y="305" width="268" height="295" rx="6" fill="#070d1a" stroke="#1e293b" />
            <text x="789" y="323" textAnchor="middle" fill="#e2e8f0" fontSize="11.5" fontWeight="700" fontFamily="monospace">
              LOWER CLAMP (2x Ø200xØ149x142)
            </text>
            <!-- Pipes from Y421A/B (706, 750) -->
            <${Pipe} d="M 706 684 L 706 490 L 745 490" active=${mobileEnabled && sov.Y421A} returnActive=${mobileEnabled && sov.Y421B} highPressure=${mobileEnabled && pt.SC421A > 320} />
            <${Pipe} d="M 750 684 L 750 475 L 775 475" active=${mobileEnabled && sov.Y421B} returnActive=${mobileEnabled && sov.Y421A} />

            <${CylinderSymbol} x=${672} y=${365} w=${95} h=${24} activeA=${mobileEnabled && sov.Y421A} activeB=${mobileEnabled && sov.Y421B} />
            <${CylinderSymbol} x=${800} y=${365} w=${95} h=${24} activeA=${mobileEnabled && sov.Y421B} activeB=${mobileEnabled && sov.Y421A} />

            <!-- Flow Divider 06 -->
            <rect x="752" y="405" width="76" height="24" rx="3" fill="#0f172a" stroke="#475569" />
            <text x="790" y="421" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">FLOW DIV (06)</text>

            <!-- Dual Intensifiers (11): R421C1/C2 & R421D1/D2 -->
            <rect x="740" y="454" width="102" height="58" rx="3" fill="#0f172a" stroke="#475569" />
            <text x="791" y="469" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">2x INTENSIFIER (11)</text>
            <text x="791" y="482" textAnchor="middle" fill="#64748b" fontSize="7" fontFamily="monospace">R421C1/C2 &amp; D1/D2</text>
            <text x="791" y="494" textAnchor="middle" fill="#64748b" fontSize="7" fontFamily="monospace">175b | 8 L/m | 1:2</text>
            <text x="791" y="506" textAnchor="middle" fill="#475569" fontSize="6.5" fontFamily="monospace">DUAL CYL CIRCUIT</text>

            <${PressureTransducerBadge} x=${664} y=${400} tag="SC421A" value=${pt.SC421A} warnHigh=${350} selectedTag=${selectedTag} onSelectTag=${onSelectTag} />
            <${PressureTransducerBadge} x=${825} y=${400} tag="SC421B" value=${pt.SC421B} warnHigh=${190} selectedTag=${selectedTag} onSelectTag=${onSelectTag} />
            <${PressureSwitchBadge} x=${745} y=${525} tag="SP421B" active=${ps.SP421B} setpoint="150" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
          </g>

          <!-- 6. MAKE UP / BREAK OUT (2x Ø100xØ60x250) -->
          <g>
            <rect x="938" y="34" width="212" height="460" rx="6" fill="#070d1a" stroke="#1e293b" />
            <text x="1044" y="52" textAnchor="middle" fill="#e2e8f0" fontSize="11.5" fontWeight="700" fontFamily="monospace">
              MAKE UP / BREAK OUT
            </text>
            <text x="1044" y="66" textAnchor="middle" fill="#64748b" fontSize="8.5" fontFamily="monospace">
              2x Ø100xØ60x250
            </text>

            <${Pipe} d="M 930 684 L 930 560 L 995 560 L 995 245" active=${mobileEnabled && sov.Y423A} returnActive=${mobileEnabled && sov.Y423B} highPressure=${mobileEnabled && pt.SC423A > 205} />
            <${Pipe} d="M 974 684 L 974 545 L 1068 545 L 1068 245" active=${mobileEnabled && sov.Y423B} returnActive=${mobileEnabled && sov.Y423A} highPressure=${mobileEnabled && pt.SC423A > 205} />

            <!-- Torque Arm + Dual Cylinders -->
            <polygon points="962,92 1002,86 1020,210 982,216" fill="#0f172a" stroke=${sov.Y423A || sov.Y423B ? '#f59e0b' : '#64748b'} strokeWidth="1.6" />
            <${CylinderSymbol} x=${1062} y=${92} w=${125} h=${28} vertical=${true} activeA=${sov.Y423A} activeB=${sov.Y423B} />
            <rect x="1096" y="218" width="42" height="18" rx="3" fill="#1e293b" stroke="#475569" />
            <text x="1117" y="230" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">E423</text>

            <${PressureTransducerBadge} x=${962} y=${290} tag="SC423A" value=${pt.SC423A} warnHigh=${215} selectedTag=${selectedTag} onSelectTag=${onSelectTag} />
            <${PressureSwitchBadge} x=${962} y=${340} tag="SP423B" active=${ps.SP423B} setpoint="150" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
            <text x="1044" y="395" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">Ball Valve (40) Open</text>
          </g>

          <!-- 7. SPINNING MOTORS (4x 393.9 cm3/rev) & 8. SPINNER GRIP (Ø120xØ70x220) -->
          <g>
            <!-- Spinning Motors Box -->
            <rect x="1164" y="34" width="188" height="305" rx="6" fill="#070d1a" stroke="#1e293b" />
            <text x="1258" y="52" textAnchor="middle" fill="#e2e8f0" fontSize="11.5" fontWeight="700" fontFamily="monospace">
              SPINNING MOTORS
            </text>
            <text x="1258" y="66" textAnchor="middle" fill="#64748b" fontSize="8.5" fontFamily="monospace">
              4x 393.9 cm3/rev (101 RPM)
            </text>
            <${Pipe} d="M 1042 684 L 1042 525 L 1205 525 L 1205 100" active=${mobileEnabled && sov.Y424A} returnActive=${mobileEnabled && sov.Y424B} />
            <${Pipe} d="M 1086 684 L 1086 508 L 1310 508 L 1310 100" active=${mobileEnabled && sov.Y424B} returnActive=${mobileEnabled && sov.Y424A} />

            <!-- 4 Motors -->
            ${[98, 145, 192, 239].map(
              (my, idx) => html`
                <g key=${idx} transform=${`translate(1258, ${my})`}>
                  <line x1="-53" y1="0" x2="-16" y2="0" stroke=${sov.Y424A ? LINE_PRESSURE : '#475569'} strokeWidth="1.5" />
                  <line x1="16" y1="0" x2="52" y2="0" stroke=${sov.Y424B ? LINE_PRESSURE : '#475569'} strokeWidth="1.5" />
                  <circle cx="0" cy="0" r="16" fill="#0f172a" stroke=${sov.Y424A || sov.Y424B ? '#22c55e' : '#94a3b8'} strokeWidth="1.5" />
                  <text x="0" y="3.5" textAnchor="middle" fill=${sov.Y424A || sov.Y424B ? '#4ade80' : '#cbd5e1'} fontSize="8.5" fontWeight="700" fontFamily="monospace">
                    ${sov.Y424A ? 'FWD' : sov.Y424B ? 'REV' : `M${idx + 1}`}
                  </text>
                </g>
              `
            )}

            <${PressureTransducerBadge} x=${1168} y=${286} tag="SC424A" value=${pt.SC424A} warnHigh=${215} selectedTag=${selectedTag} onSelectTag=${onSelectTag} />
            <${PressureTransducerBadge} x=${1262} y=${286} tag="SC424B" value=${pt.SC424B} warnHigh=${215} selectedTag=${selectedTag} onSelectTag=${onSelectTag} />

            <!-- Spinner Grip Box -->
            <rect x="1164" y="352" width="188" height="248" rx="6" fill="#070d1a" stroke="#1e293b" />
            <text x="1258" y="370" textAnchor="middle" fill="#e2e8f0" fontSize="11.5" fontWeight="700" fontFamily="monospace">
              SPINNER GRIP
            </text>
            <text x="1258" y="384" textAnchor="middle" fill="#64748b" fontSize="8.5" fontFamily="monospace">
              Ø120xØ70x220
            </text>
            <${Pipe} d="M 1154 684 L 1154 615 L 1225 615 L 1225 460" active=${mobileEnabled && sov.Y425A} returnActive=${mobileEnabled && sov.Y425B} />
            <${Pipe} d="M 1198 684 L 1198 600 L 1290 600 L 1290 460" active=${mobileEnabled && sov.Y425B} returnActive=${mobileEnabled && sov.Y425A} />

            <${CylinderSymbol} x=${1194} y=${398} w=${125} h=${26} activeA=${sov.Y425A} activeB=${sov.Y425B} />
            <rect x="1210" y="445" width="96" height="32" rx="3" fill="#0f172a" stroke="#475569" />
            <text x="1258" y="459" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">12: R425A1 / B1</text>
            <text x="1258" y="471" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">240 / 190 bar</text>

            <${PressureSwitchBadge} x=${1166} y=${512} tag="SP425A" active=${ps.SP425A} setpoint="150" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
            <${PressureSwitchBadge} x=${1261} y=${512} tag="SP425B" active=${ps.SP425B} setpoint="120" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
          </g>

          <!-- 9. TONG VERTICAL SETTING (2x Ø50xØ30x30) -->
          <g>
            <rect x="1366" y="34" width="134" height="370" rx="6" fill="#070d1a" stroke="#1e293b" />
            <text x="1433" y="52" textAnchor="middle" fill="#e2e8f0" fontSize="10.5" fontWeight="700" fontFamily="monospace">
              TONG VERTICAL
            </text>
            <text x="1433" y="65" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">
              2x Ø50xØ30x30
            </text>
            <${Pipe} d="M 1266 684 L 1266 575 L 1405 575 L 1405 260" active=${mobileEnabled && sov.Y405A} returnActive=${mobileEnabled && sov.Y405B} />
            <${Pipe} d="M 1310 684 L 1310 560 L 1455 560 L 1455 260" active=${mobileEnabled && sov.Y405B} returnActive=${mobileEnabled && sov.Y405A} />
            <${CylinderSymbol} x=${1384} y=${88} w=${90} h=${22} activeA=${sov.Y405A} activeB=${sov.Y405B} />
            <${CylinderSymbol} x=${1384} y=${142} w=${90} h=${22} activeA=${sov.Y405A} activeB=${sov.Y405B} />
            <rect x="1384" y="218" width="98" height="44" rx="3" fill="#0f172a" stroke="#475569" />
            <text x="1433" y="236" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">R405A1/B1 (12)</text>
            <text x="1433" y="251" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">R405A2 Flow Reg</text>
          </g>

          <!-- 10. TOOL JOINT CYLINDER (2x Ø63/45x110) -->
          <g>
            <rect x="1512" y="34" width="134" height="370" rx="6" fill="#070d1a" stroke="#1e293b" />
            <text x="1579" y="52" textAnchor="middle" fill="#e2e8f0" fontSize="10.5" fontWeight="700" fontFamily="monospace">
              TOOL JOINT CYL.
            </text>
            <text x="1579" y="65" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">
              2x Ø63/45x110
            </text>
            <${Pipe} d="M 1378 684 L 1378 530 L 1552 530 L 1552 260" active=${mobileEnabled && sov.Y432A} returnActive=${mobileEnabled && sov.Y432B} />
            <${Pipe} d="M 1422 684 L 1422 515 L 1602 515 L 1602 260" active=${mobileEnabled && sov.Y432B} returnActive=${mobileEnabled && sov.Y432A} />
            <${CylinderSymbol} x=${1524} y=${98} w=${100} h=${26} activeA=${sov.Y432A} activeB=${sov.Y432B} />
            <rect x="1526" y="205" width="106" height="58" rx="3" fill="#0f172a" stroke="#475569" />
            <text x="1579" y="222" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">MANIFOLD (18)</text>
            <text x="1579" y="236" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">OB.7308.00</text>
            <text x="1579" y="250" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">R432C1/C2: 10b</text>
          </g>

          <!-- 11. MUD SAVER BUCKET (Ø40/25x90) -->
          <g>
            <rect x="1658" y="34" width="118" height="370" rx="6" fill="#070d1a" stroke="#1e293b" />
            <text x="1717" y="52" textAnchor="middle" fill="#e2e8f0" fontSize="10.5" fontWeight="700" fontFamily="monospace">
              MUD SAVER
            </text>
            <text x="1717" y="65" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">
              Ø40/25x90
            </text>
            <${Pipe} d="M 1490 684 L 1490 480 L 1692 480 L 1692 265" active=${mobileEnabled && sov.Y433A} returnActive=${mobileEnabled && sov.Y433B} />
            <${Pipe} d="M 1534 684 L 1534 465 L 1740 465 L 1740 265" active=${mobileEnabled && sov.Y433B} returnActive=${mobileEnabled && sov.Y433A} />
            <${CylinderSymbol} x=${1668} y=${98} w=${88} h=${24} activeA=${sov.Y433A} activeB=${sov.Y433B} />
            <rect x="1668" y="205" width="98" height="62" rx="3" fill="#0f172a" stroke="#475569" />
            <text x="1717" y="222" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">MANIFOLD (16)</text>
            <text x="1717" y="236" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">OB.7307.00</text>
            <text x="1717" y="250" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">R433B4/B5: 40b</text>
          </g>

          <!-- 12. UP/DOWN SPINNER GRIP (Ø50xØ30x300 + Manifold 37 + Y425C) -->
          <g>
            <rect x="1615" y="495" width="160" height="470" rx="6" fill="#070d1a" stroke="#1e293b" />
            <text x="1695" y="516" textAnchor="middle" fill="#e2e8f0" fontSize="10.5" fontWeight="700" fontFamily="monospace">
              UP/DN SPINNER
            </text>
            <text x="1695" y="530" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">
              Ø50xØ30x300
            </text>
            <${Pipe} d="M 705 935 L 1665 935 L 1665 885" active=${mobileEnabled} />
            <${Pipe} d="M 1695 795 L 1695 690" active=${mobileEnabled && sov.Y425C} returnActive=${mobileEnabled && !sov.Y425C} />

            <${CylinderSymbol} x=${1678} y=${560} w=${120} h=${32} vertical=${true} activeA=${sov.Y425C} activeB=${false} />

            <!-- Manifold 37 -->
            <rect x="1628" y="795" width="134" height="145" rx="4" fill="#0f172a" stroke="#475569" />
            <text x="1695" y="813" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">MANIFOLD (37)</text>
            <text x="1695" y="826" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">OB.6407.01.0Q</text>

            <${SingleSovBadge}
              x=${1643}
              y=${840}
              tag="Y425C"
              label="Spinner Up/Dn"
              active=${sov.Y425C}
              selectedTag=${selectedTag}
              onSelectTag=${onSelectTag}
              onToggleSov=${onToggleSov}
              simMode=${simMode}
            />

            <text x="1695" y="892" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">R426: 150 bar</text>
            <text x="1695" y="906" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">R427: 70b | R428: 30b</text>
            <text x="1695" y="920" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">R429 Flow Reg</text>
          </g>

          <!-- Drawing Title Block (Bottom Right) -->
          <g transform="translate(1390, 995)">
            <rect x="0" y="0" width="386" height="100" fill="#0b1120" stroke="#334155" strokeWidth="1.4" />
            <line x1="0" y1="32" x2="386" y2="32" stroke="#334155" />
            <line x1="0" y1="66" x2="386" y2="66" stroke="#334155" />
            <line x1="150" y1="0" x2="150" y2="100" stroke="#334155" />
            <line x1="275" y1="0" x2="275" y2="66" stroke="#334155" />
            <text x="10" y="20" fill="#38bdf8" fontSize="11" fontWeight="800" fontFamily="monospace">DRILLMEC</text>
            <text x="160" y="13" fill="#64748b" fontSize="7.5" fontFamily="monospace">MACCHINA TIPO</text>
            <text x="160" y="26" fill="#e2e8f0" fontSize="11" fontWeight="700" fontFamily="monospace">PCT100</text>
            <text x="285" y="13" fill="#64748b" fontSize="7.5" fontFamily="monospace">GRUPPO</text>
            <text x="285" y="26" fill="#e2e8f0" fontSize="10" fontFamily="monospace">019821059</text>
            <text x="10" y="53" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">DIGITAL HYDRAULIC TWIN</text>
            <text x="160" y="45" fill="#64748b" fontSize="7.5" fontFamily="monospace">REV</text>
            <text x="160" y="59" fill="#cbd5e1" fontSize="10" fontFamily="monospace">0-0</text>
            <text x="285" y="45" fill="#64748b" fontSize="7.5" fontFamily="monospace">LIVE OPC READY</text>
            <text x="285" y="59" fill="#22c55e" fontSize="9.5" fontWeight="700" fontFamily="monospace">
              ${showLabels ? `${PCT100_DATA.SOV_LIST.length + PCT100_DATA.PT_LIST.length + PCT100_DATA.PS_LIST.length} TAGS` : 'ACTIVE'}
            </text>
            <text x="10" y="87" fill="#e2e8f0" fontSize="10.5" fontWeight="700" fontFamily="monospace">HYDRAULIC DIAGRAM</text>
            <text x="268" y="87" textAnchor="middle" fill="#38bdf8" fontSize="13" fontWeight="800" fontFamily="monospace">50011456</text>
          </g>
        </g>
      </svg>
      </div>

      <!-- Bottom Slim Legend Bar -->
      <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-0.5 bg-slate-900/90 border-t border-slate-800 text-[10px] font-mono text-slate-300">
        <div className="flex flex-wrap items-center gap-1">
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-amber-400 inline-block rounded"></span> Pressurized</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-red-500 inline-block rounded"></span> High / Relief</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-sky-400 inline-block rounded"></span> Return (R)</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-slate-600 inline-block rounded"></span> Idle</span>
        </div>
        <span className="text-slate-500">Other physical equipment assumed operating normally</span>
      </div>
    </div>
  `;
}
