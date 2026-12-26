// Equipment & OPC Tag Schema extracted from Drillmec AVPH (Vertical Pipe Handler) drawings:
// - 50011436 (02-07-19, L.P. 019820203): Hydraulic Plant
// - 50011480 (26-06-20, Note 019822038): Disk Brake Hydraulic Diagram (Winch)

export const AVPH_EQUIPMENT = {
  id: 'avph-50011436',
  code: '50011436',
  name: 'AVPH Hydraulic Plant',
  group: '019820203',
  revision: '0',
  manufacturer: 'DRILLMEC',
  date: '02-07-19',
  frames: ['HYDRAULIC PLANT (50011436)'],
  status: 'active',
};

export const AVPH_BRAKE_EQUIPMENT = {
  id: 'avph-50011480',
  code: '50011480',
  name: 'AVPH Winch Disk Brake',
  group: '019822038',
  revision: '0',
  manufacturer: 'DRILLMEC',
  date: '26-06-20',
  frames: ['WINCH DISK BRAKE (50011480)'],
  status: 'active',
};

const opcNode = (kind, id) => `ns=2;s=AVPH.${kind}.${id}`;

export const AVPH_SOV_LIST = [
  // =========================================================================
  // SHEET 50011436 — HYDRAULIC PLANT DISTRIBUTOR (05) HAWE PSV4S1/280-3
  // =========================================================================
  { id: 'Y1AS', pair: 'Y1AS', side: 'A', frame: 'HYDRAULIC PLANT (50011436)', subsystem: 'cutoff', label: 'System Cut-Off / Unload', functionName: 'Solenoid Valve Cut-Off', flow: '63 L/min', relief: '280 bar (R14D)', valveBank: 'PSV4S1/280-3 (05)', opcNodeId: opcNode('SOV', 'Y1AS') },
  { id: 'Y2AS', pair: 'Y2S', side: 'A', frame: 'HYDRAULIC PLANT (50011436)', subsystem: 'upper_left_clamp', label: 'Upper Left Clamp Close', functionName: 'Upper Left Half-Clamp', flow: '10 L/min (lim. 8)', relief: '210 bar (A)', valveBank: 'PSV4S1/280-3 (05)', opcNodeId: opcNode('SOV', 'Y2AS') },
  { id: 'Y2BS', pair: 'Y2S', side: 'B', frame: 'HYDRAULIC PLANT (50011436)', subsystem: 'upper_left_clamp', label: 'Upper Left Clamp Open', functionName: 'Upper Left Half-Clamp', flow: '10 L/min (lim. 6.5)', relief: '100 bar (B)', valveBank: 'PSV4S1/280-3 (05)', opcNodeId: opcNode('SOV', 'Y2BS') },
  { id: 'Y3AS', pair: 'Y3S', side: 'A', frame: 'HYDRAULIC PLANT (50011436)', subsystem: 'lower_left_clamp', label: 'Lower Left Clamp Close', functionName: 'Lower Left Half-Clamp', flow: '10 L/min (lim. 8)', relief: '210 bar (A)', valveBank: 'PSV4S1/280-3 (05)', opcNodeId: opcNode('SOV', 'Y3AS') },
  { id: 'Y3BS', pair: 'Y3S', side: 'B', frame: 'HYDRAULIC PLANT (50011436)', subsystem: 'lower_left_clamp', label: 'Lower Left Clamp Open', functionName: 'Lower Left Half-Clamp', flow: '10 L/min (lim. 6.5)', relief: '100 bar (B)', valveBank: 'PSV4S1/280-3 (05)', opcNodeId: opcNode('SOV', 'Y3BS') },
  { id: 'Y4AS', pair: 'Y4S', side: 'A', frame: 'HYDRAULIC PLANT (50011436)', subsystem: 'lower_right_clamp', label: 'Lower Right Clamp Close', functionName: 'Lower Right Half-Clamp', flow: '10 L/min (lim. 8)', relief: '210 bar (A)', valveBank: 'PSV4S1/280-3 (05)', opcNodeId: opcNode('SOV', 'Y4AS') },
  { id: 'Y4BS', pair: 'Y4S', side: 'B', frame: 'HYDRAULIC PLANT (50011436)', subsystem: 'lower_right_clamp', label: 'Lower Right Clamp Open', functionName: 'Lower Right Half-Clamp', flow: '10 L/min (lim. 6.5)', relief: '100 bar (B)', valveBank: 'PSV4S1/280-3 (05)', opcNodeId: opcNode('SOV', 'Y4BS') },
  { id: 'Y5AS', pair: 'Y5S', side: 'A', frame: 'HYDRAULIC PLANT (50011436)', subsystem: 'upper_right_clamp', label: 'Upper Right Clamp Close', functionName: 'Upper Right Half-Clamp', flow: '10 L/min (lim. 8)', relief: '210 bar (A)', valveBank: 'PSV4S1/280-3 (05)', opcNodeId: opcNode('SOV', 'Y5AS') },
  { id: 'Y5BS', pair: 'Y5S', side: 'B', frame: 'HYDRAULIC PLANT (50011436)', subsystem: 'upper_right_clamp', label: 'Upper Right Clamp Open', functionName: 'Upper Right Half-Clamp', flow: '10 L/min (lim. 6.5)', relief: '100 bar (B)', valveBank: 'PSV4S1/280-3 (05)', opcNodeId: opcNode('SOV', 'Y5BS') },
  { id: 'Y6AS', pair: 'Y6S', side: 'A', frame: 'HYDRAULIC PLANT (50011436)', subsystem: 'spinner_clamp', label: 'Spinner Clamp Close', functionName: 'Spinner Clamp', flow: '3 L/min (lim. 1.5)', relief: '150 bar (A)', valveBank: 'PSV4S1/280-3 (05)', opcNodeId: opcNode('SOV', 'Y6AS') },
  { id: 'Y6BS', pair: 'Y6S', side: 'B', frame: 'HYDRAULIC PLANT (50011436)', subsystem: 'spinner_clamp', label: 'Spinner Clamp Open', functionName: 'Spinner Clamp', flow: '3 L/min (lim. 1)', relief: '100 bar (B)', valveBank: 'PSV4S1/280-3 (05)', opcNodeId: opcNode('SOV', 'Y6BS') },
];

export const AVPH_BRAKE_SOV_LIST = [
  // =========================================================================
  // SHEET 50011480 — WINCH DISK BRAKE SOLENOID VALVE BLOCK (01) OLEOBI
  // =========================================================================
  { id: 'Y65', pair: 'Y65', side: 'A', frame: 'WINCH DISK BRAKE (50011480)', subsystem: 'winch_brake', label: 'On/Off Brake Solenoid 1', functionName: 'Winch Parking Brake Release (Ch. 1)', flow: '8 L/min (R67)', relief: '110 bar (R66) / 1:2 (220 bar)', valveBank: 'Solenoid Block (01) OLEOBI', opcNodeId: opcNode('SOV', 'Y65') },
  { id: 'Y66', pair: 'Y66', side: 'A', frame: 'WINCH DISK BRAKE (50011480)', subsystem: 'winch_brake', label: 'On/Off Brake Solenoid 2', functionName: 'Winch Parking Brake Release (Ch. 2)', flow: '8 L/min (R67)', relief: '110 bar (R66) / 1:2 (220 bar)', valveBank: 'Solenoid Block (01) OLEOBI', opcNodeId: opcNode('SOV', 'Y66') },
];

export const AVPH_PT_LIST = [
  { id: 'STC20S', name: 'HPU Oil Temperature Transmitter', subsystem: 'hpu_tank', frame: 'HYDRAULIC PLANT (50011436)', unit: '°C', min: 0, max: 110, warnHigh: 70, alarmHigh: 80, model: 'Oil Temp Transmitter T/I (80 L Tank)', opcNodeId: opcNode('TT', 'STC20S') },
];

export const AVPH_PS_LIST = [
  // 50011436 — Clamp Pressure Switches (Item 14: PXA4GE-70/400 CELLA) & HPU Switches
  { id: 'SP21S', name: 'Upper Left Half-Clamp Pressure Switch', subsystem: 'upper_left_clamp', frame: 'HYDRAULIC PLANT (50011436)', setpoint: 150, range: '140÷150 bar', kind: 'status', activeLabel: 'CLAMPED (≥150b)', normalLabel: 'OPEN', model: 'PXA4GE-70/400 CELLA (14)', opcNodeId: opcNode('PS', 'SP21S') },
  { id: 'SP22S', name: 'Lower Left Half-Clamp Pressure Switch', subsystem: 'lower_left_clamp', frame: 'HYDRAULIC PLANT (50011436)', setpoint: 150, range: '140÷150 bar', kind: 'status', activeLabel: 'CLAMPED (≥150b)', normalLabel: 'OPEN', model: 'PXA4GE-70/400 CELLA (14)', opcNodeId: opcNode('PS', 'SP22S') },
  { id: 'SP23S', name: 'Lower Right Half-Clamp Pressure Switch', subsystem: 'lower_right_clamp', frame: 'HYDRAULIC PLANT (50011436)', setpoint: 150, range: '140÷150 bar', kind: 'status', activeLabel: 'CLAMPED (≥150b)', normalLabel: 'OPEN', model: 'PXA4GE-70/400 CELLA (14)', opcNodeId: opcNode('PS', 'SP23S') },
  { id: 'SP24S', name: 'Upper Right Half-Clamp Pressure Switch', subsystem: 'upper_right_clamp', frame: 'HYDRAULIC PLANT (50011436)', setpoint: 150, range: '140÷150 bar', kind: 'status', activeLabel: 'CLAMPED (≥150b)', normalLabel: 'OPEN', model: 'PXA4GE-70/400 CELLA (14)', opcNodeId: opcNode('PS', 'SP24S') },
  { id: 'SP25S', name: 'Spinner Clamp Pressure Switch', subsystem: 'spinner_clamp', frame: 'HYDRAULIC PLANT (50011436)', setpoint: 100, range: '90÷100 bar', kind: 'status', activeLabel: 'CLAMPED (≥100b)', normalLabel: 'OPEN', model: 'PXA4GE-70/400 CELLA (14)', opcNodeId: opcNode('PS', 'SP25S') },
  { id: 'SP30S', name: 'HP Filter Clogging Indicator (16-23)', subsystem: 'hpu_filter', frame: 'HYDRAULIC PLANT (50011436)', setpoint: 'ΔP', range: 'FHP.065.3.B.A.G2', kind: 'fault', activeLabel: 'CLOGGED', normalLabel: 'OK', model: 'DEH50FA49P01 MPFILTRI (16)', opcNodeId: opcNode('PS', 'SP30S') },
  { id: 'SP20S', name: 'Return Filter Clogging Indicator (12µm)', subsystem: 'hpu_tank', frame: 'HYDRAULIC PLANT (50011436)', setpoint: 'ΔP', range: '12my Return Filter', kind: 'fault', activeLabel: 'CLOGGED', normalLabel: 'OK', model: 'HPU Return Filter Clogging Switch (11)', opcNodeId: opcNode('PS', 'SP20S') },
  { id: 'SL1S', name: 'HPU Tank Oil Level Indicator', subsystem: 'hpu_tank', frame: 'HYDRAULIC PLANT (50011436)', setpoint: 'LVL', range: '80 L Actual Tank', kind: 'status', activeLabel: 'LEVEL OK', normalLabel: 'LOW LEVEL', model: 'Tank Level Switch (11)', opcNodeId: opcNode('PS', 'SL1S') },
];

export const AVPH_BRAKE_PS_LIST = [
  // 50011480 — Winch Disk Brake & Rope Unwind Switches (Item 7: PXA4GE-40/160 CELLA)
  { id: 'SP65', name: 'Negative Brake Detection Switch 1', subsystem: 'winch_brake', frame: 'WINCH DISK BRAKE (50011480)', setpoint: 100, range: '100 bar (40÷160)', kind: 'status', activeLabel: 'BRAKE OFF (≥100b)', normalLabel: 'BRAKE ON', model: 'PXA4GE-40/160 CELLA (7)', opcNodeId: opcNode('PS', 'SP65') },
  { id: 'SP66', name: 'Negative Brake Detection Switch 2', subsystem: 'winch_brake', frame: 'WINCH DISK BRAKE (50011480)', setpoint: 100, range: '100 bar (40÷160)', kind: 'status', activeLabel: 'BRAKE OFF (≥100b)', normalLabel: 'BRAKE ON', model: 'PXA4GE-40/160 CELLA (7)', opcNodeId: opcNode('PS', 'SP66') },
  { id: 'SP70', name: 'Rope Unwind Limit Pressure Switch 1', subsystem: 'rope_unwind', frame: 'WINCH DISK BRAKE (50011480)', setpoint: 100, range: '100 bar (40÷160)', kind: 'status', activeLabel: 'LIMIT TRIPPED', normalLabel: 'NORMAL', model: 'PXA4GE-40/160 CELLA (7)', opcNodeId: opcNode('PS', 'SP70') },
  { id: 'SP71', name: 'Rope Unwind Limit Pressure Switch 2', subsystem: 'rope_unwind', frame: 'WINCH DISK BRAKE (50011480)', setpoint: 100, range: '100 bar (40÷160)', kind: 'status', activeLabel: 'LIMIT TRIPPED', normalLabel: 'NORMAL', model: 'PXA4GE-40/160 CELLA (7)', opcNodeId: opcNode('PS', 'SP71') },
];

export const AVPH_VALVE_SETTINGS = [
  // From 50011436 Settings Table
  { frame: 'PLANT (50011436)', fn: 'UPPER LEFT HALF-CLAMP', component: 'PRESSURE SWITCH', item: 'SP21S', setpoint: '150 bar', range: '140÷150 bar' },
  { frame: 'PLANT (50011436)', fn: 'LOWER LEFT HALF-CLAMP', component: 'PRESSURE SWITCH', item: 'SP22S', setpoint: '150 bar', range: '140÷150 bar' },
  { frame: 'PLANT (50011436)', fn: 'UPPER RIGHT HALF-CLAMP', component: 'PRESSURE SWITCH', item: 'SP24S', setpoint: '150 bar', range: '140÷150 bar' },
  { frame: 'PLANT (50011436)', fn: 'LOWER RIGHT HALF-CLAMP', component: 'PRESSURE SWITCH', item: 'SP23S', setpoint: '150 bar', range: '140÷150 bar' },
  { frame: 'PLANT (50011436)', fn: 'SPINNER CLAMP', component: 'PRESSURE SWITCH', item: 'SP25S', setpoint: '100 bar', range: '90÷100 bar' },
  { frame: 'PLANT (50011436)', fn: 'HPU PRESSURE LIMITATION', component: 'RELIEF VALVE', item: 'R14D', setpoint: '280 bar', range: '280÷285 bar' },
  { frame: 'PLANT (50011436)', fn: 'CUTTING PRESSURE PUMP', component: 'RELIEF VALVE', item: 'R15D', setpoint: '250 bar', range: '250 bar' },
  { frame: 'PLANT (50011436)', fn: 'DISTRIBUTOR (05) CLAMPS', component: 'SECTION RELIEFS A / B', item: 'Y2..Y5 / Y6', setpoint: '210 / 100 bar (Y6: 150 / 100)', range: '10 / 3 L/min' },
  { frame: 'PLANT (50011436)', fn: 'OIL TEMP. TRANSMITTER', component: 'THERMAL THRESHOLDS', item: 'STC20S', setpoint: '20 / 60 / 70 / 80 °C', range: 'Heater / Exch. / Alarm' },
  { frame: 'PLANT (50011436)', fn: 'RETURN / EXCH. CHECKS', component: 'CHECK VALVES', item: 'Item 10 / Item 17', setpoint: '0.35 bar / 6 bar', range: '3/4" GAS Tognella' },
];

export const AVPH_BRAKE_VALVE_SETTINGS = [
  // From 50011480 Disk Brake Diagram
  { frame: 'BRAKE (50011480)', fn: 'PRESSURE INTENSIFIER (02)', component: 'REDUCING / FLOW REG.', item: 'R66 / R67 (1:2)', setpoint: '110 bar / 8 L/min', range: '200 bar min / 220 bar max' },
  { frame: 'BRAKE (50011480)', fn: 'HAND PUMP (03)', component: 'RELIEF VALVE', item: 'R65', setpoint: '220 bar', range: '12 cm³/p, 3 L tank' },
  { frame: 'BRAKE (50011480)', fn: 'BRAKE / ROPE UNWIND', component: 'PRESSURE SWITCHES', item: 'SP65..66 / SP70..71', setpoint: '100 bar', range: '40÷160 bar Cella' },
];

export const AVPH_BOM_ITEMS = [
  // Sheet 50011436
  { item: 'P-05', code: '50691748', qt: 1, name: 'DISTRIBUTOR (6-SECTION)', desc: 'PSV4S1/280-3 HAWE (Y1AS, Y2..Y6 AS/BS)' },
  { item: 'P-10', code: '50851214', qt: 1, name: 'CHECK VALVE 3/4"', desc: 'FT257/6/34 TOGNELLA 3/4"GAS 0.35BAR' },
  { item: 'P-11', code: '01170566', qt: 1, name: 'HYDRAULIC POWER UNIT', desc: '7.5 kW, 28cc + 26.5cc, 80 L Tank, STC20S, EH3S' },
  { item: 'P-12', code: '50853219', qt: 1, name: 'CHECK VALVE BLOCK (SPINNER)', desc: 'OB..................OLEOBI (C1/V1, C2/V2 3/8")' },
  { item: 'P-13', code: '50853220', qt: 4, name: 'PILOTED CHECK VALVE', desc: 'OB..................OLEOBI (Clamp Cylinders)' },
  { item: 'P-14', code: '47108851', qt: 5, name: 'PRESSURE SWITCH', desc: 'PXA4GE-70/400 CELLA (SP21S–SP25S)' },
  { item: 'P-15', code: '40720459', qt: 1, name: 'HEAT EXCHANGER', desc: 'HPAX-12 EMMEGI (Fan Motor M5S)' },
  { item: 'P-16', code: '50981275', qt: 1, name: 'CLOGGING INDICATOR', desc: 'DEH50FA49P01 MPFILTRI (SP30S)' },
  { item: 'P-17', code: '50851728', qt: 1, name: 'CHECK VALVE 3/4"', desc: 'FT257/6/6-34 TOGNELLA 3/4"GAS 6BAR' },
  { item: 'P-22', code: '50840941', qt: 4, name: 'FLANGE 1/2" GAS', desc: 'CFS401-GAS CIOCCA 3/8" SAE 6000 PSI' },
  { item: 'P-23', code: '50971356', qt: 1, name: 'HIGH PRESSURE FILTER', desc: 'FHP.065.3.B.A.G2.A10.N.P01 MPFILTRI G.3/4"' },
  { item: 'P-1..9,18..21', code: '50580466..855', qt: 10, name: 'QUICK COUPLINGS & CAPS (FASTER)', desc: '1/4" VVS38, 1/2" VVS12, 3/4" VVS34' },
];

export const AVPH_BRAKE_BOM_ITEMS = [
  // Sheet 50011480
  { item: 'B-01', code: '50853389', qt: 1, name: 'SOLENOID VALVE BLOCK', desc: 'OLEOBI (Y65 / Y66 On/Off Brake)' },
  { item: 'B-02', code: '50853246', qt: 1, name: 'PRESSURE INTENSIFIER (1:2)', desc: 'OB.7274.00.00 OLEOBI (R66: 110 bar, R67: 8 L/min)' },
  { item: 'B-03', code: '50860024', qt: 1, name: 'HAND PUMP (3 L TANK)', desc: 'OMFB tipo PMS12/3+VS (12cm3/p., C70, R65, C69)' },
  { item: 'B-04', code: '50550160', qt: 1, name: 'PRESSURE GAUGE (A65)', desc: '01.18.3.A.C.3.0/400BAR NUOVA FIMA' },
  { item: 'B-05', code: '50380035', qt: 1, name: 'BALL VALVE (C68)', desc: '100018 ROTELMANN (Gauge Isolation)' },
  { item: 'B-06', code: '50380040', qt: 1, name: '3-WAY BALL VALVE (C65)', desc: '202015 ROTELMANN (MANU / AUTO Brake Selector)' },
  { item: 'B-07', code: '47108842', qt: 4, name: 'PRESSURE SWITCH', desc: 'PXA4GE-40/160 CELLA (SP65, SP66, SP70, SP71)' },
  { item: 'B-08/09', code: '50851361 / 50660033', qt: 1, name: 'EMERGENCY DESCENT VALVE (C66)', desc: '3WMM6A5X REXROTH on Subbase OBL.9470 OLEOBI' },
  { item: 'B-10/09', code: '50852244 / 50660033', qt: 1, name: 'FLOW REGULATOR (C67)', desc: 'FT288/2-03 TOGNELLA on Subbase OBL.9470 OLEOBI' },
  { item: 'B-11', code: '50853414', qt: 1, name: 'END STROKE 3-WAY VALVE', desc: 'DF5/3-BC-17-CB WALVOIL (Rope Unwind Limit)' },
];

export const AVPH_SCENARIOS = [
  {
    id: 'standby',
    name: 'Idle / Standby',
    description: 'HPU circulating at 42 °C, all clamp SOVs de-energized.',
    sov: {},
    pt: { STC20S: 42.0 },
    ps: { SL1S: true },
  },
  {
    id: 'clamps_closed',
    name: 'Upper & Lower Pipe Clamps Locked',
    description: 'All 4 half-clamps energized (Y2AS..Y5AS); SP21S–SP24S tripped at 150 bar.',
    sov: { Y2AS: true, Y3AS: true, Y4AS: true, Y5AS: true },
    pt: { STC20S: 54.0 },
    ps: { SP21S: true, SP22S: true, SP23S: true, SP24S: true, SL1S: true },
  },
  {
    id: 'spinner_clamp',
    name: 'Spinner Clamp Closed (Cooling Active)',
    description: 'Spinner clamp closed (Y6AS / SP25S ≥100 bar), exchanger M5S cooling at 72.5 °C.',
    sov: { Y6AS: true },
    pt: { STC20S: 72.5 },
    ps: { SP25S: true, SL1S: true },
  },
  {
    id: 'cutoff_unloaded',
    name: 'System Cut-Off Active (Y1AS)',
    description: 'Y1AS solenoid cut-off energized, unloading P to R; cold tank at 16.5 °C with heater EH3S active.',
    sov: { Y1AS: true },
    pt: { STC20S: 16.5 },
    ps: { SL1S: true },
  },
  {
    id: 'fault_alarms',
    name: 'Filter Clogged + High Oil Temp',
    description: 'HP filter clogged (SP30S) and oil high temp alarm (82.5 °C).',
    sov: { Y2AS: true, Y3AS: true },
    pt: { STC20S: 82.5 },
    ps: { SP21S: true, SP22S: true, SP30S: true, SL1S: true },
  },
];

export const AVPH_BRAKE_SCENARIOS = [
  {
    id: 'brake_applied',
    name: 'Parking Brakes Applied (Idle)',
    description: 'Y65 and Y66 de-energized; negative spring parking brakes locked.',
    sov: {},
    pt: {},
    ps: {},
  },
  {
    id: 'brake_released',
    name: 'Winch Brakes Released (Y65 / Y66)',
    description: 'Y65 & Y66 energized; intensifier (02) outputs 220 bar, SP65 & SP66 confirmed ≥100 bar.',
    sov: { Y65: true, Y66: true },
    pt: {},
    ps: { SP65: true, SP66: true },
  },
  {
    id: 'rope_unwind_trip',
    name: 'Rope Unwind Limit Tripped',
    description: 'End-stroke valve DF5/3-BC-17-CB (11) tripped; SP70 & SP71 active.',
    sov: {},
    pt: {},
    ps: { SP70: true, SP71: true },
  },
];

export const AVPH_SOV_PRESSURE_HINT = {
  Y2AS: { ps: 'SP21S', psVal: true },
  Y2BS: { ps: 'SP21S', psVal: false },
  Y3AS: { ps: 'SP22S', psVal: true },
  Y3BS: { ps: 'SP22S', psVal: false },
  Y4AS: { ps: 'SP23S', psVal: true },
  Y4BS: { ps: 'SP23S', psVal: false },
  Y5AS: { ps: 'SP24S', psVal: true },
  Y5BS: { ps: 'SP24S', psVal: false },
  Y6AS: { ps: 'SP25S', psVal: true },
  Y6BS: { ps: 'SP25S', psVal: false },
};

export function createAvphTelemetry() {
  const sov = {};
  for (const v of AVPH_SOV_LIST) sov[v.id] = false;
  const pt = {};
  for (const p of AVPH_PT_LIST) pt[p.id] = 0;
  const ps = {};
  for (const sw of AVPH_PS_LIST) ps[sw.id] = false;

  const initial = AVPH_SCENARIOS[1]; // Start with Upper & Lower Pipe Clamps Locked
  return {
    sov: { ...sov, ...initial.sov },
    pt: { ...pt, ...initial.pt },
    ps: { ...ps, ...initial.ps },
    activeScenario: initial.id,
    timestamp: new Date().toISOString(),
  };
}

export const AVPH_BRAKE_SOV_PRESSURE_HINT = {
  Y65: { ps: 'SP65', psVal: true },
  Y66: { ps: 'SP66', psVal: true },
};

export function createAvphBrakeTelemetry() {
  const sov = {};
  for (const v of AVPH_BRAKE_SOV_LIST) sov[v.id] = false;
  const ps = {};
  for (const sw of AVPH_BRAKE_PS_LIST) ps[sw.id] = false;

  const initial = AVPH_BRAKE_SCENARIOS[1]; // Start with Winch Brakes Released
  return {
    sov: { ...sov, ...initial.sov },
    pt: {},
    ps: { ...ps, ...initial.ps },
    activeScenario: initial.id,
    timestamp: new Date().toISOString(),
  };
}

export const AVPH_DATA = {
  SOV_LIST: AVPH_SOV_LIST,
  PT_LIST: AVPH_PT_LIST,
  PS_LIST: AVPH_PS_LIST,
  VALVE_SETTINGS: AVPH_VALVE_SETTINGS,
  BOM_ITEMS: AVPH_BOM_ITEMS,
  SCENARIOS: AVPH_SCENARIOS,
  equipment: AVPH_EQUIPMENT,
  defaultTag: 'STC20S',
  defaultTagType: 'PT',
  sovPressureHint: AVPH_SOV_PRESSURE_HINT,
  createInitialTelemetry: createAvphTelemetry,
};

export const AVPH_BRAKE_DATA = {
  SOV_LIST: AVPH_BRAKE_SOV_LIST,
  PT_LIST: [],
  PS_LIST: AVPH_BRAKE_PS_LIST,
  VALVE_SETTINGS: AVPH_BRAKE_VALVE_SETTINGS,
  BOM_ITEMS: AVPH_BRAKE_BOM_ITEMS,
  SCENARIOS: AVPH_BRAKE_SCENARIOS,
  equipment: AVPH_BRAKE_EQUIPMENT,
  defaultTag: 'Y65',
  defaultTagType: 'SOV',
  sovPressureHint: AVPH_BRAKE_SOV_PRESSURE_HINT,
  createInitialTelemetry: createAvphBrakeTelemetry,
};
