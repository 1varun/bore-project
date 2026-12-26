import React, { useState, useEffect, useCallback } from 'react';
import htm from 'htm';
import { PCT100_DATA } from './data/pct100Schema.js';
import {
  TOP_DRIVE_DATA,
  TOP_DRIVE_EQUIPMENT,
} from './data/topDriveSchema.js';
import { ROTARY_TABLE_DATA, ROTARY_TABLE_EQUIPMENT } from './data/rotaryTableSchema.js';
import { CATWALK_DATA, CATWALK_EQUIPMENT } from './data/catwalkSchema.js';
import { AVPH_DATA, AVPH_EQUIPMENT, AVPH_BRAKE_DATA, AVPH_BRAKE_EQUIPMENT } from './data/avphSchema.js';
import Pct100SvgDiagram from './components/Pct100SvgDiagram.js';
import TopDriveSvgDiagram from './components/TopDriveSvgDiagram.js';
import RotaryTableSvgDiagram from './components/RotaryTableSvgDiagram.js';
import CatwalkSvgDiagram from './components/CatwalkSvgDiagram.js';
import AvphSvgDiagram, { AvphBrakeSvgDiagram } from './components/AvphSvgDiagram.js';
import InspectorPanel from './components/InspectorPanel.js';

const html = htm.bind(React.createElement);

// Maps each SOV to realistic simulated pressure effects when toggled manually
const PCT100_SOV_PRESSURE_HINT = {
  Y421A: { pt: 'SC421A', val: 322.0, ps: 'SP421B', psVal: true },
  Y421B: { pt: 'SC421B', val: 145.0, ps: 'SP421B', psVal: false },
  Y422A: { pt: 'SC422A', val: 318.0, ps: 'SP422B', psVal: true },
  Y422B: { pt: 'SC422A', val: 8.5, ps: 'SP422B', psVal: false },
  Y423A: { pt: 'SC423A', val: 194.0, ps: 'SP423B', psVal: true },
  Y423B: { pt: 'SC423A', val: 198.0, ps: 'SP423B', psVal: true },
  Y424A: { pt: 'SC424A', val: 162.0 },
  Y424B: { pt: 'SC424B', val: 162.0 },
  Y425A: { ps: 'SP425A', psVal: true },
  Y425B: { ps: 'SP425B', psVal: true },
};

const EQUIPMENT_REGISTRY = {
  [PCT100_DATA.equipment.id]: {
    data: PCT100_DATA,
    Diagram: Pct100SvgDiagram,
    defaultTag: 'SC410',
    defaultTagType: 'PT',
    sovPressureHint: PCT100_SOV_PRESSURE_HINT,
  },
  [CATWALK_EQUIPMENT.id]: {
    data: CATWALK_DATA,
    Diagram: CatwalkSvgDiagram,
    defaultTag: CATWALK_DATA.defaultTag,
    defaultTagType: CATWALK_DATA.defaultTagType,
    sovPressureHint: CATWALK_DATA.sovPressureHint,
  },
  [TOP_DRIVE_EQUIPMENT.id]: {
    data: TOP_DRIVE_DATA,
    Diagram: TopDriveSvgDiagram,
    defaultTag: TOP_DRIVE_DATA.defaultTag,
    defaultTagType: TOP_DRIVE_DATA.defaultTagType,
    sovPressureHint: TOP_DRIVE_DATA.sovPressureHint,
  },
  [ROTARY_TABLE_EQUIPMENT.id]: {
    data: ROTARY_TABLE_DATA,
    Diagram: RotaryTableSvgDiagram,
    defaultTag: ROTARY_TABLE_DATA.defaultTag,
    defaultTagType: ROTARY_TABLE_DATA.defaultTagType,
    sovPressureHint: ROTARY_TABLE_DATA.sovPressureHint,
  },
  [AVPH_EQUIPMENT.id]: {
    data: AVPH_DATA,
    Diagram: AvphSvgDiagram,
    defaultTag: AVPH_DATA.defaultTag,
    defaultTagType: AVPH_DATA.defaultTagType,
    sovPressureHint: AVPH_DATA.sovPressureHint,
  },
  [AVPH_BRAKE_EQUIPMENT.id]: {
    data: AVPH_BRAKE_DATA,
    Diagram: AvphBrakeSvgDiagram,
    defaultTag: AVPH_BRAKE_DATA.defaultTag,
    defaultTagType: AVPH_BRAKE_DATA.defaultTagType,
    sovPressureHint: AVPH_BRAKE_DATA.sovPressureHint,
  },
};

const EQUIPMENT_CATALOG = Object.values(EQUIPMENT_REGISTRY).map((entry) => entry.data.equipment);

export default function App() {
  const [selectedEquipment, setSelectedEquipment] = useState(EQUIPMENT_CATALOG[0].id);
  const [telemetry, setTelemetry] = useState(() => PCT100_DATA.createInitialTelemetry());
  const [selectedTag, setSelectedTag] = useState('SC410');
  const [selectedType, setSelectedType] = useState('PT');
  const [simMode, setSimMode] = useState(false);
  const [liveJitter, setLiveJitter] = useState(true);
  const [wsStatus, setWsStatus] = useState('SIMULATED');
  const [inspectorVisible, setInspectorVisible] = useState(true);
  const activeEntry = EQUIPMENT_REGISTRY[selectedEquipment] || EQUIPMENT_REGISTRY[PCT100_DATA.equipment.id];
  const equipmentData = activeEntry.data;
  const { SOV_LIST, PT_LIST, PS_LIST } = equipmentData;
  const Diagram = activeEntry.Diagram;

  useEffect(() => {
    setTelemetry(equipmentData.createInitialTelemetry());
    setSelectedTag(activeEntry.defaultTag);
    setSelectedType(activeEntry.defaultTagType);
  }, [selectedEquipment]);

  useEffect(() => {
    document.title = `LIVE HYDRAULICS - Digital Twin — ${equipmentData.equipment.name} (${equipmentData.equipment.code})`;
  }, [equipmentData]);

  useEffect(() => {
    const preventBrowserZoom = (event) => {
      const target = event.target;
      if (
        (event.ctrlKey || event.metaKey) &&
        target instanceof Element &&
        target.closest('[data-hydraulic-diagram-viewport]')
      ) {
        event.preventDefault();
      }
    };
    window.addEventListener('wheel', preventBrowserZoom, { capture: true, passive: false });
    return () => window.removeEventListener('wheel', preventBrowserZoom, { capture: true });
  }, []);

  // Subtle realistic OPC analog fluctuation when liveJitter is active
  useEffect(() => {
    if (!simMode || !liveJitter) return;
    const timer = setInterval(() => {
      setTelemetry((prev) => {
        const nextPt = { ...prev.pt };
        for (const p of PT_LIST) {
          const base = nextPt[p.id] || 0;
          if (base > 5) {
            const delta = (Math.random() - 0.5) * 0.8;
            nextPt[p.id] = Math.max(p.min ?? 0, Math.min(p.max ?? 400, Number((base + delta).toFixed(1))));
          }
        }
        return { ...prev, pt: nextPt, timestamp: new Date().toISOString() };
      });
    }, 1200);
    return () => clearInterval(timer);
  }, [simMode, liveJitter, PT_LIST]);

  // Placeholder WebSocket hook for future Python FastAPI + asyncua backend
  useEffect(() => {
    if (simMode) {
      setWsStatus('SIMULATED');
      return;
    }
    setWsStatus('BACKEND_PENDING');
    let ws;
    try {
      ws = new WebSocket('ws://localhost:8000/ws/opc');
      ws.onopen = () => setWsStatus('CONNECTED');
      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data);
          setTelemetry((prev) => ({
            ...prev,
            sov: { ...prev.sov, ...(payload.sov || {}) },
            pt: { ...prev.pt, ...(payload.pt || {}) },
            ps: { ...prev.ps, ...(payload.ps || {}) },
            timestamp: payload.timestamp || new Date().toISOString(),
          }));
        } catch {
          // ignore malformed messages
        }
      };
      ws.onerror = () => setWsStatus('BACKEND_OFFLINE');
      ws.onclose = () => setWsStatus('BACKEND_OFFLINE');
    } catch {
      setWsStatus('BACKEND_OFFLINE');
    }
    return () => {
      if (ws) ws.close();
    };
  }, [simMode]);

  const handleSelectTag = useCallback((tag, type) => {
    setSelectedTag(tag);
    setSelectedType(type);
  }, []);

  const handleToggleSov = useCallback((tagId) => {
    setTelemetry((prev) => {
      const meta = SOV_LIST.find((s) => s.id === tagId);
      const nextVal = !prev.sov[tagId];
      const nextSov = { ...prev.sov, [tagId]: nextVal };

      // 4/3 double-solenoid spool interlock: energizing side A de-energizes side B of same valve
      if (nextVal && meta) {
        for (const sibling of SOV_LIST) {
          if (sibling.pair === meta.pair && sibling.id !== tagId) {
            nextSov[sibling.id] = false;
          }
        }
      }

      const nextPt = { ...prev.pt };
      const nextPs = { ...prev.ps };

      if (equipmentData === PCT100_DATA && nextVal) {
        if (nextPt.SC410 < 120) {
          nextPt.SC410 = 220.0;
        }
        if (meta?.frame === 'MOBILE') {
          nextSov.Y420 = true;
        }
      }

      const hint = activeEntry.sovPressureHint[tagId] || null;
      if (hint) {
        if (hint.pt) nextPt[hint.pt] = nextVal ? hint.val : 2.5;
        if (hint.ps) nextPs[hint.ps] = nextVal ? hint.psVal : false;
      }

      if (equipmentData === ROTARY_TABLE_DATA) {
        if (nextSov.Y63) {
          nextPt.YP67A = 0;
          nextPt.YP67B = 0;
        } else if (nextSov.Y62) {
          nextPt.YP67A = 2.0;
          nextPt.YP67B = 2.0;
        } else if (nextSov.YP66A) {
          nextPt.YP67A = 207.0;
          nextPt.YP67B = 18.0;
        } else if (nextSov.YP66B) {
          nextPt.YP67A = 18.0;
          nextPt.YP67B = 207.0;
        } else {
          nextPt.YP67A = 2.0;
          nextPt.YP67B = 2.0;
        }
      }

      if (equipmentData === AVPH_DATA) {
        if (nextSov.Y1AS) {
          for (const sw of ['SP21S', 'SP22S', 'SP23S', 'SP24S', 'SP25S']) {
            nextPs[sw] = false;
          }
        } else {
          if (tagId === 'Y1AS' && !nextVal) {
            nextPs.SP21S = Boolean(nextSov.Y2AS);
            nextPs.SP22S = Boolean(nextSov.Y3AS);
            nextPs.SP23S = Boolean(nextSov.Y4AS);
            nextPs.SP24S = Boolean(nextSov.Y5AS);
            nextPs.SP25S = Boolean(nextSov.Y6AS);
          }
        }
      }

      if (equipmentData === AVPH_BRAKE_DATA && (tagId === 'Y65' || tagId === 'Y66')) {
        const brakeReleaseCommanded = Boolean(
          nextSov.Y65 && nextSov.Y66 && !nextPs.SP70 && !nextPs.SP71,
        );
        nextPs.SP65 = brakeReleaseCommanded;
        nextPs.SP66 = brakeReleaseCommanded;
      }

      return {
        ...prev,
        sov: nextSov,
        pt: nextPt,
        ps: nextPs,
        activeScenario: 'custom',
        timestamp: new Date().toISOString(),
      };
    });
  }, [activeEntry, equipmentData, SOV_LIST]);

  const handleTogglePs = useCallback((tagId) => {
    setTelemetry((prev) => {
      const nextPs = { ...prev.ps, [tagId]: !prev.ps[tagId] };
      if (equipmentData === AVPH_BRAKE_DATA && (tagId === 'SP70' || tagId === 'SP71')) {
        const brakeReleaseCommanded = Boolean(
          prev.sov.Y65 && prev.sov.Y66 && !nextPs.SP70 && !nextPs.SP71,
        );
        nextPs.SP65 = brakeReleaseCommanded;
        nextPs.SP66 = brakeReleaseCommanded;
      }

      return {
        ...prev,
        ps: nextPs,
        activeScenario: 'custom',
        timestamp: new Date().toISOString(),
      };
    });
  }, [equipmentData]);

  const handleSetPt = useCallback((tagId, val) => {
    setTelemetry((prev) => ({
      ...prev,
      pt: { ...prev.pt, [tagId]: val },
      activeScenario: 'custom',
      timestamp: new Date().toISOString(),
    }));
  }, []);

  const handleApplyScenario = useCallback((scenario) => {
    const sov = {};
    for (const s of SOV_LIST) sov[s.id] = Boolean(scenario.sov[s.id]);
    const pt = {};
    for (const p of PT_LIST) pt[p.id] = scenario.pt[p.id] ?? 0;
    const ps = {};
    for (const sw of PS_LIST) ps[sw.id] = Boolean(scenario.ps[sw.id]);
    setTelemetry({
      sov,
      pt,
      ps,
      activeScenario: scenario.id,
      timestamp: new Date().toISOString(),
    });
  }, [SOV_LIST, PT_LIST, PS_LIST]);

  const activePsCount = PS_LIST.filter((p) => p.kind !== 'fault' && telemetry.ps[p.id]).length;
  const statusSwitchCount = PS_LIST.filter((p) => p.kind !== 'fault').length;
  const activeSovCount = SOV_LIST.filter((sov) => telemetry.sov[sov.id]).length;
  const filterFault = PS_LIST.some((p) => p.kind === 'fault' && telemetry.ps[p.id]);
  const hasFilterIndicator = PS_LIST.some((p) => p.kind === 'fault');
  const opcConnected = wsStatus === 'CONNECTED';

  return html`
    <div className="min-h-screen lg:h-screen flex flex-col bg-slate-950 text-slate-100">
      <!-- Top Header Bar -->
      <header className="flex flex-col items-stretch gap-1 px-3 py-1 bg-slate-900/95 border-b border-slate-800">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <div className="relative isolate w-28 h-9 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-slate-800 via-slate-900 to-cyan-950 border border-cyan-300/50 ring-1 ring-cyan-300/20 shadow-lg shadow-cyan-500/25 flex items-center justify-center">
            <svg viewBox="0 0 168 54" className="w-28 h-9 drop-shadow-[0_0_6px_rgba(34,211,238,0.55)]" role="img" aria-label="Hydraulic H circuit mark">
              <defs>
                <linearGradient id="lh-mark-hex" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#164e63" />
                  <stop offset="100%" stopColor="#0f172a" />
                </linearGradient>
                <linearGradient id="lh-mark-line" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#67e8f9" />
                  <stop offset="100%" stopColor="#38bdf8" />
                </linearGradient>
              </defs>
              <g fill="none" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 27h52 M105 27h58" stroke="url(#lh-mark-line)" strokeWidth="2" />
                <path d="M70 5h22l13 22-13 22H70L57 27z" fill="url(#lh-mark-hex)" stroke="#67e8f9" strokeWidth="1.5" />
                <path d="M74 36V18 M88 18v18 M74 27h14" stroke="#e0f2fe" strokeWidth="3" />
                <circle cx="74" cy="18" r="2" fill="#67e8f9" stroke="none" />
                <circle cx="88" cy="36" r="2" fill="#38bdf8" stroke="none" />
                <circle cx="8" cy="27" r="2.2" fill="#67e8f9" stroke="none">
                  <animate attributeName="cx" values="8;48;8" dur="2.4s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0.25;1;0.25" dur="2.4s" repeatCount="indefinite" />
                </circle>
                <circle cx="160" cy="27" r="2.2" fill="#34d399" stroke="none">
                  <animate attributeName="cx" values="160;114;160" dur="2.4s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0.25;1;0.25" dur="2.4s" repeatCount="indefinite" />
                </circle>
              </g>
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="text-xl leading-6 font-bold tracking-tight text-white">LIVE HYDRAULICS - Digital Twin</h1>
            <p className="text-[10px] leading-3 text-slate-400 font-mono">
              ${equipmentData.equipment.manufacturer} ${equipmentData.equipment.name} • DWG ${equipmentData.equipment.code} (Rev ${equipmentData.equipment.revision}) • Group ${equipmentData.equipment.group}
            </p>
          </div>
        </div>

        <!-- Equipment Switcher & KPI Strip -->
        <div className="w-full flex flex-wrap items-center gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <label htmlFor="equipment-select" className="text-base font-bold tracking-wide text-white">Choose Equipment:</label>
            <select
              id="equipment-select"
              value=${selectedEquipment}
              onChange=${(e) => setSelectedEquipment(e.target.value)}
              className="h-7 px-2 rounded-lg bg-slate-950 border border-slate-700 text-[11px] font-mono text-slate-200 focus:outline-none focus:border-sky-500"
            >
              ${EQUIPMENT_CATALOG.map((eq) => {
                const code = eq.id === CATWALK_EQUIPMENT.id ? eq.code.replace(/\s/g, '') : eq.code;
                const optionLabel = eq.id === PCT100_DATA.equipment.id
                  ? `${code} – Iron Roughneck PCT100`
                  : eq.id === CATWALK_EQUIPMENT.id
                    ? `${code} – Power Catwalk APC200`
                  : eq.id === TOP_DRIVE_EQUIPMENT.id
                    ? `${code} – Top Drive ETD550`
                    : eq.id === ROTARY_TABLE_EQUIPMENT.id
                      ? `${code} – Rotary Table RK-3750H`
                      : eq.id === AVPH_EQUIPMENT.id
                        ? `${code} – AVPH Vertical Pipe Handler`
                        : `${code} — ${eq.name}`;
                return html`<option key=${eq.id} value=${eq.id}>${optionLabel}</option>`;
              })}
            </select>

            <div className="hidden md:flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
              <div className="h-7 w-28 flex items-center justify-center gap-1 rounded-md bg-slate-950 border border-slate-800 whitespace-nowrap">
                <span className="text-slate-500">SOV ACTIVE: </span>
                <span className="text-emerald-300 font-bold">${activeSovCount}/${SOV_LIST.length}</span>
              </div>
              <div className="h-7 w-28 flex items-center justify-center gap-1 rounded-md bg-slate-950 border border-slate-800 whitespace-nowrap">
                <span className="text-slate-500">PS ACTIVE: </span>
                <span className="text-sky-300 font-bold">${activePsCount}/${statusSwitchCount}</span>
              </div>
              <div
                className=${`h-7 w-28 flex items-center justify-center rounded-md border font-bold whitespace-nowrap ${
                  filterFault
                    ? 'bg-red-950/90 border-red-600 text-red-300 animate-pulse'
                    : 'bg-slate-950 border-slate-800 text-emerald-400'
                }`}
              >
                FILTER: ${filterFault ? 'CLOGGED' : hasFilterIndicator ? 'OK' : 'N/A'}
              </div>
            </div>
          </div>

          <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
            <div role="group" aria-label="Data source" className="flex h-7 items-center gap-0.5 rounded-lg border border-slate-700 bg-slate-950 p-0.5">
              <button
                type="button"
                onClick=${() => setSimMode(true)}
                aria-pressed=${simMode}
                className=${`h-6 px-1.5 rounded-md text-[10px] font-mono font-bold transition ${
                  simMode ? 'bg-emerald-950/60 text-emerald-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                SIMULATION
              </button>
              <button
                type="button"
                onClick=${() => setSimMode(false)}
                aria-pressed=${!simMode}
                className=${`h-6 px-1.5 rounded-md text-[10px] font-mono font-bold transition ${
                  !simMode ? 'bg-sky-950/60 text-sky-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                Live OPC Values
              </button>
            </div>

            <button
              type="button"
              onClick=${() => setInspectorVisible((visible) => !visible)}
              aria-expanded=${inspectorVisible}
              aria-controls="inspector-panel"
              title="Show or hide live tags, scenarios, valves, and BOM"
              className="h-7 px-2 rounded-lg text-[10px] font-mono font-bold border border-amber-300 bg-amber-400 text-slate-950 shadow-md shadow-amber-950/50 hover:bg-amber-300 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
            >
              ${inspectorVisible ? 'HIDE INSPECTOR' : 'SHOW INSPECTOR'}
            </button>
          </div>
        </div>
      </header>

      <!-- Main Workspace -->
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2 p-2">
        <div className="flex-1 min-h-[540px] lg:min-h-0">
          <${Diagram}
            telemetry=${telemetry}
            selectedTag=${selectedTag}
            onSelectTag=${handleSelectTag}
            onToggleSov=${handleToggleSov}
            onTogglePs=${handleTogglePs}
            simMode=${simMode}
            opcConnected=${opcConnected}
            showLabels=${true}
          />
        </div>
        <div
          id="inspector-panel"
          className="w-full lg:w-96 xl:w-[420px] shrink-0"
          hidden=${!inspectorVisible}
        >
          <${InspectorPanel}
            telemetry=${telemetry}
            selectedTag=${selectedTag}
            selectedType=${selectedType}
            onSelectTag=${handleSelectTag}
            onToggleSov=${handleToggleSov}
            onTogglePs=${handleTogglePs}
            onSetPt=${handleSetPt}
            onApplyScenario=${handleApplyScenario}
            simMode=${simMode}
            liveJitter=${liveJitter}
            onToggleJitter=${() => setLiveJitter((v) => !v)}
            data=${equipmentData}
          />
        </div>
      </main>
    </div>
  `;
}
