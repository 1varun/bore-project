import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLiveTelemetry } from './liveTelemetry.js';

const equipment = {
  SOV_LIST: [{ id: 'Y1', opcNodeId: 'ns=2;s=PCT100.SOV.Y1' }],
  PT_LIST: [{ id: 'SC1', opcNodeId: 'ns=2;s=PCT100.PT.SC1' }],
  PS_LIST: [
    { id: 'SP1', opcNodeId: 'ns=2;s=PCT100.PS.SP1' },
    { id: 'SP2', opcNodeId: 'ns=2;s=PCT100.PS.SP2' },
  ],
};

const bindings = {
  'ns=2;s=PCT100.SOV.Y1': 'PCT_TEST_Y1',
  'ns=2;s=PCT100.PT.SC1': 'PCT_TEST_SC1',
  'ns=2;s=PCT100.PS.SP1': 'PCT_TEST_SP1',
};

test('builds live telemetry from mapped samples and leaves unmapped inputs offline', () => {
  const live = buildLiveTelemetry(
    equipment,
    {
      PCT_TEST_Y1: { value: true, quality: 0 },
      PCT_TEST_SC1: { value: 182.4, quality: 0 },
      PCT_TEST_SP1: { value: false, quality: 0 },
    },
    bindings,
  );
  assert.equal(live.sov.Y1, true);
  assert.equal(live.pt.SC1, 182.4);
  assert.equal(live.ps.SP1, false);
  assert.equal(live.ps.SP2, false);
  assert.equal(live.meta.total, 4);
  assert.equal(live.meta.mapped, 3);
  assert.equal(live.meta.present, 3);
  assert.deepEqual(live.meta.missing, ['ns=2;s=PCT100.PS.SP2']);
});

test('rejects bad-quality samples and coerces numeric booleans', () => {
  const live = buildLiveTelemetry(
    equipment,
    {
      PCT_TEST_Y1: { value: 1, quality: 0 },
      PCT_TEST_SC1: { value: 9999, quality: 0x80000000 },
      PCT_TEST_SP1: { value: true, quality: 0 },
    },
    bindings,
  );
  assert.equal(live.sov.Y1, true);
  assert.equal(live.pt.SC1, 0);
  assert.equal(live.ps.SP1, true);
  assert.equal(live.meta.present, 2);
  assert.equal(live.meta.missing.includes('ns=2;s=PCT100.PT.SC1'), true);
});

import { PCT100_DATA, EQUIPMENT_CATALOG as PCT_CATALOG } from './data/pct100Schema.js';
import { CATWALK_DATA } from './data/catwalkSchema.js';
import { TOP_DRIVE_DATA } from './data/topDriveSchema.js';
import { ROTARY_TABLE_DATA } from './data/rotaryTableSchema.js';
import { AVPH_DATA, AVPH_BRAKE_DATA } from './data/avphSchema.js';
import { HYDRAULICS_TAG_BINDINGS, HYDRAULICS_UNMAPPED } from './tagBindings.js';

test('mapping manifest covers every schematic input exactly once', () => {
  const datasets = [
    PCT100_DATA, CATWALK_DATA, TOP_DRIVE_DATA, ROTARY_TABLE_DATA, AVPH_DATA, AVPH_BRAKE_DATA,
  ];
  const ids = [];
  for (const data of datasets) {
    for (const group of [data.SOV_LIST, data.PT_LIST, data.PS_LIST]) {
      for (const item of group || []) ids.push(item.opcNodeId);
    }
  }
  const unmapped = new Set(HYDRAULICS_UNMAPPED);
  const missing = ids.filter((id) => !(id in HYDRAULICS_TAG_BINDINGS) && !unmapped.has(id));
  assert.deepEqual(missing, []);
  assert.equal(new Set(ids).size, Object.keys(HYDRAULICS_TAG_BINDINGS).length + HYDRAULICS_UNMAPPED.length);
  assert.ok(PCT_CATALOG.length > 0);
});

test('inverts SP400 so the raw Filter-OK switch drives the schematic clogged state', () => {
  const filterEquipment = {
    SOV_LIST: [],
    PT_LIST: [],
    PS_LIST: [{ id: 'SP400', opcNodeId: 'ns=2;s=PCT100.PS.SP400' }],
  };
  const rawOk = buildLiveTelemetry(
    filterEquipment,
    { PCT_GENERAL_SP400: { value: true, quality: 0 } },
    HYDRAULICS_TAG_BINDINGS,
  );
  const rawClogged = buildLiveTelemetry(
    filterEquipment,
    { PCT_GENERAL_SP400: { value: false, quality: 0 } },
    HYDRAULICS_TAG_BINDINGS,
  );
  assert.equal(rawOk.ps.SP400, false);
  assert.equal(rawClogged.ps.SP400, true);
});

test('Y432B uses the Y432A live tag with the same boolean state', () => {
  const equipment = {
    SOV_LIST: [{ id: 'Y432B', opcNodeId: 'ns=2;s=PCT100.SOV.Y432B' }],
    PT_LIST: [],
    PS_LIST: [],
  };
  const rawTrue = buildLiveTelemetry(
    equipment,
    { PCT_TOOLJOINT_Y432A: { value: true, quality: 0 } },
    HYDRAULICS_TAG_BINDINGS,
  );
  const rawFalse = buildLiveTelemetry(
    equipment,
    { PCT_TOOLJOINT_Y432A: { value: false, quality: 0 } },
    HYDRAULICS_TAG_BINDINGS,
  );
  assert.equal(rawTrue.sov.Y432B, true);
  assert.equal(rawFalse.sov.Y432B, false);
});

test('SP30T and SL1S use confirmed inverted live boolean values', () => {
  const equipment = {
    SOV_LIST: [],
    PT_LIST: [],
    PS_LIST: [
      { id: 'SP30T', opcNodeId: 'ns=2;s=TOPDRIVE.PS.SP30T' },
      { id: 'SL1S', opcNodeId: 'ns=2;s=AVPH.PS.SL1S' },
    ],
  };
  const live = buildLiveTelemetry(equipment, {
    ETD_GENERAL_SP30T: { value: true, quality: 0 },
    VPH_HPU_SL1S: { value: true, quality: 0 },
  }, HYDRAULICS_TAG_BINDINGS);
  assert.equal(live.ps.SP30T, false);
  assert.equal(live.ps.SL1S, false);
});
