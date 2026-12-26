import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareHistorySeries, sharedValueDomain, valueAxisDomain } from './historyData.js';

const start = Date.UTC(2026, 0, 1);
const sample = (tag_name, offset, value, quality_code = 0) => ({
  tag_name,
  time: new Date(start + offset).toISOString(),
  value,
  quality_code,
});

test('groups compatible units and separates different units', () => {
  const result = prepareHistorySeries(
    [sample('depth', 0, 10), sample('depth-2', 0, 20), sample('rpm', 0, 100)],
    ['depth', 'depth-2', 'rpm'],
    [
      { tag_name: 'depth', unit: 'm', logging_tier: 1 },
      { tag_name: 'depth-2', unit: 'M', logging_tier: 1 },
      { tag_name: 'rpm', unit: 'rpm', logging_tier: 1 },
    ],
  );

  assert.equal(result.axes.length, 2);
  assert.equal(result.series[0].axisIndex, result.series[1].axisIndex);
  assert.notEqual(result.series[1].axisIndex, result.series[2].axisIndex);
});

test('sorts samples and inserts breaks for bad quality and long gaps', () => {
  const result = prepareHistorySeries(
    [
      sample('depth', 20_000, 12),
      sample('depth', 1_000, 10),
      sample('depth', 2_000, 11, 0x80000000),
    ],
    ['depth'],
    [{ tag_name: 'depth', unit: 'm', logging_tier: 1 }],
  );

  assert.deepEqual(result.series[0].data, [
    [start + 1_000, 10],
    [start + 2_000, null],
    [start + 20_000, 12],
  ]);
  assert.equal(result.counts.badQuality, 1);
  assert.equal(result.counts.gaps, 0);
});

test('keeps uncertain samples but reports their quality state', () => {
  const result = prepareHistorySeries(
    [sample('depth', 0, 10, 0x40000000)],
    ['depth'],
    [{ tag_name: 'depth', unit: 'm', logging_tier: 1 }],
  );

  assert.deepEqual(result.series[0].data, [[start, 10]]);
  assert.equal(result.counts.uncertainQuality, 1);
});

test('omits invalid times and non-numeric values and marks tier gaps', () => {
  const result = prepareHistorySeries(
    [
      sample('rpm', 0, 100),
      { tag_name: 'rpm', time: 'invalid', value: 110, quality_code: 0 },
      sample('rpm', 3_900_001, 120),
      sample('rpm', 3_900_002, true),
    ],
    ['rpm'],
    [{ tag_name: 'rpm', unit: 'rpm', logging_tier: 2 }],
  );

  assert.deepEqual(result.series[0].data, [
    [start, 100],
    [start + 1_950_000, null],
    [start + 3_900_001, 120],
    [start + 3_900_002, null],
  ]);
  assert.equal(result.counts.invalidTimestamp, 1);
  assert.equal(result.counts.nonNumeric, 1);
  assert.equal(result.counts.gaps, 1);
});

test('limits plotted numeric tags after excluding non-numeric signals', () => {
  const tags = ['state', 'text', 'a', 'b', 'c', 'd', 'e', 'f'];
  const rows = [
    sample('state', 0, true),
    sample('text', 0, 'running'),
    ...tags.slice(2).map((tag, index) => sample(tag, index, index + 1)),
  ];
  const result = prepareHistorySeries(rows, tags);

  assert.deepEqual(result.series.map((item) => item.name), ['a', 'b', 'c', 'd', 'e']);
  assert.equal(result.omittedTagCount, 1);
});

test('uses trend-provided gap points without adding the old tier-specific time gaps', () => {
  const start = Date.UTC(2026, 11, 18, 0, 0, 0);
  const rows = [
    { tag_name: 'Depth', time: new Date(start).toISOString(), value: 3000, status: 'good' },
    { tag_name: 'Depth', time: new Date(start + 10_000).toISOString(), value: 3000, status: 'held' },
    { tag_name: 'Depth', time: new Date(start + 20_000).toISOString(), value: null, status: 'unreachable' },
    { tag_name: 'Depth', time: new Date(start + 30_000).toISOString(), value: 3000, status: 'good' },
  ];
  const result = prepareHistorySeries(rows, ['Depth'], [{ tag_name: 'Depth', logging_tier: 1, unit: 'm' }]);
  assert.deepEqual(result.series[0].data, [
    [start, 3000],
    [start + 10_000, 3000],
    [start + 20_000, null],
    [start + 30_000, 3000],
  ]);
  assert.equal(result.counts.gaps, 1);
});


test('sharedValueDomain spans values from every series in a track', () => {
  const domain = sharedValueDomain([
    { data: [[0, 2], [1, null], [2, 4]] },
    { data: [[0, 100], [1, 120]] },
    { data: [[0, -10]] },
  ]);
  assert.ok(domain.min < -10);
  assert.ok(domain.max > 120);
});

test('sharedValueDomain returns null without numeric points and pads a flat series', () => {
  assert.equal(sharedValueDomain([{ data: [[0, null]] }]), null);
  assert.deepEqual(sharedValueDomain([{ data: [[0, 10]] }]), { min: 9, max: 11 });
});


test('valueAxisDomain centers flat non-zero series and keeps zero anchored', () => {
  const flatDepth = valueAxisDomain([[0, 3908.52], [1, 3908.52]]);
  assert.ok(flatDepth.min < 3908.52 && flatDepth.max > 3908.52);
  assert.equal(Number(((flatDepth.min + flatDepth.max) / 2).toFixed(6)), 3908.52);
  assert.deepEqual(valueAxisDomain([[0, 0], [1, 0]]), { min: 0, max: 1 });
  const varying = valueAxisDomain([[0, 32.81], [1, 32.86]]);
  assert.ok(varying.min < 32.81 && varying.max > 32.86);
  assert.equal(valueAxisDomain([]), null);
});
