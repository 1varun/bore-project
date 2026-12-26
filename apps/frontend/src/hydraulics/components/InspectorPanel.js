import React, { useState, useMemo } from 'react';
import htm from 'htm';
import { PCT100_DATA } from '../data/pct100Schema.js';

const html = htm.bind(React.createElement);

export default function InspectorPanel({
  telemetry,
  selectedTag,
  selectedType,
  onSelectTag,
  onToggleSov,
  onTogglePs,
  onSetPt,
  onApplyScenario,
  simMode,
  liveJitter,
  onToggleJitter,
  data = PCT100_DATA,
  showSelectedTagCard = true,
  tagBindings = {},
  tagInversions = {},
  liveMode = false,
}) {
  const [tab, setTab] = useState('tags');
  const [filterType, setFilterType] = useState('ALL');
  const [search, setSearch] = useState('');
  const { SOV_LIST, PT_LIST, PS_LIST, VALVE_SETTINGS, BOM_ITEMS, SCENARIOS } = data;

  const selectedMeta = useMemo(() => {
    if (!selectedTag) return null;
    const sov = SOV_LIST.find((x) => x.id === selectedTag);
    if (sov) return { kind: 'SOV', ...sov };
    const pt = PT_LIST.find((x) => x.id === selectedTag);
    if (pt) return { kind: 'PT', ...pt };
    const ps = PS_LIST.find((x) => x.id === selectedTag);
    if (ps) return { kind: 'PS', ...ps };
    return null;
  }, [selectedTag, selectedType, SOV_LIST, PT_LIST, PS_LIST]);
  const selectedLiveTag = selectedMeta ? tagBindings[selectedMeta.opcNodeId] : null;
  const selectedLiveInverted = selectedMeta ? Boolean(tagInversions[selectedMeta.opcNodeId]) : false;

  const combinedTags = useMemo(() => {
    const q = search.trim().toLowerCase();
    const liveTagFor = (opcNodeId) => tagBindings[opcNodeId] || '';
    const all = [
      ...PT_LIST.map((p) => ({ kind: 'PT', id: p.id, title: p.name, liveTag: liveTagFor(p.opcNodeId), inverted: Boolean(tagInversions[p.opcNodeId]), sub: `${p.frame} • ${p.opcNodeId}`, meta: p })),
      ...PS_LIST.map((s) => ({ kind: 'PS', id: s.id, title: s.name, liveTag: liveTagFor(s.opcNodeId), inverted: Boolean(tagInversions[s.opcNodeId]), sub: `${s.range} • ${s.opcNodeId}`, meta: s })),
      ...SOV_LIST.map((v) => ({ kind: 'SOV', id: v.id, title: `${v.functionName} (${v.label})`, liveTag: liveTagFor(v.opcNodeId), inverted: Boolean(tagInversions[v.opcNodeId]), sub: `${v.flow} • ${v.relief}`, meta: v })),
    ];
    return all.filter((item) => {
      if (filterType !== 'ALL' && item.kind !== filterType) return false;
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.liveTag.toLowerCase().includes(q) ||
        item.sub.toLowerCase().includes(q)
      );
    });
  }, [
    filterType,
    search,
    PT_LIST,
    PS_LIST,
    SOV_LIST,
    tagBindings,
    tagInversions,
  ]);

  return html`
    <aside className="w-full lg:w-96 xl:w-[420px] flex flex-col bg-slate-900/95 border border-slate-800 rounded-xl overflow-hidden h-full">
      <!-- Selected Tag Inspector Card -->
      ${showSelectedTagCard && selectedMeta &&
      html`
        <div className="p-3.5 bg-slate-950/80 border-b border-slate-800">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-sky-950 text-sky-300 border border-sky-800">
                  ${selectedMeta.kind}
                </span>
                <h3 className="font-mono font-bold text-sm text-white">${selectedMeta.id}</h3>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                ${selectedMeta.kind === 'SOV' ? `${selectedMeta.functionName} — ${selectedMeta.label}` : selectedMeta.name}
              </p>
              <p className="text-[11px] font-mono text-slate-500 mt-1">${selectedMeta.opcNodeId}</p>
              <p className=${`text-[10px] font-mono mt-0.5 ${selectedLiveTag ? 'text-emerald-400' : 'text-amber-400'}`}>
                ${selectedLiveTag
                  ? `${liveMode ? 'LIVE' : 'LIVE MAPPED'}${selectedLiveInverted ? ' (INVERTED)' : ''} → ${selectedLiveTag}`
                  : 'NO LIVE TAG MAPPING'}
              </p>
            </div>
            <button
              onClick=${() => onSelectTag(null, null)}
              className="text-xs text-slate-500 hover:text-slate-200 px-1.5 py-0.5 rounded bg-slate-900"
            >
              ✕
            </button>
          </div>

          ${selectedMeta.kind === 'SOV' &&
          html`
            <div className="mt-2.5 flex items-center justify-between bg-slate-900 rounded-lg px-3 py-2 border border-slate-800">
              <div className="text-[11px] font-mono text-slate-400">
                <div>Valve: <span className="text-slate-200">${selectedMeta.valveBank}</span></div>
                <div>Flow / Relief: <span className="text-slate-200">${selectedMeta.flow} • ${selectedMeta.relief}</span></div>
              </div>
              <button
                disabled=${!simMode}
                onClick=${() => onToggleSov(selectedMeta.id)}
                className=${`px-3 py-1.5 rounded-md font-mono text-xs font-bold transition ${
                  telemetry.sov[selectedMeta.id]
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                } ${!simMode ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                ${telemetry.sov[selectedMeta.id] ? 'ENERGIZED (ON)' : 'DE-ENERGIZED (OFF)'}
              </button>
            </div>
          `}

          ${selectedMeta.kind === 'PT' &&
          html`
            <div className="mt-2.5 bg-slate-900 rounded-lg px-3 py-2 border border-slate-800">
              <div className="flex items-center justify-between text-xs font-mono mb-1.5">
                <span className="text-slate-400">${selectedMeta.model}</span>
                <span className="text-amber-300 font-bold text-sm">
                  ${Number(telemetry.pt[selectedMeta.id] || 0).toFixed(1)} ${selectedMeta.unit}
                </span>
              </div>
              ${simMode &&
              html`
                <input
                  type="range"
                  min=${selectedMeta.min ?? 0}
                  max=${selectedMeta.max ?? 400}
                  step="0.5"
                  value=${telemetry.pt[selectedMeta.id] || 0}
                  onChange=${(e) => onSetPt(selectedMeta.id, parseFloat(e.target.value))}
                  className="w-full accent-amber-400 cursor-pointer"
                />
              `}
            </div>
          `}

          ${selectedMeta.kind === 'PS' &&
          html`
            <div className="mt-2.5 flex items-center justify-between bg-slate-900 rounded-lg px-3 py-2 border border-slate-800">
              <div className="text-[11px] font-mono text-slate-400">
                <div>Range: <span className="text-slate-200">${selectedMeta.range}</span></div>
                <div>Model: <span className="text-slate-300">${selectedMeta.model}</span></div>
              </div>
              <button
                disabled=${!simMode}
                onClick=${() => onTogglePs(selectedMeta.id)}
                className=${`px-3 py-1.5 rounded-md font-mono text-xs font-bold transition ${
                  telemetry.ps[selectedMeta.id]
                    ? selectedMeta.kind === 'fault'
                      ? 'bg-red-600 text-white'
                      : 'bg-emerald-600 text-white'
                    : 'bg-slate-800 text-slate-300'
                } ${!simMode ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                ${telemetry.ps[selectedMeta.id] ? selectedMeta.activeLabel : selectedMeta.normalLabel}
              </button>
            </div>
          `}
        </div>
      `}

      <!-- Tabs -->
      <div className="grid grid-cols-3 border-b border-slate-800 bg-slate-950/60 text-xs font-medium">
        <button
          onClick=${() => setTab('tags')}
          className=${`py-2.5 transition border-b-2 ${
            tab === 'tags' ? 'border-sky-400 text-sky-300 bg-slate-900' : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          Live OPC Tags (${SOV_LIST.length + PT_LIST.length + PS_LIST.length})
        </button>
        <button
          onClick=${() => setTab('scenarios')}
          className=${`py-2.5 transition border-b-2 ${
            tab === 'scenarios' ? 'border-sky-400 text-sky-300 bg-slate-900' : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          Test Scenarios
        </button>
        <button
          onClick=${() => setTab('reference')}
          className=${`py-2.5 transition border-b-2 ${
            tab === 'reference' ? 'border-sky-400 text-sky-300 bg-slate-900' : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          Valves & BOM
        </button>
      </div>

      <!-- Tab Content -->
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        ${tab === 'tags' &&
        html`
          <div className="space-y-2 sticky top-0 bg-slate-900/95 pb-2 z-10">
            <input
              type="text"
              value=${search}
              onChange=${(e) => setSearch(e.target.value)}
              placeholder="Search schematic tag, function, or live tag name..."
              className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
            />
            <div className="flex gap-1.5 text-[11px] font-mono">
              ${[
                ['ALL', `All (${SOV_LIST.length + PT_LIST.length + PS_LIST.length})`],
                ['PT', `PT (${PT_LIST.length})`],
                ['PS', `PS (${PS_LIST.length})`],
                ['SOV', `SOV (${SOV_LIST.length})`],
              ].map(
                ([key, lbl]) => html`
                  <button
                    key=${key}
                    onClick=${() => setFilterType(key)}
                    className=${`flex-1 py-1 rounded border transition ${
                      filterType === key
                        ? 'bg-sky-950 border-sky-500 text-sky-300 font-bold'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    ${lbl}
                  </button>
                `
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            ${combinedTags.map((item) => {
              const isSelected = selectedTag === item.id;
              let valuePill = null;
              if (item.kind === 'PT') {
                const v = Number(telemetry.pt[item.id] || 0);
                const high = v >= item.meta.warnHigh;
                valuePill = html`
                  <span className=${`font-mono text-xs font-bold px-2 py-0.5 rounded ${
                    high ? 'bg-red-950 text-red-300 border border-red-700' : 'bg-amber-950/60 text-amber-300 border border-amber-800/60'
                  }`}>
                    ${v.toFixed(1)} ${item.meta.unit || 'bar'}
                  </span>
                `;
              } else if (item.kind === 'PS') {
                const on = Boolean(telemetry.ps[item.id]);
                const isFault = item.meta.kind === 'fault' && on;
                valuePill = html`
                  <button
                    onClick=${(e) => {
                      e.stopPropagation();
                      if (simMode) onTogglePs(item.id);
                    }}
                    className=${`font-mono text-[11px] font-bold px-2 py-0.5 rounded border ${
                      isFault
                        ? 'bg-red-950 text-red-300 border-red-600'
                        : on
                        ? 'bg-emerald-950 text-emerald-300 border-emerald-600'
                        : 'bg-slate-950 text-slate-400 border-slate-700'
                    }`}
                  >
                    ${on ? item.meta.activeLabel : item.meta.normalLabel}
                  </button>
                `;
              } else {
                const on = Boolean(telemetry.sov[item.id]);
                valuePill = html`
                  <button
                    onClick=${(e) => {
                      e.stopPropagation();
                      if (simMode) onToggleSov(item.id);
                    }}
                    className=${`font-mono text-[11px] font-bold px-2.5 py-0.5 rounded border ${
                      on
                        ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500'
                        : 'bg-slate-950 text-slate-500 border-slate-700'
                    }`}
                  >
                    ${on ? 'ON' : 'OFF'}
                  </button>
                `;
              }

              return html`
                <div
                  key=${item.id}
                  onClick=${() => onSelectTag(item.id, item.kind)}
                  className=${`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border cursor-pointer transition ${
                    isSelected
                      ? 'bg-sky-950/40 border-sky-500'
                      : 'bg-slate-950/60 border-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono px-1 rounded bg-slate-800 text-slate-300">${item.kind}</span>
                      <span className="font-mono text-xs font-bold text-slate-100">${item.id}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">${item.title}</div>
                    <div className=${`text-[10px] font-mono truncate mt-0.5 ${item.liveTag ? 'text-emerald-400/80' : 'text-amber-400/80'}`}>
                      ${item.liveTag ? `${item.inverted ? 'INVERTED · ' : ''}LIVE → ${item.liveTag}` : 'NO LIVE TAG MAPPING'}
                    </div>
                  </div>
                  ${valuePill}
                </div>
              `;
            })}
          </div>
        `}

        ${tab === 'scenarios' &&
        html`
          <div className="space-y-3">
            ${liveMode && html`
              <div className="text-[11px] font-mono text-amber-300 bg-amber-950/30 border border-amber-900 rounded-lg px-3 py-2">
                Live mode is read-only. Switch to SIMULATION to apply scenarios or change simulated valves.
              </div>
            `}
            ${PT_LIST.length > 0 &&
            html`
              <div className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
                <div>
                  <div className="text-xs font-medium text-slate-200">Live Analog Noise (OPC Sim)</div>
                  <div className="text-[11px] text-slate-500">Subtle ±0.6 bar transducer fluctuation</div>
                </div>
                <button
                  onClick=${onToggleJitter}
                  disabled=${!simMode}
                  className=${`px-2.5 py-1 rounded text-xs font-mono font-bold disabled:opacity-50 disabled:cursor-not-allowed ${
                    liveJitter ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  ${liveJitter ? 'LIVE ON' : 'PAUSED'}
                </button>
              </div>
            `}

            <div className="text-xs font-medium text-slate-400 uppercase tracking-wider pt-1">
              ${data.equipment.name} Operating Sequences
            </div>

            ${SCENARIOS.map(
              (sc) => html`
                <button
                  key=${sc.id}
                  disabled=${!simMode}
                  onClick=${() => onApplyScenario(sc)}
                  className=${`w-full text-left p-3 rounded-lg border transition disabled:opacity-50 disabled:cursor-not-allowed ${
                    telemetry.activeScenario === sc.id
                      ? 'bg-sky-950/50 border-sky-500'
                      : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-100">${sc.name}</span>
                    ${telemetry.activeScenario === sc.id &&
                    html`<span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300">ACTIVE</span>`}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">${sc.description}</p>
                </button>
              `
            )}
          </div>
        `}

        ${tab === 'reference' &&
        html`
          <div className="space-y-4">
            <div>
              <h4 className="text-xs font-bold text-sky-300 uppercase tracking-wider mb-2">
                Valve Settings (${data.equipment.code})
              </h4>
              <div className="space-y-1">
                ${VALVE_SETTINGS.map(
                  (row, i) => html`
                    <div key=${i} className="bg-slate-950/70 border border-slate-800 rounded px-2.5 py-1.5 text-[11px] font-mono">
                      <div className="flex justify-between text-slate-200 font-bold">
                        <span>${row.item}</span>
                        <span className="text-amber-300">${row.setpoint}</span>
                      </div>
                      <div className="flex justify-between text-slate-500 text-[10px]">
                        <span>${row.frame} • ${row.fn}</span>
                        <span>${row.range}</span>
                      </div>
                    </div>
                  `
                )}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-sky-300 uppercase tracking-wider mb-2">
                Part List Key Components (${data.equipment.code})
              </h4>
              <div className="space-y-1">
                ${BOM_ITEMS.map(
                  (b) => html`
                    <div key=${b.item} className="bg-slate-950/70 border border-slate-800 rounded px-2.5 py-1.5 text-[11px] font-mono">
                      <div className="flex justify-between">
                        <span className="text-sky-400 font-bold">Item ${b.item} (x${b.qt})</span>
                        <span className="text-slate-500">${b.code}</span>
                      </div>
                      <div className="text-slate-200 truncate">${b.name}</div>
                      <div className="text-slate-400 text-[10px]">${b.desc}</div>
                    </div>
                  `
                )}
              </div>
            </div>
          </div>
        `}
      </div>
    </aside>
  `;
}
