// Equipment & OPC Tag Schema extracted from Drillmec Power Catwalk APC200 hydraulic diagrams:
// - 5001 1447_D (Rev 01): Base Frame - Lift Arms Hydraulic Scheme
// - 5001 1447_B (Rev 0): Base Frame Hydraulic Scheme (Indexers & Pipe Racks)
// - 5001 1447_C (Rev 0): Pipe Carrier Hydraulic Scheme (Skate, Kickers, Safety Pins, Pipe Reference)

export const CATWALK_EQUIPMENT = {
  id: 'catwalk-50011447',
  code: '5001 1447',
  name: 'Power Catwalk APC200',
  group: '019820371 / 019820372',
  revision: '01 / 0',
  manufacturer: 'DRILLMEC',
  date: '22-10-19 (Rev 02: 23-09-21)',
  frames: ['LIFT ARMS (D)', 'BASE FRAME (B)', 'PIPE CARRIER (C)'],
  status: 'active',
};

const opcNode = (kind, id) => `ns=2;s=CATWALK.${kind}.${id}`;

export const CATWALK_SOV_LIST = [
  // =========================================================================
  // SHEET 5001 1447_D — LIFT ARMS & PIPE ARM (6 SOVs)
  // =========================================================================
  { id: 'Y51A', pair: 'Y51', side: 'A', frame: 'LIFT ARMS (D)', subsystem: 'pipe_arm', label: 'Pipe Arm Down', functionName: 'Pipe Arm', flow: '300 L/min', relief: '70 bar (R51A)', valveBank: 'PSVF-7 (02)', opcNodeId: opcNode('SOV', 'Y51A') },
  { id: 'Y51B', pair: 'Y51', side: 'B', frame: 'LIFT ARMS (D)', subsystem: 'pipe_arm', label: 'Pipe Arm Up', functionName: 'Pipe Arm', flow: '180 L/min', relief: '130 bar (R51B)', valveBank: 'PSVF-7 (02)', opcNodeId: opcNode('SOV', 'Y51B') },
  { id: 'Y51AZ', pair: 'Y51AZ', side: 'A', frame: 'LIFT ARMS (D)', subsystem: 'pipe_arm', label: 'Pipe Arm Safety Enable', functionName: 'Pipe Arm Safety', flow: 'Logic Block 05', relief: '260/140 bar (R51X/Y)', valveBank: 'DHE CETOP 3 (14)', opcNodeId: opcNode('SOV', 'Y51AZ') },
  { id: 'Y52A', pair: 'Y52', side: 'A', frame: 'LIFT ARMS (D)', subsystem: 'lifting', label: 'Lift Arms Down', functionName: 'Lifting Cylinders', flow: '118 L/min', relief: '70 bar (R52A)', valveBank: 'PSVF-7 (02)', opcNodeId: opcNode('SOV', 'Y52A') },
  { id: 'Y52B', pair: 'Y52', side: 'B', frame: 'LIFT ARMS (D)', subsystem: 'lifting', label: 'Lift Arms Up', functionName: 'Lifting Cylinders', flow: '300 L/min', relief: '190 bar (R52B)', valveBank: 'PSVF-7 (02)', opcNodeId: opcNode('SOV', 'Y52B') },
  { id: 'Y52BZ', pair: 'Y52BZ', side: 'A', frame: 'LIFT ARMS (D)', subsystem: 'lifting', label: 'Lifting Cylinder Enable', functionName: 'Lifting Enable', flow: 'Pilot Enable', relief: '350/280 bar (R52X/Y)', valveBank: 'DHE CETOP 3 (14)', opcNodeId: opcNode('SOV', 'Y52BZ') },

  // =========================================================================
  // SHEET 5001 1447_B — BASE FRAME INDEXERS & PIPE RACKS (20 SOVs)
  // =========================================================================
  { id: 'Y106A', pair: 'Y106', side: 'A', frame: 'BASE FRAME (B)', subsystem: 'ods_outer_indexer', label: 'ODS Outer Indexer Up', functionName: 'ODS Outer Indexer', flow: '10 L/min x3', relief: '150 bar (R106A)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y106A') },
  { id: 'Y106B', pair: 'Y106', side: 'B', frame: 'BASE FRAME (B)', subsystem: 'ods_outer_indexer', label: 'ODS Outer Indexer Down', functionName: 'ODS Outer Indexer', flow: '10 L/min x3', relief: '50 bar (R106B)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y106B') },
  { id: 'Y107A', pair: 'Y107', side: 'A', frame: 'BASE FRAME (B)', subsystem: 'ods_inner_indexer', label: 'ODS Inner Indexer Up', functionName: 'ODS Inner Indexer', flow: '10 L/min x3', relief: '150 bar (R107A)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y107A') },
  { id: 'Y107B', pair: 'Y107', side: 'B', frame: 'BASE FRAME (B)', subsystem: 'ods_inner_indexer', label: 'ODS Inner Indexer Down', functionName: 'ODS Inner Indexer', flow: '10 L/min x3', relief: '50 bar (R107B)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y107B') },
  { id: 'Y108A', pair: 'Y108', side: 'A', frame: 'BASE FRAME (B)', subsystem: 'ods_rack_flare', label: 'ODS Flare Rack Up', functionName: 'ODS Pipe Rack Flare', flow: 'Std PSVF-5', relief: '160 bar (R108A)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y108A') },
  { id: 'Y108B', pair: 'Y108', side: 'B', frame: 'BASE FRAME (B)', subsystem: 'ods_rack_flare', label: 'ODS Flare Rack Down', functionName: 'ODS Pipe Rack Flare', flow: 'Std PSVF-5', relief: '80 bar (R108B)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y108B') },
  { id: 'Y109A', pair: 'Y109', side: 'A', frame: 'BASE FRAME (B)', subsystem: 'ods_rack_middle', label: 'ODS Middle Rack Up', functionName: 'ODS Pipe Rack Middle', flow: 'Std PSVF-5', relief: '160 bar (R109A)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y109A') },
  { id: 'Y109B', pair: 'Y109', side: 'B', frame: 'BASE FRAME (B)', subsystem: 'ods_rack_middle', label: 'ODS Middle Rack Down', functionName: 'ODS Pipe Rack Middle', flow: 'Std PSVF-5', relief: '80 bar (R109B)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y109B') },
  { id: 'Y110A', pair: 'Y110', side: 'A', frame: 'BASE FRAME (B)', subsystem: 'ods_rack_vdoor', label: 'ODS V-Door Rack Up', functionName: 'ODS Pipe Rack V-Door', flow: 'Std PSVF-5', relief: '160 bar (R110A)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y110A') },
  { id: 'Y110B', pair: 'Y110', side: 'B', frame: 'BASE FRAME (B)', subsystem: 'ods_rack_vdoor', label: 'ODS V-Door Rack Down', functionName: 'ODS Pipe Rack V-Door', flow: 'Std PSVF-5', relief: '80 bar (R110B)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y110B') },

  { id: 'Y101A', pair: 'Y101', side: 'A', frame: 'BASE FRAME (B)', subsystem: 'ds_outer_indexer', label: 'DS Outer Indexer Up', functionName: 'DS Outer Indexer', flow: '10 L/min x3', relief: '150 bar (R101A)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y101A') },
  { id: 'Y101B', pair: 'Y101', side: 'B', frame: 'BASE FRAME (B)', subsystem: 'ds_outer_indexer', label: 'DS Outer Indexer Down', functionName: 'DS Outer Indexer', flow: '10 L/min x3', relief: '50 bar (R101B)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y101B') },
  { id: 'Y102A', pair: 'Y102', side: 'A', frame: 'BASE FRAME (B)', subsystem: 'ds_inner_indexer', label: 'DS Inner Indexer Up', functionName: 'DS Inner Indexer', flow: '10 L/min x3', relief: '150 bar (R102A)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y102A') },
  { id: 'Y102B', pair: 'Y102', side: 'B', frame: 'BASE FRAME (B)', subsystem: 'ds_inner_indexer', label: 'DS Inner Indexer Down', functionName: 'DS Inner Indexer', flow: '10 L/min x3', relief: '50 bar (R102B)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y102B') },
  { id: 'Y103A', pair: 'Y103', side: 'A', frame: 'BASE FRAME (B)', subsystem: 'ds_rack_flare', label: 'DS Flare Rack Up', functionName: 'DS Pipe Rack Flare', flow: 'Std PSVF-5', relief: '160 bar (R103A)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y103A') },
  { id: 'Y103B', pair: 'Y103', side: 'B', frame: 'BASE FRAME (B)', subsystem: 'ds_rack_flare', label: 'DS Flare Rack Down', functionName: 'DS Pipe Rack Flare', flow: 'Std PSVF-5', relief: '80 bar (R103B)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y103B') },
  { id: 'Y104A', pair: 'Y104', side: 'A', frame: 'BASE FRAME (B)', subsystem: 'ds_rack_middle', label: 'DS Middle Rack Up', functionName: 'DS Pipe Rack Middle', flow: 'Std PSVF-5', relief: '160 bar (R104A)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y104A') },
  { id: 'Y104B', pair: 'Y104', side: 'B', frame: 'BASE FRAME (B)', subsystem: 'ds_rack_middle', label: 'DS Middle Rack Down', functionName: 'DS Pipe Rack Middle', flow: 'Std PSVF-5', relief: '80 bar (R104B)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y104B') },
  { id: 'Y105A', pair: 'Y105', side: 'A', frame: 'BASE FRAME (B)', subsystem: 'ds_rack_vdoor', label: 'DS V-Door Rack Up', functionName: 'DS Pipe Rack V-Door', flow: 'Std PSVF-5', relief: '160 bar (R105A)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y105A') },
  { id: 'Y105B', pair: 'Y105', side: 'B', frame: 'BASE FRAME (B)', subsystem: 'ds_rack_vdoor', label: 'DS V-Door Rack Down', functionName: 'DS Pipe Rack V-Door', flow: 'Std PSVF-5', relief: '80 bar (R105B)', valveBank: 'PSVF-5 10-El (01)', opcNodeId: opcNode('SOV', 'Y105B') },

  // =========================================================================
  // SHEET 5001 1447_C — PIPE CARRIER (16 SOVs)
  // =========================================================================
  { id: 'Y157A', pair: 'Y157', side: 'A', frame: 'PIPE CARRIER (C)', subsystem: 'carrier_aux_157', label: 'Carrier Aux 157 Extend', functionName: 'Carrier Function 157', flow: 'Std PSV-3', relief: '140 bar (R157A)', valveBank: 'PSV-3 Bank 1 (01)', opcNodeId: opcNode('SOV', 'Y157A') },
  { id: 'Y157B', pair: 'Y157', side: 'B', frame: 'PIPE CARRIER (C)', subsystem: 'carrier_aux_157', label: 'Carrier Aux 157 Retract', functionName: 'Carrier Function 157', flow: 'Std PSV-3', relief: '50 bar (R157B)', valveBank: 'PSV-3 Bank 1 (01)', opcNodeId: opcNode('SOV', 'Y157B') },
  { id: 'Y158A', pair: 'Y158', side: 'A', frame: 'PIPE CARRIER (C)', subsystem: 'carrier_aux_158', label: 'Carrier Aux 158 Extend', functionName: 'Carrier Function 158', flow: 'Std PSV-3', relief: '140 bar (R158A)', valveBank: 'PSV-3 Bank 1 (01)', opcNodeId: opcNode('SOV', 'Y158A') },
  { id: 'Y158B', pair: 'Y158', side: 'B', frame: 'PIPE CARRIER (C)', subsystem: 'carrier_aux_158', label: 'Carrier Aux 158 Retract', functionName: 'Carrier Function 158', flow: 'Std PSV-3', relief: '50 bar (R158B)', valveBank: 'PSV-3 Bank 1 (01)', opcNodeId: opcNode('SOV', 'Y158B') },

  { id: 'Y151A', pair: 'Y151', side: 'A', frame: 'PIPE CARRIER (C)', subsystem: 'skate', label: 'Skate Backward', functionName: 'Skate Drive Motor', flow: '80 L/min', relief: '150 bar (R151A)', valveBank: 'PSV-3 Bank 5 (05)', opcNodeId: opcNode('SOV', 'Y151A') },
  { id: 'Y151B', pair: 'Y151', side: 'B', frame: 'PIPE CARRIER (C)', subsystem: 'skate', label: 'Skate Forward', functionName: 'Skate Drive Motor', flow: '80 L/min', relief: '150 bar (R151B)', valveBank: 'PSV-3 Bank 5 (05)', opcNodeId: opcNode('SOV', 'Y151B') },
  { id: 'Y155A', pair: 'Y155', side: 'A', frame: 'PIPE CARRIER (C)', subsystem: 'ds_safety_pins', label: 'DS Safety Pins Up', functionName: 'DS Safety Pins', flow: '10 L/min x3', relief: '50 bar (R155A)', valveBank: 'PSV-3 Bank 5 (05)', opcNodeId: opcNode('SOV', 'Y155A') },
  { id: 'Y155B', pair: 'Y155', side: 'B', frame: 'PIPE CARRIER (C)', subsystem: 'ds_safety_pins', label: 'DS Safety Pins Down', functionName: 'DS Safety Pins', flow: '10 L/min x3', relief: '50 bar (R155B)', valveBank: 'PSV-3 Bank 5 (05)', opcNodeId: opcNode('SOV', 'Y155B') },
  { id: 'Y153A', pair: 'Y153', side: 'A', frame: 'PIPE CARRIER (C)', subsystem: 'ods_kickers', label: 'ODS Kickers Extend', functionName: 'ODS Kickers', flow: '30/20 L/min x3', relief: '140 bar (R153A)', valveBank: 'PSV-3 Bank 5 (05)', opcNodeId: opcNode('SOV', 'Y153A') },
  { id: 'Y153B', pair: 'Y153', side: 'B', frame: 'PIPE CARRIER (C)', subsystem: 'ods_kickers', label: 'ODS Kickers Retract', functionName: 'ODS Kickers', flow: '30/20 L/min x3', relief: '50 bar (R153B)', valveBank: 'PSV-3 Bank 5 (05)', opcNodeId: opcNode('SOV', 'Y153B') },
  { id: 'Y154A', pair: 'Y154', side: 'A', frame: 'PIPE CARRIER (C)', subsystem: 'ds_kickers', label: 'DS Kickers Extend', functionName: 'DS Kickers', flow: '30/20 L/min x3', relief: '140 bar (R154A)', valveBank: 'PSV-3 Bank 5 (05)', opcNodeId: opcNode('SOV', 'Y154A') },
  { id: 'Y154B', pair: 'Y154', side: 'B', frame: 'PIPE CARRIER (C)', subsystem: 'ds_kickers', label: 'DS Kickers Retract', functionName: 'DS Kickers', flow: '30/20 L/min x3', relief: '50 bar (R154B)', valveBank: 'PSV-3 Bank 5 (05)', opcNodeId: opcNode('SOV', 'Y154B') },
  { id: 'Y152A', pair: 'Y152', side: 'A', frame: 'PIPE CARRIER (C)', subsystem: 'ods_safety_pins', label: 'ODS Safety Pins Up', functionName: 'ODS Safety Pins', flow: '10 L/min x3', relief: '50 bar (R152A)', valveBank: 'PSV-3 Bank 5 (05)', opcNodeId: opcNode('SOV', 'Y152A') },
  { id: 'Y152B', pair: 'Y152', side: 'B', frame: 'PIPE CARRIER (C)', subsystem: 'ods_safety_pins', label: 'ODS Safety Pins Down', functionName: 'ODS Safety Pins', flow: '10 L/min x3', relief: '50 bar (R152B)', valveBank: 'PSV-3 Bank 5 (05)', opcNodeId: opcNode('SOV', 'Y152B') },
  { id: 'Y156A', pair: 'Y156', side: 'A', frame: 'PIPE CARRIER (C)', subsystem: 'pipe_reference', label: 'Pipe Ref Cylinder Up', functionName: 'Pipe Reference Cylinder', flow: 'FDCB 3/8" (10 L/m)', relief: 'Std setting (R156A)', valveBank: 'PSV-3 Bank 5 (05)', opcNodeId: opcNode('SOV', 'Y156A') },
  { id: 'Y156B', pair: 'Y156', side: 'B', frame: 'PIPE CARRIER (C)', subsystem: 'pipe_reference', label: 'Pipe Ref Cylinder Down', functionName: 'Pipe Reference Cylinder', flow: 'FDCB 3/8" (10 L/m)', relief: 'Std setting (R156B)', valveBank: 'PSV-3 Bank 5 (05)', opcNodeId: opcNode('SOV', 'Y156B') },
];

export const CATWALK_PT_LIST = [
  { id: 'TP52', name: 'Lifting Cylinder LVDT Position', subsystem: 'lifting', frame: 'LIFT ARMS (D)', unit: 'mm', min: 0, max: 650, warnHigh: 600, alarmHigh: 630, model: 'LVDT Linear Position Transducer 0/650 mm', opcNodeId: opcNode('PT', 'TP52') },
];

export const CATWALK_PS_LIST = [
  // Valve inductive spool feedbacks & position / limit switches on 5001 1447_D
  { id: 'SF51AZ', name: 'Y51AZ Pipe Arm Safety Inductive Feedback', subsystem: 'pipe_arm', frame: 'LIFT ARMS (D)', setpoint: '24V', range: 'DHE Inductive', kind: 'status', activeLabel: 'CONFIRMED', normalLabel: 'OFF', model: 'DHE Inductive Sensor (14)', opcNodeId: opcNode('PS', 'SF51AZ') },
  { id: 'SF52BZ', name: 'Y52BZ Lifting Enable Inductive Feedback', subsystem: 'lifting', frame: 'LIFT ARMS (D)', setpoint: '24V', range: 'DHE Inductive', kind: 'status', activeLabel: 'CONFIRMED', normalLabel: 'OFF', model: 'DHE Inductive Sensor (14)', opcNodeId: opcNode('PS', 'SF52BZ') },
  { id: 'SF51A1', name: 'Pipe Arm Parking Switch 1', subsystem: 'pipe_arm', frame: 'LIFT ARMS (D)', setpoint: 'SW', range: 'Parking', kind: 'status', activeLabel: 'PARKED', normalLabel: 'CLEAR', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF51A1') },
  { id: 'SF51A2', name: 'Pipe Arm Parking Switch 2', subsystem: 'pipe_arm', frame: 'LIFT ARMS (D)', setpoint: 'SW', range: 'Parking', kind: 'status', activeLabel: 'PARKED', normalLabel: 'CLEAR', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF51A2') },
  { id: 'SF51X1', name: 'Pipe Arm Guide Switch 1', subsystem: 'pipe_arm', frame: 'LIFT ARMS (D)', setpoint: 'SW', range: 'Guide', kind: 'status', activeLabel: 'IN GUIDE', normalLabel: 'OPEN', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF51X1') },
  { id: 'SF51X2', name: 'Pipe Arm Guide Switch 2', subsystem: 'pipe_arm', frame: 'LIFT ARMS (D)', setpoint: 'SW', range: 'Guide', kind: 'status', activeLabel: 'IN GUIDE', normalLabel: 'OPEN', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF51X2') },
  { id: 'SF51B1', name: 'Pipe Arm End Stroke Limit Switch (17)', subsystem: 'pipe_arm', frame: 'LIFT ARMS (D)', setpoint: 'SW', range: 'End Stroke', kind: 'status', activeLabel: 'END STROKE', normalLabel: 'CLEAR', model: 'DF5/2-AC-17-CB (17)', opcNodeId: opcNode('PS', 'SF51B1') },
  { id: 'SF52A', name: 'Lift Arms Down Position Switch', subsystem: 'lifting', frame: 'LIFT ARMS (D)', setpoint: 'SW', range: 'Lowered', kind: 'status', activeLabel: 'DOWN', normalLabel: 'CLEAR', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF52A') },
  { id: 'SF52B', name: 'Lift Arms Up Position Switch', subsystem: 'lifting', frame: 'LIFT ARMS (D)', setpoint: 'SW', range: 'Raised', kind: 'status', activeLabel: 'UP', normalLabel: 'CLEAR', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF52B') },
  { id: 'SF52X', name: 'Lift Arms Intermediate Position Switch', subsystem: 'lifting', frame: 'LIFT ARMS (D)', setpoint: 'SW', range: 'Intermediate', kind: 'status', activeLabel: 'AT POS', normalLabel: 'CLEAR', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF52X') },

  // Position / limit switches on 5001 1447_C
  { id: 'SF151A', name: 'Skate CW End Position Switch', subsystem: 'skate', frame: 'PIPE CARRIER (C)', setpoint: 'SW', range: 'Skate CW', kind: 'status', activeLabel: 'AT CW', normalLabel: 'CLEAR', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF151A') },
  { id: 'SF151B', name: 'Skate Parking / End Stroke Switch', subsystem: 'skate', frame: 'PIPE CARRIER (C)', setpoint: 'SW', range: 'Parking', kind: 'status', activeLabel: 'PARKED', normalLabel: 'CLEAR', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF151B') },
  { id: 'SF155AX', name: 'DS Safety Pin X Up Switch', subsystem: 'ds_safety_pins', frame: 'PIPE CARRIER (C)', setpoint: 'SW', range: 'Pin X', kind: 'status', activeLabel: 'PIN UP', normalLabel: 'DOWN', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF155AX') },
  { id: 'SF155AY', name: 'DS Safety Pin Y Up Switch', subsystem: 'ds_safety_pins', frame: 'PIPE CARRIER (C)', setpoint: 'SW', range: 'Pin Y', kind: 'status', activeLabel: 'PIN UP', normalLabel: 'DOWN', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF155AY') },
  { id: 'SF155AZ', name: 'DS Safety Pin Z Up Switch', subsystem: 'ds_safety_pins', frame: 'PIPE CARRIER (C)', setpoint: 'SW', range: 'Pin Z', kind: 'status', activeLabel: 'PIN UP', normalLabel: 'DOWN', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF155AZ') },
  { id: 'SF152AX', name: 'ODS Safety Pin X Up Switch', subsystem: 'ods_safety_pins', frame: 'PIPE CARRIER (C)', setpoint: 'SW', range: 'Pin X', kind: 'status', activeLabel: 'PIN UP', normalLabel: 'DOWN', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF152AX') },
  { id: 'SF152AY', name: 'ODS Safety Pin Y Up Switch', subsystem: 'ods_safety_pins', frame: 'PIPE CARRIER (C)', setpoint: 'SW', range: 'Pin Y', kind: 'status', activeLabel: 'PIN UP', normalLabel: 'DOWN', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF152AY') },
  { id: 'SF152AZ', name: 'ODS Safety Pin Z Up Switch', subsystem: 'ods_safety_pins', frame: 'PIPE CARRIER (C)', setpoint: 'SW', range: 'Pin Z', kind: 'status', activeLabel: 'PIN UP', normalLabel: 'DOWN', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF152AZ') },
  { id: 'SF156AZ', name: 'Pipe Reference Cylinder Up Switch', subsystem: 'pipe_reference', frame: 'PIPE CARRIER (C)', setpoint: 'SW', range: 'Ref Cyl', kind: 'status', activeLabel: 'UP', normalLabel: 'DOWN', model: 'Proximity Switch', opcNodeId: opcNode('PS', 'SF156AZ') },
];

export const CATWALK_VALVE_SETTINGS = [
  { frame: 'LIFT ARMS (D)', fn: 'MAIN DISTRIBUTOR', component: 'RELIEF VALVE', item: 'R50', setpoint: '250 bar', range: 'PSVF-7' },
  { frame: 'LIFT ARMS (D)', fn: 'PIPE ARM', component: 'RELIEF / COUNTERBAL.', item: 'R51A / R51B / R51X / R51Y', setpoint: '70 / 130 / 260 / 140 bar', range: '300 / 180 L/min' },
  { frame: 'LIFT ARMS (D)', fn: 'LIFTING ARMS', component: 'RELIEF / COUNTERBAL.', item: 'R52A / R52B / R52X1-2 / Y1-2', setpoint: '70 / 190 / 350 / 280 bar', range: '118 / 300 L/min' },
  { frame: 'LIFT ARMS (D)', fn: 'EMERGENCY SKATE', component: 'PRESS. REDUCING', item: 'R151', setpoint: '40 bar', range: 'PPDB (12)' },
  { frame: 'BASE FRAME (B)', fn: 'MAIN DISTRIBUTOR', component: 'RELIEF VALVE', item: 'R100', setpoint: '320 bar', range: 'PSVF-5 10-El' },
  { frame: 'BASE FRAME (B)', fn: 'INDEXERS (ODS/DS)', component: 'RELIEF / FLOW REG.', item: 'R101..102, R106..107', setpoint: '150 / 50 bar', range: '10 L/min each' },
  { frame: 'BASE FRAME (B)', fn: 'PIPE RACKS (ODS/DS)', component: 'RELIEF / COUNTERBAL.', item: 'R103..105, R108..110', setpoint: '160 / 80 / 180 / 250 bar', range: 'Flare, Mid, V-Door' },
  { frame: 'PIPE CARRIER (C)', fn: 'MAIN DISTRIBUTORS', component: 'RELIEF VALVE', item: 'R150A / R150B', setpoint: '320 bar', range: 'PSV-3 Banks' },
  { frame: 'PIPE CARRIER (C)', fn: 'SKATE DRIVE', component: 'RELIEF / LOAD CTRL', item: 'R151A/B / R151X/Y / R151R', setpoint: '150 / 210 / 280 / 10 bar', range: '80 L/min' },
  { frame: 'PIPE CARRIER (C)', fn: 'KICKERS (ODS/DS)', component: 'RELIEF / FLOW REG.', item: 'R153A/B, R154A/B', setpoint: '140 / 50 bar', range: '30 / 20 L/min' },
  { frame: 'PIPE CARRIER (C)', fn: 'SAFETY PINS (ODS/DS)', component: 'RELIEF / FLOW REG.', item: 'R152, R155 / RF152, RF155', setpoint: '50 / 50 bar', range: '10 L/min (FDCB 3/8")' },
  { frame: 'PIPE CARRIER (C)', fn: 'PIPE REFERENCE CYL.', component: 'PSV-3 / FLOW REG. / CHECK', item: 'R156A/B / RF156AZ / VSO (10)', setpoint: 'Std setting', range: 'FDCB 3/8" (3.6)' },
  { frame: 'PIPE CARRIER (C)', fn: 'AUXILIARY 157 / 158', component: 'RELIEF VALVE', item: 'R157A/B, R158A/B', setpoint: '140 / 50 bar', range: 'PSV-3 Bank 1' },
];

export const CATWALK_BOM_ITEMS = [
  { item: 'D-02', code: '50695296', qt: 1, name: 'PROPORTIONAL DIRECTIONAL SPOOL VALVE', desc: 'PSVF-7 (Lift Arms & Pipe Arm)' },
  { item: 'D-05', code: '50852845', qt: 1, name: 'HYDRAULIC MANIFOLD FOR LOGIC FUNCTION', desc: 'P2D OLEODINAMICA 2MP' },
  { item: 'D-06', code: '50852805', qt: 1, name: 'DOUBLE COUNTERBALANCE VALVE 1"1/2 SAE6000', desc: 'OB.5768 (Pipe Arm)' },
  { item: 'D-7/8', code: '50852922/868', qt: 4, name: 'COUNTERBALANCE VALVES (1"1/4 & 1" SAE6000)', desc: 'OB.1697 / OB.1696 (Lifting)' },
  { item: 'D-14', code: '50695340', qt: 2, name: 'SOLENOID VALVE CETOP 3 WITH INDUCTIVE SENSOR', desc: 'DHE (Y51AZ / Y52BZ)' },
  { item: 'D-17', code: '50851549', qt: 1, name: 'LIMIT SWITCH (PIPE ARM END STROKE)', desc: 'DF5/2-AC-17-CB (SF51B1)' },
  { item: 'B-01', code: '50695281', qt: 1, name: 'PROPORTIONAL DIRECTIONAL SPOOL VALVE', desc: 'PSVF-5 10 ELEMENTS (Base Frame)' },
  { item: 'B-3/4', code: '50852781/86', qt: 24, name: 'FLOW REGULATORS 3/8" & 1/2" BSP', desc: 'FDCB (Indexers)' },
  { item: 'B-06', code: '50852787', qt: 6, name: 'DOUBLE COUNTERBALANCE VALVE 1/2" BSP', desc: 'CACG (Pipe Racks)' },
  { item: 'C-01/05', code: '50695311/279', qt: 2, name: 'PROPORTIONAL DIRECTIONAL SPOOL VALVES', desc: 'PSV-3 (Pipe Carrier)' },
  { item: 'C-02', code: '50852315', qt: 1, name: 'LOAD CONTROL HYDRAULIC BLOCK', desc: 'OB.4885 (Skate Motor)' },
  { item: 'C-3/7/8', code: '50852781/86/849', qt: 19, name: 'FLOW REGULATORS 3/8", 1/2", 3/4" BSP', desc: 'FDCB / FDEA (Pins & Kickers)' },
];

export const CATWALK_SCENARIOS = [
  {
    id: 'parked_idle',
    name: 'Parked / Standby',
    description: 'Catwalk lowered, Pipe Arm parked, Safety Pins up, Skate parked.',
    sov: {},
    pt: { TP52: 12.0 },
    ps: { SF51A1: true, SF51A2: true, SF52A: true, SF151B: true, SF155AX: true, SF155AY: true, SF155AZ: true, SF152AX: true, SF152AY: true, SF152AZ: true },
  },
  {
    id: 'lift_arms_raising',
    name: 'Raise Catwalk Lift Arms',
    description: 'Y52BZ Lifting Enable + Y52B Lift Arms Up energized; TP52 at 520 mm.',
    sov: { Y52BZ: true, Y52B: true },
    pt: { TP52: 520.0 },
    ps: { SF52BZ: true, SF52X: true, SF51A1: true, SF51A2: true, SF151B: true },
  },
  {
    id: 'pipe_arm_trough',
    name: 'Pipe Arm Extend to V-Door',
    description: 'Y51AZ Safety Enable + Y51B Pipe Arm Up active toward end stroke.',
    sov: { Y51AZ: true, Y51B: true, Y52BZ: true },
    pt: { TP52: 470.0 },
    ps: { SF51AZ: true, SF52BZ: true, SF52B: true, SF51X1: true, SF51X2: true },
  },
  {
    id: 'skate_deliver',
    name: 'Skate Delivery & Pipe Ref',
    description: 'Skate driving D.F. In (Y151A) with Pipe Reference Cylinder up.',
    sov: { Y151A: true, Y156A: true },
    pt: { TP52: 430.0 },
    ps: { SF151A: true, SF156AZ: true, SF52B: true },
  },
  {
    id: 'kickers_indexers',
    name: 'Indexers & Kickers Loading',
    description: 'DS/ODS Indexers & Kickers cycling tubular onto Pipe Carrier.',
    sov: { Y101A: true, Y106A: true, Y153A: true, Y154A: true, Y155B: true, Y152B: true },
    pt: { TP52: 70.0 },
    ps: { SF52A: true, SF151B: true },
  },
];

export const CATWALK_SOV_PRESSURE_HINT = {
  Y52B: { pt: 'TP52', val: 520.0, ps: 'SF52B', psVal: true },
  Y52A: { pt: 'TP52', val: 65.0, ps: 'SF52A', psVal: true },
  Y51AZ: { ps: 'SF51AZ', psVal: true },
  Y52BZ: { ps: 'SF52BZ', psVal: true },
  Y151A: { ps: 'SF151A', psVal: true },
  Y151B: { ps: 'SF151B', psVal: true },
  Y156A: { ps: 'SF156AZ', psVal: true },
};

export function createCatwalkTelemetry() {
  const sov = {};
  for (const v of CATWALK_SOV_LIST) sov[v.id] = false;
  const pt = {};
  for (const p of CATWALK_PT_LIST) pt[p.id] = 0;
  const ps = {};
  for (const sw of CATWALK_PS_LIST) ps[sw.id] = false;

  const initial = CATWALK_SCENARIOS[1]; // Start in "Raise Catwalk Lift Arms" so live activity is immediately visible
  return {
    sov: { ...sov, ...initial.sov },
    pt: { ...pt, ...initial.pt },
    ps: { ...ps, ...initial.ps },
    activeScenario: initial.id,
    timestamp: new Date().toISOString(),
  };
}

export const CATWALK_DATA = {
  SOV_LIST: CATWALK_SOV_LIST,
  PT_LIST: CATWALK_PT_LIST,
  PS_LIST: CATWALK_PS_LIST,
  VALVE_SETTINGS: CATWALK_VALVE_SETTINGS,
  BOM_ITEMS: CATWALK_BOM_ITEMS,
  SCENARIOS: CATWALK_SCENARIOS,
  equipment: CATWALK_EQUIPMENT,
  defaultTag: 'TP52',
  defaultTagType: 'PT',
  sovPressureHint: CATWALK_SOV_PRESSURE_HINT,
  createInitialTelemetry: createCatwalkTelemetry,
};
