import React, { useState, useRef, useEffect } from 'react';
import htm from 'htm';
import { TOP_DRIVE_SOV_LIST, TOP_DRIVE_PT_LIST, TOP_DRIVE_PS_LIST } from '../data/topDriveSchema.js';
import { constrainDiagramPan } from './diagramPan.js';

const html = htm.bind(React.createElement);

const LINE_IDLE = '#475569';
const LINE_PRESSURE = '#f59e0b';
const LINE_RETURN = '#38bdf8';

function Pipe({ d, active, returnActive, dashed = false }) {
  const stroke = active ? LINE_PRESSURE : returnActive ? LINE_RETURN : LINE_IDLE;
  const isFlowing = active || returnActive;
  return html`
    <g>
      <path
        d=${d}
        fill="none"
        stroke=${stroke}
        strokeWidth=${isFlowing ? '2.6' : '1.5'}
        strokeDasharray=${dashed && !isFlowing ? '5 4' : undefined}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      ${isFlowing &&
      html`
        <path
          d=${d}
          fill="none"
          stroke=${active ? '#fef08a' : '#bae6fd'}
          strokeWidth="1.7"
          strokeDasharray="7 9"
          className="flow-animate"
          strokeLinejoin="round"
        />
      `}
    </g>
  `;
}

function SovPill({ x, y, w = 152, h = 22, tag, label, active, selectedTag, onSelectTag, onToggleSov, simMode }) {
  const isSelected = selectedTag === tag;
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
      <rect
        width=${w}
        height=${h}
        rx="3.5"
        fill=${active ? '#14532d' : '#1e293b'}
        stroke=${isSelected ? '#38bdf8' : active ? '#22c55e' : '#475569'}
        strokeWidth=${isSelected ? '2' : '1.1'}
      />
      <circle cx="9" cy=${h / 2} r="3.4" fill=${active ? '#22c55e' : '#64748b'} />
      <text x="17" y=${h / 2 + 3.5} fill=${active ? '#dcfce7' : '#e2e8f0'} fontSize="8.8" fontWeight="700" fontFamily="monospace">
        ${tag}
      </text>
      <text x=${w - 6} y=${h / 2 + 3} textAnchor="end" fill=${active ? '#4ade80' : '#94a3b8'} fontSize="7.2" fontWeight="700" fontFamily="monospace">
        ${active ? 'ON' : label}
      </text>
    </g>
  `;
}

function SwitchPill({ x, y, w = 152, h = 24, tag, active, setpoint, kind = 'status', activeText, normalText, selectedTag, onSelectTag, onTogglePs, simMode }) {
  const isSelected = selectedTag === tag;
  const isFault = kind === 'fault' && active;
  const isTripped = kind !== 'fault' && active;
  const bg = isFault ? '#450a0a' : isTripped ? '#052e16' : '#0f172a';
  const stroke = isSelected ? '#38bdf8' : isFault ? '#ef4444' : isTripped ? '#22c55e' : '#475569';
  const col = isFault ? '#fca5a5' : isTripped ? '#4ade80' : '#64748b';
  const stateText = isFault ? (activeText || 'CLOGGED') : isTripped ? (activeText || 'MADE') : (normalText || 'OPEN');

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
      <rect width=${w} height=${h} rx="3.5" fill=${bg} stroke=${stroke} strokeWidth=${isSelected ? '2' : '1.2'} className=${isFault ? 'pulse-alarm' : ''} />
      <rect x="4" y="4" width="14" height=${h - 8} rx="2" fill="#1e293b" stroke=${stroke} strokeWidth="0.9" />
      <text x="11" y=${h / 2 + 3} textAnchor="middle" fill=${stroke} fontSize="6.8" fontWeight="700" fontFamily="monospace">PS</text>
      <text x="23" y=${h / 2 + 3.5} fill="#e2e8f0" fontSize="8.3" fontWeight="700" fontFamily="monospace">${tag}</text>
      <text x=${w - 6} y=${h / 2 + 3.5} textAnchor="end" fill=${col} fontSize="7.2" fontWeight="800" fontFamily="monospace">
        ${stateText}${setpoint ? ` ${setpoint}` : ''}
      </text>
    </g>
  `;
}

function TempTransducerBadge({ x, y, tag, value, selectedTag, onSelectTag }) {
  const isSelected = selectedTag === tag;
  const val = Number(value || 0);
  const isHigh = val >= 80;
  const isWarm = val >= 70;
  const border = isSelected ? '#38bdf8' : isHigh ? '#ef4444' : isWarm ? '#f59e0b' : '#22c55e';
  const textCol = isHigh ? '#fca5a5' : isWarm ? '#fde68a' : '#86efac';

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
      <rect width="142" height="36" rx="5" fill="#0b1120" stroke=${border} strokeWidth=${isSelected ? '2.2' : '1.3'} className=${isHigh ? 'pulse-alarm' : ''} />
      <circle cx="15" cy="18" r="8" fill="#1e293b" stroke=${border} strokeWidth="1.1" />
      <text x="15" y="20.5" textAnchor="middle" fill=${border} fontSize="7.5" fontWeight="700" fontFamily="monospace">TT</text>
      <text x="28" y="13" fill="#94a3b8" fontSize="8.2" fontWeight="700" fontFamily="monospace">${tag}</text>
      <text x="28" y="28" fill=${textCol} fontSize="11" fontWeight="800" fontFamily="monospace">${val.toFixed(1)} °C</text>
    </g>
  `;
}

function Cylinder({ x, y, w = 100, h = 22, activeA, activeB, vertical = false }) {
  const shift = activeA ? 10 : activeB ? -8 : 0;
  if (vertical) {
    return html`
      <g transform=${`translate(${x}, ${y})`}>
        <rect x="0" y="0" width=${h} height=${w} rx="2" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.3" />
        <rect x="3" y=${w * 0.48 - shift} width=${h - 6} height="8" fill=${activeA || activeB ? '#f59e0b' : '#64748b'} />
        <line x1=${h / 2} y1=${w * 0.48 - shift} x2=${h / 2} y2=${-14 - shift} stroke="#cbd5e1" strokeWidth="3.2" />
      </g>
    `;
  }
  return html`
    <g transform=${`translate(${x}, ${y})`}>
      <rect x="0" y="0" width=${w} height=${h} rx="2" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.3" />
      <rect x=${w * 0.44 + shift} y="3" width="8" height=${h - 6} fill=${activeA || activeB ? '#f59e0b' : '#64748b'} />
      <line x1=${w * 0.44 + shift + 8} y1=${h / 2} x2=${w + 15 + shift} y2=${h / 2} stroke="#cbd5e1" strokeWidth="3.2" />
    </g>
  `;
}

export default function TopDriveSvgDiagram({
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
  const oilTemp = Number(pt.STC20T ?? 48);

  const hpuRunning = Boolean(sov.Y20T);
  const manifold09Active = ['Y4TA', 'Y4TB', 'Y9TA', 'Y9TB', 'Y10T', 'Y11T', 'Y6T', 'Y5TA', 'Y5TB', 'Y3T', 'Y1T', 'Y12T'].some((id) => sov[id]);
  const forumActive = ['Y14TA', 'Y14TB', 'Y15TA', 'Y15TB', 'Y16T'].some((id) => sov[id]);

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
    if (preset === 'manifold09') updateTransform({ x: -640, y: 10, scale: 1.55 });
    if (preset === 'stand_forum') updateTransform({ x: 10, y: -180, scale: 1.7 });
    if (preset === 'rotary') updateTransform({ x: -1750, y: -420, scale: 1.8 });
    if (preset === 'hpu') updateTransform({ x: 10, y: -960, scale: 1.65 });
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
          <button onClick=${() => zoomToPreset('manifold09')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1">
            <span className=${`w-1.5 h-1.5 rounded-full ${manifold09Active ? 'bg-emerald-400' : 'bg-slate-600'}`}></span>
            Manifold (09)
          </button>
          <button onClick=${() => zoomToPreset('stand_forum')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1">
            <span className=${`w-1.5 h-1.5 rounded-full ${forumActive ? 'bg-emerald-400' : 'bg-slate-600'}`}></span>
            Stand Float (10) & Forum
          </button>
          <button onClick=${() => zoomToPreset('rotary')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1">
            <span className=${`w-1.5 h-1.5 rounded-full ${sov.Y4TA || sov.Y4TB || sov.Y9TA || sov.Y9TB || sov.Y11T ? 'bg-amber-400' : 'bg-slate-600'}`}></span>
            Rotary Joint & Clamps
          </button>
          <button onClick=${() => zoomToPreset('hpu')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1">
            <span className=${`w-1.5 h-1.5 rounded-full ${hpuRunning ? 'bg-emerald-400' : 'bg-slate-600'}`}></span>
            HPU (01)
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
            <pattern id="topdrive-grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#0f172a" strokeWidth="1" />
            </pattern>
          </defs>

          <g transform=${`translate(${transform.x / svgScale}, ${transform.y / svgScale}) scale(${contentScale})`}>
            <rect width="2160" height="1240" fill="#030712" />
            <rect width="2160" height="1240" fill="url(#topdrive-grid)" />
            <rect x="14" y="14" width="2132" height="1212" rx="6" fill="none" stroke="#1e293b" strokeWidth="2" />

            <text x="30" y="40" fill="#38bdf8" fontSize="13.5" fontWeight="800" fontFamily="monospace">
              DRILLMEC ETD550 TOP DRIVE — HYDRAULIC SERVICES DIAGRAM (50011477 • REV 00 • GROUP 01943171)
            </text>

            <!-- ===================================================================== -->
            <!-- 1. STAND FLOAT SYSTEM MANIFOLD (10) — 50852405 [Top Left]             -->
            <!-- ===================================================================== -->
            <g>
              <rect x="24" y="56" width="444" height="376" rx="6" fill="#070d1a" stroke="#334155" strokeWidth="1.4" />
              <text x="40" y="76" fill="#38bdf8" fontSize="10.5" fontWeight="800" fontFamily="monospace">
                STAND FLOAT SYSTEM (10) — 50852405
              </text>

              <!-- 2x Floating System Cylinders 110x50x215 -->
              <text x="150" y="96" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontWeight="700" fontFamily="monospace">
                FLOATING SYSTEM (2x 110x50x215)
              </text>
              <${Cylinder} x=${76} y=${106} w=${66} h=${22} vertical=${true} activeA=${hpuRunning && sov.Y16T} />
              <${Cylinder} x=${194} y=${106} w=${66} h=${22} vertical=${true} activeA=${hpuRunning && sov.Y16T} />
              <text x="150" y="188" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">22: 1/2" GAS 6000 Flanges</text>

              <!-- 10L Piston Accumulator (17) + P016 -->
              <rect x="292" y="94" width="158" height="106" rx="5" fill="#0b1120" stroke="#475569" />
              <text x="371" y="112" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontWeight="700" fontFamily="monospace">ACCUMULATOR (17)</text>
              <circle cx="336" cy="148" r="21" fill="#0f172a" stroke=${hpuRunning && sov.Y16T ? '#f59e0b' : '#64748b'} strokeWidth="1.5" />
              <text x="336" y="152" textAnchor="middle" fill="#e2e8f0" fontSize="8.5" fontWeight="700" fontFamily="monospace">10L</text>
              <text x="372" y="140" fill="#f59e0b" fontSize="8.5" fontWeight="700" fontFamily="monospace">P016</text>
              <text x="372" y="154" fill="#cbd5e1" fontSize="8" fontFamily="monospace">87 bar</text>
              <text x="372" y="168" fill="#64748b" fontSize="7" fontFamily="monospace">Flange 20 (1")</text>

              <!-- Stand Float Manifold Valves -->
              <rect x="40" y="212" width="410" height="114" rx="5" fill="#0b1120" stroke="#475569" />
              <${SovPill} x=${54} y=${226} w=${176} h=${26} tag="Y16T" label="Stand Float" active=${sov.Y16T} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <text x="248" y="238" fill="#cbd5e1" fontSize="8" fontFamily="monospace">R16P: 104 / 130 bar (Dolly)</text>
              <text x="248" y="254" fill="#94a3b8" fontSize="8" fontFamily="monospace">R16T: 190 bar • R16X: 11 bar</text>
              <text x="54" y="274" fill="#64748b" fontSize="7.5" fontFamily="monospace">
                Ports: P-A-B-AC = 3/4" BSP • T = 1" BSP • Y = 3/8" BSP
              </text>
              <text x="54" y="292" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">
                P/B/A Check Valves (10) • Test Ports MA, MB, MS, MP, MAC
              </text>

              <!-- Optional Cylinder Alignment & Damping Block -->
              <rect x="40" y="338" width="410" height="80" rx="5" fill="#0b1120" stroke="#334155" strokeDasharray="4 3" />
              <text x="56" y="357" fill="#cbd5e1" fontSize="8.2" fontWeight="700" fontFamily="monospace">
                0194-1108 CYLINDER ALIGNMENT & DAMPING BLOCK (50011198_A)
              </text>
              <text x="56" y="374" fill="#64748b" fontSize="7.5" fontFamily="monospace">
                (ONLY IF PROVIDED) • Ports T (1/2"), P (1/2"), X (3/8")
              </text>
              <text x="56" y="394" fill="#94a3b8" fontSize="8" fontFamily="monospace">
                Flow Regulator R14F (37): 1/2" BSP — 22 L/min
              </text>
            </g>

            <!-- ===================================================================== -->
            <!-- 2. AUXILIARY CONTROL MANIFOLD (09) — 50852826 [Top Right]             -->
            <!-- ===================================================================== -->
            <g>
              <rect x="484" y="56" width="1652" height="376" rx="6" fill="#070d1a" stroke="#334155" strokeWidth="1.5" />
              <text x="500" y="76" fill="#38bdf8" fontSize="11" fontWeight="800" fontFamily="monospace">
                AUXILIARY CONTROL MANIFOLD (09) — 50852826 [P-T: 3/4" BSP • A-B: 3/8" BSP • A6-B6: 1/2" BSP]
              </text>

              <!-- 9 Stations across Manifold 09 -->
              <!-- 1. IBOP -->
              <g transform="translate(500, 92)">
                <rect width="168" height="226" rx="4" fill="#0b1120" stroke="#334155" />
                <text x="84" y="18" textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700" fontFamily="monospace">1. IBOP</text>
                <text x="84" y="32" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">R4: 30 bar • Ø1.7</text>
                <${SovPill} x=${8} y=${44} tag="Y4TA" label="Close" active=${sov.Y4TA} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <${SovPill} x=${8} y=${72} tag="Y4TB" label="Open" active=${sov.Y4TB} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <text x="84" y="120" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">Ports A1/B1 (1/4")</text>
                <text x="84" y="136" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">→ Rotary Joint 04/05</text>
              </g>

              <!-- 2. LINK CONTROL -->
              <g transform="translate(678, 92)">
                <rect width="168" height="226" rx="4" fill="#0b1120" stroke="#334155" />
                <text x="84" y="18" textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700" fontFamily="monospace">2. LINK CONTROL</text>
                <text x="84" y="32" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">R9A:210b • R9B:140b</text>
                <${SovPill} x=${8} y=${44} tag="Y9TA" label="Drill Dn" active=${sov.Y9TA} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <${SovPill} x=${8} y=${72} tag="Y9TB" label="Mouse H." active=${sov.Y9TB} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <text x="84" y="114" textAnchor="middle" fill="#94a3b8" fontSize="7.2" fontFamily="monospace">Overcenter R9Y/X: 210b</text>
                <text x="84" y="130" textAnchor="middle" fill="#94a3b8" fontSize="7.2" fontFamily="monospace">R9FA: 25L | R9FB: 30L</text>
                <text x="84" y="148" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">→ Rotary Joint 08/09</text>
              </g>

              <!-- 3. LINK FLOAT -->
              <g transform="translate(856, 92)">
                <rect width="168" height="226" rx="4" fill="#0b1120" stroke="#334155" />
                <text x="84" y="18" textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700" fontFamily="monospace">3. LINK FLOAT</text>
                <text x="84" y="32" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">Bypass A3/B3 ↔ C1</text>
                <${SovPill} x=${8} y=${44} tag="Y10T" label="Float" active=${sov.Y10T} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <text x="84" y="108" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">Vent Link Tilt A/B</text>
                <text x="84" y="124" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">via R9X / R9Y 210b</text>
              </g>

              <!-- 4. LOWER CLAMP -->
              <g transform="translate(1034, 92)">
                <rect width="168" height="226" rx="4" fill="#0b1120" stroke="#334155" />
                <text x="84" y="18" textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700" fontFamily="monospace">4. LOWER CLAMP</text>
                <text x="84" y="32" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">R11A:150b • R11B:240b</text>
                <${SovPill} x=${8} y=${44} tag="Y11T" label="Clamp" active=${sov.Y11T} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <${SwitchPill} x=${8} y=${76} tag="SP11TA" active=${ps.SP11TA} setpoint="180b" activeText="CLAMP" normalText="OPEN" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
                <text x="84" y="120" textAnchor="middle" fill="#94a3b8" fontSize="7.2" fontFamily="monospace">Piloted Check (27)</text>
                <text x="84" y="135" textAnchor="middle" fill="#94a3b8" fontSize="7.2" fontFamily="monospace">Gauge (28) 0–400 bar</text>
                <text x="84" y="152" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">→ Rotary Joint 06/07</text>
              </g>

              <!-- 5. HANDLER LOCK -->
              <g transform="translate(1212, 92)">
                <rect width="168" height="226" rx="4" fill="#0b1120" stroke="#334155" />
                <text x="84" y="18" textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700" fontFamily="monospace">5. HANDLER LOCK</text>
                <text x="84" y="32" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">R6A:25b • R6B:220b</text>
                <${SovPill} x=${8} y=${44} tag="Y6T" label="Lock" active=${sov.Y6T} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <${SwitchPill} x=${8} y=${76} tag="SP11TB" active=${ps.SP11TB} setpoint="200b" activeText="LOCKED" normalText="OPEN" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
                <text x="84" y="120" textAnchor="middle" fill="#94a3b8" fontSize="7.2" fontFamily="monospace">Orifice Ø1.5 (A7/B7)</text>
                <${Cylinder} x=${38} y=${144} w=${92} h=${22} activeA=${hpuRunning && sov.Y6T} />
                <text x="84" y="186" textAnchor="middle" fill="#cbd5e1" fontSize="7.5" fontFamily="monospace">50x30x60 LOCK CYL</text>
              </g>

              <!-- 6. HANDLER ROTATION -->
              <g transform="translate(1390, 92)">
                <rect width="168" height="226" rx="4" fill="#0b1120" stroke="#334155" />
                <text x="84" y="18" textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700" fontFamily="monospace">6. HANDLER ROT.</text>
                <text x="84" y="32" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">R5A/B:100b (13) • R5FA/B</text>
                <${SovPill} x=${8} y=${44} tag="Y5TA" label="Rot A" active=${sov.Y5TA} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <${SovPill} x=${8} y=${72} tag="Y5TB" label="Rot B" active=${sov.Y5TB} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <circle cx="84" cy="144" r="24" fill="#0f172a" stroke=${hpuRunning && (sov.Y5TA || sov.Y5TB) ? '#22c55e' : '#64748b'} strokeWidth="1.6" />
                <text x="84" y="148" textAnchor="middle" fill=${hpuRunning && (sov.Y5TA || sov.Y5TB) ? '#4ade80' : '#cbd5e1'} fontSize="8.5" fontWeight="700" fontFamily="monospace">
                  ${sov.Y5TA ? 'ROT A' : sov.Y5TB ? 'ROT B' : '200cc'}
                </text>
                <text x="84" y="186" textAnchor="middle" fill="#cbd5e1" fontSize="7.5" fontFamily="monospace">200 CC/REV MOTOR</text>
              </g>

              <!-- 7. TOP DRIVE BRAKE -->
              <g transform="translate(1568, 92)">
                <rect width="168" height="226" rx="4" fill="#0b1120" stroke="#334155" />
                <text x="84" y="18" textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700" fontFamily="monospace">7. T.D. BRAKE</text>
                <text x="84" y="32" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">R3: 30 bar • B9 (1/4")</text>
                <${SovPill} x=${8} y=${44} tag="Y3T" label="Release" active=${sov.Y3T} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <${SwitchPill} x=${8} y=${76} tag="SP3" active=${ps.SP3} setpoint="25b" activeText="OFF" normalText="ON" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
                <rect x="44" y="128" width="80" height="36" rx="4" fill=${sov.Y3T || ps.SP3 ? '#052e16' : '#451a03'} stroke=${sov.Y3T || ps.SP3 ? '#22c55e' : '#f59e0b'} />
                <text x="84" y="150" textAnchor="middle" fill=${sov.Y3T || ps.SP3 ? '#4ade80' : '#fde68a'} fontSize="8.5" fontWeight="700" fontFamily="monospace">
                  ${sov.Y3T || ps.SP3 ? 'BRAKE OFF' : 'APPLIED'}
                </text>
                <text x="84" y="186" textAnchor="middle" fill="#cbd5e1" fontSize="7.5" fontFamily="monospace">TOP DRIVE BRAKE</text>
              </g>

              <!-- 8. HEAT EXCHANGER (LUBE OIL 50011414) -->
              <g transform="translate(1746, 92)">
                <rect width="168" height="226" rx="4" fill="#0b1120" stroke="#334155" />
                <text x="84" y="18" textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700" fontFamily="monospace">8. LUBE EXCH.</text>
                <text x="84" y="32" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">R1:130b • R1F:20 L/min</text>
                <${SovPill} x=${8} y=${44} tag="Y1T" label="Run" active=${sov.Y1T} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <circle cx="84" cy="134" r="24" fill="#0f172a" stroke=${hpuRunning && sov.Y1T ? '#22c55e' : '#64748b'} strokeWidth="1.6" />
                <text x="84" y="138" textAnchor="middle" fill=${hpuRunning && sov.Y1T ? '#4ade80' : '#cbd5e1'} fontSize="8.5" fontWeight="700" fontFamily="monospace">8cc/r</text>
                <text x="84" y="176" textAnchor="middle" fill="#cbd5e1" fontSize="7.3" fontFamily="monospace">LUBE OIL EXCHANGER</text>
                <text x="84" y="190" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">SEE 50011414</text>
              </g>

              <!-- 9. FLUSHING -->
              <g transform="translate(1924, 92)">
                <rect width="196" height="226" rx="4" fill="#0b1120" stroke="#334155" />
                <text x="98" y="18" textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700" fontFamily="monospace">9. FLUSHING</text>
                <text x="98" y="32" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">Orifice Ø1.4 • A11/B11</text>
                <${SovPill} x=${12} y=${44} w=${172} tag="Y12T" label="Flush" active=${sov.Y12T} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
                <text x="98" y="110" textAnchor="middle" fill=${hpuRunning && sov.Y12T ? '#4ade80' : '#94a3b8'} fontSize="8.2" fontWeight="700" fontFamily="monospace">
                  ${hpuRunning && sov.Y12T ? 'FLUSHING ACTIVE' : 'FLUSHING IDLE'}
                </text>
                <text x="98" y="132" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">Manifold 09 Gallery P / T / D</text>
              </g>

              <!-- Manifold P & T Gallery Bars -->
              <${Pipe} d="M 500 352 L 2110 352" active=${hpuRunning} />
              <${Pipe} d="M 500 374 L 2110 374" returnActive=${hpuRunning && manifold09Active} />
              <text x="504" y="346" fill="#f59e0b" fontSize="8" fontWeight="700" fontFamily="monospace">P (3/4" BSP)</text>
              <text x="504" y="390" fill="#38bdf8" fontSize="8" fontWeight="700" fontFamily="monospace">T (3/4" BSP)</text>
            </g>

            <!-- ===================================================================== -->
            <!-- 3. HP FILTER (15/16) & HEAT EXCHANGER (05) [Middle Left]              -->
            <!-- ===================================================================== -->
            <g>
              <rect x="24" y="446" width="444" height="310" rx="6" fill="#070d1a" stroke="#334155" strokeWidth="1.4" />
              <text x="40" y="468" fill="#38bdf8" fontSize="10.5" fontWeight="800" fontFamily="monospace">
                SUPPLY FILTER (15/16) & COOLING LOOP (05)
              </text>

              <!-- HP Filter 15/16 + SP30T -->
              <rect x="40" y="486" width="200" height="176" rx="5" fill="#0b1120" stroke=${ps.SP30T ? '#ef4444' : '#475569'} />
              <text x="140" y="506" textAnchor="middle" fill="#cbd5e1" fontSize="9" fontWeight="700" fontFamily="monospace">HP FILTER (15)</text>
              <polygon points="140,520 166,542 140,564 114,542" fill="#0f172a" stroke=${ps.SP30T ? '#ef4444' : '#f59e0b'} strokeWidth="1.5" />
              <line x1="118" y1="542" x2="162" y2="542" stroke="#64748b" strokeDasharray="3 2" />
              <${SwitchPill} x=${54} y=${582} w=${172} h=${28} tag="SP30T" active=${ps.SP30T} kind="fault" activeText="CLOGGED" normalText="OK" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <text x="140" y="632" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">50Hz: 45 L/m | 60Hz: 55 L/m</text>
              <text x="140" y="646" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">250 BAR • 1" Line to P</text>

              <!-- Heat Exchanger 05 + M5T + Bypass 04 (6 bar) + Check 03 (0.35 bar) -->
              <rect x="254" y="486" width="198" height="176" rx="5" fill="#0b1120" stroke="#475569" />
              <text x="353" y="506" textAnchor="middle" fill="#cbd5e1" fontSize="9" fontWeight="700" fontFamily="monospace">HEAT EXCHANGER (05)</text>
              <rect x="278" y="524" width="54" height="44" rx="3" fill="#0f172a" stroke="#f59e0b" />
              <line x1="284" y1="530" x2="326" y2="562" stroke="#64748b" />
              <line x1="284" y1="562" x2="326" y2="530" stroke="#64748b" />
              <circle cx="384" cy="546" r="22" fill="#0f172a" stroke=${hpuRunning ? '#22c55e' : '#64748b'} strokeWidth="1.5" />
              <text x="384" y="550" textAnchor="middle" fill=${hpuRunning ? '#4ade80' : '#cbd5e1'} fontSize="8.5" fontWeight="700" fontFamily="monospace">M5T</text>
              <text x="353" y="592" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">06: Motor • 04: 6 BAR Bypass</text>
              <text x="353" y="610" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">03: Check 3/4" 0.35 BAR</text>
              <text x="353" y="632" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">P1 (3/4") → T2 (3/4")</text>

              <!-- Pipes from HPU up to Filter / Stand Float / Manifold 09 -->
              <${Pipe} d="M 140 775 L 140 662" active=${hpuRunning} />
              <${Pipe} d="M 140 486 L 140 418 L 500 418 L 500 352" active=${hpuRunning} />
              <${Pipe} d="M 140 460 L 80 460 L 80 326" active=${hpuRunning && sov.Y16T} />
              <${Pipe} d="M 353 775 L 353 662" active=${hpuRunning} />
            </g>

            <!-- ===================================================================== -->
            <!-- 4. FORUM ELEVATOR / ROTATOR MANIFOLDS [Middle Center]                 -->
            <!-- ===================================================================== -->
            <g>
              <rect x="484" y="446" width="760" height="310" rx="6" fill="#070d1a" stroke="#334155" strokeWidth="1.4" />
              <text x="500" y="468" fill="#38bdf8" fontSize="10.5" fontWeight="800" fontFamily="monospace">
                FORUM ELEVATOR / ROTATOR [min. 140 BAR — max 210 BAR • 22–37 L/min]
              </text>

              <!-- Elevator Control (645002) -->
              <rect x="500" y="484" width="356" height="256" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="678" y="504" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                ELEVATOR MANIFOLD (Dwg 645002)
              </text>
              <${SovPill} x=${518} y=${520} w=${154} h=${26} tag="Y14TA" label="Elev Open" active=${sov.Y14TA} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SovPill} x=${684} y=${520} w=${154} h=${26} tag="Y14TB" label="Elev Close" active=${sov.Y14TB} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SwitchPill} x=${518} y=${560} w=${154} h=${26} tag="SP14T" active=${ps.SP14T} setpoint="85b" activeText="CLOSED" normalText="OPEN" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${SwitchPill} x=${684} y=${560} w=${154} h=${26} tag="SP15T" active=${ps.SP15T} setpoint="110b" activeText="LOAD" normalText="NONE" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <text x="678" y="612" textAnchor="middle" fill="#f59e0b" fontSize="8.5" fontWeight="700" fontFamily="monospace">R14P: 210 BAR Reducing Valve</text>
              <text x="678" y="632" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">Y14T (NG6) • Ports A/B/C/MA/MB/DS1..3</text>
              <text x="678" y="652" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">Feed via R14F (22 L/min) • Check (07)</text>

              <!-- Rotator Control (678190) -->
              <rect x="872" y="484" width="356" height="256" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="1050" y="504" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                ROTATOR MANIFOLD (Dwg 678190)
              </text>
              <${SovPill} x=${890} y=${520} w=${154} h=${26} tag="Y15TA" label="Rot Down" active=${sov.Y15TA} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SovPill} x=${1056} y=${520} w=${154} h=${26} tag="Y15TB" label="Rot Up" active=${sov.Y15TB} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <rect x="896" y="562" width="144" height="36" rx="4" fill="#0f172a" stroke="#475569" />
              <text x="968" y="584" textAnchor="middle" fill="#f59e0b" fontSize="8.5" fontWeight="700" fontFamily="monospace">R15A: 280 BAR</text>
              <rect x="1060" y="562" width="144" height="36" rx="4" fill="#0f172a" stroke="#475569" />
              <text x="1132" y="584" textAnchor="middle" fill="#f59e0b" fontSize="8.5" fontWeight="700" fontFamily="monospace">R15B: 280 BAR</text>
              <text x="1050" y="624" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">Y15T (NG6) • Overcenter Cross-Port</text>
              <text x="1050" y="644" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">R2B Flow Regulator (Test Adjusted)</text>

              <${Pipe} d="M 468 418 L 678 418 L 678 484" active=${hpuRunning && (sov.Y14TA || sov.Y14TB)} />
              <${Pipe} d="M 678 418 L 1050 418 L 1050 484" active=${hpuRunning && (sov.Y15TA || sov.Y15TB)} />
            </g>

            <!-- ===================================================================== -->
            <!-- 5. ROTARY JOINT & LOWER ACTUATORS [Middle Right]                      -->
            <!-- ===================================================================== -->
            <g>
              <rect x="1260" y="446" width="876" height="310" rx="6" fill="#070d1a" stroke="#334155" strokeWidth="1.4" />
              <text x="1276" y="468" fill="#38bdf8" fontSize="10.5" fontWeight="800" fontFamily="monospace">
                ROTARY JOINT (PORTS 01..14) & TOP DRIVE ACTUATORS
              </text>

              <!-- Rotary Joint Bar -->
              <rect x="1276" y="482" width="844" height="30" rx="4" fill="#0f172a" stroke="#64748b" />
              <text x="1698" y="501" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontWeight="700" fontFamily="monospace">
                ROTARY JOINT: 04/05 (IBOP 1/4") • 08/09 (LINK TILT 3/8") • 10/11/03/02/01 (FORUM) • 06/07 (LOWER CLAMP 1/2")
              </text>

              <!-- IBOP Cylinders (2x 50x36x92) -->
              <rect x="1276" y="528" width="186" height="212" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="1369" y="548" textAnchor="middle" fill="#e2e8f0" fontSize="9.2" fontWeight="700" fontFamily="monospace">IBOP (2x 50x36x92)</text>
              <${Cylinder} x=${1314} y=${574} w=${88} h=${22} vertical=${true} activeA=${hpuRunning && sov.Y4TA} activeB=${hpuRunning && sov.Y4TB} />
              <${Cylinder} x=${1396} y=${574} w=${88} h=${22} vertical=${true} activeA=${hpuRunning && sov.Y4TA} activeB=${hpuRunning && sov.Y4TB} />
              <text x="1369" y="698" textAnchor="middle" fill=${sov.Y4TA || sov.Y4TB ? '#4ade80' : '#64748b'} fontSize="8" fontWeight="700" fontFamily="monospace">
                ${sov.Y4TA ? 'CLOSED (Y4TA)' : sov.Y4TB ? 'OPEN (Y4TB)' : 'NEUTRAL'}
              </text>

              <!-- Link Tilt Cylinders (2x 90x50x270) -->
              <rect x="1474" y="528" width="226" height="212" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="1587" y="548" textAnchor="middle" fill="#e2e8f0" fontSize="9.2" fontWeight="700" fontFamily="monospace">LINK TILT (90x50x270)</text>
              <${Cylinder} x=${1508} y=${574} w=${88} h=${24} vertical=${true} activeA=${hpuRunning && sov.Y9TA} activeB=${hpuRunning && sov.Y9TB} />
              <${Cylinder} x=${1642} y=${574} w=${88} h=${24} vertical=${true} activeA=${hpuRunning && sov.Y9TA} activeB=${hpuRunning && sov.Y9TB} />
              <text x="1587" y="608" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">DRILL DOWN ↑</text>
              <text x="1587" y="632" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">MOUSE HOLE ↓</text>
              <text x="1587" y="698" textAnchor="middle" fill=${sov.Y10T ? '#38bdf8' : sov.Y9TA || sov.Y9TB ? '#4ade80' : '#64748b'} fontSize="8" fontWeight="700" fontFamily="monospace">
                ${sov.Y10T ? 'FLOATING (Y10T)' : sov.Y9TA ? 'DRILL DOWN' : sov.Y9TB ? 'MOUSE HOLE' : 'LOCKED (210b)'}
              </text>

              <!-- Forum Quick Connections -->
              <rect x="1712" y="528" width="204" height="212" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="1814" y="548" textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700" fontFamily="monospace">FORUM CONNECTIONS</text>
              <text x="1814" y="576" textAnchor="middle" fill="#94a3b8" fontSize="7.6" fontFamily="monospace">Quick Couplings (DRILLMEC)</text>
              <text x="1814" y="604" textAnchor="middle" fill="#cbd5e1" fontSize="8" fontFamily="monospace">D • E • FL • P/A • T/B • XP/C</text>
              <text x="1814" y="634" textAnchor="middle" fill=${sov.Y14TA || sov.Y14TB ? '#4ade80' : '#64748b'} fontSize="8" fontWeight="700" fontFamily="monospace">
                ELEV: ${sov.Y14TA ? 'OPEN' : sov.Y14TB ? 'CLOSE' : 'IDLE'}
              </text>
              <text x="1814" y="656" textAnchor="middle" fill=${sov.Y15TA || sov.Y15TB ? '#4ade80' : '#64748b'} fontSize="8" fontWeight="700" fontFamily="monospace">
                ROT: ${sov.Y15TA ? 'DOWN' : sov.Y15TB ? 'UP' : 'IDLE'}
              </text>

              <!-- Lower Clamp Cylinder (230x180x55) -->
              <rect x="1928" y="528" width="192" height="212" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="2024" y="548" textAnchor="middle" fill="#e2e8f0" fontSize="9" fontWeight="700" fontFamily="monospace">LOWER CLAMP</text>
              <text x="2024" y="563" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">230x180x55 • Flanges 21</text>
              <${Cylinder} x=${1958} y=${598} w=${116} h=${30} activeA=${hpuRunning && sov.Y11T} />
              <text x="2024" y="666" textAnchor="middle" fill=${sov.Y11T || ps.SP11TA ? '#4ade80' : '#64748b'} fontSize="8.2" fontWeight="700" fontFamily="monospace">
                ${sov.Y11T || ps.SP11TA ? 'CLAMPED (Y11T)' : 'RELEASED'}
              </text>
              <text x="2024" y="690" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">Ports 06/07 • Couplings 24..26</text>
            </g>

            <!-- ===================================================================== -->
            <!-- 6. HYDRAULIC POWER UNIT (01) — 01170561-A [Bottom Left]               -->
            <!-- ===================================================================== -->
            <g>
              <rect x="24" y="775" width="1456" height="440" rx="6" fill="#070d1a" stroke="#334155" strokeWidth="1.5" strokeDasharray="7 3" />
              <text x="40" y="798" fill="#38bdf8" fontSize="11.5" fontWeight="800" fontFamily="monospace">
                HYDRAULIC POWER UNIT (01) — 01170561-A [TANK 110÷120 L EFFECTIVE • 22 kW • R20: 270 BAR]
              </text>

              <!-- Y20T + R20 Manifold -->
              <rect x="40" y="818" width="290" height="236" rx="5" fill="#0b1120" stroke="#475569" />
              <text x="185" y="838" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                HPU CONTROL MANIFOLD
              </text>
              <${SovPill} x=${58} y=${856} w=${254} h=${30} tag="Y20T" label="Low Press. Pump Start" active=${sov.Y20T} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <rect x="58" y="902" width="254" height="58" rx="4" fill="#0f172a" stroke="#475569" />
              <text x="185" y="924" textAnchor="middle" fill="#ef4444" fontSize="9.5" fontWeight="700" fontFamily="monospace">R20: 270 BAR MAIN RELIEF</text>
              <text x="185" y="942" textAnchor="middle" fill="#94a3b8" fontSize="7.8" fontFamily="monospace">Admitted Range: 270÷280 bar</text>
              <text x="185" y="986" textAnchor="middle" fill="#64748b" fontSize="7.6" fontFamily="monospace">Ev. Start Low Pressure Pump</text>
              <text x="185" y="1004" textAnchor="middle" fill="#64748b" fontSize="7.6" fontFamily="monospace">DR1: 250 bar • FR1: 14 bar</text>

              <!-- Motor M4T & Tandem Pumps (36 + 26 cc/rev) -->
              <rect x="346" y="818" width="440" height="236" rx="5" fill="#0b1120" stroke="#475569" />
              <text x="566" y="838" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                MOTOR M4T & TANDEM PUMPS
              </text>
              <circle cx="426" cy="906" r="28" fill="#0f172a" stroke=${hpuRunning ? '#22c55e' : '#64748b'} strokeWidth="2" />
              <text x="426" y="910" textAnchor="middle" fill=${hpuRunning ? '#4ade80' : '#cbd5e1'} fontSize="11" fontWeight="800" fontFamily="monospace">M4T</text>
              <text x="426" y="952" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontFamily="monospace">22 kW</text>

              <circle cx="556" cy="906" r="25" fill="#0f172a" stroke=${hpuRunning ? '#f59e0b' : '#64748b'} strokeWidth="1.7" />
              <line x1="530" y1="930" x2="582" y2="882" stroke="#94a3b8" strokeWidth="1.4" />
              <text x="556" y="950" textAnchor="middle" fill="#f59e0b" fontSize="8.5" fontWeight="700" fontFamily="monospace">36 cc/rev MAIN</text>
              <text x="556" y="966" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">45/55 L/min @ 250b</text>

              <circle cx="696" cy="906" r="22" fill="#0f172a" stroke=${hpuRunning ? '#38bdf8' : '#64748b'} strokeWidth="1.7" />
              <text x="696" y="950" textAnchor="middle" fill="#38bdf8" fontSize="8.5" fontWeight="700" fontFamily="monospace">26 cc/rev AUX</text>
              <text x="696" y="966" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">36.5/44 L/min • 10b</text>

              <text x="566" y="1012" textAnchor="middle" fill="#64748b" fontSize="7.8" fontFamily="monospace">
                Ports: P (G 3/4-14) • P1 (G 3/4-14) • DR / DR1 (G 3/4-14) • T1 (G 1-11) • T2 (G 3/4-14)
              </text>

              <!-- Return Filter SP20T + Level SL1T + Temp STC20T + Heater EH3T -->
              <rect x="802" y="818" width="656" height="236" rx="5" fill="#0b1120" stroke="#475569" />
              <text x="1130" y="838" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                RETURN FILTER, LEVEL, HEATER & TEMPERATURE MONITORING
              </text>
              <${SwitchPill} x=${822} y=${856} w=${198} h=${28} tag="SP20T" active=${ps.SP20T} kind="fault" activeText="CLOGGED" normalText="OK (1.7b)" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${SwitchPill} x=${1034} y=${856} w=${198} h=${28} tag="SL1T" active=${ps.SL1T} activeText="LEVEL OK" normalText="LOW LVL" selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${TempTransducerBadge} x=${1246} y=${852} tag="STC20T" value=${oilTemp} selectedTag=${selectedTag} onSelectTag=${onSelectTag} />

              <rect x="822" y="906" width="198" height="58" rx="4" fill=${oilTemp < 20 ? '#451a03' : '#0f172a'} stroke=${oilTemp < 20 ? '#f59e0b' : '#475569'} />
              <text x="921" y="930" textAnchor="middle" fill="#e2e8f0" fontSize="8.8" fontWeight="700" fontFamily="monospace">HEATER EH3T</text>
              <text x="921" y="948" textAnchor="middle" fill="#94a3b8" fontSize="7.6" fontFamily="monospace">${oilTemp < 20 ? 'HEATING (<20°C)' : 'STANDBY'}</text>

              <rect x="1034" y="906" width="406" height="58" rx="4" fill="#0f172a" stroke="#334155" />
              <text x="1237" y="928" textAnchor="middle" fill="#cbd5e1" fontSize="8.2" fontFamily="monospace">
                10µm Return Filter (1.7 bar bypass) • Charge Cap • Remote Thermometer
              </text>
              <text x="1237" y="946" textAnchor="middle" fill="#64748b" fontSize="7.6" fontFamily="monospace">
                Air Filter w/ Desiccant Gel (Remote Installed, G 1 1/4-11)
              </text>

              <!-- Tank Bar -->
              <rect x="40" y="1072" width="1418" height="122" rx="5" fill="#020617" stroke="#334155" />
              <text x="60" y="1102" fill="#38bdf8" fontSize="10.5" fontWeight="800" fontFamily="monospace">
                HYDRAULIC OIL TANK — 110÷120 LITERS (EFFECTIVE)
              </text>
              <text x="60" y="1132" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
                Main Supply P (50Hz: 45 L/min • 60Hz: 55 L/min @ 250 bar) → HP Filter (15/SP30T) → Stand Float (10) & Auxiliary Manifold (09)
              </text>
              <text x="60" y="1156" fill="#64748b" fontSize="8" fontFamily="monospace">
                Aux Cooling Pump (26 cc/rev, 36.5/44 L/min) → Check (03) → Heat Exchanger (05, M5T) → T2 (3/4") → 10µm Return Filter (SP20T)
              </text>
            </g>

            <!-- ===================================================================== -->
            <!-- 7. SETTINGS SUMMARY & OFFICIAL TITLE BLOCK [Bottom Right]             -->
            <!-- ===================================================================== -->
            <g transform="translate(1496, 775)">
              <rect width="640" height="440" rx="6" fill="#070d1a" stroke="#334155" strokeWidth="1.5" />
              <text x="18" y="24" fill="#38bdf8" fontSize="10.5" fontWeight="800" fontFamily="monospace">
                KEY RELIEF & PRESSURE SWITCH SETTINGS (50011477)
              </text>
              <g transform="translate(18, 42)" fontSize="8.2" fontFamily="monospace" fill="#94a3b8">
                <text x="0" y="14">R16P / R16T / R16X (Stand Float) ... 104-130 / 190 / 11 bar</text>
                <text x="0" y="34">P016 (10L Accumulator) ............. 87 bar (87÷90 bar)</text>
                <text x="0" y="54">R4 (IBOP) / R3 (TD Brake) .......... 30 bar / 30 bar</text>
                <text x="0" y="74">R9A / R9B / R9X-Y (Link Tilt) ...... 210 / 140 / 210 bar</text>
                <text x="0" y="94">R11A / R11B / SP11TA (Lower Cl.) ... 150 / 240 / 180 bar</text>
                <text x="0" y="114">R6A / R6B / SP11TB (Handler Lock) .. 25 / 220 / 200 bar</text>
                <text x="0" y="134">R5A / R5B (Handler Rot.) ........... 100 bar (Crossover 13)</text>
                <text x="0" y="154">R1 / R1F (Heat Exchanger) .......... 130 bar / 20 L/min</text>
                <text x="0" y="174">R14P / SP14T / SP15T (Elevator) .... 210 / 85 / 110 bar</text>
                <text x="0" y="194">R15A / R15B (Rotator) .............. 280 bar / 280 bar</text>
                <text x="0" y="214" fill="#ef4444">R20 (Main HPU Relief) .............. 270 bar (270÷280 bar)</text>
                <text x="0" y="234" fill="#22c55e">SP3 (TD Brake) / SP20T (Filter) .... 25 bar / 1.7 bar ΔP</text>
              </g>

              <!-- Title Block -->
              <g transform="translate(16, 300)">
                <rect width="608" height="124" fill="#0b1120" stroke="#334155" strokeWidth="1.4" />
                <line x1="0" y1="40" x2="608" y2="40" stroke="#334155" />
                <line x1="0" y1="82" x2="608" y2="82" stroke="#334155" />
                <line x1="210" y1="0" x2="210" y2="124" stroke="#334155" />
                <line x1="430" y1="0" x2="430" y2="82" stroke="#334155" />

                <text x="14" y="26" fill="#38bdf8" fontSize="13.5" fontWeight="800" fontFamily="monospace">DRILLMEC</text>
                <text x="224" y="15" fill="#64748b" fontSize="7.5" fontFamily="monospace">MACHINE TYPE</text>
                <text x="224" y="32" fill="#e2e8f0" fontSize="12" fontWeight="700" fontFamily="monospace">ETD550 TOP DRIVE</text>
                <text x="444" y="15" fill="#64748b" fontSize="7.5" fontFamily="monospace">GROUP</text>
                <text x="444" y="32" fill="#e2e8f0" fontSize="11" fontFamily="monospace">01943171</text>

                <text x="14" y="66" fill="#94a3b8" fontSize="10" fontFamily="monospace">DIGITAL HYDRAULIC TWIN</text>
                <text x="224" y="56" fill="#64748b" fontSize="7.5" fontFamily="monospace">REVISION / DATE</text>
                <text x="224" y="73" fill="#cbd5e1" fontSize="10" fontFamily="monospace">REV 00 • 09-06-20</text>
                <text x="444" y="56" fill="#64748b" fontSize="7.5" fontFamily="monospace">LIVE OPC READY</text>
                <text x="444" y="73" fill="#22c55e" fontSize="10" fontWeight="700" fontFamily="monospace">
                  ${showLabels ? `${TOP_DRIVE_SOV_LIST.length + TOP_DRIVE_PT_LIST.length + TOP_DRIVE_PS_LIST.length} TAGS` : 'ACTIVE'}
                </text>

                <text x="14" y="108" fill="#e2e8f0" fontSize="10.5" fontWeight="700" fontFamily="monospace">ETD_550_HYDRAULIC_SERVICES</text>
                <text x="408" y="108" textAnchor="middle" fill="#38bdf8" fontSize="14" fontWeight="800" fontFamily="monospace">50011477</text>
              </g>
            </g>
          </g>
        </svg>
      </div>

      <!-- Bottom Slim Legend Bar -->
      <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-0.5 bg-slate-900/90 border-t border-slate-800 text-[10px] font-mono text-slate-300">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-amber-400 inline-block rounded"></span> Pressure supply</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-sky-400 inline-block rounded"></span> Return</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-1 bg-slate-600 inline-block rounded"></span> Idle</span>
        </div>
        <span className="text-slate-500">Drawing 50011477 • Click any SOV, Switch, or STC20T in Simulation Mode</span>
      </div>
    </div>
  `;
}
