// Equipment and control tags transcribed from Drillmec hydraulic drawing 50011453
// (Group 019821038, Rev 0-0, 07/01/2020, Rotary Table Hydraulic Diagram — American Block RK-3750H)

export const ROTARY_TABLE_EQUIPMENT = {
  id: 'rotary-table-50011453',
  code: '50011453',
  name: 'RK-3750H Rotary Table',
  group: '019821038',
  revision: '0-0',
  manufacturer: 'DRILLMEC / American Block',
  date: '07/01/2020',
  frames: ['ROTARY TABLE', 'DRILL FLOOR CONTROL MANIFOLD (01)'],
  status: 'active',
};

const opcNode = (kind, id) => `ns=2;s=ROTARYTABLE.${kind}.${id}`;

export const ROTARY_TABLE_SOV_LIST = [
  { id: 'Y61A', pair: 'Y61', side: 'A', frame: 'DRILL FLOOR CONTROL MANIFOLD (01)', subsystem: 'table_lock', label: 'Lock A (Engage)', functionName: 'Rotary Table Lock (Ø40/22×60)', flow: '3/8" BSP (L2)', relief: 'R61A • Block 5085-1199', valveBank: 'Drill Floor Manifold OB.7292.00 (01)', opcNodeId: opcNode('SOV', 'Y61A') },
  { id: 'Y61B', pair: 'Y61', side: 'B', frame: 'DRILL FLOOR CONTROL MANIFOLD (01)', subsystem: 'table_lock', label: 'Unlock B (Release)', functionName: 'Rotary Table Lock (Ø40/22×60)', flow: '3/8" BSP (U2)', relief: 'R61B • Block 5085-1199', valveBank: 'Drill Floor Manifold OB.7292.00 (01)', opcNodeId: opcNode('SOV', 'Y61B') },
  { id: 'Y63', pair: 'Y63', side: 'A', frame: 'DRILL FLOOR CONTROL MANIFOLD (01)', subsystem: 'cutoff', label: 'Drive Cut-off', functionName: 'Cut-off (NG6 + NG32)', flow: 'Ø1.5 Orifice', relief: '50 bar pilot (R63)', valveBank: 'Drill Floor Manifold OB.7292.00 (01)', opcNodeId: opcNode('SOV', 'Y63') },
  { id: 'Y62', pair: 'Y62', side: 'A', frame: 'DRILL FLOOR CONTROL MANIFOLD (01)', subsystem: 'neutral', label: 'Neutral', functionName: 'Neutral / Pilot Vent', flow: '1/4" BSP (N)', relief: '4 bar logic (R65)', valveBank: 'Drill Floor Manifold OB.7292.00 (01)', opcNodeId: opcNode('SOV', 'Y62') },
  { id: 'YP64', pair: 'YP64', side: 'A', frame: 'DRILL FLOOR CONTROL MANIFOLD (01)', subsystem: 'torque_control', label: 'Torque Control Enable', functionName: 'Proportional Torque Control (R64)', flow: '0–10 V command', relief: '3.5 bar • Ø0.6', valveBank: 'Drill Floor Manifold OB.7292.00 (01)', opcNodeId: opcNode('SOV', 'YP64') },
  { id: 'YP66A', pair: 'YP66', side: 'A', frame: 'DRILL FLOOR CONTROL MANIFOLD (01)', subsystem: 'directional_control', label: 'Direction / Flow A', functionName: 'Proportional Directional & Flow Control', flow: '0–10 V • 1 1/2" SAE6000', relief: '245 bar (R66A)', valveBank: 'Drill Floor Manifold OB.7292.00 (01)', opcNodeId: opcNode('SOV', 'YP66A') },
  { id: 'YP66B', pair: 'YP66', side: 'B', frame: 'DRILL FLOOR CONTROL MANIFOLD (01)', subsystem: 'directional_control', label: 'Direction / Flow B', functionName: 'Proportional Directional & Flow Control', flow: '0–10 V • 1 1/2" SAE6000', relief: '245 bar (R66B)', valveBank: 'Drill Floor Manifold OB.7292.00 (01)', opcNodeId: opcNode('SOV', 'YP66B') },
];

export const ROTARY_TABLE_PT_LIST = [
  { id: 'YP67A', name: 'Rotary Motor Pressure A (MA)', subsystem: 'motor_pressure', frame: 'DRILL FLOOR CONTROL MANIFOLD (01)', unit: 'bar', min: 0, max: 400, warnHigh: 210, alarmHigh: 245, model: 'NUOVA FIMA 0–400 bar (21)', opcNodeId: opcNode('PT', 'YP67A') },
  { id: 'YP67B', name: 'Rotary Motor Pressure B (MB)', subsystem: 'motor_pressure', frame: 'DRILL FLOOR CONTROL MANIFOLD (01)', unit: 'bar', min: 0, max: 400, warnHigh: 210, alarmHigh: 245, model: 'NUOVA FIMA 0–400 bar (21)', opcNodeId: opcNode('PT', 'YP67B') },
];

export const ROTARY_TABLE_PS_LIST = [];

export const ROTARY_TABLE_VALVE_SETTINGS = [
  { frame: 'ROTARY TABLE', fn: 'MOTOR OVERCENTER', component: 'CROSS-PORT RELIEF', item: 'R66A / R66B', setpoint: '245 bar', range: 'Manifold OB.7293.00 (5085-3247)' },
  { frame: 'DRILL FLOOR (01)', fn: 'PILOT SUPPLY', component: 'REDUCING VALVE', item: 'R63', setpoint: '50 bar', range: 'Control manifold pilot' },
  { frame: 'DRILL FLOOR (01)', fn: 'LOGIC UNLOAD', component: 'CARTRIDGE NG32', item: 'R65', setpoint: '4 bar', range: 'Orifice Ø1.2' },
  { frame: 'DRILL FLOOR (01)', fn: 'TORQUE CONTROL', component: 'PROPORTIONAL (0–10V)', item: 'YP64 / R64', setpoint: '3.5 bar pilot', range: 'Orifice Ø0.6' },
  { frame: 'DRILL FLOOR (01)', fn: 'DIRECTIONAL / FLOW', component: 'PROPORTIONAL (0–10V)', item: 'YP66A / YP66B', setpoint: '0–10 V', range: '1 1/2" SAE6000 A/B' },
  { frame: 'DRILL FLOOR (01)', fn: 'MOTOR DRAIN / RETURN', component: 'CHECK VALVES', item: 'Item 20 / Internal', setpoint: '0.35 bar / 7 bar', range: '1" Tognella 5085-1216' },
  { frame: 'ROTARY TABLE', fn: 'TABLE DRIVE', component: 'RATED OPERATION', item: 'Eaton ME4100 + RK-3750H', setpoint: '207 bar max', range: '48,636 Nm • 21 rpm (75 rpm motor)' },
];

export const ROTARY_TABLE_BOM_ITEMS = [
  { item: '01', code: '5085-3248', qt: 1, name: 'ROTARY TABLE MANIFOLD', desc: 'OB.7292.00 (A,B,P=1 1/2" SAE6000, T2=2" SAE3000)' },
  { item: '04..07', code: '5058-0466..69', qt: 24, name: 'QUICK COUPLINGS & PLUGS 3/8"', desc: 'FASTER M/F Connections & Plugs (Lock & Pilot)' },
  { item: '12..15', code: '5058-0470..63', qt: 8, name: 'QUICK COUPLINGS & PLUGS 1"', desc: 'FASTER M/F Connections & Plugs (Motor Drain D3)' },
  { item: '16..19', code: '5058-0480..83', qt: 24, name: 'QUICK COUPLINGS & PLUGS 1 1/2"', desc: 'FASTER M/F Connections & Plugs (Motor A/B/T)' },
  { item: '20', code: '5085-1216', qt: 1, name: 'CHECK VALVE 1"', desc: 'TOGNELLA 0.35 bar (Motor Drain to T1)' },
  { item: '21', code: '4751-0063', qt: 2, name: 'PRESSURE TRANSDUCER 0–400 BAR', desc: 'NUOVA FIMA (YP67A on MA, YP67B on MB)' },
  { item: '—', code: '5085-1199', qt: 1, name: 'ROTARY TABLE LOCK / CROSSOVER', desc: 'P.L. 019821181 • V1/V2, C1/C2 = 3/8" BSP' },
  { item: '—', code: '5085-3247', qt: 1, name: 'MOTOR OVERCENTER MANIFOLD', desc: 'OB.7293.00 • P.L. 019821181 • R66A/B 245 bar' },
  { item: '—', code: '—', qt: 1, name: 'HYDRAULIC MOTOR EATON ME4100', desc: '4,097 cc/rev • 13,510 Nm @ 207 bar • 220 rpm max' },
  { item: '—', code: '—', qt: 1, name: 'HYDRAULIC LOCK CYLINDER', desc: 'Ø40/22×60 • 1/2" NPT Ports A/B' },
];

export const ROTARY_TABLE_SCENARIOS = [
  {
    id: 'neutral',
    name: 'Neutral / Standby',
    description: 'Drive control in neutral (Y62); rotary motor idle.',
    sov: { Y62: true },
    pt: { YP67A: 2.0, YP67B: 2.0 },
    ps: {},
  },
  {
    id: 'table_locked',
    name: 'Rotary Table Locked',
    description: 'Lock valve Y61A energized to extend Ø40/22×60 lock pin.',
    sov: { Y61A: true },
    pt: { YP67A: 2.0, YP67B: 2.0 },
    ps: {},
  },
  {
    id: 'rotate_a',
    name: 'Rotate — Direction A (Unlocked)',
    description: 'Table unlocked (Y61B), torque (YP64) & direction A (YP66A) active; YP67A at 207 bar.',
    sov: { Y61B: true, YP64: true, YP66A: true },
    pt: { YP67A: 207.0, YP67B: 18.0 },
    ps: {},
  },
  {
    id: 'rotate_b',
    name: 'Rotate — Direction B (Unlocked)',
    description: 'Table unlocked (Y61B), torque (YP64) & direction B (YP66B) active; YP67B at 207 bar.',
    sov: { Y61B: true, YP64: true, YP66B: true },
    pt: { YP67A: 18.0, YP67B: 207.0 },
    ps: {},
  },
  {
    id: 'cutoff',
    name: 'Drive Cut-off (Y63)',
    description: 'Cut-off valve Y63 energized; rotary motor pressure unloaded.',
    sov: { Y63: true },
    pt: { YP67A: 0, YP67B: 0 },
    ps: {},
  },
];

export const ROTARY_TABLE_SOV_PRESSURE_HINT = {
  YP66A: { pt: 'YP67A', val: 207.0 },
  YP66B: { pt: 'YP67B', val: 207.0 },
};

export function createRotaryTableTelemetry() {
  const sov = {};
  for (const valve of ROTARY_TABLE_SOV_LIST) sov[valve.id] = false;
  const pt = {};
  for (const sensor of ROTARY_TABLE_PT_LIST) pt[sensor.id] = 0;
  const initial = ROTARY_TABLE_SCENARIOS[2]; // Start in "Rotate — Direction A" for active live view
  return {
    sov: { ...sov, ...initial.sov },
    pt: { ...pt, ...initial.pt },
    ps: {},
    activeScenario: initial.id,
    timestamp: new Date().toISOString(),
  };
}

export const ROTARY_TABLE_DATA = {
  SOV_LIST: ROTARY_TABLE_SOV_LIST,
  PT_LIST: ROTARY_TABLE_PT_LIST,
  PS_LIST: ROTARY_TABLE_PS_LIST,
  VALVE_SETTINGS: ROTARY_TABLE_VALVE_SETTINGS,
  BOM_ITEMS: ROTARY_TABLE_BOM_ITEMS,
  SCENARIOS: ROTARY_TABLE_SCENARIOS,
  equipment: ROTARY_TABLE_EQUIPMENT,
  defaultTag: 'YP67A',
  defaultTagType: 'PT',
  sovPressureHint: ROTARY_TABLE_SOV_PRESSURE_HINT,
  createInitialTelemetry: createRotaryTableTelemetry,
};
