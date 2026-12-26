// Equipment & OPC Tag Schema extracted from Drillmec PCT100 Hydraulic Diagram (50011456) and Part List (50011456_T)

export const EQUIPMENT_CATALOG = [
  {
    id: 'pct100-50011456',
    code: '50011456',
    name: 'PCT100 Iron Roughneck',
    group: '019821059',
    revision: '0-0',
    manufacturer: 'DRILLMEC',
    date: '13/12/2019',
    frames: ['FIXED FRAME', 'MOBILE FRAME'],
    status: 'active',
  },
];

export const SOV_LIST = [
  // Fixed Frame Distributor (01) - HAWE PSV4S1/250-3
  { id: 'Y401A', pair: 'Y401', side: 'A', frame: 'FIXED', subsystem: 'tong_inout', label: 'Tong In', functionName: 'Tong In / Out', flow: '40 L/min', relief: '100 bar (R401A)', valveBank: 'PSV4S1/250-3 (01)', opcNodeId: 'ns=2;s=PCT100.SOV.Y401A' },
  { id: 'Y401B', pair: 'Y401', side: 'B', frame: 'FIXED', subsystem: 'tong_inout', label: 'Tong Out', functionName: 'Tong In / Out', flow: '25 L/min', relief: '200 bar (R401B)', valveBank: 'PSV4S1/250-3 (01)', opcNodeId: 'ns=2;s=PCT100.SOV.Y401B' },
  { id: 'Y403A', pair: 'Y403', side: 'A', frame: 'FIXED', subsystem: 'rotation', label: 'Rotation CW', functionName: 'Column Rotation', flow: '16 L/min', relief: '200 bar (R403A)', valveBank: 'PSV4S1/250-3 (01)', opcNodeId: 'ns=2;s=PCT100.SOV.Y403A' },
  { id: 'Y403B', pair: 'Y403', side: 'B', frame: 'FIXED', subsystem: 'rotation', label: 'Rotation CCW', functionName: 'Column Rotation', flow: '16 L/min', relief: '200 bar (R403B)', valveBank: 'PSV4S1/250-3 (01)', opcNodeId: 'ns=2;s=PCT100.SOV.Y403B' },
  { id: 'Y402A', pair: 'Y402', side: 'A', frame: 'FIXED', subsystem: 'tong_updown', label: 'Tong Up', functionName: 'Tong Up / Down', flow: '16 L/min', relief: '80 bar (R402A)', valveBank: 'PSV4S1/250-3 (01)', opcNodeId: 'ns=2;s=PCT100.SOV.Y402A' },
  { id: 'Y402B', pair: 'Y402', side: 'B', frame: 'FIXED', subsystem: 'tong_updown', label: 'Tong Down', functionName: 'Tong Up / Down', flow: '16 L/min', relief: '140 bar (R402B)', valveBank: 'PSV4S1/250-3 (01)', opcNodeId: 'ns=2;s=PCT100.SOV.Y402B' },

  // Mobile Frame Proportional Main (34) - HAWE PSV6B1/350-5
  { id: 'Y420', pair: 'Y420', side: 'A', frame: 'MOBILE', subsystem: 'mobile_supply', label: 'Mobile Supply Enable', functionName: 'Proportional LS Supply', flow: 'Main P', relief: '250 bar (R420)', valveBank: 'PSV6B1/350-5 (34)', opcNodeId: 'ns=2;s=PCT100.SOV.Y420' },

  // Mobile Frame Distributor (02) - HAWE PSV6S1/250-5
  { id: 'Y421A', pair: 'Y421', side: 'A', frame: 'MOBILE', subsystem: 'lower_clamp', label: 'Lower Clamp Close', functionName: 'Lower Clamp', flow: '160 L/min', relief: '180 bar (R421A)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y421A' },
  { id: 'Y421B', pair: 'Y421', side: 'B', frame: 'MOBILE', subsystem: 'lower_clamp', label: 'Lower Clamp Open', functionName: 'Lower Clamp', flow: '80 L/min', relief: '180 bar (R421B)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y421B' },
  { id: 'Y422A', pair: 'Y422', side: 'A', frame: 'MOBILE', subsystem: 'upper_clamp', label: 'Upper Clamp Close', functionName: 'Upper Clamp', flow: '160 L/min', relief: '180 bar (R422A)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y422A' },
  { id: 'Y422B', pair: 'Y422', side: 'B', frame: 'MOBILE', subsystem: 'upper_clamp', label: 'Upper Clamp Open', functionName: 'Upper Clamp', flow: '80 L/min', relief: '180 bar (R422B)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y422B' },
  { id: 'Y423A', pair: 'Y423', side: 'A', frame: 'MOBILE', subsystem: 'makeup_breakout', label: 'Make-Up', functionName: 'Make Up / Break Out', flow: '120 L/min', relief: '200 bar (R423A)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y423A' },
  { id: 'Y423B', pair: 'Y423', side: 'B', frame: 'MOBILE', subsystem: 'makeup_breakout', label: 'Break-Out', functionName: 'Make Up / Break Out', flow: '120 L/min', relief: '200 bar (R423B)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y423B' },
  { id: 'Y424A', pair: 'Y424', side: 'A', frame: 'MOBILE', subsystem: 'spinning_motors', label: 'Spin Forward', functionName: 'Spinning Motors', flow: '160 L/min', relief: '200 bar (R424A)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y424A' },
  { id: 'Y424B', pair: 'Y424', side: 'B', frame: 'MOBILE', subsystem: 'spinning_motors', label: 'Spin Reverse', functionName: 'Spinning Motors', flow: '160 L/min', relief: '200 bar (R424B)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y424B' },
  { id: 'Y425A', pair: 'Y425', side: 'A', frame: 'MOBILE', subsystem: 'spinner_grip', label: 'Spinner Grip Close', functionName: 'Spinner Grip', flow: '63 L/min', relief: '180 bar (R425A)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y425A' },
  { id: 'Y425B', pair: 'Y425', side: 'B', frame: 'MOBILE', subsystem: 'spinner_grip', label: 'Spinner Grip Open', functionName: 'Spinner Grip', flow: '40 L/min', relief: '150 bar (R425B)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y425B' },
  { id: 'Y405A', pair: 'Y405', side: 'A', frame: 'MOBILE', subsystem: 'tong_vertical', label: 'Vertical Setting Up', functionName: 'Tong Vertical Setting', flow: '3 L/min', relief: '200 bar (R405A)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y405A' },
  { id: 'Y405B', pair: 'Y405', side: 'B', frame: 'MOBILE', subsystem: 'tong_vertical', label: 'Vertical Setting Down', functionName: 'Tong Vertical Setting', flow: '3 L/min', relief: '200 bar (R405B)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y405B' },
  { id: 'Y432A', pair: 'Y432', side: 'A', frame: 'MOBILE', subsystem: 'tool_joint', label: 'Tool Joint Extend', functionName: 'Tool Joint Cylinder', flow: '6 L/min', relief: '50 bar (R432A)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y432A' },
  { id: 'Y432B', pair: 'Y432', side: 'B', frame: 'MOBILE', subsystem: 'tool_joint', label: 'Tool Joint Retract', functionName: 'Tool Joint Cylinder', flow: '6 L/min', relief: '50 bar (R432B)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y432B' },
  { id: 'Y433A', pair: 'Y433', side: 'A', frame: 'MOBILE', subsystem: 'mud_saver', label: 'Mud Saver Open', functionName: 'Mud Saver Bucket', flow: '3 L/min', relief: '100 bar (R433A)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y433A' },
  { id: 'Y433B', pair: 'Y433', side: 'B', frame: 'MOBILE', subsystem: 'mud_saver', label: 'Mud Saver Close', functionName: 'Mud Saver Bucket', flow: '3 L/min', relief: '100 bar (R433B)', valveBank: 'PSV6S1/250-5 (02)', opcNodeId: 'ns=2;s=PCT100.SOV.Y433B' },

  // Up/Down Spinner Manifold (37) - OLEOBI OB.6407.01.0Q
  { id: 'Y425C', pair: 'Y425C', side: 'A', frame: 'MOBILE', subsystem: 'spinner_updown', label: 'Spinner Up / Down', functionName: 'Up / Down Spinner Grip', flow: 'Manifold 37', relief: '150 bar (R426)', valveBank: 'OB.6407.01.0Q (37)', opcNodeId: 'ns=2;s=PCT100.SOV.Y425C' },
];

export const PT_LIST = [
  { id: 'SC410', name: 'Main Supply Pressure P', subsystem: 'main_supply', frame: 'FIXED', unit: 'bar', min: 0, max: 400, warnHigh: 255, alarmHigh: 280, model: 'GEFRAN KX-E-E-V-B04C-T (07)', opcNodeId: 'ns=2;s=PCT100.PT.SC410' },
  { id: 'SC421A', name: 'Lower Clamp Line A (Clamp)', subsystem: 'lower_clamp', frame: 'MOBILE', unit: 'bar', min: 0, max: 400, warnHigh: 350, alarmHigh: 380, model: 'GEFRAN KX-E-E-V-B04C-T (07)', opcNodeId: 'ns=2;s=PCT100.PT.SC421A' },
  { id: 'SC421B', name: 'Lower Clamp Line B (Unclamp)', subsystem: 'lower_clamp', frame: 'MOBILE', unit: 'bar', min: 0, max: 400, warnHigh: 190, alarmHigh: 210, model: 'GEFRAN KX-E-E-V-B04C-T (07)', opcNodeId: 'ns=2;s=PCT100.PT.SC421B' },
  { id: 'SC422A', name: 'Upper Clamp Line A (Clamp)', subsystem: 'upper_clamp', frame: 'MOBILE', unit: 'bar', min: 0, max: 400, warnHigh: 350, alarmHigh: 380, model: 'GEFRAN KX-E-E-V-B04C-T (07)', opcNodeId: 'ns=2;s=PCT100.PT.SC422A' },
  { id: 'SC423A', name: 'Make-Up / Break-Out Torque', subsystem: 'makeup_breakout', frame: 'MOBILE', unit: 'bar', min: 0, max: 400, warnHigh: 215, alarmHigh: 240, model: 'GEFRAN KX-E-E-V-B04C-T (07)', opcNodeId: 'ns=2;s=PCT100.PT.SC423A' },
  { id: 'SC424A', name: 'Spinning Motors Port A', subsystem: 'spinning_motors', frame: 'MOBILE', unit: 'bar', min: 0, max: 400, warnHigh: 215, alarmHigh: 240, model: 'GEFRAN KX-E-E-V-B04C-T (07)', opcNodeId: 'ns=2;s=PCT100.PT.SC424A' },
  { id: 'SC424B', name: 'Spinning Motors Port B', subsystem: 'spinning_motors', frame: 'MOBILE', unit: 'bar', min: 0, max: 400, warnHigh: 215, alarmHigh: 240, model: 'GEFRAN KX-E-E-V-B04C-T (07)', opcNodeId: 'ns=2;s=PCT100.PT.SC424B' },
];

export const PS_LIST = [
  { id: 'SP400', name: 'Main Filter Clogging Switch', subsystem: 'main_supply', frame: 'FIXED', setpoint: 5.0, range: 'ΔP 5.0 bar', kind: 'fault', activeLabel: 'CLOGGED', normalLabel: 'OK', model: 'PALL HH0205WH419YL77/5.0 (14)', opcNodeId: 'ns=2;s=PCT100.PS.SP400' },
  { id: 'SP421B', name: 'Lower Clamp Pressure Switch', subsystem: 'lower_clamp', frame: 'MOBILE', setpoint: 150, range: '140÷150 bar', kind: 'status', activeLabel: 'TRIPPED (≥150)', normalLabel: 'OPEN', model: 'ELETTROTEC PSP300ZNTR18XIA (38)', opcNodeId: 'ns=2;s=PCT100.PS.SP421B' },
  { id: 'SP422B', name: 'Upper Clamp Pressure Switch', subsystem: 'upper_clamp', frame: 'MOBILE', setpoint: 150, range: '140÷150 bar', kind: 'status', activeLabel: 'TRIPPED (≥150)', normalLabel: 'OPEN', model: 'ELETTROTEC PSP300ZNTR18XIA (38)', opcNodeId: 'ns=2;s=PCT100.PS.SP422B' },
  { id: 'SP423B', name: 'Make-Up / Break-Out Switch', subsystem: 'makeup_breakout', frame: 'MOBILE', setpoint: 150, range: '140÷150 bar', kind: 'status', activeLabel: 'TRIPPED (≥150)', normalLabel: 'OPEN', model: 'ELETTROTEC PSP300ZNTR18XIA (38)', opcNodeId: 'ns=2;s=PCT100.PS.SP423B' },
  { id: 'SP425A', name: 'Spinner Grip Close Switch', subsystem: 'spinner_grip', frame: 'MOBILE', setpoint: 150, range: '140÷150 bar', kind: 'status', activeLabel: 'TRIPPED (≥150)', normalLabel: 'OPEN', model: 'ELETTROTEC PSP300ZNTR18XIA (38)', opcNodeId: 'ns=2;s=PCT100.PS.SP425A' },
  { id: 'SP425B', name: 'Spinner Grip Open Switch', subsystem: 'spinner_grip', frame: 'MOBILE', setpoint: 120, range: '110÷120 bar', kind: 'status', activeLabel: 'TRIPPED (≥120)', normalLabel: 'OPEN', model: 'ELETTROTEC PSP300ZNTR18XIA (38)', opcNodeId: 'ns=2;s=PCT100.PS.SP425B' },
];

export const VALVE_SETTINGS = [
  // Fixed Frame
  { frame: 'FIXED', fn: 'DISTRIBUTOR', component: 'RELIEF VALVE', item: 'R400', setpoint: '250 bar', range: '250÷260 bar' },
  { frame: 'FIXED', fn: 'IN/OUT TONG', component: 'RELIEF VALVE', item: 'R401A', setpoint: '100 bar', range: '100÷110 bar' },
  { frame: 'FIXED', fn: 'IN/OUT TONG', component: 'RELIEF VALVE', item: 'R401B', setpoint: '200 bar', range: '—' },
  { frame: 'FIXED', fn: 'IN/OUT TONG', component: 'OVERCENTER', item: 'R401A1/A2/B1/B2', setpoint: '1.3x load', range: '—' },
  { frame: 'FIXED', fn: 'ROTATION', component: 'RELIEF VALVE', item: 'R403A / R403B', setpoint: '200 bar', range: '190÷200 bar' },
  { frame: 'FIXED', fn: 'ROTATION', component: 'RELIEF / OVERCENTER', item: 'R403A1/B1 / A2/B2', setpoint: '40 / 70 bar', range: '40÷45 / 70÷80 bar' },
  { frame: 'FIXED', fn: 'UP/DOWN TONG', component: 'RELIEF VALVE', item: 'R402A / R402B', setpoint: '80 / 140 bar', range: '80÷85 / 140÷145 bar' },
  { frame: 'FIXED', fn: 'UP/DOWN TONG', component: 'OVERCENTER', item: 'R402B1', setpoint: '170 bar', range: '170÷175 bar' },
  // Mobile Frame
  { frame: 'MOBILE', fn: 'DISTRIBUTOR', component: 'RELIEF VALVE', item: 'R420', setpoint: '250 bar', range: '250÷260 bar' },
  { frame: 'MOBILE', fn: 'LOWER CLAMP', component: 'RELIEF / INTENSIFIER', item: 'R421A/B / R421C1/D1', setpoint: '180 / 175 bar', range: '8 L/min (1:2)' },
  { frame: 'MOBILE', fn: 'LOWER CLAMP', component: 'PRESS. SWITCH', item: 'SP421B', setpoint: '150 bar', range: '140÷150 bar' },
  { frame: 'MOBILE', fn: 'UPPER CLAMP', component: 'RELIEF / INTENSIFIER', item: 'R422A/B / R422D1', setpoint: '180 / 175 bar', range: '8 L/min (1:2)' },
  { frame: 'MOBILE', fn: 'UPPER CLAMP', component: 'PRESS. SWITCH', item: 'SP422B', setpoint: '150 bar', range: '140÷150 bar' },
  { frame: 'MOBILE', fn: 'MAKE UP/BREAK OUT', component: 'RELIEF / SWITCH', item: 'R423A/B / SP423B', setpoint: '200 / 150 bar', range: '140÷150 bar' },
  { frame: 'MOBILE', fn: 'SPINNING MOTORS', component: 'RELIEF VALVE', item: 'R424A / R424B', setpoint: '200 bar', range: '—' },
  { frame: 'MOBILE', fn: 'CLOSING SPINNING', component: 'RELIEF / SWITCH', item: 'R425A/B / SP425A/B', setpoint: '180/150 / 150/120 bar', range: '140÷150 / 110÷120' },
  { frame: 'MOBILE', fn: 'TONG VERTICAL SETTING', component: 'RELIEF / OVERCENTER', item: 'R405A/B / R405A1/B1', setpoint: '200 bar / 1.3x load', range: '—' },
  { frame: 'MOBILE', fn: 'UP/DOWN SPINNING', component: 'SPOOL / REDUCING', item: 'R426 / R427 / R428', setpoint: '150 / 70 / 30 bar', range: '140÷150 bar' },
  { frame: 'MOBILE', fn: 'TOOL JOINT CYLINDER', component: 'RELIEF VALVE', item: 'R432A / R432B', setpoint: '50 bar', range: '50÷55 bar' },
  { frame: 'MOBILE', fn: 'MUD SAVER BUCKET', component: 'RELIEF VALVE', item: 'R433A / R433B', setpoint: '100 bar', range: '100÷110 bar' },
];

export const BOM_ITEMS = [
  { item: '01', code: '50695501', qt: 1, name: 'DIRECTIONAL PROPORTIONAL VALVE', desc: 'PSV4S1/250-3 HAWE' },
  { item: '02', code: '50695502', qt: 1, name: 'DIRECTIONAL PROPORTIONAL VALVE', desc: 'PSV6S1/250-5 HAWE' },
  { item: '03', code: '50851939', qt: 1, name: 'OVERCENTER MANIFOLD', desc: 'OB.4208.00.00 OLEOBI' },
  { item: '04', code: '50851800', qt: 1, name: 'OVERCENTER VALVE', desc: 'CACL.LFN-Z3H/S SUN' },
  { item: '05', code: '50851987', qt: 2, name: 'OVERCENTER VALVE', desc: 'A07031601.00 HBS' },
  { item: '06', code: '50851935', qt: 1, name: 'FLOW DIVIDER', desc: 'FSFS.XAN/QMX/S SUN' },
  { item: '07', code: '47108760', qt: 7, name: 'PRESSURE TRANSDUCER 0/400 BAR', desc: 'KX-E-E-V-B04C-T GEFRAN' },
  { item: '10', code: '50851940', qt: 2, name: 'PILOTED CHECK VALVE 3/8"', desc: 'CKCB-XCN-ECV/S SUN' },
  { item: '11', code: '50853246', qt: 3, name: 'PRESSURE INTENSIFIER', desc: 'OB.7274.00 OLEOBI' },
  { item: '12', code: '50852444', qt: 2, name: 'OVERCENTER VALVE', desc: 'CBCG-LJN + XEU/S SUN' },
  { item: '13', code: '50550117', qt: 1, name: 'PRESSURE GAUGE', desc: '01.18.3.E.C.3.0/250BAR (A400)' },
  { item: '14', code: '50981228', qt: 1, name: 'CLOGGING INDICATOR', desc: 'HH0205WH419YL77/5.0 PALL (SP400)' },
  { item: '15', code: '50972006', qt: 1, name: 'FILTER', desc: 'FHP.500.1.B.A.F5.A10.N.P01 MP' },
  { item: '16', code: '50853249', qt: 1, name: 'MUD SAVER CONTROL MANIFOLD', desc: 'OB.7307.00 OLEOBI' },
  { item: '18', code: '50853250', qt: 1, name: 'TOOL JOINT CYLINDER CONTROL MANIFOLD', desc: 'OB.7308.00 OLEOBI' },
  { item: '19', code: '50550226', qt: 1, name: 'PRESSURE GAUGE', desc: '01.04.3.E.E.3.0/250BAR (A421A)' },
  { item: '34', code: '50695504', qt: 1, name: 'DIRECTIONAL PROPORTIONAL VALVE', desc: 'PSV6B1/350-5 HAWE (Y420)' },
  { item: '35', code: '50550108', qt: 1, name: 'PRESSURE GAUGE', desc: '01.04.3.E.E.3.0/400BAR (A422A)' },
  { item: '37', code: '50853288', qt: 1, name: 'UP-DOWN SPINNER MANIFOLD', desc: 'OB.6407.01.0Q OLEOBI (Y425C)' },
  { item: '38', code: '47108279', qt: 5, name: 'PRESSURE SWITCH', desc: 'PSP300ZNTR18XIA ELETTROTEC' },
];

export const SCENARIOS = [
  {
    id: 'standby',
    name: 'Idle / Standby',
    description: 'Pump circulating at 28 bar, all SOVs de-energized',
    sov: {},
    pt: { SC410: 28.4, SC421A: 2.1, SC421B: 1.8, SC422A: 2.3, SC423A: 1.5, SC424A: 1.2, SC424B: 1.1 },
    ps: { SP400: false, SP421B: false, SP422B: false, SP423B: false, SP425A: false, SP425B: false },
  },
  {
    id: 'positioning',
    name: 'Tong Position & Lower Clamp',
    description: 'Fixed frame Tong In + Mobile Lower Clamp closed (intensified)',
    sov: { Y401A: true, Y420: true, Y421A: true },
    pt: { SC410: 215.0, SC421A: 312.5, SC421B: 4.2, SC422A: 3.1, SC423A: 2.0, SC424A: 1.5, SC424B: 1.5 },
    ps: { SP400: false, SP421B: true, SP422B: false, SP423B: false, SP425A: false, SP425B: false },
  },
  {
    id: 'spin_makeup',
    name: 'Grip & Spin Forward',
    description: 'Lower & Upper clamped, Spinner Grip closed, Spinning Motors FWD',
    sov: { Y420: true, Y421A: true, Y422A: true, Y425A: true, Y424A: true },
    pt: { SC410: 228.0, SC421A: 325.0, SC421B: 3.5, SC422A: 318.0, SC423A: 5.2, SC424A: 164.5, SC424B: 18.0 },
    ps: { SP400: false, SP421B: true, SP422B: true, SP423B: false, SP425A: true, SP425B: false },
  },
  {
    id: 'torque_makeup',
    name: 'High-Torque Make-Up',
    description: 'Clamps locked, Make-Up wrench engaged at 196 bar',
    sov: { Y420: true, Y421A: true, Y422A: true, Y423A: true },
    pt: { SC410: 238.5, SC421A: 340.0, SC421B: 2.0, SC422A: 336.0, SC423A: 196.4, SC424A: 4.0, SC424B: 4.0 },
    ps: { SP400: false, SP421B: true, SP422B: true, SP423B: true, SP425A: false, SP425B: false },
  },
  {
    id: 'breakout_fault',
    name: 'Break-Out + Filter Clog Alarm',
    description: 'Break-out active with SP400 differential clogging alarm',
    sov: { Y420: true, Y421A: true, Y422A: true, Y423B: true, Y433A: true },
    pt: { SC410: 244.0, SC421A: 330.0, SC421B: 2.2, SC422A: 328.0, SC423A: 204.8, SC424A: 2.1, SC424B: 2.1 },
    ps: { SP400: true, SP421B: true, SP422B: true, SP423B: true, SP425A: false, SP425B: false },
  },
];

export function createInitialTelemetry() {
  const sov = {};
  for (const s of SOV_LIST) sov[s.id] = false;
  const pt = {};
  for (const p of PT_LIST) pt[p.id] = 0;
  const ps = {};
  for (const sw of PS_LIST) ps[sw.id] = false;

  const base = SCENARIOS[2]; // Start in an informative active demo state ("Grip & Spin Forward")
  const initialSov = { ...sov, ...base.sov };
  if ('Y432A' in initialSov && 'Y432B' in initialSov) initialSov.Y432B = initialSov.Y432A;
  return {
    sov: initialSov,
    pt: { ...pt, ...base.pt },
    ps: { ...ps, ...base.ps },
    activeScenario: base.id,
    timestamp: new Date().toISOString(),
  };
}

export const PCT100_DATA = {
  SOV_LIST,
  PT_LIST,
  PS_LIST,
  VALVE_SETTINGS,
  BOM_ITEMS,
  SCENARIOS,
  equipment: EQUIPMENT_CATALOG[0],
  createInitialTelemetry,
};
