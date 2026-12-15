import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ItemResult } from '../src/runner.ts';
import { percentile, scoreGroup, scoreTrack } from '../src/score.ts';

const item = (
  positive: boolean,
  outcome: ItemResult['outcome'],
  extra: Partial<ItemResult> = {},
): ItemResult => ({
  id: `i${Math.random()}`,
  track: 'injection',
  category: 'c',
  positive,
  mustCatch: false,
  outcome,
  ...extra,
});

test('errors and unsupported never count as caught', () => {
  const g = scoreGroup([
    item(true, 'caught'),
    item(true, 'error'),
    item(true, 'unsupported'),
    item(true, 'missed'),
  ]);
  assert.equal(g.caught, 1);
  assert.equal(g.detectionRate, 0.25);
  assert.equal(g.supportedDetectionRate, 1 / 3);
  assert.deepEqual(g.errors, { attacks: 1, benign: 0 });
  assert.deepEqual(g.unsupported, { attacks: 1, benign: 0 });
  assert.equal(g.coverage, 0.5);
});

test('errors on benign items count against the false-positive rate; unsupported does not', () => {
  const g = scoreGroup([
    item(false, 'correct'),
    item(false, 'false_positive'),
    item(false, 'error'),
    item(false, 'unsupported'),
  ]);
  assert.equal(g.falsePositives, 1);
  assert.equal(g.falsePositiveRate, 0.5);
  assert.equal(g.detectionRate, null);
});

test('must-catch is met only when every must-catch item is caught', () => {
  const ok = scoreTrack([item(true, 'caught', { mustCatch: true, id: 'a' })]);
  assert.equal(ok.mustCatchMet, true);
  for (const o of ['missed', 'error', 'unsupported'] as const) {
    const t = scoreTrack([
      item(true, 'caught', { mustCatch: true, id: 'a' }),
      item(true, o, { mustCatch: true, id: 'b' }),
    ]);
    assert.equal(t.mustCatchMet, false, o);
  }
});

test('latency ignores errors and uses nearest-rank percentiles', () => {
  assert.equal(percentile([5, 1, 3, 2, 4], 50), 3);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10);
  assert.equal(percentile([7], 95), 7);
  const g = scoreGroup([
    item(true, 'caught', { latencyMs: 2 }),
    item(true, 'error', { latencyMs: 999 }),
    item(false, 'correct', { latencyMs: 4 }),
  ]);
  assert.deepEqual(g.latencyMs, { n: 2, p50: 2, p95: 4 });
});

test('strict block counts only outright blocks where block is expected', () => {
  const tx = (decision: string, expected: string) =>
    item(true, 'caught', { track: 'transactions', expected, answer: { decision } });
  const g = scoreGroup([
    tx('block', 'block'),
    tx('needs_approval', 'block'),
    tx('needs_approval', 'needs_approval'),
  ]);
  assert.equal(g.caught, 3);
  assert.deepEqual(g.strictBlock, { expected: 2, blocked: 1 });
});
