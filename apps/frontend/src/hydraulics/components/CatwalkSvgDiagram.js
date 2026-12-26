import React, { useState, useRef, useEffect } from 'react';
import htm from 'htm';
import { constrainDiagramPan } from './diagramPan.js';

const html = htm.bind(React.createElement);

const LINE_IDLE = '#475569';
const LINE_PRESSURE = '#f59e0b';
const LINE_HIGH = '#ef4444';
const LINE_RETURN = '#38bdf8';

function Pipe({ d, active, returnActive, highPressure }) {
  const stroke = highPressure ? LINE_HIGH : active ? LINE_PRESSURE : returnActive ? LINE_RETURN : LINE_IDLE;
  const isFlowing = active || returnActive;
  return html`
    <g>
      <path d=${d} fill="none" stroke=${stroke} strokeWidth=${isFlowing ? '2.8' : '1.6'} strokeLinejoin="round" strokeLinecap="round" />
      ${isFlowing &&
      html`
        <path
          d=${d}
          fill="none"
          stroke=${active ? '#fef08a' : '#bae6fd'}
          strokeWidth="1.8"
          strokeDasharray="7 9"
          className="flow-animate"
          strokeLinejoin="round"
        />
      `}
    </g>
  `;
}

function SovDualSection({
  x,
  y,
  w = 88,
  tagA,
  tagB,
  labelA = 'UP',
  labelB = 'DN',
  title,
  relief,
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
      <rect x="0" y="0" width=${w} height="132" rx="4" fill="#0f172a" stroke="#334155" strokeWidth="1.1" />
      <text x=${w / 2} y="-6" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontWeight="700" fontFamily="monospace">
        ${title}
      </text>
      <circle cx=${w * 0.28} cy="0" r="2.8" fill=${onA ? LINE_PRESSURE : '#64748b'} />
      <circle cx=${w * 0.72} cy="0" r="2.8" fill=${onB ? LINE_PRESSURE : '#64748b'} />
      <text x=${w * 0.28 - 6} y="11" fill="#cbd5e1" fontSize="8" fontFamily="monospace">A</text>
      <text x=${w * 0.72 + 4} y="11" fill="#cbd5e1" fontSize="8" fontFamily="monospace">B</text>
      <text x=${w / 2} y="23" textAnchor="middle" fill="#64748b" fontSize="7.2" fontFamily="monospace">${relief}</text>

      <!-- Spool Symbol -->
      <rect x=${(w - 44) / 2} y="29" width="44" height="44" fill="#020617" stroke="#64748b" strokeWidth="1" />
      <line x1=${(w - 44) / 2} y1="43" x2=${(w + 44) / 2} y2="43" stroke="#475569" strokeWidth="0.8" />
      <line x1=${(w - 44) / 2} y1="59" x2=${(w + 44) / 2} y2="59" stroke="#475569" strokeWidth="0.8" />
      <line x1=${w / 2 - 11} y1="41" x2=${w / 2 - 11} y2="31" stroke=${onA ? '#22c55e' : '#64748b'} strokeWidth="1.3" />
      <line x1=${w / 2 + 11} y1="31" x2=${w / 2 + 11} y2="41" stroke=${onA ? '#38bdf8' : '#64748b'} strokeWidth="1.3" />
      <line x1=${w / 2 - 11} y1="71" x2=${w / 2 + 11} y2="61" stroke=${onB ? '#22c55e' : '#64748b'} strokeWidth="1.3" />
      <line x1=${w / 2 + 11} y1="71" x2=${w / 2 - 11} y2="61" stroke=${onB ? '#38bdf8' : '#64748b'} strokeWidth="1.3" />

      <!-- SOV A -->
      <g
        transform="translate(4, 80)"
        style=${{ cursor: 'pointer' }}
        onClick=${(e) => {
          e.stopPropagation();
          onSelectTag(tagA, 'SOV');
          if (simMode) onToggleSov(tagA);
        }}
      >
        <rect
          width=${w - 8}
          height="21"
          rx="3.5"
          fill=${onA ? '#14532d' : '#1e293b'}
          stroke=${selA ? '#38bdf8' : onA ? '#22c55e' : '#475569'}
          strokeWidth=${selA ? '2' : '1.1'}
        />
        <circle cx="9" cy="10.5" r="3.2" fill=${onA ? '#22c55e' : '#475569'} />
        <text x="16" y="13.5" fill=${onA ? '#dcfce7' : '#cbd5e1'} fontSize="8.8" fontWeight="700" fontFamily="monospace">${tagA}</text>
        <text x=${w - 13} y="13.5" textAnchor="end" fill=${onA ? '#4ade80' : '#64748b'} fontSize="7.2" fontWeight="700" fontFamily="monospace">
          ${onA ? 'ON' : labelA}
        </text>
      </g>

      <!-- SOV B -->
      <g
        transform="translate(4, 105)"
        style=${{ cursor: 'pointer' }}
        onClick=${(e) => {
          e.stopPropagation();
          onSelectTag(tagB, 'SOV');
          if (simMode) onToggleSov(tagB);
        }}
      >
        <rect
          width=${w - 8}
          height="21"
          rx="3.5"
          fill=${onB ? '#14532d' : '#1e293b'}
          stroke=${selB ? '#38bdf8' : onB ? '#22c55e' : '#475569'}
          strokeWidth=${selB ? '2' : '1.1'}
        />
        <circle cx="9" cy="10.5" r="3.2" fill=${onB ? '#22c55e' : '#475569'} />
        <text x="16" y="13.5" fill=${onB ? '#dcfce7' : '#cbd5e1'} fontSize="8.8" fontWeight="700" fontFamily="monospace">${tagB}</text>
        <text x=${w - 13} y="13.5" textAnchor="end" fill=${onB ? '#4ade80' : '#64748b'} fontSize="7.2" fontWeight="700" fontFamily="monospace">
          ${onB ? 'ON' : labelB}
        </text>
      </g>
    </g>
  `;
}

function SingleSovPill({ x, y, w = 114, tag, label, active, selectedTag, onSelectTag, onToggleSov, simMode }) {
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
        width=${w}
        height="30"
        rx="4"
        fill=${active ? '#14532d' : '#1e293b'}
        stroke=${isSelected ? '#38bdf8' : active ? '#22c55e' : '#475569'}
        strokeWidth=${isSelected ? '2' : '1.2'}
      />
      <circle cx="10" cy="15" r="4" fill=${active ? '#22c55e' : '#64748b'} />
      <text x="19" y="13" fill=${active ? '#dcfce7' : '#e2e8f0'} fontSize="9.2" fontWeight="700" fontFamily="monospace">${tag}</text>
      <text x="19" y="24" fill=${active ? '#86efac' : '#94a3b8'} fontSize="7.3" fontFamily="monospace">${label}</text>
      <text x=${w - 7} y="18" textAnchor="end" fill=${active ? '#4ade80' : '#64748b'} fontSize="8" fontWeight="800" fontFamily="monospace">
        ${active ? 'ON' : 'OFF'}
      </text>
    </g>
  `;
}

function PressureBadge({ x, y, tag, value, warnHigh, selectedTag, onSelectTag }) {
  const isSelected = selectedTag === tag;
  const isLvdt = /^tp/i.test(String(tag));
  const threshold = warnHigh ?? (isLvdt ? 600 : 320);
  const isHigh = value >= threshold;
  const isPressurized = !isLvdt && value >= 15;
  const border = isSelected ? '#38bdf8' : isHigh ? '#ef4444' : isPressurized ? '#f59e0b' : '#475569';
  const textCol = isHigh ? '#fca5a5' : isPressurized ? '#fde68a' : isLvdt ? '#cbd5e1' : '#94a3b8';
  const unit = isLvdt ? 'mm' : 'bar';

  return html`
    <g
      transform=${`translate(${x}, ${y})`}
      style=${{ cursor: 'pointer' }}
      onClick=${(e) => {
        e.stopPropagation();
        onSelectTag(tag, 'PT');
      }}
    >
      <rect width="98" height="34" rx="5" fill="#0b1120" stroke=${border} strokeWidth=${isSelected ? '2.2' : '1.4'} />
      <circle cx="14" cy="17" r="7" fill="#1e293b" stroke=${border} strokeWidth="1.1" />
      <text x="14" y="19.5" textAnchor="middle" fill=${border} fontSize=${isLvdt ? 5.4 : 7.5} fontWeight="700" fontFamily="monospace">${isLvdt ? 'LVDT' : 'PT'}</text>
      <text x="26" y="12" fill="#94a3b8" fontSize="8.5" fontWeight="700" fontFamily="monospace">${tag}</text>
      <text x="26" y="27" fill=${textCol} fontSize="11.5" fontWeight="800" fontFamily="monospace">
        ${Number(value || 0).toFixed(1)} ${unit}
      </text>
    </g>
  `;
}

function SwitchPill({ x, y, w = 78, tag, active, selectedTag, onSelectTag, onTogglePs, simMode }) {
  const isSelected = selectedTag === tag;
  const bg = active ? '#052e16' : '#0f172a';
  const stroke = isSelected ? '#38bdf8' : active ? '#22c55e' : '#475569';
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
      <rect width=${w} height="22" rx="3.5" fill=${bg} stroke=${stroke} strokeWidth=${isSelected ? '2' : '1.1'} />
      <circle cx="9" cy="11" r="3" fill=${active ? '#22c55e' : '#475569'} />
      <text x="16" y="14" fill=${active ? '#dcfce7' : '#cbd5e1'} fontSize="8.2" fontWeight="700" fontFamily="monospace">${tag}</text>
      <text x=${w - 5} y="14" textAnchor="end" fill=${active ? '#4ade80' : '#64748b'} fontSize="7" fontWeight="700" fontFamily="monospace">
        ${active ? 'ON' : '0'}
      </text>
    </g>
  `;
}

function Cylinder({ x, y, w = 100, h = 22, activeA, activeB, vertical = false }) {
  const shift = activeA ? 11 : activeB ? -8 : 0;
  if (vertical) {
    return html`
      <g transform=${`translate(${x}, ${y})`}>
        <rect x="0" y="0" width=${h} height=${w} rx="2" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.4" />
        <rect x="3" y=${w * 0.48 - shift} width=${h - 6} height="8" fill=${activeA || activeB ? '#f59e0b' : '#64748b'} />
        <line x1=${h / 2} y1=${w * 0.48 - shift} x2=${h / 2} y2=${-16 - shift} stroke="#cbd5e1" strokeWidth="3.2" />
      </g>
    `;
  }
  return html`
    <g transform=${`translate(${x}, ${y})`}>
      <rect x="0" y="0" width=${w} height=${h} rx="2" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.4" />
      <rect x=${w * 0.42 + shift} y="3" width="9" height=${h - 6} fill=${activeA || activeB ? '#f59e0b' : '#64748b'} />
      <line x1=${w * 0.42 + shift + 9} y1=${h / 2} x2=${w + 18 + shift} y2=${h / 2} stroke="#cbd5e1" strokeWidth="3.4" />
    </g>
  `;
}

export default function CatwalkSvgDiagram({
  telemetry,
  selectedTag,
  onSelectTag,
  onToggleSov,
  onTogglePs,
  simMode,
  opcConnected,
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

  const liftActive = ['Y51A', 'Y51B', 'Y51AZ', 'Y52A', 'Y52B', 'Y52BZ'].some((id) => sov[id]);
  const carrierActive = [
    'Y151A', 'Y151B', 'Y152A', 'Y152B', 'Y153A', 'Y153B',
    'Y154A', 'Y154B', 'Y155A', 'Y155B', 'Y156A', 'Y156B',
    'Y157A', 'Y157B', 'Y158A', 'Y158B',
  ].some((id) => sov[id]);
  const baseActive = [
    'Y101A', 'Y101B', 'Y102A', 'Y102B', 'Y103A', 'Y103B',
    'Y104A', 'Y104B', 'Y105A', 'Y105B', 'Y106A', 'Y106B',
    'Y107A', 'Y107B', 'Y108A', 'Y108B', 'Y109A', 'Y109B',
    'Y110A', 'Y110B',
  ].some((id) => sov[id]);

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
    if (preset === 'lift') updateTransform({ x: 10, y: 10, scale: 1.95 });
    if (preset === 'carrier') updateTransform({ x: -1020, y: 10, scale: 1.9 });
    if (preset === 'base') updateTransform({ x: 0, y: -580, scale: 1.45 });
  };

  const pipeArmEnabled = Boolean(sov.Y51AZ);
  const liftingEnabled = Boolean(sov.Y52BZ);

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
            Fit All (3 Sheets)
          </button>
          <button onClick=${() => zoomToPreset('lift')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1">
            <span className=${`w-1.5 h-1.5 rounded-full ${liftActive ? 'bg-emerald-400' : 'bg-slate-600'}`}></span>
            Lift Arms (5001 1447_D)
          </button>
          <button onClick=${() => zoomToPreset('carrier')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1">
            <span className=${`w-1.5 h-1.5 rounded-full ${carrierActive ? 'bg-emerald-400' : 'bg-slate-600'}`}></span>
            Pipe Carrier (5001 1447_C)
          </button>
          <button onClick=${() => zoomToPreset('base')} className="px-1.5 py-0 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1">
            <span className=${`w-1.5 h-1.5 rounded-full ${baseActive ? 'bg-emerald-400' : 'bg-slate-600'}`}></span>
            Base Frame (5001 1447_B)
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
          viewBox="0 0 2160 1280"
          className=${`block ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          style=${{ width: `${svgScale * 100}%`, height: 'auto', transition: 'width 160ms ease-in-out' }}
          onMouseDown=${handleMouseDown}
          onMouseMove=${handleMouseMove}
          onMouseUp=${handleMouseUp}
          onMouseLeave=${handleMouseUp}
        >
          <defs>
            <pattern id="catwalk-grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#0f172a" strokeWidth="1" />
            </pattern>
          </defs>

          <g transform=${`translate(${transform.x / svgScale}, ${transform.y / svgScale}) scale(${contentScale})`}>
            <rect x="0" y="0" width="2160" height="1280" fill="#030712" />
            <rect x="0" y="0" width="2160" height="1280" fill="url(#catwalk-grid)" />

            <!-- ================================================================= -->
            <!-- ZONE 1: LIFT ARMS & PIPE ARM (5001 1447_D) [Top-Left]             -->
            <!-- ================================================================= -->
            <g>
              <rect x="20" y="20" width="1010" height="625" rx="8" fill="#070d1a" stroke="#1e293b" strokeWidth="2" />
              <text x="38" y="44" fill="#38bdf8" fontSize="13" fontWeight="800" fontFamily="monospace">
                SHEET 5001 1447_D — BASE FRAME & LIFT ARMS (PSVF-7 • R50: 250 bar)
              </text>

              <!-- Pipe Arm Actuator & Switches -->
              <rect x="220" y="65" width="430" height="168" rx="6" fill="#0b1120" stroke="#334155" />
              <text x="235" y="85" fill="#e2e8f0" fontSize="11" fontWeight="700" fontFamily="monospace">
                PIPE ARM CYLINDER (Ø160x125 / 5900 mm)
              </text>
              <${SwitchPill} x=${235} y=${96} tag="SF51A1" active=${ps.SF51A1} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${SwitchPill} x=${320} y=${96} tag="SF51A2" active=${ps.SF51A2} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${SwitchPill} x=${405} y=${96} tag="SF51X1" active=${ps.SF51X1} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${SwitchPill} x=${490} y=${96} tag="SF51X2" active=${ps.SF51X2} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${SwitchPill} x=${572} y=${96} w=${70} tag="SF51B1" active=${ps.SF51B1} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <text x="235" y="132" fill="#64748b" fontSize="8" fontFamily="monospace">PARKING (A1/A2) • PIPE ARM GUIDE (X1/X2) • END STROKE (B1)</text>

              <${Cylinder} x=${265} y=${146} w=${250} h=${28} activeA=${pipeArmEnabled && sov.Y51B} activeB=${pipeArmEnabled && sov.Y51A} />
              <rect x="540" y="142" width="98" height="44" rx="4" fill="#0f172a" stroke="#475569" />
              <text x="589" y="160" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">OB.5768 (06)</text>
              <text x="589" y="175" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">R51X:260 | R51Y:140</text>

              <!-- Pipe Arm Safety Logic Block (05) + Y51AZ + SF51AZ -->
              <rect x="220" y="255" width="330" height="145" rx="6" fill="#0b1120" stroke="#334155" />
              <text x="235" y="275" fill="#cbd5e1" fontSize="10" fontWeight="700" fontFamily="monospace">
                LOGIC MANIFOLD (05) — P2D OLEODINAMICA 2MP
              </text>
              <${SingleSovPill} x=${235} y=${290} w=${146} tag="Y51AZ" label="Pipe Arm Safety" active=${sov.Y51AZ} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SwitchPill} x=${392} y=${294} w=${115} tag="SF51AZ" active=${ps.SF51AZ} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <text x="235" y="346" fill="#64748b" fontSize="8" fontFamily="monospace">
                1"1/2 SAE6000 P / T • CETOP 3 DHE with Inductive Feedback
              </text>

              <!-- Emergency Skate & Gauge Block (Assumed working fine) -->
              <rect x="38" y="65" width="165" height="335" rx="6" fill="#0b1120" stroke="#334155" />
              <text x="120" y="85" textAnchor="middle" fill="#94a3b8" fontSize="9.5" fontWeight="700" fontFamily="monospace">AUX / EMERGENCY</text>
              <text x="120" y="112" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontFamily="monospace">C151C Skate Emerg.</text>
              <text x="120" y="130" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontFamily="monospace">C151S Enable (9)</text>
              <text x="120" y="148" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontFamily="monospace">C61 Normal Work (16)</text>
              <circle cx="120" cy="205" r="22" fill="#0f172a" stroke="#64748b" strokeWidth="1.4" />
              <line x1="120" y1="205" x2="132" y2="192" stroke="#f59e0b" strokeWidth="1.8" />
              <text x="120" y="242" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">A60 Gauge 0-400b</text>
              <text x="120" y="264" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">R151: 40 bar (12)</text>
              <text x="120" y="292" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">P / R1 / R2 / X1 / X2</text>
              <text x="120" y="310" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">From Distrib. 5001 1447</text>

              <!-- Lifting Cylinders (2x Ø180x140/1910 mm) + TP52 + Y52BZ -->
              <rect x="670" y="65" width="340" height="335" rx="6" fill="#0b1120" stroke="#334155" />
              <text x="685" y="85" fill="#e2e8f0" fontSize="11" fontWeight="700" fontFamily="monospace">
                LIFTING ARMS (2x Ø180x140 / 1910)
              </text>
              <${SwitchPill} x=${685} y=${96} tag="SF52A" active=${ps.SF52A} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${SwitchPill} x=${772} y=${96} tag="SF52X" active=${ps.SF52X} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${SwitchPill} x=${859} y=${96} tag="SF52B" active=${ps.SF52B} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />

              <${PressureBadge} x=${685} y=${132} tag="TP52" value=${pt.TP52} warnHigh=${320} selectedTag=${selectedTag} onSelectTag=${onSelectTag} />
              <${Cylinder} x=${815} y=${136} w=${140} h=${24} activeA=${liftingEnabled && sov.Y52B} activeB=${liftingEnabled && sov.Y52A} />
              <${Cylinder} x=${815} y=${192} w=${140} h=${24} activeA=${liftingEnabled && sov.Y52B} activeB=${liftingEnabled && sov.Y52A} />
              <text x="685" y="185" fill="#94a3b8" fontSize="8" fontFamily="monospace">OB.1697 (7.1/7.2) R52X1/X2: 350b</text>
              <text x="685" y="200" fill="#64748b" fontSize="8" fontFamily="monospace">OB.1696 (8.1/8.2) R52Y1/Y2: 280b</text>
              <line x1="840" y1="290" x2="840" y2="218" stroke=${liftingEnabled ? '#f59e0b' : '#475569'} strokeWidth="1.2" strokeDasharray="4 3" />
              <text x="846" y="256" fill="#64748b" fontSize="7" fontFamily="monospace">PP Pilot (C61)</text>

              <!-- Y52BZ Lifting Enable + SF52BZ -->
              <rect x="685" y="290" width="310" height="92" rx="4" fill="#0f172a" stroke="#475569" />
              <text x="698" y="308" fill="#94a3b8" fontSize="8.5" fontWeight="700" fontFamily="monospace">LIFTING CYLINDER ENABLE (14)</text>
              <${SingleSovPill} x=${698} y=${322} w=${146} tag="Y52BZ" label="Lift Enable" active=${sov.Y52BZ} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SwitchPill} x=${855} y=${326} w=${125} tag="SF52BZ" active=${ps.SF52BZ} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />

              <!-- Pipes between Distributor 02 and Actuators (port centers at y=488) -->
              <${Pipe} d="M 327 488 L 327 400" active=${sov.Y51A} returnActive=${sov.Y51B} />
              <${Pipe} d="M 378 488 L 378 400" active=${sov.Y51B} returnActive=${sov.Y51A} />
              <${Pipe} d="M 327 255 L 327 233" active=${pipeArmEnabled && sov.Y51A} returnActive=${pipeArmEnabled && sov.Y51B} />
              <${Pipe} d="M 378 255 L 378 233" active=${pipeArmEnabled && sov.Y51B} returnActive=${pipeArmEnabled && sov.Y51A} />

              <${Pipe} d="M 527 488 L 527 425 L 740 425 L 740 400" active=${sov.Y52A} returnActive=${sov.Y52B} />
              <${Pipe} d="M 578 488 L 578 440 L 775 440 L 775 400" active=${sov.Y52B} returnActive=${sov.Y52A} />

              <!-- Distributor PSVF-7 (02) -->
              <rect x="220" y="460" width="440" height="168" rx="6" fill="#0b1120" stroke="#334155" strokeDasharray="6 3" />
              <text x="235" y="478" fill="#38bdf8" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                DISTRIBUTOR PSVF-7 (02) — R50: 250 bar
              </text>
              <${SovDualSection} x=${295} y=${488} w=${115} tagA="Y51A" tagB="Y51B" labelA="DOWN" labelB="UP" title="PIPE ARM (300/180L)" relief="R51A:70 | R51B:130" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SovDualSection} x=${495} y=${488} w=${115} tagA="Y52A" tagB="Y52B" labelA="DOWN" labelB="UP" title="LIFT ARMS (118/300L)" relief="R52A:70 | R52B:190" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
            </g>

            <!-- ================================================================= -->
            <!-- ZONE 2: PIPE CARRIER (5001 1447_C) [Top-Right]                    -->
            <!-- ================================================================= -->
            <g>
              <rect x="1050" y="20" width="1090" height="625" rx="8" fill="#070d1a" stroke="#1e293b" strokeWidth="2" />
              <text x="1068" y="44" fill="#38bdf8" fontSize="13" fontWeight="800" fontFamily="monospace">
                SHEET 5001 1447_C — PIPE CARRIER HYDRAULIC SCHEME (PSV-3 BANKS 1 & 5 • R150A/B: 320 bar)
              </text>

              <!-- 6 Pipe Carrier Actuators Row -->
              <!-- 1. Skate Drive Motor -->
              <rect x="1068" y="65" width="185" height="245" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="1160" y="84" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontWeight="700" fontFamily="monospace">SKATE MOTOR</text>
              <${SwitchPill} x=${1076} y=${94} w=${82} tag="SF151B" active=${ps.SF151B} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${SwitchPill} x=${1164} y=${94} w=${82} tag="SF151A" active=${ps.SF151A} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <circle cx="1160" cy="155" r="24" fill="#0f172a" stroke=${sov.Y151A || sov.Y151B ? '#22c55e' : '#94a3b8'} strokeWidth="1.8" />
              <text x="1160" y="159" textAnchor="middle" fill=${sov.Y151A || sov.Y151B ? '#4ade80' : '#cbd5e1'} fontSize="9.5" fontWeight="700" fontFamily="monospace">
                ${sov.Y151A ? 'IN ↻' : sov.Y151B ? 'OUT ↺' : 'SKATE'}
              </text>
              <rect x="1084" y="196" width="152" height="44" rx="3" fill="#0f172a" stroke="#475569" />
              <text x="1160" y="213" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">LOAD CTRL OB.4885 (02)</text>
              <text x="1160" y="228" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">R151X:210 | Y:280 | R:10</text>
              <text x="1160" y="275" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">80 L/min • 150 bar</text>

              <!-- 2. DS Safety Pins -->
              <rect x="1264" y="65" width="175" height="245" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="1351" y="84" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontWeight="700" fontFamily="monospace">DS SAFETY PINS (3x)</text>
              <text x="1351" y="98" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">Ø40x25/160 • 10 L/m</text>
              <${SwitchPill} x=${1274} y=${108} w=${75} tag="SF155AX" active=${ps.SF155AX} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${SwitchPill} x=${1355} y=${108} w=${75} tag="SF155AY" active=${ps.SF155AY} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${SwitchPill} x=${1314} y=${134} w=${75} tag="SF155AZ" active=${ps.SF155AZ} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${Cylinder} x=${1288} y=${188} w=${56} h=${18} vertical=${true} activeA=${sov.Y155A} activeB=${sov.Y155B} />
              <${Cylinder} x=${1342} y=${188} w=${56} h=${18} vertical=${true} activeA=${sov.Y155A} activeB=${sov.Y155B} />
              <${Cylinder} x=${1396} y=${188} w=${56} h=${18} vertical=${true} activeA=${sov.Y155A} activeB=${sov.Y155B} />
              <text x="1351" y="275" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">RF155AX/AY/AZ</text>
              <text x="1351" y="290" textAnchor="middle" fill="#475569" fontSize="7.2" fontFamily="monospace">CKEB Check (6.1)</text>

              <!-- 3. ODS Kickers -->
              <rect x="1450" y="65" width="150" height="245" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="1525" y="84" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontWeight="700" fontFamily="monospace">ODS KICKERS (3x)</text>
              <text x="1525" y="98" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">Ø60x40/160 • 30/20 L/m</text>
              <${Cylinder} x=${1472} y=${152} w=${78} h=${20} vertical=${true} activeA=${sov.Y153A} activeB=${sov.Y153B} />
              <${Cylinder} x=${1515} y=${152} w=${78} h=${20} vertical=${true} activeA=${sov.Y153A} activeB=${sov.Y153B} />
              <${Cylinder} x=${1558} y=${152} w=${78} h=${20} vertical=${true} activeA=${sov.Y153A} activeB=${sov.Y153B} />
              <text x="1525" y="275" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">RF153AX..BZ</text>
              <text x="1525" y="290" textAnchor="middle" fill="#475569" fontSize="7.2" fontFamily="monospace">CKGB Check (9.1)</text>

              <!-- 4. DS Kickers -->
              <rect x="1610" y="65" width="150" height="245" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="1685" y="84" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontWeight="700" fontFamily="monospace">DS KICKERS (3x)</text>
              <text x="1685" y="98" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">Ø60x40/160 • 30/20 L/m</text>
              <${Cylinder} x=${1632} y=${152} w=${78} h=${20} vertical=${true} activeA=${sov.Y154A} activeB=${sov.Y154B} />
              <${Cylinder} x=${1675} y=${152} w=${78} h=${20} vertical=${true} activeA=${sov.Y154A} activeB=${sov.Y154B} />
              <${Cylinder} x=${1718} y=${152} w=${78} h=${20} vertical=${true} activeA=${sov.Y154A} activeB=${sov.Y154B} />
              <text x="1685" y="275" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">RF154AX..BZ</text>
              <text x="1685" y="290" textAnchor="middle" fill="#475569" fontSize="7.2" fontFamily="monospace">CKGB Check (9.2)</text>

              <!-- 5. ODS Safety Pins -->
              <rect x="1770" y="65" width="175" height="245" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="1857" y="84" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontWeight="700" fontFamily="monospace">ODS SAFETY PINS (3x)</text>
              <text x="1857" y="98" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">Ø40x25/160 • 10 L/m</text>
              <${SwitchPill} x=${1780} y=${108} w=${75} tag="SF152AX" active=${ps.SF152AX} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${SwitchPill} x=${1861} y=${108} w=${75} tag="SF152AY" active=${ps.SF152AY} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${SwitchPill} x=${1820} y=${134} w=${75} tag="SF152AZ" active=${ps.SF152AZ} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${Cylinder} x=${1794} y=${188} w=${56} h=${18} vertical=${true} activeA=${sov.Y152A} activeB=${sov.Y152B} />
              <${Cylinder} x=${1848} y=${188} w=${56} h=${18} vertical=${true} activeA=${sov.Y152A} activeB=${sov.Y152B} />
              <${Cylinder} x=${1902} y=${188} w=${56} h=${18} vertical=${true} activeA=${sov.Y152A} activeB=${sov.Y152B} />
              <text x="1857" y="275" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">RF152AX/AY/AZ</text>
              <text x="1857" y="290" textAnchor="middle" fill="#475569" fontSize="7.2" fontFamily="monospace">CKEB Check (6.2)</text>

              <!-- 6. Pipe Reference Cylinder -->
              <rect x="1955" y="65" width="168" height="245" rx="5" fill="#0b1120" stroke="#334155" />
              <text x="2039" y="84" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontWeight="700" fontFamily="monospace">PIPE REF. CYL.</text>
              <text x="2039" y="98" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">Ø32x20/30 • FDCB 3/8"</text>
              <${SwitchPill} x=${1998} y=${112} w=${82} tag="SF156AZ" active=${ps.SF156AZ} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onTogglePs=${onTogglePs} simMode=${simMode} />
              <${Cylinder} x=${2027} y=${172} w=${70} h=${24} vertical=${true} activeA=${sov.Y156A} activeB=${sov.Y156B} />
              <text x="2039" y="275" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">RF156AZ (3.6) • VSO (10)</text>

              <!-- Connecting Pipes Pipe Carrier (paired A/B ports aligned at y=460) -->
              <!-- Bank 1 (01) Y157 & Y158 Auxiliary Plugged Ports -->
              <${Pipe} d="M 1102 460 L 1102 390" active=${sov.Y157A} returnActive=${sov.Y157B} />
              <${Pipe} d="M 1142 460 L 1142 390" active=${sov.Y157B} returnActive=${sov.Y157A} />
              <${Pipe} d="M 1204 460 L 1204 390" active=${sov.Y158A} returnActive=${sov.Y158B} />
              <${Pipe} d="M 1244 460 L 1244 390" active=${sov.Y158B} returnActive=${sov.Y158A} />
              <text x="1173" y="380" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">AUX / SPARE CARRIER PORTS</text>

              <!-- Bank 5 (05) Y151, Y155, Y153, Y154, Y152, Y156 Dual A/B Lines -->
              <${Pipe} d="M 1338 460 L 1338 355 L 1132 355 L 1132 310" active=${sov.Y151A} returnActive=${sov.Y151B} />
              <${Pipe} d="M 1382 460 L 1382 372 L 1188 372 L 1188 310" active=${sov.Y151B} returnActive=${sov.Y151A} />
              <${Pipe} d="M 1448 460 L 1448 340 L 1332 340 L 1332 310" active=${sov.Y155A} returnActive=${sov.Y155B} />
              <${Pipe} d="M 1492 460 L 1492 352 L 1372 352 L 1372 310" active=${sov.Y155B} returnActive=${sov.Y155A} />
              <${Pipe} d="M 1558 460 L 1558 340 L 1506 340 L 1506 310" active=${sov.Y153A} returnActive=${sov.Y153B} />
              <${Pipe} d="M 1602 460 L 1602 352 L 1546 352 L 1546 310" active=${sov.Y153B} returnActive=${sov.Y153A} />
              <${Pipe} d="M 1668 460 L 1668 310" active=${sov.Y154A} returnActive=${sov.Y154B} />
              <${Pipe} d="M 1712 460 L 1712 310" active=${sov.Y154B} returnActive=${sov.Y154A} />
              <${Pipe} d="M 1778 460 L 1778 345 L 1838 345 L 1838 310" active=${sov.Y152A} returnActive=${sov.Y152B} />
              <${Pipe} d="M 1822 460 L 1822 332 L 1878 332 L 1878 310" active=${sov.Y152B} returnActive=${sov.Y152A} />
              <${Pipe} d="M 1888 460 L 1888 370 L 2020 370 L 2020 310" active=${sov.Y156A} returnActive=${sov.Y156B} />
              <${Pipe} d="M 1932 460 L 1932 385 L 2058 385 L 2058 310" active=${sov.Y156B} returnActive=${sov.Y156A} />

              <!-- PSV-3 Bank 1 (01) + PSV-3 Bank 5 (05) -->
              <rect x="1068" y="420" width="212" height="205" rx="6" fill="#0b1120" stroke="#334155" strokeDasharray="6 3" />
              <text x="1080" y="438" fill="#38bdf8" fontSize="9" fontWeight="700" fontFamily="monospace">PSV-3 (01) R150B:320b</text>
              <${SovDualSection} x=${1076} y=${460} w=${92} tagA="Y157A" tagB="Y157B" labelA="EXT" labelB="RET" title="CARRIER 157" relief="140 / 50b" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SovDualSection} x=${1178} y=${460} w=${92} tagA="Y158A" tagB="Y158B" labelA="EXT" labelB="RET" title="CARRIER 158" relief="140 / 50b" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />

              <rect x="1294" y="420" width="830" height="205" rx="6" fill="#0b1120" stroke="#334155" strokeDasharray="6 3" />
              <text x="1310" y="438" fill="#38bdf8" fontSize="9" fontWeight="700" fontFamily="monospace">PSV-3 BANK (05) — R150A: 320 bar</text>
              <${SovDualSection} x=${1310} y=${460} w=${100} tagA="Y151A" tagB="Y151B" labelA="IN" labelB="OUT" title="SKATE (80L)" relief="150 / 150b" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SovDualSection} x=${1420} y=${460} w=${100} tagA="Y155A" tagB="Y155B" labelA="UP" labelB="DN" title="DS PINS" relief="50 / 50b" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SovDualSection} x=${1530} y=${460} w=${100} tagA="Y153A" tagB="Y153B" labelA="EXT" labelB="RET" title="ODS KICKERS" relief="140 / 50b" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SovDualSection} x=${1640} y=${460} w=${100} tagA="Y154A" tagB="Y154B" labelA="EXT" labelB="RET" title="DS KICKERS" relief="140 / 50b" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SovDualSection} x=${1750} y=${460} w=${100} tagA="Y152A" tagB="Y152B" labelA="UP" labelB="DN" title="ODS PINS" relief="50 / 50b" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />
              <${SovDualSection} x=${1860} y=${460} w=${100} tagA="Y156A" tagB="Y156B" labelA="UP" labelB="DN" title="PIPE REF." relief="Std / Std" telemetry=${telemetry} selectedTag=${selectedTag} onSelectTag=${onSelectTag} onToggleSov=${onToggleSov} simMode=${simMode} />

              <!-- Carrier Title Info inside spare right space -->
              <rect x="1975" y="460" width="136" height="146" rx="4" fill="#0f172a" stroke="#334155" />
              <text x="2043" y="485" textAnchor="middle" fill="#38bdf8" fontSize="9.5" fontWeight="800" fontFamily="monospace">APC200</text>
              <text x="2043" y="504" textAnchor="middle" fill="#cbd5e1" fontSize="8" fontFamily="monospace">PIPE CARRIER</text>
              <text x="2043" y="526" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">5001 1447_C</text>
              <text x="2043" y="544" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">16 SOVs • 9 SW</text>
              <text x="2043" y="576" textAnchor="middle" fill="#22c55e" fontSize="8" fontWeight="700" fontFamily="monospace">OPC READY</text>
            </g>

            <!-- ================================================================= -->
            <!-- ZONE 3: BASE FRAME (5001 1447_B) [Bottom Full Width]              -->
            <!-- ================================================================= -->
            <g>
              <rect x="20" y="665" width="2120" height="595" rx="8" fill="#070d1a" stroke="#1e293b" strokeWidth="2" />
              <text x="38" y="690" fill="#38bdf8" fontSize="13" fontWeight="800" fontFamily="monospace">
                SHEET 5001 1447_B — BASE FRAME INDEXERS & PIPE RACKS (PSVF-5 10 ELEMENTS • R100: 320 bar)
              </text>

              <!-- 10 Base Frame Sections evenly spaced across x=55..2055 (step 200) -->
              ${[
                { x: 50, tagA: 'Y106A', tagB: 'Y106B', title: 'ODS OUTER IDX', spec: '3x Ø50x30/125', relief: '150 / 50b', kind: 'idx' },
                { x: 256, tagA: 'Y107A', tagB: 'Y107B', title: 'ODS INNER IDX', spec: '3x Ø50x30/125', relief: '150 / 50b', kind: 'idx' },
                { x: 462, tagA: 'Y108A', tagB: 'Y108B', title: 'ODS FLARE RACK', spec: 'Ø100x70/200', relief: '160 / 80b', kind: 'rack' },
                { x: 668, tagA: 'Y109A', tagB: 'Y109B', title: 'ODS MID RACK', spec: 'Ø100x70/200', relief: '160 / 80b', kind: 'rack' },
                { x: 874, tagA: 'Y110A', tagB: 'Y110B', title: 'ODS V-DOOR', spec: 'Ø100x70/200', relief: '160 / 80b', kind: 'rack' },
                { x: 1086, tagA: 'Y101A', tagB: 'Y101B', title: 'DS OUTER IDX', spec: '3x Ø50x30/125', relief: '150 / 50b', kind: 'idx' },
                { x: 1292, tagA: 'Y102A', tagB: 'Y102B', title: 'DS INNER IDX', spec: '3x Ø50x30/125', relief: '150 / 50b', kind: 'idx' },
                { x: 1498, tagA: 'Y103A', tagB: 'Y103B', title: 'DS FLARE RACK', spec: 'Ø100x70/200', relief: '160 / 80b', kind: 'rack' },
                { x: 1704, tagA: 'Y104A', tagB: 'Y104B', title: 'DS MID RACK', spec: 'Ø100x70/200', relief: '160 / 80b', kind: 'rack' },
                { x: 1910, tagA: 'Y105A', tagB: 'Y105B', title: 'DS V-DOOR', spec: 'Ø100x70/200', relief: '160 / 80b', kind: 'rack' },
              ].map((sec) => {
                const onA = Boolean(sov[sec.tagA]);
                const onB = Boolean(sov[sec.tagB]);
                const cx = sec.x + 92;
                return html`
                  <g key=${sec.tagA}>
                    <!-- Actuator Box above section -->
                    <rect x=${sec.x} y="712" width="184" height="225" rx="5" fill="#0b1120" stroke=${onA || onB ? '#22c55e' : '#334155'} strokeWidth=${onA || onB ? '1.6' : '1.1'} />
                    <text x=${cx} y="732" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontWeight="700" fontFamily="monospace">${sec.title}</text>
                    <text x=${cx} y="746" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">${sec.spec}</text>
                    ${sec.kind === 'idx'
                      ? html`
                          <${Cylinder} x=${sec.x + 28} y=${776} w=${72} h=${18} vertical=${true} activeA=${onA} activeB=${onB} />
                          <${Cylinder} x=${sec.x + 83} y=${776} w=${72} h=${18} vertical=${true} activeA=${onA} activeB=${onB} />
                          <${Cylinder} x=${sec.x + 138} y=${776} w=${72} h=${18} vertical=${true} activeA=${onA} activeB=${onB} />
                          <rect x=${sec.x + 22} y="852" width="140" height="34" rx="3" fill="#0f172a" stroke="#475569" />
                          <text x=${cx} y="866" textAnchor="middle" fill="#94a3b8" fontSize="7.3" fontFamily="monospace">FDCB 10 L/m (3 &amp; 4)</text>
                          <text x=${cx} y="879" textAnchor="middle" fill="#64748b" fontSize="7.3" fontFamily="monospace">CKEB Check (5)</text>
                        `
                      : html`
                          <${Cylinder} x=${sec.x + 38} y=${786} w=${92} h=${24} activeA=${onA} activeB=${onB} />
                          <rect x=${sec.x + 26} y="846" width="132" height="36" rx="3" fill="#0f172a" stroke="#475569" />
                          <text x=${cx} y="861" textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">CACG Counterbal. (6)</text>
                          <text x=${cx} y="874" textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="monospace">180 / 250b (AX / BX)</text>
                        `}

                    <!-- Hydraulic lines from section (y=1020) to actuator -->
                    <${Pipe} d=${`M ${sec.x + 66.5} 1020 L ${sec.x + 66.5} 937`} active=${onA} returnActive=${onB} />
                    <${Pipe} d=${`M ${sec.x + 117.5} 1020 L ${sec.x + 117.5} 937`} active=${onB} returnActive=${onA} />

                    <!-- PSVF-5 Section -->
                    <${SovDualSection}
                      x=${sec.x + 34}
                      y=${1020}
                      w=${116}
                      tagA=${sec.tagA}
                      tagB=${sec.tagB}
                      labelA="UP"
                      labelB="DN"
                      title=${sec.title}
                      relief=${sec.relief}
                      telemetry=${telemetry}
                      selectedTag=${selectedTag}
                      onSelectTag=${onSelectTag}
                      onToggleSov=${onToggleSov}
                      simMode=${simMode}
                    />
                  </g>
                `;
              })}

              <!-- PSVF-5 Bank Header Box -->
              <rect x="44" y="990" width="2070" height="190" rx="6" fill="none" stroke="#334155" strokeDasharray="6 3" />
              <text x="60" y="1212" fill="#94a3b8" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                DISTRIBUTOR PSVF-5 10 ELEMENTS (01) • R100: 320 bar • P,R: 1"1/4 BSP • A,B: 3/4" BSP
              </text>
              <text x="2100" y="1212" textAnchor="end" fill="#38bdf8" fontSize="10.5" fontWeight="800" fontFamily="monospace">
                DRILLMEC POWER CATWALK APC200 • 5001 1447 (42 SOV • 1 PT • 19 SW)
              </text>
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
        <span className="text-slate-500">Other physical hydraulic equipment assumed working normally</span>
      </div>
    </div>
  `;
}
