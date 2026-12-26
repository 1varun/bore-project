import React, { useEffect, useRef, useState } from 'react';
import htm from 'htm';
import { ROTARY_TABLE_SOV_LIST, ROTARY_TABLE_PT_LIST } from '../data/rotaryTableSchema.js';
import { constrainDiagramPan } from './diagramPan.js';

const html = htm.bind(React.createElement);

const COLORS = {
  idle: '#475569',
  pressure: '#f59e0b',
  high: '#ef4444',
  return: '#38bdf8',
  sideA: '#22c55e',
  sideB: '#a78bfa',
};

function Pipe({ d, active, returnActive, sideB = false, highPressure = false, dashed = false }) {
  const stroke = highPressure
    ? COLORS.high
    : active
      ? (sideB ? COLORS.sideB : COLORS.pressure)
      : returnActive
        ? COLORS.return
        : COLORS.idle;
  const isFlowing = active || returnActive;
  return html`
    <g>
      <path
        d=${d}
        fill="none"
        stroke=${stroke}
        strokeWidth=${isFlowing ? '2.8' : '1.6'}
        strokeDasharray=${dashed && !isFlowing ? '6 4' : undefined}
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

function SovPill({ x, y, w = 136, h = 24, tag, label, active, selectedTag, onSelectTag, onToggleSov, simMode, warnActive = false }) {
  const isSelected = selectedTag === tag;
  const fill = active ? (warnActive ? '#451a03' : '#14532d') : '#1e293b';
  const stroke = isSelected ? '#38bdf8' : active ? (warnActive ? '#f59e0b' : '#22c55e') : '#475569';
  const dot = active ? (warnActive ? '#f59e0b' : '#22c55e') : '#64748b';
  const col = active ? (warnActive ? '#fcd34d' : '#4ade80') : '#94a3b8';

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
      <rect width=${w} height=${h} rx="4" fill=${fill} stroke=${stroke} strokeWidth=${isSelected ? '2' : '1.1'} />
      <circle cx="10" cy=${h / 2} r="3.6" fill=${dot} />
      <text x="19" y=${h / 2 + 3.5} fill=${active ? '#f8fafc' : '#e2e8f0'} fontSize="9.2" fontWeight="700" fontFamily="monospace">${tag}</text>
      <text x=${w - 7} y=${h / 2 + 3} textAnchor="end" fill=${col} fontSize="7.4" fontWeight="700" fontFamily="monospace">
        ${active ? 'ON' : label}
      </text>
    </g>
  `;
}

function PressureTransducerBadge({ x, y, tag, value, warnHigh = 210, selectedTag, onSelectTag }) {
  const isSelected = selectedTag === tag;
  const val = Number(value || 0);
  const isHigh = val >= warnHigh;
  const isPressurized = val >= 15;
  const border = isSelected ? '#38bdf8' : isHigh ? '#ef4444' : isPressurized ? '#f59e0b' : '#475569';
  const textCol = isHigh ? '#fca5a5' : isPressurized ? '#fde68a' : '#94a3b8';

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
      <rect width="124" height="36" rx="5" fill="#0b1120" stroke=${border} strokeWidth=${isSelected ? '2.2' : '1.4'} />
      <circle cx="15" cy="18" r="8" fill="#1e293b" stroke=${border} strokeWidth="1.1" />
      <text x="15" y="20.5" textAnchor="middle" fill=${border} fontSize="7.5" fontWeight="700" fontFamily="monospace">PT</text>
      <text x="28" y="13" fill="#94a3b8" fontSize="8.5" fontWeight="700" fontFamily="monospace">${tag}</text>
      <text x="28" y="28" fill=${textCol} fontSize="11.5" fontWeight="800" fontFamily="monospace">
        ${val.toFixed(1)} bar
      </text>
    </g>
  `;
}

function SpoolSymbol({ x, y, w = 96, h = 44, posA, posB, singleTagActive }) {
  const activeA = posA ?? singleTagActive;
  const activeB = posB ?? false;
  return html`
    <g transform=${`translate(${x}, ${y})`}>
      <rect width=${w} height=${h} fill="#020617" stroke="#64748b" strokeWidth="1.1" />
      <line x1=${w / 3} y1="0" x2=${w / 3} y2=${h} stroke="#475569" strokeWidth="0.9" />
      <line x1=${(w * 2) / 3} y1="0" x2=${(w * 2) / 3} y2=${h} stroke="#475569" strokeWidth="0.9" />
      <!-- Left Box (A energized: parallel) -->
      <line x1="9" y1="38" x2="9" y2="6" stroke=${activeA ? '#22c55e' : '#64748b'} strokeWidth="1.4" />
      <line x1="23" y1="6" x2="23" y2="38" stroke=${activeA ? '#38bdf8' : '#64748b'} strokeWidth="1.4" />
      <!-- Center Box (neutral: blocked) -->
      <line x1=${w / 3 + 9} y1="11" x2=${w / 3 + 9} y2="18" stroke="#64748b" strokeWidth="1.3" />
      <line x1=${w / 3 + 23} y1="11" x2=${w / 3 + 23} y2="18" stroke="#64748b" strokeWidth="1.3" />
      <line x1=${w / 3 + 5} y1="18" x2=${w / 3 + 13} y2="18" stroke="#64748b" strokeWidth="1.3" />
      <line x1=${w / 3 + 19} y1="18" x2=${w / 3 + 27} y2="18" stroke="#64748b" strokeWidth="1.3" />
      <!-- Right Box (B energized: crossed) -->
      <line x1=${(w * 2) / 3 + 8} y1="38" x2=${(w * 2) / 3 + 24} y2="6" stroke=${activeB ? '#a78bfa' : '#64748b'} strokeWidth="1.4" />
      <line x1=${(w * 2) / 3 + 24} y1="38" x2=${(w * 2) / 3 + 8} y2="6" stroke=${activeB ? '#38bdf8' : '#64748b'} strokeWidth="1.4" />
    </g>
  `;
}

export default function RotaryTableSvgDiagram({
  telemetry,
  selectedTag,
  onSelectTag,
  onToggleSov,
  simMode,
  opcConnected,
  showLabels = true,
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

  const cutOff = Boolean(sov.Y63);
  const neutral = Boolean(sov.Y62);
  const lockEngaged = Boolean(sov.Y61A);
  const lockReleased = Boolean(sov.Y61B);
  const dirA = Boolean(sov.YP66A);
  const dirB = Boolean(sov.YP66B);
  const torqueEnabled = Boolean(sov.YP64);
  const isDriving = Boolean((dirA || dirB) && torqueEnabled && !cutOff && !neutral);
  const pSupplyLive = !cutOff;
  const lockPinShift = lockEngaged ? 22 : lockReleased ? -10 : 4;

  const handleMouseDown = (event) => {
    if (event.button !== 0) return;
    setDragging(true);
    dragRef.current = { clientX: event.clientX, clientY: event.clientY };
  };

  const handleMouseMove = (event) => {
    if (!dragRef.current) return;
    const deltaX = event.clientX - dragRef.current.clientX;
    const deltaY = event.clientY - dragRef.current.clientY;
    dragRef.current = { clientX: event.clientX, clientY: event.clientY };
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
    if (preset === 'lock') updateTransform({ x: 10, y: 10, scale: 1.75 });
    if (preset === 'motor') updateTransform({ x: -820, y: 10, scale: 1.7 });
    if (preset === 'manifold') updateTransform({ x: 10, y: -620, scale: 1.6 });
  };

  return html`
    <div className="w-full h-full bg-slate-950 flex flex-col overflow-hidden select-none rounded-xl border border-slate-800">
      <!-- Top Slim Pan/Zoom & Zone Toolbar -->
      <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-0.5 bg-slate-900/90 border-b border-slate-800 text-[10px]">
        <div className="flex flex-wrap items-center gap-1">
          <button onClick=${() => updateTransform((t) => ({ ...t, scale: Math.min(2.8, t.scale * 1.08) }))} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono">+</button>
          <button onClick=${() => updateTransform((t) => ({ ...t, scale: Math.max(0.45, t.scale * 0.925) }))} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono">-</button>
          <span className="px-1 text-slate-400 font-mono">${Math.round(transform.scale * 100)}%</span>
          <div className="w-px h-3 bg-slate-700 mx-0.5"></div>
          <button onClick=${() => zoomToPreset('fit')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 font-medium">
            Fit All
          </button>
          <button onClick=${() => zoomToPreset('lock')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1">
            <span className=${`w-1.5 h-1.5 rounded-full ${lockEngaged || lockReleased ? 'bg-emerald-400' : 'bg-slate-600'}`}></span>
            Table Lock (5085-1199)
          </button>
          <button onClick=${() => zoomToPreset('motor')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1">
            <span className=${`w-1.5 h-1.5 rounded-full ${isDriving ? 'bg-emerald-400' : 'bg-slate-600'}`}></span>
            Motor & Manifold (OB.7293.00)
          </button>
          <button onClick=${() => zoomToPreset('manifold')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1">
            <span className=${`w-1.5 h-1.5 rounded-full ${pSupplyLive ? 'bg-amber-400' : 'bg-slate-600'}`}></span>
            Drill Floor Manifold (01)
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
          viewBox="0 0 2160 1240"
          className=${`block ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          style=${{ width: `${svgScale * 100}%`, height: `${svgScale * 100}%`, transition: 'width 160ms ease-in-out, height 160ms ease-in-out' }}
          onMouseDown=${handleMouseDown}
          onMouseMove=${handleMouseMove}
          onMouseUp=${handleMouseUp}
          onMouseLeave=${handleMouseUp}
        >
          <defs>
            <pattern id="rotary-grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#0f172a" strokeWidth="1" />
            </pattern>
          </defs>

          <g transform=${`translate(${transform.x / svgScale}, ${transform.y / svgScale}) scale(${contentScale})`}>
            <rect width="2160" height="1240" fill="#030712" />
            <rect width="2160" height="1240" fill="url(#rotary-grid)" />
            <rect x="14" y="14" width="2132" height="1212" rx="6" fill="none" stroke="#1e293b" strokeWidth="2" />

            <text x="32" y="40" fill="#38bdf8" fontSize="13.5" fontWeight="800" fontFamily="monospace">
              DRILLMEC ROTARY TABLE (AMERICAN BLOCK RK-3750H) — HYDRAULIC DIAGRAM 50011453 (REV 0-0 • GROUP 019821038)
            </text>

            <!-- ===================================================================== -->
            <!-- ZONE 1: ROTARY TABLE LOCK CIRCUIT [Top Left]                          -->
            <!-- ===================================================================== -->
            <g>
              <rect x="24" y="56" width="696" height="398" rx="6" fill="#070d1a" stroke="#334155" strokeWidth="1.5" />
              <text x="42" y="78" fill="#38bdf8" fontSize="11" fontWeight="800" fontFamily="monospace">
                ROTARY TABLE LOCK CIRCUIT (Ø40/22×60 • BLOCK 5085-1199)
              </text>

              <!-- Hydraulic Lock Cylinder Ø40/22x60 + Table Lock Teeth -->
              <rect x="44" y="96" width="656" height="148" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="155" y="118" textAnchor="middle" fill="#cbd5e1" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                HYDRAULIC LOCK Ø40/22×60
              </text>
              <rect x="66" y="138" width="176" height="44" rx="3" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.5" />
              <rect x=${136 + lockPinShift} y="142" width="12" height="36" fill=${lockEngaged || lockReleased ? '#f59e0b' : '#64748b'} />
              <line x1=${148 + lockPinShift} y1="160" x2=${286 + lockPinShift} y2="160" stroke="#cbd5e1" strokeWidth="5" />
              <text x="100" y="198" fill="#fbbf24" fontSize="8" fontFamily="monospace">A (1/2" NPT)</text>
              <text x="200" y="198" fill="#38bdf8" fontSize="8" fontFamily="monospace">B (1/2" NPT)</text>

              <!-- Rotary Table Lock Teeth -->
              <text x="480" y="118" textAnchor="middle" fill="#e2e8f0" fontSize="10.5" fontWeight="700" fontFamily="monospace">
                ROTARY TABLE LOCK
              </text>
              <g transform="translate(340, 144)">
                ${[0, 1, 2, 3, 4, 5, 6].map(
                  (idx) => html`<rect key=${idx} x=${idx * 42} y="0" width="34" height="32" rx="2" fill="#0f172a" stroke="#64748b" />`
                )}
              </g>
              <rect x="370" y="196" width="220" height="28" rx="4" fill=${lockEngaged ? '#451a03' : lockReleased ? '#052e16' : '#0f172a'} stroke=${lockEngaged ? '#f59e0b' : lockReleased ? '#22c55e' : '#475569'} />
              <text x="480" y="214" textAnchor="middle" fill=${lockEngaged ? '#fde68a' : lockReleased ? '#4ade80' : '#94a3b8'} fontSize="8.8" fontWeight="800" fontFamily="monospace">
                ${lockEngaged ? 'PIN EXTENDED — LOCKED (Y61A)' : lockReleased ? 'PIN RETRACTED — UNLOCKED (Y61B)' : 'LOCK NEUTRAL'}
              </text>

              <!-- Lock / Crossover Check Valve Block 5085-1199 -->
              <rect x="44" y="260" width="656" height="176" rx="5" fill="#0b1120" stroke="#475569" />
              <text x="64" y="282" fill="#cbd5e1" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                CHECK / CROSSOVER BLOCK — 5085-1199 (P.L. 019821181)
              </text>
              <text x="64" y="300" fill="#64748b" fontSize="8" fontFamily="monospace">
                Connections: V1, V2 = 3/8" BSP • C1, C2 = 3/8" BSP • Dual Piloted Check Lock
              </text>
              <rect x="112" y="316" width="220" height="82" rx="4" fill="#020617" stroke="#64748b" />
              <text x="132" y="334" fill="#fbbf24" fontSize="8.5" fontFamily="monospace">C1</text>
              <text x="298" y="334" fill="#38bdf8" fontSize="8.5" fontFamily="monospace">C2</text>
              <line x1="140" y1="340" x2="140" y2="380" stroke=${lockEngaged ? COLORS.pressure : '#64748b'} strokeWidth="2" />
              <line x1="306" y1="340" x2="306" y2="380" stroke=${lockReleased ? COLORS.pressure : '#64748b'} strokeWidth="2" />
              <line x1="140" y1="360" x2="306" y2="360" stroke="#94a3b8" strokeDasharray="4 3" />
              <text x="132" y="392" fill="#fbbf24" fontSize="8.5" fontFamily="monospace">V1 (3/8")</text>
              <text x="276" y="392" fill="#38bdf8" fontSize="8.5" fontFamily="monospace">V2 (3/8")</text>

              <text x="368" y="346" fill="#94a3b8" fontSize="8.2" fontFamily="monospace">Quick Couplings across</text>
              <text x="368" y="364" fill="#94a3b8" fontSize="8.2" fontFamily="monospace">ROTARY TABLE / DRILL FLOOR:</text>
              <text x="368" y="384" fill="#38bdf8" fontSize="8.5" fontWeight="700" fontFamily="monospace">04–05–06–07 (FASTER 3/8")</text>
            </g>

            <!-- ===================================================================== -->
            <!-- ZONE 2: EATON ME4100 MOTOR & OVERCENTER MANIFOLD [Top Center]         -->
            <!-- ===================================================================== -->
            <g>
              <rect x="736" y="56" width="744" height="398" rx="6" fill="#070d1a" stroke="#334155" strokeWidth="1.5" />
              <text x="754" y="78" fill="#38bdf8" fontSize="11" fontWeight="800" fontFamily="monospace">
                ROTARY TABLE DRIVE (RK-3750H) & MOTOR MANIFOLD (OB.7293.00)
              </text>

              <!-- RK-3750H + Eaton ME4100 Specs & Motor -->
              <rect x="754" y="96" width="320" height="148" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="770" y="116" fill="#e2e8f0" fontSize="9.2" fontWeight="700" fontFamily="monospace">AMERICAN BLOCK RK-3750H</text>
              <text x="770" y="136" fill="#94a3b8" fontSize="8" fontFamily="monospace">• Gear ratio: 3.6 : 1</text>
              <text x="770" y="154" fill="#94a3b8" fontSize="8" fontFamily="monospace">• Max torque: 48,636 Nm @ 207 bar</text>
              <text x="770" y="172" fill="#94a3b8" fontSize="8" fontFamily="monospace">• Rated: 21 rpm (@ 75 rpm motor)</text>
              <text x="770" y="194" fill="#cbd5e1" fontSize="8.5" fontWeight="700" fontFamily="monospace">MOTOR: EATON ME4100</text>
              <text x="770" y="212" fill="#94a3b8" fontSize="8" fontFamily="monospace">• 4,097 cc/rev • 13,510 Nm @ 207b</text>
              <text x="770" y="230" fill="#94a3b8" fontSize="8" fontFamily="monospace">• 75 rpm rated • 220 rpm max</text>

              <rect x="1088" y="96" width="374" height="148" rx="5" fill="#0b1120" stroke=${isDriving ? '#22c55e' : '#334155'} />
              <circle cx="1220" cy="170" r="46" fill="#0f172a" stroke=${isDriving ? '#22c55e' : '#94a3b8'} strokeWidth="2" />
              <polygon points="1192,150 1218,170 1192,190" fill=${isDriving && dirA ? '#22c55e' : '#64748b'} />
              <polygon points="1248,150 1222,170 1248,190" fill=${isDriving && dirB ? '#a78bfa' : '#64748b'} />
              <text x="1220" y="114" textAnchor="middle" fill="#cbd5e1" fontSize="8.8" fontWeight="700" fontFamily="monospace">EATON ME4100</text>
              <text x="1358" y="148" textAnchor="middle" fill=${isDriving ? '#4ade80' : '#94a3b8'} fontSize="9.5" fontWeight="800" fontFamily="monospace">
                ${isDriving ? (dirA ? 'ROTATING DIR A' : 'ROTATING DIR B') : cutOff ? 'CUT-OFF' : 'STOPPED'}
              </text>
              <text x="1358" y="170" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">D3 Drain 1" (→ 20)</text>
              <text x="1358" y="188" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">D1 / D2 Plugged</text>
              <text x="1358" y="208" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">A2 / B2 (2" Ports)</text>

              <!-- Overcenter Manifold 5085-3247 / OB.7293.00 -->
              <rect x="754" y="260" width="708" height="176" rx="5" fill="#0b1120" stroke="#475569" />
              <text x="772" y="282" fill="#cbd5e1" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                OVERCENTER MOTOR MANIFOLD — 5085-3247 / OB.7293.00 (P.L. 019821181)
              </text>
              <text x="772" y="300" fill="#64748b" fontSize="8" fontFamily="monospace">
                Connections: A1, B1 = 1 1/2" SAE6000 • T = 1 1/2" SAE3000 • PIL = 1/4" BSP (Couplings 16–19 & 04–07)
              </text>
              <rect x="772" y="316" width="210" height="48" rx="4" fill="#0f172a" stroke="#475569" />
              <text x="877" y="337" textAnchor="middle" fill="#f59e0b" fontSize="9" fontWeight="700" fontFamily="monospace">R66A: 245 BAR</text>
              <text x="877" y="354" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">Cross-Port Relief A</text>

              <rect x="996" y="316" width="210" height="48" rx="4" fill="#0f172a" stroke="#475569" />
              <text x="1101" y="337" textAnchor="middle" fill="#f59e0b" fontSize="9" fontWeight="700" fontFamily="monospace">R66B: 245 BAR</text>
              <text x="1101" y="354" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">Cross-Port Relief B</text>

              <rect x="1220" y="316" width="224" height="48" rx="4" fill="#0f172a" stroke="#475569" />
              <text x="1332" y="337" textAnchor="middle" fill="#38bdf8" fontSize="8.8" fontWeight="700" fontFamily="monospace">DUAL COUNTERBALANCE</text>
              <text x="1332" y="354" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">Pilot PIL (3/8") • Drain T (1 1/2")</text>

              <text x="772" y="398" fill="#22c55e" fontSize="8.5" fontWeight="700" fontFamily="monospace">A1 (1 1/2" SAE6000)</text>
              <text x="996" y="398" fill="#a78bfa" fontSize="8.5" fontWeight="700" fontFamily="monospace">B1 (1 1/2" SAE6000)</text>
              <text x="1220" y="398" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">PIL (3/8") • T (1 1/2")</text>
            </g>

            <!-- ===================================================================== -->
            <!-- ZONE 3: HYDRAULIC MOTOR PORT DETAIL [Top Right]                       -->
            <!-- ===================================================================== -->
            <g>
              <rect x="1496" y="56" width="640" height="398" rx="6" fill="#070d1a" stroke="#334155" strokeWidth="1.5" strokeDasharray="6 3" />
              <text x="1516" y="78" fill="#38bdf8" fontSize="10.5" fontWeight="800" fontFamily="monospace">
                HYDRAULIC MOTOR PORT DETAIL (HORIZONTAL ASSEMBLY)
              </text>

              <!-- End view -->
              <circle cx="1636" cy="212" r="76" fill="#0b1120" stroke="#64748b" strokeWidth="1.6" />
              <circle cx="1636" cy="212" r="46" fill="#020617" stroke="#475569" />
              <circle cx="1614" cy="212" r="14" fill="#0f172a" stroke=${isDriving && dirA ? '#22c55e' : '#94a3b8'} strokeWidth="1.6" />
              <circle cx="1658" cy="212" r="14" fill="#0f172a" stroke=${isDriving && dirB ? '#a78bfa' : '#94a3b8'} strokeWidth="1.6" />
              <circle cx="1636" cy="148" r="7" fill="#0f172a" stroke="#f59e0b" />
              <text x="1636" y="114" textAnchor="middle" fill="#cbd5e1" fontSize="8" fontFamily="monospace">D2 DRAIN PORT 1" GAS (PLUG)</text>
              <text x="1560" y="324" textAnchor="middle" fill="#22c55e" fontSize="8.5" fontWeight="700" fontFamily="monospace">PORT B 2"</text>
              <text x="1712" y="324" textAnchor="middle" fill="#a78bfa" fontSize="8.5" fontWeight="700" fontFamily="monospace">PORT A 2"</text>

              <!-- Side profile -->
              <rect x="1780" y="160" width="210" height="104" rx="8" fill="#0b1120" stroke="#64748b" strokeWidth="1.5" />
              <rect x="1748" y="198" width="32" height="28" fill="#0f172a" stroke="#94a3b8" />
              <text x="1885" y="142" textAnchor="middle" fill="#38bdf8" fontSize="8" fontFamily="monospace">D3 DRAIN PORT 1" GAS (OPEN)</text>
              <text x="2046" y="216" fill="#94a3b8" fontSize="8" fontFamily="monospace">D2 PLUG</text>
              <text x="1885" y="294" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">D1 DRAIN PORT 1" GAS (PLUG)</text>
              <text x="1885" y="338" textAnchor="middle" fill="#cbd5e1" fontSize="9" fontWeight="700" fontFamily="monospace">
                HORIZONTAL ASSEMBLY
              </text>
              <text x="1885" y="384" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">
                D3 → Couplings 12..15 (1") → Check 20 (0.35 bar) → T1
              </text>
            </g>

            <!-- Boundary Line: ROTARY TABLE / DRILL FLOOR -->
            <line x1="24" y1="468" x2="2136" y2="468" stroke="#64748b" strokeWidth="1.4" strokeDasharray="12 5 2 5" />
            <text x="42" y="462" fill="#94a3b8" fontSize="8.5" fontWeight="700" fontFamily="monospace">ROTARY TABLE</text>
            <text x="42" y="482" fill="#94a3b8" fontSize="8.5" fontWeight="700" fontFamily="monospace">DRILL FLOOR</text>

            <!-- Working Pipes between Top Zones & Drill Floor Manifold -->
            <${Pipe} d="M 184 436 L 184 534 L 408 534 L 408 552" active=${lockEngaged} />
            <${Pipe} d="M 350 436 L 350 518 L 486 518 L 486 552" active=${lockReleased} />
            <${Pipe} d="M 880 436 L 880 514 L 1168 514 L 1168 552" active=${isDriving && dirA} returnActive=${isDriving && dirB} />
            <${Pipe} d="M 1100 436 L 1100 500 L 1280 500 L 1280 552" active=${isDriving && dirB} sideB=${true} returnActive=${isDriving && dirA} />
            <${Pipe} d="M 1332 436 L 1332 490 L 1412 490 L 1412 882" returnActive=${isDriving} />
            <${Pipe} d="M 1396 244 L 1468 244 L 1468 830 L 1412 830" returnActive=${isDriving} dashed=${true} />

            <!-- ===================================================================== -->
            <!-- ZONE 4: DRILL FLOOR CONTROL MANIFOLD (01) — 5085-3248 / OB.7292.00    -->
            <!-- ===================================================================== -->
            <g>
              <rect x="24" y="494" width="1456" height="720" rx="6" fill="#070d1a" stroke="#334155" strokeWidth="1.5" strokeDasharray="7 3" />
              <text x="42" y="516" fill="#38bdf8" fontSize="11.5" fontWeight="800" fontFamily="monospace">
                DRILL FLOOR CONTROL MANIFOLD (01) — 5085-3248 / OB.7292.00 [A,B,P=1 1/2" SAE6000 • T2=2" SAE3000]
              </text>

              <!-- 5 Control Stations -->
              <!-- 1. CUT-OFF (Y63) + R63 (50 bar) -->
              <rect x="44" y="552" width="246" height="310" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="167" y="572" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="700" fontFamily="monospace">1. CUT-OFF</text>
              <${SovPill} x=${62} y=${584} w=${210} h=${28} tag="Y63" label="Drive Cut-off" active=${sov.Y63} warnActive=${true} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SpoolSymbol} x=${119} y=${626} singleTagActive=${sov.Y63} />
              <rect x="62" y="688" width="210" height="58" rx="4" fill="#0f172a" stroke="#475569" />
              <text x="167" y="709" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontWeight="700" fontFamily="monospace">NG32 CARTRIDGE (16)</text>
              <text x="167" y="727" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">Ø1.5 Orifice • NP1 • Z1/Z2</text>
              <rect x="62" y="760" width="210" height="54" rx="4" fill="#0f172a" stroke="#f59e0b" />
              <text x="167" y="782" textAnchor="middle" fill="#f59e0b" fontSize="9" fontWeight="700" fontFamily="monospace">R63: 50 BAR PILOT</text>
              <text x="167" y="798" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">Pilot Pressure Reducing</text>

              <!-- 2. LOCK (Y61A / Y61B) -->
              <rect x="306" y="552" width="268" height="310" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="440" y="572" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="700" fontFamily="monospace">2. ROTARY TABLE LOCK</text>
              <${SovPill} x=${322} y=${584} w=${114} h=${28} tag="Y61A" label="Lock" active=${sov.Y61A} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SovPill} x=${444} y=${584} w=${114} h=${28} tag="Y61B" label="Unlock" active=${sov.Y61B} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SpoolSymbol} x=${392} y=${626} posA=${sov.Y61A} posB=${sov.Y61B} />
              <rect x="322" y="688" width="236" height="68" rx="4" fill="#0f172a" stroke="#475569" />
              <text x="440" y="710" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontWeight="700" fontFamily="monospace">R61A / R61B CONTROL</text>
              <text x="440" y="728" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">Ports A/B (L2/U2) → 3/8" BSP</text>
              <text x="440" y="744" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">ML2 / MU2 Test Ports (1/16" NPT)</text>

              <!-- 3. NEUTRAL (Y62) + R65 (4 bar) -->
              <rect x="590" y="552" width="236" height="310" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="708" y="572" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="700" fontFamily="monospace">3. NEUTRAL & LOGIC</text>
              <${SovPill} x=${608} y=${584} w=${200} h=${28} tag="Y62" label="Neutral" active=${sov.Y62} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SpoolSymbol} x=${660} y=${626} singleTagActive=${sov.Y62} />
              <rect x="608" y="688" width="200" height="72" rx="4" fill="#0f172a" stroke="#475569" />
              <text x="708" y="710" textAnchor="middle" fill="#f59e0b" fontSize="9" fontWeight="700" fontFamily="monospace">R65: 4 BAR LOGIC</text>
              <text x="708" y="728" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">NG32 • Ø1.2 Orifice • MP2</text>
              <text x="708" y="746" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">Port N (1/4" BSP) → PIL</text>

              <!-- 4. TORQUE CONTROL (YP64 / R64) -->
              <rect x="842" y="552" width="236" height="310" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="960" y="572" textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700" fontFamily="monospace">4. TORQUE (0–10 V)</text>
              <${SovPill} x=${860} y=${584} w=${200} h=${28} tag="YP64" label="Torque Ctrl" active=${sov.YP64} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <rect x="912" y="626" width="96" height="44" fill="#020617" stroke=${sov.YP64 ? '#22c55e' : '#64748b'} />
              <polygon points="932,662 960,632 988,662" fill="none" stroke=${sov.YP64 ? '#22c55e' : '#64748b'} strokeWidth="1.5" />
              <rect x="860" y="688" width="200" height="72" rx="4" fill="#0f172a" stroke="#475569" />
              <text x="960" y="710" textAnchor="middle" fill="#f59e0b" fontSize="9" fontWeight="700" fontFamily="monospace">R64 PROPORTIONAL</text>
              <text x="960" y="728" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">3.5 BAR • Ø0.6 Orifice</text>
              <text x="960" y="746" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">0÷10 Volt Torque Limit</text>

              <!-- 5. DIRECTIONAL & FLOW CONTROL (YP66B / YP66A) + Check 20 + YP67A/B -->
              <rect x="1094" y="552" width="368" height="390" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="1278" y="572" textAnchor="middle" fill="#e2e8f0" fontSize="9.2" fontWeight="700" fontFamily="monospace">
                5. DIRECTIONAL & FLOW CONTROL (0–10 V)
              </text>
              <${SovPill} x=${1110} y=${584} w=${162} h=${28} tag="YP66B" label="Dir B" active=${sov.YP66B} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SovPill} x=${1284} y=${584} w=${162} h=${28} tag="YP66A" label="Dir A" active=${sov.YP66A} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SpoolSymbol} x=${1220} y=${626} w=${116} posA=${sov.YP66A} posB=${sov.YP66B} />

              <!-- Pressure Transducers YP67B & YP67A (Item 21) -->
              <${PressureTransducerBadge} x=${1120} y=${700} tag="YP67B" value=${pt.YP67B} selectedTag=${selectedTag} onSelectTag=${onSelectTag} />
              <${PressureTransducerBadge} x=${1306} y=${700} tag="YP67A" value=${pt.YP67A} selectedTag=${selectedTag} onSelectTag=${onSelectTag} />
              <text x="1182" y="752" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">Port MB / MBT (21)</text>
              <text x="1368" y="752" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">Port MA / MAT (21)</text>

              <!-- Check Valve 20 & 7 bar Check -->
              <rect x="1110" y="782" width="336" height="68" rx="4" fill="#0f172a" stroke="#475569" />
              <text x="1278" y="804" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontWeight="700" fontFamily="monospace">
                RETURN & DRAIN CHECK VALVES
              </text>
              <text x="1278" y="822" textAnchor="middle" fill="#38bdf8" fontSize="8" fontFamily="monospace">
                Item 20 (5085-1216): 1" Check 0.35 bar → T1
              </text>
              <text x="1278" y="838" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">
                7 bar Check on C (1 1/2" SAE3000) → T1 / T2
              </text>

              <!-- Service Rails (P, T, DR, LS) -->
              <g transform="translate(44, 965)">
                <rect width="1418" height="230" rx="5" fill="#020617" stroke="#334155" />
                <text x="20" y="26" fill="#38bdf8" fontSize="10" fontWeight="800" fontFamily="monospace">
                  MANIFOLD SERVICE BUS & TIE-IN TO HYDRAULIC SERVICE DIAGRAM (Sch. 50011439)
                </text>
                <${Pipe} d="M 150 64 L 1380 64" active=${pSupplyLive} />
                <${Pipe} d="M 150 106 L 1380 106" returnActive=${isDriving || lockEngaged || lockReleased} />
                <${Pipe} d="M 150 148 L 1380 148" dashed=${true} />
                <${Pipe} d="M 150 188 L 1380 188" active=${isDriving} dashed=${true} />

                <text x="24" y="68" fill="#f59e0b" fontSize="9" fontWeight="700" fontFamily="monospace">P • 1 1/2"</text>
                <text x="24" y="110" fill="#38bdf8" fontSize="9" fontWeight="700" fontFamily="monospace">T • 2" (T2)</text>
                <text x="24" y="152" fill="#94a3b8" fontSize="9" fontWeight="700" fontFamily="monospace">DR • 3/4" (Y)</text>
                <text x="24" y="192" fill="#94a3b8" fontSize="9" fontWeight="700" fontFamily="monospace">LS • 1/4"</text>
              </g>
            </g>

            <!-- ===================================================================== -->
            <!-- ZONE 5: SETTINGS SUMMARY & OFFICIAL TITLE BLOCK [Bottom Right]        -->
            <!-- ===================================================================== -->
            <g transform="translate(1496, 494)">
              <rect width="640" height="720" rx="6" fill="#070d1a" stroke="#334155" strokeWidth="1.5" />
              <text x="20" y="28" fill="#38bdf8" fontSize="10.8" fontWeight="800" fontFamily="monospace">
                MANIFOLD PORTS, COUPLINGS & VALVE SETTINGS (50011453)
              </text>

              <g transform="translate(20, 50)" fontSize="8.5" fontFamily="monospace" fill="#94a3b8">
                <text x="0" y="14" fill="#e2e8f0" fontWeight="700">MANIFOLD (01) OB.7292.00 CONNECTIONS:</text>
                <text x="0" y="34">• A, B, P .......... 1 1/2" SAE6000</text>
                <text x="0" y="52">• C ................ 1 1/2" SAE3000</text>
                <text x="0" y="70">• T1 / T2 .......... 1" / 2" SAE3000</text>
                <text x="0" y="88">• Y (Drain) ........ 3/4" BSP</text>
                <text x="0" y="106">• L2, U2, N, LS .... 1/4" BSP</text>

                <line x1="0" y1="126" x2="600" y2="126" stroke="#1e293b" />
                <text x="0" y="148" fill="#e2e8f0" fontWeight="700">FASTER QUICK COUPLINGS:</text>
                <text x="0" y="168">• 04–07 ............ 3/8" (Lock V1/V2 & Pilot PIL)</text>
                <text x="0" y="186">• 12–15 ............ 1" (Motor Drain D3 → Check 20)</text>
                <text x="0" y="204">• 16–19 ............ 1 1/2" (Motor Lines A1, B1, T)</text>

                <line x1="0" y1="224" x2="600" y2="224" stroke="#1e293b" />
                <text x="0" y="246" fill="#e2e8f0" fontWeight="700">VALVE & OPERATING PARAMETERS:</text>
                <text x="0" y="268" fill="#f59e0b">• R66A / R66B ...... 245 bar (Motor Overcenter)</text>
                <text x="0" y="288">• R63 .............. 50 bar (Pilot Supply)</text>
                <text x="0" y="308">• R65 .............. 4 bar (NG32 Logic Cartridge)</text>
                <text x="0" y="328">• R64 (YP64) ....... 3.5 bar (0–10 V Torque Control)</text>
                <text x="0" y="348">• Item 20 .......... 0.35 bar (1" Tognella Check)</text>
                <text x="0" y="368">• YP67A / YP67B .... 0–400 bar (Nuova Fima Transducers)</text>
                <text x="0" y="388" fill="#22c55e">• Max Operating .... 207 bar (48,636 Nm • 21 rpm)</text>
              </g>

              <!-- Title Block -->
              <g transform="translate(18, 576)">
                <rect width="604" height="126" fill="#0b1120" stroke="#334155" strokeWidth="1.4" />
                <line x1="0" y1="42" x2="604" y2="42" stroke="#334155" />
                <line x1="0" y1="84" x2="604" y2="84" stroke="#334155" />
                <line x1="210" y1="0" x2="210" y2="126" stroke="#334155" />
                <line x1="430" y1="0" x2="430" y2="84" stroke="#334155" />

                <text x="14" y="27" fill="#38bdf8" fontSize="13.5" fontWeight="800" fontFamily="monospace">DRILLMEC</text>
                <text x="224" y="16" fill="#64748b" fontSize="7.5" fontFamily="monospace">MACHINE TYPE</text>
                <text x="224" y="33" fill="#e2e8f0" fontSize="11.5" fontWeight="700" fontFamily="monospace">2000/1500 HP • RK-3750H</text>
                <text x="444" y="16" fill="#64748b" fontSize="7.5" fontFamily="monospace">GROUP</text>
                <text x="444" y="33" fill="#e2e8f0" fontSize="11" fontFamily="monospace">019821038</text>

                <text x="14" y="68" fill="#94a3b8" fontSize="10" fontFamily="monospace">DIGITAL HYDRAULIC TWIN</text>
                <text x="224" y="58" fill="#64748b" fontSize="7.5" fontFamily="monospace">DRAWN / CHECKED</text>
                <text x="224" y="75" fill="#cbd5e1" fontSize="10" fontFamily="monospace">FERRI / RIZZI (01/2020)</text>
                <text x="444" y="58" fill="#64748b" fontSize="7.5" fontFamily="monospace">LIVE OPC READY</text>
                <text x="444" y="75" fill="#22c55e" fontSize="10" fontWeight="700" fontFamily="monospace">
                  ${showLabels ? `${ROTARY_TABLE_SOV_LIST.length + ROTARY_TABLE_PT_LIST.length} TAGS` : 'ACTIVE'}
                </text>

                <text x="14" y="110" fill="#e2e8f0" fontSize="11" fontWeight="700" fontFamily="monospace">ROTARY TABLE HYDRAULIC DIAGRAM</text>
                <text x="408" y="110" textAnchor="middle" fill="#38bdf8" fontSize="14" fontWeight="800" fontFamily="monospace">5001 1453</text>
              </g>
            </g>
          </g>
        </svg>
      </div>

      <!-- Bottom Slim Legend Bar -->
      <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-0.5 bg-slate-900/90 border-t border-slate-800 text-[10px] font-mono text-slate-300">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-amber-400 inline-block rounded"></span> Pressure supply / Dir A</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-violet-400 inline-block rounded"></span> Dir B</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-sky-400 inline-block rounded"></span> Return / Drain</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-slate-600 inline-block rounded"></span> Idle</span>
        </div>
        <span className="text-slate-500">Drawing 5001 1453 • Click any SOV or Pressure Transducer (YP67A/B) in Simulation Mode</span>
      </div>
    </div>
  `;
}
