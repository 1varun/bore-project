import { numericValue } from './format.js';

// Rig telemetry mapping. Candidate names come from the Ignition tag workbook
// (backend/services/ingestion/ignitiontags.xlsx) so the operator dashboard opens
// with the rig's real channels already selected. If a tag is not configured the
// label still appears, but with an explicit "not configured" / no-data state.
export const MUD_FLOW_IN_TOTAL_TAG = 'MUD_FLOW_IN_TOTAL';
export const MUD_FLOW_IN_SOURCE_TAGS = ['MP1_General_InletFlow', 'MP2_General_InletFlow', 'MP3_General_InletFlow'];

export const TAG_DEFS = [
  { key: 'bitDepth', label: 'Bit Depth', candidates: ['DRI_Tracking_ActualBitDepth'], fallbackUnit: 'm', match: /bit depth/i },
  { key: 'wellDepth', label: 'Well Depth', candidates: ['DRI_Tracking_TotalBitDepth'], fallbackUnit: 'm', match: /well depth/i },
  { key: 'spp', label: 'Standpipe Pressure', candidates: ['DRI_SPP_ActPressure', 'DRI_SPP_Diag_ActPressure'], fallbackUnit: 'bar', match: /stand ?pipe pressure/i },
  { key: 'activePower', label: 'Active Power', candidates: ['GST_General_TotActPowerInUse', 'PWR_General_ActPowerInUse'], fallbackUnit: 'kW', match: /total active power|active power in use/i },
  { key: 'casingPressure', label: 'Casing Pressure', candidates: ['DRI_Casing_ActPressure', 'DRI_Casing_Diag_ActPressure'], fallbackUnit: 'bar', match: /casing pressure/i },
  { key: 'rigAirPressure', label: 'Rig Air Pressure', candidates: ['DWW_GENERAL_SC100'], fallbackUnit: 'bar', match: /general rig air pressure/i },
  { key: 'deltaSpp', label: 'Delta Standpipe Pressure', candidates: ['DRI_DeltaSPP_Diag_DeltaSPP'], fallbackUnit: 'bar', match: /delta stand ?pipe pressure/i },
  { key: 'hookload', label: 'Hookload', candidates: ['DRI_Weight_WeightOnHookSmooth'], fallbackUnit: 'Ton', match: /weight on hook/i },
  { key: 'wob', label: 'WOB', candidates: ['DRI_Weight_WeightOnBitSmooth'], fallbackUnit: 'Ton', match: /weight on bit/i },
  { key: 'torque', label: 'Rotary Torque', candidates: ['HRT_Rotation_TorqueAct'], fallbackUnit: 'daN·m', match: /rotary table.*torque|torque actual/i },
  { key: 'rpm', label: 'Rotary RPM', candidates: ['HRT_Rotation_SpeedAct'], fallbackUnit: 'rpm', match: /rotary table.*speed|speed actual/i },
  { key: 'drillStringTorque', label: 'Drill String Torque', candidates: ['DRI_DRString_DRString_ActTorque'], fallbackUnit: 'daN·m', match: /drill string torque/i },
  { key: 'drillStringRpm', label: 'Drill String RPM', candidates: ['DRI_DRString_DRString_ActSpeed'], fallbackUnit: 'rpm', match: /drill string speed/i },
  { key: 'topDriveTorque', label: 'Top Drive Torque', candidates: ['ETD_Rotation_TorqueAct'], fallbackUnit: 'daN·m', match: /rotation\s*-\s*torque act/i },
  { key: 'topDriveRpm', label: 'Top Drive RPM', candidates: ['ETD_Rotation_SpeedAct'], fallbackUnit: 'rpm', match: /rotation\s*-\s*speed act/i },
  { key: 'rop', label: 'ROP', candidates: ['DRI_ROP', 'DRI_ROP_ROP_Smooth', 'DRI_ROP_ROP'], fallbackUnit: 'm/h', match: /rate of penetration|(?:^|[^a-z0-9])rop(?:[^a-z0-9]|$)/i },
  { key: 'flowIn', label: 'Mud Flow In', candidates: [MUD_FLOW_IN_TOTAL_TAG], fallbackUnit: 'L/min', derived: 'sum', sourceTags: MUD_FLOW_IN_SOURCE_TAGS, match: /mud pump inlet flow/i },
  { key: 'flowReturn', label: 'Mud Return Flow', candidates: ['DAS_ReturnFlow_1_RetFlowValue', 'DAS_ReturnFlow_1_Diag_RetFlowValue'], fallbackUnit: '%', match: /return flow/i },
  { key: 'pitVolume', label: 'Active Pit Volume', candidates: ['DAS_GainLoss_MudTankGL_ActiveVolume', 'DAS_GainLoss_MudTankGL_Diag_ActiveVolume'], fallbackUnit: 'm3', match: /active mud tank.*volume|active.*mud.*volume/i },
  { key: 'pitGainLoss', label: 'Pit Gain / Loss', candidates: ['DAS_GainLoss_MudTankGL_GainLoss', 'DAS_GainLoss_MudTankGL_Diag_GainLoss'], fallbackUnit: 'm3', match: /gain\/loss/i },
  { key: 'pump1', label: 'Pump #1 Speed', candidates: ['MP1_General_SpeedFdbk_SPM'], fallbackUnit: 'spm', match: /mp1 spm/i },
  { key: 'pump2', label: 'Pump #2 Speed', candidates: ['MP2_General_SpeedFdbk_SPM'], fallbackUnit: 'spm', match: /mp2 spm/i },
  { key: 'pump3', label: 'Pump #3 Speed', candidates: ['MP3_General_SpeedFdbk_SPM'], fallbackUnit: 'spm', match: /mp3 spm/i },
  { key: 'pumpTotal', label: 'Total Pump Speed', candidates: ['MPS_General_TotSpm'], fallbackUnit: 'spm', match: /mud pumps total spm/i },
  { key: 'blockPosition', label: 'Block Height', candidates: ['DWW_HookPos_ActTopDriveTipPos', 'DWW_HookPos_Diag_ActTopDriveTipPos'], fallbackUnit: 'mm', match: /block position|block height/i },
  { key: 'blockSpeed', label: 'Block Speed', candidates: ['DWW_HookPos_ActTopDriveVertSpeed', 'DWW_HookPos_Diag_ActTopDriveVertSpeed'], fallbackUnit: 'mm/s', match: /top drive vertical speed|block speed/i },
];

const UNIT_ALIASES = {
  m3: 'm³',
  daNm: 'daN·m',
  Rpm: 'rpm',
  RPM: 'rpm',
  KW: 'kW',
  kw: 'kW',
  'lt/min': 'L/min',
  'm/h': 'm/h',
  'mm/s': 'mm/s',
  Ton: 't',
  Bar: 'bar',
};

export function unitLabel(unit) {
  if (!unit) return '';
  const text = String(unit).trim();
  return UNIT_ALIASES[text] ?? text;
}

export function resolveRigTags(tags) {
  const list = Array.isArray(tags) ? tags.filter((tag) => tag?.tag_name) : [];
  const byName = new Map(list.map((tag) => [tag.tag_name, tag]));
  const resolved = {};
  for (const def of TAG_DEFS) {
    if (def.derived === 'sum') {
      const sourceTags = def.sourceTags || [];
      resolved[def.key] = {
        def,
        tag: null,
        tagName: def.candidates[0],
        unit: unitLabel(def.fallbackUnit),
        available: sourceTags.some((tagName) => byName.has(tagName)),
        derived: 'sum',
        sourceTags,
      };
      continue;
    }
    let tag = null;
    for (const candidate of def.candidates) {
      if (byName.has(candidate)) {
        tag = byName.get(candidate);
        break;
      }
    }
    if (!tag && def.match) {
      const fallback = list
        .filter((item) => Number(item.logging_tier) !== 3 && !String(item.type || '').includes('SETUP'))
        .filter((item) => def.match.test(`${item.description || ''} ${item.tag_name}`))
        .sort((a, b) => Number(a.logging_tier ?? 2) - Number(b.logging_tier ?? 2));
      tag = fallback[0] || null;
    }
    resolved[def.key] = {
      def,
      tag,
      tagName: tag?.tag_name || def.candidates[0],
      unit: unitLabel(tag?.unit || def.fallbackUnit),
      available: Boolean(tag),
    };
  }
  return resolved;
}

// Live sample for a parameter definition. Derived sums (Mud Flow In = MP1+MP2+MP3)
// add the available pump samples; an unavailable pump contributes zero.
export function sampleForResolution(resolution, liveValues) {
  if (!resolution) return null;
  if (resolution.derived === 'sum') {
    const numericSamples = (resolution.sourceTags || [])
      .map((tagName) => liveValues?.[tagName])
      .filter(Boolean)
      .map((sample) => ({ sample, numeric: numericValue(sample.value) }))
      .filter((entry) => entry.numeric !== null);
    if (!numericSamples.length) return null;
    const latest = numericSamples.reduce((best, entry) => (
      Date.parse(entry.sample.observedAt || 0) > Date.parse(best.sample.observedAt || 0) ? entry : best
    ));
    return { ...latest.sample, value: numericSamples.reduce((total, entry) => total + entry.numeric, 0) };
  }
  return liveValues?.[resolution.tagName] || null;
}

// Default Parameter Trends layout: three parameters per vertical column.
export const TREND_DEFAULTS = [
  ['spp', 'flowIn', 'pump1'],
  ['hookload', 'wob', 'bitDepth'],
  ['torque', 'rpm', 'rop'],
];

export const TREND_STAT_KEYS = [
  'wellDepth',
  'bitDepth',
  'hookload',
  'blockPosition',
  'drillStringTorque',
  'drillStringRpm',
  'spp',
  'pumpTotal',
  'pump1',
  'pump2',
  'pitVolume',
  'rigAirPressure',
];

export const GRAPH_COLORS = ['#F2C45B', '#65C7EB', '#F48993', '#89D4A8', '#A78BFA', '#F4A261', '#5EEAD4', '#E6C791', '#7AA2F7'];

export const TRACK_COLORS = [
  GRAPH_COLORS,
  GRAPH_COLORS,
  GRAPH_COLORS,
];

