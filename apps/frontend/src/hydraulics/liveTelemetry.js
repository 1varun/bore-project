import { HYDRAULICS_TAG_BINDINGS, HYDRAULICS_TAG_INVERSIONS } from './tagBindings.js';

function qualitySeverity(code) {
  if (code === undefined || code === null) return null;
  const numeric = Number(code);
  return Number.isFinite(numeric) ? (numeric >>> 30) & 3 : null;
}

function usableValue(sample) {
  if (!sample) return null;
  const severity = qualitySeverity(sample.quality);
  if (severity !== null && severity >= 2) return null;
  return sample.value === undefined ? null : sample.value;
}

function toBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'on', 'yes'].includes(normalized)) return true;
    if (['false', '0', 'off', 'no'].includes(normalized)) return false;
  }
  return false;
}

function toNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric;
  }
  return 0;
}

export function buildLiveTelemetry(equipmentData, liveValues, bindings = HYDRAULICS_TAG_BINDINGS) {
  const live = liveValues || {};
  const sov = {};
  const pt = {};
  const ps = {};
  const meta = {
    total: 0,
    mapped: 0,
    present: 0,
    missing: [],
    source: 'live',
  };

  const apply = (items, target, kind) => {
    for (const item of items || []) {
      meta.total += 1;
      const tagName = bindings[item.opcNodeId];
      if (!tagName) {
        meta.missing.push(item.opcNodeId);
        target[item.id] = kind === 'pt' ? 0 : false;
        continue;
      }
      meta.mapped += 1;
      const sample = live[tagName];
      const value = usableValue(sample);
      if (value === null) {
        meta.missing.push(item.opcNodeId);
        target[item.id] = kind === 'pt' ? 0 : false;
        continue;
      }
      meta.present += 1;
      if (kind === 'pt') target[item.id] = toNumber(value);
      else {
        target[item.id] = HYDRAULICS_TAG_INVERSIONS[item.opcNodeId]
          ? !toBoolean(value)
          : toBoolean(value);
      }
    }
  };

  apply(equipmentData?.SOV_LIST, sov, 'sov');
  apply(equipmentData?.PT_LIST, pt, 'pt');
  apply(equipmentData?.PS_LIST, ps, 'ps');

  return {
    sov,
    pt,
    ps,
    activeScenario: null,
    timestamp: new Date().toISOString(),
    meta,
  };
}
