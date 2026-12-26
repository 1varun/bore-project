import test from 'node:test';
import assert from 'node:assert/strict';
import { ageStatus, sampleStatus } from './format.js';

const ago = (milliseconds) => new Date(Date.now() - milliseconds).toISOString();

test('tier 1 data remains current across its five-minute heartbeat', () => {
  assert.equal(ageStatus({ observedAt: ago(4 * 60 * 1000) }, { logging_tier: 1 }).kind, 'good');
  assert.equal(ageStatus({ observedAt: ago(7 * 60 * 1000) }, { logging_tier: 1 }).kind, 'bad');
});

test('tier 2 data remains current across its fifteen-minute heartbeat', () => {
  assert.equal(ageStatus({ observedAt: ago(14 * 60 * 1000) }, { logging_tier: 2 }).kind, 'good');
  assert.equal(ageStatus({ observedAt: ago(17 * 60 * 1000) }, { logging_tier: 2 }).kind, 'bad');
});

test('good fresh samples are reported as live', () => {
  assert.deepEqual(sampleStatus({ observedAt: ago(60 * 1000), quality: 0 }, { logging_tier: 1 }), { text: 'Live', kind: 'good' });
});
