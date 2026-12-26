// Equipment and OPC tag schema transcribed from Drillmec ETD550 Top Drive Hydraulic Diagram 50011477
// (Group 01943171, Rev 00, 09-06-20, ETD_550_HYDRAULIC_SERVICES)

export const TOP_DRIVE_EQUIPMENT = {
  id: 'topdrive-50011477',
  code: '50011477',
  name: 'ETD550 Top Drive',
  group: '01943171',
  revision: '00',
  manufacturer: 'DRILLMEC',
  date: '09-06-20',
  frames: ['TOP DRIVE & MANIFOLDS', 'HYDRAULIC POWER UNIT (01)'],
  status: 'active',
};

const opcNode = (kind, id) => `ns=2;s=TOPDRIVE.${kind}.${id}`;

export const TOP_DRIVE_SOV_LIST = [
  // Auxiliary Control Manifold (09) - 50852826
  { id: 'Y4TA', pair: 'Y4T', side: 'A', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'ibop', label: 'IBOP A (Close)', functionName: 'IBOP Control (50x36x92)', flow: 'Orifice Ø1.7', relief: '30 bar (R4)', valveBank: 'Auxiliary Manifold (09)', opcNodeId: opcNode('SOV', 'Y4TA') },
  { id: 'Y4TB', pair: 'Y4T', side: 'B', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'ibop', label: 'IBOP B (Open)', functionName: 'IBOP Control (50x36x92)', flow: 'Orifice Ø1.7', relief: '30 bar (R4)', valveBank: 'Auxiliary Manifold (09)', opcNodeId: opcNode('SOV', 'Y4TB') },
  { id: 'Y9TA', pair: 'Y9T', side: 'A', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'link_control', label: 'Link Tilt Drill Down', functionName: 'Link Control (90x50x270)', flow: '25 L/min (R9FA)', relief: '210 bar (R9A/R9Y)', valveBank: 'Auxiliary Manifold (09)', opcNodeId: opcNode('SOV', 'Y9TA') },
  { id: 'Y9TB', pair: 'Y9T', side: 'B', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'link_control', label: 'Link Tilt Mouse Hole', functionName: 'Link Control (90x50x270)', flow: '30 L/min (R9FB)', relief: '140 bar (R9B) / 210 bar (R9X)', valveBank: 'Auxiliary Manifold (09)', opcNodeId: opcNode('SOV', 'Y9TB') },
  { id: 'Y10T', pair: 'Y10T', side: 'A', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'link_float', label: 'Link Float Enable', functionName: 'Link Float', flow: 'Bypass C1/A3-B3', relief: '210 bar (R9X/R9Y)', valveBank: 'Auxiliary Manifold (09)', opcNodeId: opcNode('SOV', 'Y10T') },
  { id: 'Y11T', pair: 'Y11T', side: 'A', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'lower_clamp', label: 'Lower Clamp Actuate', functionName: 'Lower Clamp (230x180x55)', flow: '1/2" BSP (A6/B6)', relief: '150 / 240 bar (R11A/B)', valveBank: 'Auxiliary Manifold (09)', opcNodeId: opcNode('SOV', 'Y11T') },
  { id: 'Y6T', pair: 'Y6T', side: 'A', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'handler_lock', label: 'Handler Lock Actuate', functionName: 'Handler Lock (50x30x60)', flow: 'Orifice Ø1.5', relief: '25 / 220 bar (R6A/B)', valveBank: 'Auxiliary Manifold (09)', opcNodeId: opcNode('SOV', 'Y6T') },
  { id: 'Y5TA', pair: 'Y5T', side: 'A', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'handler_rotation', label: 'Handler Rotate A', functionName: 'Handler Rotation (200 cc/rev)', flow: 'Test adj. (R5FA)', relief: '100 bar (R5A)', valveBank: 'Auxiliary Manifold (09)', opcNodeId: opcNode('SOV', 'Y5TA') },
  { id: 'Y5TB', pair: 'Y5T', side: 'B', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'handler_rotation', label: 'Handler Rotate B', functionName: 'Handler Rotation (200 cc/rev)', flow: 'Test adj. (R5FB)', relief: '100 bar (R5B)', valveBank: 'Auxiliary Manifold (09)', opcNodeId: opcNode('SOV', 'Y5TB') },
  { id: 'Y3T', pair: 'Y3T', side: 'A', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'topdrive_brake', label: 'Top Drive Brake Release', functionName: 'Top Drive Brake', flow: '1/4" BSP (B9)', relief: '30 bar (R3)', valveBank: 'Auxiliary Manifold (09)', opcNodeId: opcNode('SOV', 'Y3T') },
  { id: 'Y1T', pair: 'Y1T', side: 'A', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'heat_exchanger', label: 'Lube Oil Exchanger Run', functionName: 'Lube Oil Heat Exchanger (8 cc/rev)', flow: '20 L/min (R1F)', relief: '130 bar (R1)', valveBank: 'Auxiliary Manifold (09)', opcNodeId: opcNode('SOV', 'Y1T') },
  { id: 'Y12T', pair: 'Y12T', side: 'A', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'flushing', label: 'Flushing Valve', functionName: 'Flushing Circuit', flow: 'Orifice Ø1.4', relief: 'Manifold 09 P/T', valveBank: 'Auxiliary Manifold (09)', opcNodeId: opcNode('SOV', 'Y12T') },

  // Stand Float System Manifold (10) - 50852405
  { id: 'Y16T', pair: 'Y16T', side: 'A', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'stand_float', label: 'Stand Float Enable', functionName: 'Floating System (110x50x215)', flow: '3/4" BSP • 10L Acc.', relief: '104/130 bar (R16P) • 190 bar (R16T)', valveBank: 'Stand Float Manifold (10)', opcNodeId: opcNode('SOV', 'Y16T') },

  // Forum Elevator / Rotator Manifolds (Drawings 645002 & 678190)
  { id: 'Y14TA', pair: 'Y14T', side: 'A', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'elevator', label: 'Elevator Open (Y14T-A)', functionName: 'Forum Elevator (645002)', flow: '22 L/min (R14F)', relief: '210 bar (R14P)', valveBank: 'Forum Elevator Manifold', opcNodeId: opcNode('SOV', 'Y14TA') },
  { id: 'Y14TB', pair: 'Y14T', side: 'B', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'elevator', label: 'Elevator Close (Y14T-B)', functionName: 'Forum Elevator (645002)', flow: '22 L/min (R14F)', relief: '210 bar (R14P)', valveBank: 'Forum Elevator Manifold', opcNodeId: opcNode('SOV', 'Y14TB') },
  { id: 'Y15TA', pair: 'Y15T', side: 'A', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'rotate', label: 'Rotate Down (Y15T-A)', functionName: 'Forum Rotator (678190)', flow: 'Test adj. (R2B)', relief: '280 bar (R15A)', valveBank: 'Forum Rotator Manifold', opcNodeId: opcNode('SOV', 'Y15TA') },
  { id: 'Y15TB', pair: 'Y15T', side: 'B', frame: 'TOP DRIVE & MANIFOLDS', subsystem: 'rotate', label: 'Rotate Up (Y15T-B)', functionName: 'Forum Rotator (678190)', flow: 'Test adj. (R2B)', relief: '280 bar (R15B)', valveBank: 'Forum Rotator Manifold', opcNodeId: opcNode('SOV', 'Y15TB') },

  // Hydraulic Power Unit (01) - 01170561-A
  { id: 'Y20T', pair: 'Y20T', side: 'A', frame: 'HYDRAULIC POWER UNIT (01)', subsystem: 'low_pressure_pump', label: 'Low Pressure Pump Start', functionName: 'Ev. Start Low Pressure Pump', flow: '36+26 cc/rev (22 kW)', relief: '270 bar (R20)', valveBank: 'HPU Manifold (01)', opcNodeId: opcNode('SOV', 'Y20T') },
];

export const TOP_DRIVE_PT_LIST = [
  { id: 'STC20T', name: 'HPU Oil Temperature Transmitter', subsystem: 'power_unit', frame: 'HYDRAULIC POWER UNIT (01)', unit: '°C', min: 0, max: 110, warnHigh: 70, alarmHigh: 80, model: 'Oil Temp Transmitter (110–120 L Tank)', opcNodeId: opcNode('TT', 'STC20T') },
];

export const TOP_DRIVE_PS_LIST = [
  { id: 'SP11TA', name: 'On-Off Lower Clamp Switch', subsystem: 'lower_clamp', frame: 'TOP DRIVE & MANIFOLDS', setpoint: 180, range: '170÷180 bar', kind: 'status', activeLabel: 'CLAMPED (≥180b)', normalLabel: 'OPEN', model: 'Pressure Switch 50/400 bar (02)', opcNodeId: opcNode('PS', 'SP11TA') },
  { id: 'SP11TB', name: 'On-Off Handler Lock Switch', subsystem: 'handler_lock', frame: 'TOP DRIVE & MANIFOLDS', setpoint: 200, range: '190÷200 bar', kind: 'status', activeLabel: 'LOCKED (≥200b)', normalLabel: 'OPEN', model: 'Pressure Switch 50/400 bar (02)', opcNodeId: opcNode('PS', 'SP11TB') },
  { id: 'SP3', name: 'On-Off Top Drive Brake Switch', subsystem: 'topdrive_brake', frame: 'TOP DRIVE & MANIFOLDS', setpoint: 25, range: '20÷25 bar', kind: 'status', activeLabel: 'BRAKE OFF (≥25b)', normalLabel: 'BRAKE ON', model: 'Pressure Switch 14/60 bar (18)', opcNodeId: opcNode('PS', 'SP3') },
  { id: 'SP14T', name: 'Elevator Close Pressure Switch', subsystem: 'elevator', frame: 'TOP DRIVE & MANIFOLDS', setpoint: 85, range: '85 bar', kind: 'status', activeLabel: 'CLOSED (≥85b)', normalLabel: 'OPEN', model: 'Forum Elevator Switch (645002)', opcNodeId: opcNode('PS', 'SP14T') },
  { id: 'SP15T', name: 'Elevator Load Sensor Switch', subsystem: 'elevator', frame: 'TOP DRIVE & MANIFOLDS', setpoint: 110, range: '110 bar', kind: 'status', activeLabel: 'LOAD SENSED', normalLabel: 'NO LOAD', model: 'Forum Load Sensor (645002)', opcNodeId: opcNode('PS', 'SP15T') },
  { id: 'SP30T', name: 'HP Filter Clogging Indicator (15/16)', subsystem: 'power_unit', frame: 'HYDRAULIC POWER UNIT (01)', setpoint: 'ΔP', range: 'High Pressure Filter', kind: 'fault', activeLabel: 'CLOGGED', normalLabel: 'OK', model: 'Clogging Indicator (16)', opcNodeId: opcNode('PS', 'SP30T') },
  { id: 'SP20T', name: 'Return Filter Clogging Indicator (10µm)', subsystem: 'power_unit', frame: 'HYDRAULIC POWER UNIT (01)', setpoint: 1.7, range: '1.7 bar bypass', kind: 'fault', activeLabel: 'CLOGGED', normalLabel: 'OK', model: 'HPU Return Clogging Switch (01)', opcNodeId: opcNode('PS', 'SP20T') },
  { id: 'SL1T', name: 'HPU Tank Oil Level Indicator', subsystem: 'power_unit', frame: 'HYDRAULIC POWER UNIT (01)', setpoint: 'LVL', range: '110÷120 L Tank', kind: 'status', activeLabel: 'LEVEL OK', normalLabel: 'LOW LEVEL', model: 'Tank Level Indicator (01)', opcNodeId: opcNode('PS', 'SL1T') },
];

export const TOP_DRIVE_VALVE_SETTINGS = [
  { frame: 'STAND FLOAT (10)', fn: 'STAND FLOAT', component: 'REDUCING VALVE', item: 'R16P', setpoint: '104 / 130 bar', range: '104 (no dolly) / 130 (dolly)' },
  { frame: 'STAND FLOAT (10)', fn: 'STAND FLOAT', component: 'RELIEF VALVES', item: 'R16X / R16T', setpoint: '11 / 190 bar', range: '11 / 190÷195 bar' },
  { frame: 'STAND FLOAT (10)', fn: 'ACCUMULATOR (17)', component: 'PISTON 10L', item: 'P016', setpoint: '87 bar', range: '87÷90 bar' },
  { frame: 'MANIFOLD (09)', fn: 'IBOP', component: 'REDUCING VALVE', item: 'R4', setpoint: '30 bar', range: '30÷35 bar' },
  { frame: 'MANIFOLD (09)', fn: 'LINK CONTROL', component: 'OVERCENTER VALVE', item: 'R9Y / R9X', setpoint: '210 bar', range: '210÷220 bar' },
  { frame: 'MANIFOLD (09)', fn: 'LINK CONTROL', component: 'REDUCING VALVE', item: 'R9A / R9B', setpoint: '210 / 140 bar', range: '200÷210 / 140÷145 bar' },
  { frame: 'MANIFOLD (09)', fn: 'LINK CONTROL', component: 'FLOW REGULATOR', item: 'R9FA / R9FB', setpoint: '25 / 30 L/min', range: '—' },
  { frame: 'MANIFOLD (09)', fn: 'LOWER CLAMP', component: 'REDUCING / SWITCH', item: 'R11A / R11B / SP11TA', setpoint: '150 / 240 / 180 bar', range: '150÷160 / 240÷245 / 170÷180' },
  { frame: 'MANIFOLD (09)', fn: 'HANDLER LOCK', component: 'REDUCING / SWITCH', item: 'R6A / R6B / SP11TB', setpoint: '25 / 220 / 200 bar', range: '25÷30 / 210÷220 / 190÷200' },
  { frame: 'MANIFOLD (09)', fn: 'HANDLER ROTATION', component: 'RELIEF / FLOW REG.', item: 'R5A / R5B / R5FA-B', setpoint: '100 bar / Test adj.', range: '100÷110 bar' },
  { frame: 'MANIFOLD (09)', fn: 'TOP DRIVE BRAKE', component: 'REDUCING / SWITCH', item: 'R3 / SP3', setpoint: '30 / 25 bar', range: '— / 20÷25 bar' },
  { frame: 'MANIFOLD (09)', fn: 'HEAT EXCHANGER', component: 'REDUCING / FLOW REG.', item: 'R1 / R1F', setpoint: '130 bar / 20 L/min', range: '130÷140 bar / 20÷22 L/min' },
  { frame: 'FORUM (645002)', fn: 'ELEVATOR', component: 'REDUCING / FLOW / SW', item: 'R14P / R14F / SP14T-15T', setpoint: '210b / 22 L/m / 85-110b', range: '205÷210 bar' },
  { frame: 'FORUM (678190)', fn: 'ROTATE', component: 'OVERCENTER / FLOW', item: 'R15A / R15B / R2B', setpoint: '280 bar / Test adj.', range: '280÷290 bar' },
  { frame: 'POWER UNIT (01)', fn: 'MAIN RELIEF', component: 'RELIEF VALVE', item: 'R20', setpoint: '270 bar', range: '270÷280 bar' },
];

export const TOP_DRIVE_BOM_ITEMS = [
  { item: '01', code: '01170561-A', qt: 1, name: 'HYDRAULIC POWER UNIT', desc: 'Tank 110÷120 L, M4T 22 kW, 36+26 cc/rev, STC20T, SL1T, EH3T' },
  { item: '02', code: '47108917', qt: 2, name: 'PRESSURE SWITCH 50/400 BAR', desc: 'SP11TA (Lower Clamp) & SP11TB (Handler Lock)' },
  { item: '03/04', code: '50851214 / 50851728', qt: 2, name: 'CHECK VALVES 3/4" BSP', desc: '0.35 bar (03) & 6 bar Exchanger Bypass (04)' },
  { item: '05/06', code: '40720449 / 40080140', qt: 1, name: 'HEAT EXCHANGER & MOTOR M5T', desc: 'HPU Cooling Circuit' },
  { item: '07', code: '50851223', qt: 3, name: 'CHECK VALVE 3/8" BSP 0.35 BAR', desc: 'Forum & Heat Exchanger Return Checks' },
  { item: '09', code: '50852826', qt: 1, name: 'AUXILIARY CONTROL MANIFOLD', desc: '9-Station (Y4TA-B, Y9TA-B, Y10T, Y11T, Y6T, Y5TA-B, Y3T, Y1T, Y12T)' },
  { item: '10', code: '50852405', qt: 1, name: 'STAND FLOAT SYSTEM MANIFOLD', desc: 'Y16T, R16P, R16T, R16X' },
  { item: '11', code: '50853162', qt: 1, name: 'REDUCING / RELIEVING VALVE', desc: 'Lower Clamp Manifold Line' },
  { item: '13', code: '50852408', qt: 1, name: 'RELIEF VALVE CROSSOVER', desc: 'R5A / R5B (100 bar) Handler Rotation' },
  { item: '15/16', code: '50972009 / 50981228', qt: 1, name: 'HIGH PRESSURE FILTER & INDICATOR', desc: 'SP30T Clogging Indicator (1")' },
  { item: '17/20', code: '50990066 / 50840588', qt: 1, name: 'ACCUMULATOR 10L (PISTON)', desc: 'P016 (87 bar) w/ 1" SAE 3000 Flange' },
  { item: '18', code: '47108441', qt: 1, name: 'PRESSURE SWITCH 14/60 BAR', desc: 'SP3 (Top Drive Brake 25 bar)' },
  { item: '19/37/38', code: '50850162 / 51035 / 51595', qt: 5, name: 'FLOW REGULATORS', desc: 'R9FA/B (3/8"), R14F (1/2"), R5FA/B (1/4" 1-way)' },
  { item: '27/28', code: '50852717 / 50550160', qt: 2, name: 'PILOTED CHECK & GAUGE DN63 0/400 BAR', desc: 'Lower Clamp Check (27) & Gauge (28)' },
  { item: '21/22', code: '50840585 / 50840671', qt: 10, name: 'THREADED FLANGES 3/4" & 1/2" GAS 6000', desc: 'Lower Clamp, Link Tilt, Floating System' },
  { item: '24..36', code: '50580420..574', qt: 48, name: 'QUICK COUPLINGS & PLUGS (1/4", 3/8", 1/2")', desc: 'Rotary Joint & Forum Quick Connections' },
];

export const TOP_DRIVE_SCENARIOS = [
  {
    id: 'standby',
    name: 'Idle / HPU Running (Standby)',
    description: 'M4T & Y20T low-pressure start active, oil at 44 °C, tank level OK, all actuators neutral.',
    sov: { Y20T: true },
    pt: { STC20T: 44.0 },
    ps: { SL1T: true },
  },
  {
    id: 'handler_lock_rotate',
    name: 'Lower Clamp + Handler Lock & Rotate',
    description: 'Lower Clamp (Y11T / SP11TA), Handler Lock (Y6T / SP11TB), and Handler Rotation A energized.',
    sov: { Y20T: true, Y11T: true, Y6T: true, Y5TA: true },
    pt: { STC20T: 52.5 },
    ps: { SL1T: true, SP11TA: true, SP11TB: true },
  },
  {
    id: 'ibop_link_float',
    name: 'IBOP + Link Tilt & Stand Float',
    description: 'IBOP A closed (Y4TA), Link Tilt to Mouse Hole (Y9TB), Stand Float enabled (Y16T), TD Brake off (Y3T/SP3).',
    sov: { Y20T: true, Y4TA: true, Y9TB: true, Y16T: true, Y3T: true },
    pt: { STC20T: 58.0 },
    ps: { SL1T: true, SP3: true },
  },
  {
    id: 'elevator_rotate',
    name: 'Forum Elevator Close & Rotate Down',
    description: 'Forum Elevator Close (Y14TB / SP14T / SP15T) and Rotate Down (Y15TA) active.',
    sov: { Y20T: true, Y14TB: true, Y15TA: true },
    pt: { STC20T: 61.5 },
    ps: { SL1T: true, SP14T: true, SP15T: true },
  },
  {
    id: 'cooling_filter_alarm',
    name: 'Lube Cooling + Flushing + HP Filter Alarm',
    description: 'Heat Exchanger (Y1T) & Flushing (Y12T) active at 74 °C with SP30T HP Filter Clogging alarm.',
    sov: { Y20T: true, Y1T: true, Y12T: true },
    pt: { STC20T: 74.0 },
    ps: { SL1T: true, SP30T: true },
  },
];

export const TOP_DRIVE_SOV_PRESSURE_HINT = {
  Y11T: { ps: 'SP11TA', psVal: true },
  Y6T: { ps: 'SP11TB', psVal: true },
  Y3T: { ps: 'SP3', psVal: true },
  Y14TB: { ps: 'SP14T', psVal: true },
  Y14TA: { ps: 'SP14T', psVal: false },
};

export function createTopDriveTelemetry() {
  const sov = {};
  for (const valve of TOP_DRIVE_SOV_LIST) sov[valve.id] = false;
  const pt = {};
  for (const sensor of TOP_DRIVE_PT_LIST) pt[sensor.id] = 0;
  const ps = {};
  for (const sw of TOP_DRIVE_PS_LIST) ps[sw.id] = false;

  const initial = TOP_DRIVE_SCENARIOS[1]; // Start in "Lower Clamp + Handler Lock & Rotate"
  return {
    sov: { ...sov, ...initial.sov },
    pt: { ...pt, ...initial.pt },
    ps: { ...ps, ...initial.ps },
    activeScenario: initial.id,
    timestamp: new Date().toISOString(),
  };
}

export const TOP_DRIVE_DATA = {
  SOV_LIST: TOP_DRIVE_SOV_LIST,
  PT_LIST: TOP_DRIVE_PT_LIST,
  PS_LIST: TOP_DRIVE_PS_LIST,
  VALVE_SETTINGS: TOP_DRIVE_VALVE_SETTINGS,
  BOM_ITEMS: TOP_DRIVE_BOM_ITEMS,
  SCENARIOS: TOP_DRIVE_SCENARIOS,
  equipment: TOP_DRIVE_EQUIPMENT,
  defaultTag: 'STC20T',
  defaultTagType: 'PT',
  sovPressureHint: TOP_DRIVE_SOV_PRESSURE_HINT,
  createInitialTelemetry: createTopDriveTelemetry,
};
