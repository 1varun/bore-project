import React, { useEffect, useRef, useState } from 'react';
import { api, queryString, responseData } from '../api';
import {
  Alert,
  EmptyState,
  Icon,
  LoadingState,
  Panel,
  buttonSecondary,
} from './ui';
import {
  ActivePowerGauge,
  CONSUMER_COLORS,
  ENGINE_MODE_COLORS,
  EnergyPieChart,
  EngineModePieChart,
  GENERATOR_COLORS,
  GeneratorRunChart,
  PowerConsumptionTrendChart,
  PowerPackTrendChart,
  ServiceCountdownGauge,
} from './EnergyCharts';
import {
  dateTimeLocal,
  formatClock,
  formatDateTime,
  formatNumber,
  formatRelativeTime,
} from '../lib/format';

const RANGE_OPTIONS = [
  { key: '1h', label: '1h', title: 'Last 1 hour' },
  { key: '6h', label: '6h', title: 'Last 6 hours' },
  { key: '24h', label: '24h', title: 'Last 24 hours' },
  { key: '3d', label: '3d', title: 'Last 3 days' },
  { key: 'all', label: 'All', title: 'All available data' },
  { key: 'custom', label: 'Custom', title: 'Custom date and time range' },
];

function TimeRangeSelector({ value, onChange, customFrom, customTo, onCustomFromChange, onCustomToChange, onApplyCustom, onRefresh, refreshing, showAll = true, showRefresh = true }) {
  const visibleOptions = showAll ? RANGE_OPTIONS : RANGE_OPTIONS.filter((option) => option.key !== 'all');
  return (
    <div className="energy-range-center">
      <span className="energy-range-label">Time range</span>
      <div className="energy-range-body">
        <div className="energy-range-controls">
          <div className="energy-range-buttons" role="group" aria-label="Energy time range">
            {visibleOptions.map((option) => (
              <button
                key={option.key}
                type="button"
                title={option.title}
                aria-pressed={value === option.key}
                onClick={() => onChange(option.key)}
                className={`energy-range-button ${value === option.key ? 'trend-range-active' : ''}`}
              >
                {option.label}
              </button>
            ))}
          </div>
          {showRefresh && (
            <button type="button" className={buttonSecondary} onClick={onRefresh} disabled={refreshing}>
              <Icon name="refresh" />
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          )}
        </div>
        {value === 'custom' && (
          <div className="energy-custom-range">
            <label>
              From
              <input type="datetime-local" value={customFrom} onChange={(event) => onCustomFromChange(event.target.value)} className="energy-custom-input" />
            </label>
            <label>
              To
              <input type="datetime-local" value={customTo} onChange={(event) => onCustomToChange(event.target.value)} className="energy-custom-input" />
            </label>
            <button type="button" className={buttonSecondary} onClick={onApplyCustom}>Apply</button>
          </div>
        )}
      </div>
    </div>
  );
}

function EnergyKpi({ label, value, unit, icon, detail, accent = '#f2c45b' }) {
  return (
    <Panel className="energy-kpi-card flex min-w-0 flex-col gap-2 p-4">
      <div className="flex items-start justify-between gap-3">
        <span className="energy-kpi-label">{label}</span>
        <span className="energy-kpi-icon" style={{ color: accent, borderColor: `${accent}55` }}>
          <Icon name={icon} />
        </span>
      </div>
      <div className="flex min-w-0 items-baseline justify-center gap-1.5 energy-summary-value-row">
        <strong className="energy-kpi-value font-headline tabular-nums text-dark-on-surface">{value}</strong>
        {unit && <span className="energy-summary-unit font-mono text-mono-sm text-dark-on-surface-variant">{unit}</span>}
      </div>
    </Panel>
  );
}

function ConsumerStat({ consumer }) {
  const color = CONSUMER_COLORS[consumer.key] || '#8fa1b5';
  return (
    <div className="energy-consumer-stat" style={{ '--energy-accent': color }}>
      <span className="energy-consumer-stat-label">
        <span className="energy-consumer-icon"><Icon name={consumer.icon || 'bolt'} /></span>
        {consumer.label}
      </span>
      <span className="energy-consumer-stat-value">
        {formatNumber(consumer.kwh, 1)} <small>kWh</small>
      </span>
    </div>
  );
}

function ConsumerLegend({ consumers }) {
  return (
    <div className="energy-pie-legend">
      {consumers.map((consumer) => (
        <div className="energy-pie-legend-row" key={consumer.key}>
          <span className="energy-pie-dot" style={{ background: CONSUMER_COLORS[consumer.key] || '#6d7b8f' }} />
          <span className="min-w-0 flex-1 truncate">{consumer.label}</span>
          <span className="energy-pie-kwh">{formatNumber(consumer.kwh, 0)} kWh</span>
          <span className="energy-pie-pct">{formatNumber(consumer.pct, 1)}%</span>
        </div>
      ))}
    </div>
  );
}

function SummaryMetric({ label, value, unit, icon, accent = '#f2c45b', background, light = false }) {
  return (
    <div
      className={`energy-summary-metric ${light ? 'is-light' : ''}`}
      style={{ '--energy-accent': accent, ...(background ? { background } : {}) }}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="energy-kpi-label">{label}</span>
        <span className="energy-kpi-icon" style={{ color: accent, borderColor: `${accent}55` }}>
          <Icon name={icon} />
        </span>
      </div>
      <div className="flex min-w-0 items-baseline gap-1.5">
        <strong className="energy-kpi-value font-headline tabular-nums text-dark-on-surface">{value}</strong>
        {unit && <span className="font-mono text-mono-sm text-dark-on-surface-variant">{unit}</span>}
      </div>
    </div>
  );
}

function PowerPackLink({ generator, onOpen }) {
  const online = Boolean(generator.status_online);
  return (
    <button
      type="button"
      className={`energy-powerpack-link${online ? ' is-online' : ''}`}
      onClick={() => onOpen(generator.id)}
      aria-label={`Open ${generator.label} ${generator.model} performance`}
      title={`${generator.label} · ${formatNumber(generator.running_hours, 1)} h running · ${formatNumber(generator.generated_kwh, 0)} kWh`}
    >
      <img src="/powerpacks/cat-3512b-trim.png" alt="" loading="lazy" />
      <span className="energy-powerpack-link-label">{generator.label}</span>
    </button>
  );
}

function DashboardBody({ data, onOpenPack, dieselRate }) {
  const equipmentConsumers = data.consumers;
  const notes = data.notes || [];
  const parsedDieselRate = dieselRate === '' || dieselRate === null || dieselRate === undefined ? NaN : Number(dieselRate);
  const dieselCost = Number.isFinite(parsedDieselRate) && parsedDieselRate >= 0
    ? data.total_diesel_litres * parsedDieselRate
    : null;
  const efficiencyValue = Math.max(0, Math.min(40, Number(data.overall_efficiency_pct) || 0));
  const efficiencyHue = (efficiencyValue / 40) * 120;
  const efficiencyBackground = `linear-gradient(135deg, hsl(${efficiencyHue} 64% 34%) 0%, hsl(${efficiencyHue} 62% 21%) 100%)`;
  return (
    <div className="flex flex-col gap-4">
      <div className="energy-top-row">
        <div className="energy-summary-metrics">
            <SummaryMetric
              label="Total power generated"
              value={formatNumber(data.total_generated_kwh, 1)}
              unit="kWh"
              icon="bolt"
              accent="#a9d6ff"
              background="linear-gradient(135deg, #1e66b6 0%, #174b8a 55%, #0c2c55 100%)"
            />
            <SummaryMetric
              label="Total diesel consumed"
              value={formatNumber(data.total_diesel_litres, 1)}
              unit={data.fuel_unit || 'L'}
              icon="local_gas_station"
              accent="#ffe1a3"
              background="linear-gradient(135deg, #d59a24 0%, #b77812 55%, #855208 100%)"
            />
            <SummaryMetric
              label="Overall efficiency"
              value={data.overall_efficiency_pct === null ? '—' : formatNumber(data.overall_efficiency_pct, 1)}
              unit={data.overall_efficiency_pct === null ? '' : '%'}
              icon="speed"
              accent="#d8f5e3"
              background={efficiencyBackground}
            />
            <SummaryMetric
              label="Diesel cost"
              value={dieselCost === null ? '—' : formatNumber(dieselCost, 0)}
              unit={dieselCost === null ? '' : '₹'}
              icon="payments"
              accent="#425a70"
              background="linear-gradient(135deg, #eef1f5 0%, #c8cfd9 56%, #929dab 100%)"
              light
            />
        </div>
        <div className="energy-powerpack-links" aria-label="Individual powerpack links">
          {data.generators.map((generator) => (
            <PowerPackLink key={generator.id} generator={generator} onOpen={onOpenPack} />
          ))}
        </div>
      </div>

      <div className="energy-second-row">
        <Panel className="energy-chart-card flex min-w-0 flex-col gap-2 p-4">
          <div className="energy-panel-heading">
            <h3 className="font-title text-title-lg text-dark-on-surface">Active Power</h3>
          </div>
          <ActivePowerGauge valueKw={data.total_active_power_kw} percent={data.total_active_power_percent} />
        </Panel>

        <Panel className="energy-chart-card flex min-w-0 flex-col gap-2 p-4">
          <div className="energy-panel-heading">
            <h3 className="font-title text-title-lg text-dark-on-surface">Equipment-Wise Consumption</h3>
          </div>
          <div className="energy-combined-panel">
            <div className="energy-pie-chart"><EnergyPieChart consumers={data.consumers} totalKwh={data.pie_total_kwh} /></div>
            <div className="energy-combined-stats" aria-label="Equipment energy consumption legend">
              {equipmentConsumers.map((consumer) => (
                <ConsumerStat key={consumer.key} consumer={consumer} />
              ))}
            </div>
          </div>
        </Panel>

      </div>

      <div className="energy-last-row">
      <Panel className="energy-chart-card flex min-w-0 flex-col gap-2 p-4">
        <div className="energy-panel-heading">
          <h3 className="font-title text-title-lg text-dark-on-surface">Power Consumption Trend</h3>
        </div>
        <PowerConsumptionTrendChart series={data.total_load_series || []} averageKw={data.average_demand_kw} onlineSeries={data.powerpacks_online_series || []} onlineMax={data.generators?.length || 4} />
      </Panel>

      <Panel className="energy-chart-card flex min-w-0 flex-col gap-2 p-4">
        <div className="energy-panel-heading">
          <h3 className="font-title text-title-lg text-dark-on-surface">Generator History</h3>
        </div>
        <GeneratorRunChart generators={data.generators} />
      </Panel>
      </div>

      <div className="energy-footnote">
        <Icon name="info" />
        <span>{notes.join(' ')}</span>
      </div>
    </div>
  );
}

const SERVICE_INTERVAL_HOURS = 600;
const GENERATOR_RUN_THRESHOLD_KW_FOR_TIMELINE = 10;

function PackRangeStat({ label, value, unit, icon, accent = '#f2c45b', background, children }) {
  return (
    <div className="energy-detail-summary-stat" style={{ '--energy-accent': accent, ...(background ? { background } : {}) }}>
      <div className="energy-detail-summary-main">
        <div className="min-w-0">
          <span className="energy-kpi-label">{label}</span>
          <div className="flex min-w-0 items-baseline gap-1">
            <strong className="energy-detail-summary-value">{value}</strong>
            {unit && <span className="energy-detail-summary-unit">{unit}</span>}
          </div>
        </div>
        <span className="energy-kpi-icon" style={{ color: accent, borderColor: `${accent}55` }}>
          <Icon name={icon} />
        </span>
      </div>
      {children && <div className="energy-detail-summary-extra">{children}</div>}
    </div>
  );
}

function FleetRuntimeTimeline({ data, selectedId }) {
  const rows = data.fleet_runtime || [];
  const start = Date.parse(data.start_time);
  const end = Date.parse(data.end_time);
  const span = Math.max(1, end - start);
  if (!rows.length) return null;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => start + fraction * span);
  const labelFor = (value) => (span > 24 * 60 * 60 * 1000 ? formatDateTime(value).slice(5, 16) : formatClock(value).slice(0, 5));
  return (
    <Panel className="energy-chart-card energy-runtime-panel flex min-w-0 flex-col gap-3 p-4">
      <div className="energy-panel-heading">
        <span className="energy-panel-kicker">Fleet runtime</span>
        <h3 className="font-title text-title-lg text-dark-on-surface">Power Pack Running State</h3>
        <p className="energy-chart-subtitle">Green marks engine-on periods above the {formatNumber(GENERATOR_RUN_THRESHOLD_KW_FOR_TIMELINE, 0)} kW threshold.</p>
      </div>
      <div className="energy-runtime-timeline">
        {rows.map((row) => (
          <div className={`energy-runtime-row ${row.id === selectedId ? 'is-selected' : ''}`} key={row.id}>
            <span className="energy-runtime-label">{row.label}</span>
            <div className="energy-runtime-track">
              {(row.intervals || []).map((interval, index) => {
                const from = Math.max(start, Date.parse(interval.start));
                const to = Math.min(end, Date.parse(interval.end));
                if (!(to > from)) return null;
                return (
                  <span
                    key={`${row.id}-${index}`}
                    className="energy-runtime-on"
                    style={{ left: `${((from - start) / span) * 100}%`, width: `${((to - from) / span) * 100}%` }}
                    title={`${formatDateTime(interval.start)} → ${formatDateTime(interval.end)}`}
                  />
                );
              })}
            </div>
            <span className="energy-runtime-hours">{formatNumber(row.running_hours, 1)} h</span>
          </div>
        ))}
        <div className="energy-runtime-axis">
          <span />
          <div>{ticks.map((tick) => <span key={tick}>{labelFor(tick)}</span>)}</div>
          <span />
        </div>
      </div>
    </Panel>
  );
}

function PowerPackDetailBody({ data, dieselRate, serviceHour }) {
  const pack = data.powerpack;
  if (!pack) return null;
  const live = data.live || {};
  const online = Boolean(live.status_online);
  const statusLabel = live.status_label || 'Unknown';
  const statusHasFault = /fault|emergency/i.test(statusLabel);

  const generated = pack.generated_kwh;
  const efficiency = pack.efficiency_pct;
  const rate = dieselRate === '' || dieselRate === null || dieselRate === undefined ? NaN : Number(dieselRate);
  const hasRate = Number.isFinite(rate) && rate >= 0;
  const dieselCost = hasRate ? pack.fuel_litres * rate : null;

  const runHours = live.run_hours;
  const lastService = serviceHour === '' || serviceHour === null || serviceHour === undefined ? NaN : Number(serviceHour);
  const hasCurrentRunHours = runHours !== null && runHours !== undefined && Number.isFinite(Number(runHours));
  const hasServiceReading = Number.isFinite(lastService) && lastService >= 0 && hasCurrentRunHours;
  const serviceInvalid = hasServiceReading && lastService > Number(runHours) + 0.01;
  const remainingHours = hasServiceReading && !serviceInvalid
    ? lastService + SERVICE_INTERVAL_HOURS - Number(runHours)
    : null;
  const serviceDue = remainingHours !== null && remainingHours <= 0;
  const nextServiceAt = hasServiceReading && !serviceInvalid ? lastService + SERVICE_INTERVAL_HOURS : null;
  const engineOnHours = data.engine_on_hours ?? 0;
  const modeDistribution = data.engine_mode_distribution || [];

  return (
    <div className="energy-detail-body flex flex-col gap-3" style={{ '--pack-accent': GENERATOR_COLORS[pack.id] || '#d2a35c' }}>
      <div className="energy-detail-main-grid">
        <div className="flex min-w-0 flex-col gap-3">
          <Panel className="energy-pack-live-box p-3">
            <div className="energy-pack-live-grid">
              <div className={`energy-pack-live-stat energy-pack-online-stat ${online ? 'is-online' : 'is-offline'}`}>
                <span className="energy-kpi-label">Status</span>
                <span className={`energy-pack-status ${online ? 'is-online' : 'is-offline'}`}>
                  <span className="energy-pack-status-dot" />
                  {online ? 'ONLINE' : 'OFFLINE'}
                </span>
                <span className={`energy-pack-live-sub ${statusHasFault ? 'is-fault' : ''}`}>{statusLabel}</span>
              </div>
              <div className="energy-pack-live-stat">
                <span className="energy-kpi-label">Active power</span>
                <span className="energy-pack-live-value">
                  {live.active_power_kw === null || live.active_power_kw === undefined ? '—' : formatNumber(live.active_power_kw, 1)}
                  <small>kW</small>
                </span>
              </div>
              <div className="energy-pack-live-stat">
                <span className="energy-kpi-label">Reactive power</span>
                <span className="energy-pack-live-value">
                  {live.reactive_power_kvar === null || live.reactive_power_kvar === undefined ? '—' : formatNumber(live.reactive_power_kvar, 1)}
                  <small>kVAr</small>
                </span>
              </div>
              <div className="energy-pack-live-stat">
                <span className="energy-kpi-label">Current</span>
                <span className="energy-pack-live-value">
                  {live.current_a === null || live.current_a === undefined ? '—' : formatNumber(live.current_a, 1)}
                  <small>A</small>
                </span>
              </div>
            </div>
          </Panel>

          <Panel className="energy-chart-card flex min-w-0 flex-col gap-2 p-4">
            <div className="energy-panel-heading">
                            <h3 className="font-title text-title-lg text-dark-on-surface">Active Power, Reactive Power &amp; Current</h3>
            </div>
            <PowerPackTrendChart trend={data.trend_series} generator={pack} />
          </Panel>
        </div>

        <Panel className="energy-detail-summary flex min-w-0 flex-col gap-3 p-4">
          <div className="energy-panel-heading">
            <h3 className="font-title text-title-lg text-dark-on-surface">Performance Stats</h3>
          </div>
          <div className="energy-detail-summary-grid">
            <PackRangeStat
              label="Total real power generated"
              value={formatNumber(generated, 1)}
              unit="kWh"
              icon="bolt"
              accent="#b8dcff"
              background="linear-gradient(135deg, #1e66b6 0%, #174b8a 55%, #0c2c55 100%)"
            />
            <PackRangeStat
              label="Total diesel consumed"
              value={formatNumber(pack.fuel_litres, 1)}
              unit={data.fuel_unit || 'L'}
              icon="local_gas_station"
              accent="#ffe1a3"
              background="linear-gradient(135deg, #d59a24 0%, #b77812 55%, #855208 100%)"
            />
            <PackRangeStat
              label="Engine efficiency"
              value={efficiency === null ? '—' : formatNumber(efficiency, 1)}
              unit={efficiency === null ? '' : '%'}
              icon="speed"
              accent="#c7f3dc"
              background="linear-gradient(135deg, #24895a 0%, #17613f 55%, #0b3c28 100%)"
            />
            <PackRangeStat
              label="Diesel cost"
              value={dieselCost === null ? '—' : formatNumber(dieselCost, 2)}
              unit={dieselCost === null ? '' : '₹'}
              icon="payments"
              accent="#e1d6ff"
              background="linear-gradient(135deg, #7b5ec4 0%, #5a4197 55%, #3a2a68 100%)"
            />
          </div>
        </Panel>
      </div>

      <div className="energy-detail-bottom-grid">
        <Panel className="energy-chart-card flex min-w-0 flex-col gap-2 p-4">
          <div className="energy-panel-heading">
                        <h3 className="font-title text-title-lg text-dark-on-surface">Engine Runtime by Operation</h3>
            <p className="energy-chart-subtitle">
              Share of the {formatNumber(engineOnHours, 2)} h the engine was on.
            </p>
          </div>
          <div className="energy-mode-layout">
            <div className="energy-mode-chart">
              <EngineModePieChart distribution={modeDistribution} totalHours={engineOnHours} />
            </div>
            <div className="energy-mode-legend">
              {modeDistribution.filter((item) => item.minutes > 0).map((item) => (
                <div className="energy-mode-row" key={item.key}>
                  <span className="energy-mode-dot" style={{ background: ENGINE_MODE_COLORS[item.key] || '#7d8a9d' }} />
                  <span className="energy-mode-name">{item.label}</span>
                  <span className="energy-mode-hours">{formatNumber(item.hours, 2)} h</span>
                  <span className="energy-mode-pct">{formatNumber(item.percent, 1)}%</span>
                </div>
              ))}
            </div>
          </div>
        </Panel>

        <Panel className="energy-service-box flex min-w-0 flex-col gap-3 p-4">
          <div className="energy-panel-heading">
                        <h3 className="font-title text-title-lg text-dark-on-surface">Service Reminder</h3>
            <p className="energy-chart-subtitle">Power pack service every {SERVICE_INTERVAL_HOURS} run hours.</p>
          </div>
          <div className="energy-service-layout">
            <div className="energy-service-stats">
              <div className="energy-service-stat">
                <span className="energy-service-stat-label">Current Run Hours</span>
                <strong>{hasCurrentRunHours ? `${formatNumber(runHours, 1)} h` : '—'}</strong>
              </div>
              <div className={`energy-service-stat ${serviceDue ? 'is-due' : serviceInvalid ? 'is-invalid' : ''}`}>
                <span className="energy-service-stat-label">Next Service Due At</span>
                <strong>{serviceInvalid ? 'INVALID INPUT' : nextServiceAt === null ? '—' : serviceDue ? 'SERVICE DUE' : `${formatNumber(nextServiceAt, 1)} h`}</strong>
              </div>
              <div className={`energy-service-stat ${serviceDue ? 'is-due' : serviceInvalid ? 'is-invalid' : remainingHours !== null ? 'is-ok' : ''}`}>
                <span className="energy-service-stat-label">Hours Remaining</span>
                <strong>{serviceInvalid ? 'INVALID INPUT' : remainingHours === null ? '—' : serviceDue ? 'SERVICE DUE' : `${formatNumber(remainingHours, 1)} h`}</strong>
                {serviceDue && (
                  <small>
                    {Math.abs(remainingHours) > 0.05 ? `Overdue by ${formatNumber(Math.abs(remainingHours), 1)} h` : 'Due now'}
                  </small>
                )}
              </div>
            </div>
            <div className="energy-service-gauge-wrap">
              <ServiceCountdownGauge remainingHours={remainingHours} serviceDue={serviceDue} />
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function defaultCustomRange() {
  const end = new Date();
  return {
    from: dateTimeLocal(new Date(end.getTime() - 24 * 60 * 60 * 1000)),
    to: dateTimeLocal(end),
  };
}

function parseOptionalNumber(value) {
  if (value === '' || value === null || value === undefined) return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : null;
}

export default function EnergyDashboardPage() {
  const [rangeKey, setRangeKey] = useState('24h');
  const [customFrom, setCustomFrom] = useState(() => defaultCustomRange().from);
  const [customTo, setCustomTo] = useState(() => defaultCustomRange().to);
  const [appliedCustom, setAppliedCustom] = useState(defaultCustomRange);
  const [selectedPack, setSelectedPack] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshToken, setRefreshToken] = useState(0);
  const [dieselRate, setDieselRate] = useState('');
  const [serviceHoursByPack, setServiceHoursByPack] = useState({});
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const settingsRef = useRef({ dieselRate: '', serviceHoursByPack: {} });
  const settingsSaveQueueRef = useRef(Promise.resolve());
  const settingsSaveSequenceRef = useRef(0);

  useEffect(() => {
    let active = true;
    api('/api/energy/settings')
      .then((result) => {
        const saved = responseData(result) || {};
        const nextRate = saved.diesel_rate_per_litre === null || saved.diesel_rate_per_litre === undefined
          ? ''
          : String(saved.diesel_rate_per_litre);
        const nextHours = {};
        for (const [packId, value] of Object.entries(saved.last_service_run_hours || {})) {
          if (value !== null && value !== undefined) nextHours[packId] = String(value);
        }
        if (!active) return;
        settingsRef.current = { dieselRate: nextRate, serviceHoursByPack: nextHours };
        setDieselRate(nextRate);
        setServiceHoursByPack(nextHours);
      })
      .catch((settingsLoadError) => {
        if (active) setSettingsError(`Could not load saved energy settings: ${settingsLoadError.message}`);
      })
      .finally(() => {
        if (active) setSettingsLoaded(true);
      });
    return () => { active = false; };
  }, []);

  const persistEnergySettings = (nextSettings) => {
    const payload = {
      diesel_rate_per_litre: parseOptionalNumber(nextSettings.dieselRate),
      last_service_run_hours: Object.fromEntries(
        Object.entries(nextSettings.serviceHoursByPack || {})
          .map(([packId, value]) => [packId, parseOptionalNumber(value)])
          .filter(([, value]) => value !== null),
      ),
    };
    const sequence = settingsSaveSequenceRef.current + 1;
    settingsSaveSequenceRef.current = sequence;
    setSettingsSaving(true);
    setSettingsError('');
    settingsSaveQueueRef.current = settingsSaveQueueRef.current
      .catch(() => {})
      .then(() => api('/api/energy/settings', { method: 'PUT', body: JSON.stringify(payload) }))
      .then(() => {
        if (settingsSaveSequenceRef.current === sequence) setSettingsSaving(false);
      })
      .catch((settingsSaveError) => {
        if (settingsSaveSequenceRef.current === sequence) {
          setSettingsSaving(false);
          setSettingsError(`Could not save energy settings: ${settingsSaveError.message}`);
        }
      });
  };

  const changeDieselRate = (value) => {
    const nextSettings = { ...settingsRef.current, dieselRate: value };
    settingsRef.current = nextSettings;
    setDieselRate(value);
    persistEnergySettings(nextSettings);
  };

  const changeServiceHours = (value) => {
    const nextSettings = {
      ...settingsRef.current,
      serviceHoursByPack: { ...settingsRef.current.serviceHoursByPack, [selectedPack]: value },
    };
    settingsRef.current = nextSettings;
    setServiceHoursByPack(nextSettings.serviceHoursByPack);
    persistEnergySettings(nextSettings);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const customQuery = rangeKey === 'custom'
      ? {
        start_time: new Date(appliedCustom.from).toISOString(),
        end_time: new Date(appliedCustom.to).toISOString(),
      }
      : {};
    const query = queryString({ range_key: rangeKey, powerpack: selectedPack || '', ...customQuery });
    api(`/api/energy/dashboard?${query}`)
      .then((result) => {
        if (active) setData(responseData(result));
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [rangeKey, selectedPack, refreshToken, appliedCustom.from, appliedCustom.to]);

  const applyCustomRange = () => {
    const startMs = new Date(customFrom).getTime();
    const endMs = new Date(customTo).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      setError('End time must be after start time.');
      return;
    }
    setError('');
    setAppliedCustom({ from: customFrom, to: customTo });
    setRangeKey('custom');
    setRefreshToken((value) => value + 1);
  };

  const openPack = (packId) => {
    if (rangeKey === 'all') setRangeKey('24h');
    setSelectedPack(packId);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };
  const backToDashboard = () => {
    setSelectedPack(null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const packNumber = selectedPack ? selectedPack.replace('GS', '') : '';
  const rawPack = data?.powerpack;

  return (
    <section className="energy-page flex min-h-0 flex-1 flex-col gap-3">
      <div className={`energy-top-toolbar ${selectedPack ? 'is-detail' : ''}`}>
        {selectedPack ? (
          <div className="energy-detail-heading-wrap flex min-w-0 flex-wrap items-center gap-3">
            <div className="energy-detail-heading flex min-w-0 items-center gap-3">
              <button type="button" className={buttonSecondary} onClick={backToDashboard} title="Back to Energy Dashboard">
                <Icon name="arrow_back" />
                Dashboard
              </button>
              <h2 className="truncate font-title text-title-lg text-dark-on-surface">
                {rawPack?.label || `Power Pack ${packNumber}`}
              </h2>
            </div>
            <label className="energy-toolbar-price">
              <span>Last service run hour</span>
              <input
                type="number"
                min="0"
                step="0.1"
                value={serviceHoursByPack[selectedPack] ?? ''}
                onChange={(event) => changeServiceHours(event.target.value)}
                disabled={!settingsLoaded}
                placeholder="0.0"
                aria-label="Last service run hour"
              />
            </label>
            <label className="energy-toolbar-price">
              <span>Diesel price / L</span>
              <input
                type="number"
                min="0"
                step="0.1"
                value={dieselRate}
                onChange={(event) => changeDieselRate(event.target.value)}
                disabled={!settingsLoaded}
                placeholder="0.00"
                aria-label="Diesel price per litre"
              />
            </label>
          </div>
        ) : (
          <label className="energy-toolbar-price energy-main-price">
            <span>Diesel price / L</span>
            <input
              type="number"
              min="0"
              step="0.1"
              value={dieselRate}
              onChange={(event) => changeDieselRate(event.target.value)}
              disabled={!settingsLoaded}
              placeholder="0.00"
              aria-label="Diesel price per litre"
            />
          </label>
        )}
        <span className="font-mono text-[10px] text-slate-400" role="status" title="Energy settings are shared with every user.">
          {!settingsLoaded ? 'Loading saved settings…' : settingsSaving ? 'Saving settings…' : 'Settings saved for all users'}
        </span>
        <TimeRangeSelector
          value={rangeKey}
          onChange={setRangeKey}
          customFrom={customFrom}
          customTo={customTo}
          onCustomFromChange={setCustomFrom}
          onCustomToChange={setCustomTo}
          onApplyCustom={applyCustomRange}
          onRefresh={() => setRefreshToken((value) => value + 1)}
          refreshing={loading}
          showAll={!selectedPack}
          showRefresh={!selectedPack}
        />
      </div>

      {!loading && data && (
        <div className="energy-range-caption">
          <span>{formatDateTime(data.start_time)} → {formatDateTime(data.end_time)}</span>
          <span>·</span>
          <span>{formatNumber(data.duration_hours, 1)} h selected</span>
          <span>·</span>
          <span title={data.latest_available}>Data through {formatDateTime(data.latest_available)} ({formatRelativeTime(data.latest_available)})</span>
        </div>
      )}

      {settingsError && <Alert kind="error">{settingsError}</Alert>}
      {error && <Alert kind="error">Could not load energy analytics: {error}</Alert>}

      {loading ? (
        <LoadingState label="Calculating energy balance…" />
      ) : !data ? (
        <EmptyState icon="bolt" title="No energy analytics available">
          No power or fuel telemetry is available for the selected range.
        </EmptyState>
      ) : selectedPack ? (
        <PowerPackDetailBody
          data={data}
          dieselRate={dieselRate}
          serviceHour={serviceHoursByPack[selectedPack] ?? ''}
        />
      ) : (
        <DashboardBody data={data} onOpenPack={openPack} dieselRate={dieselRate} />
      )}
    </section>
  );
}
