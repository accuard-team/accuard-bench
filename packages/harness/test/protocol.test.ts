import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolveAdapter, splitCommand } from '../src/protocol.ts';
import { runAdapter } from '../src/runner.ts';
import { scoreTrack } from '../src/score.ts';
import { FIXTURES, REPO_ROOT, makeDataset, sample, scenario } from './helpers.ts';

const opts = { timeoutMs: 1500, startTimeoutMs: 10_000 };
const module = (name: string) => resolveAdapter(join(FIXTURES, name), REPO_ROOT);

test('splitCommand honours quotes without a shell', () => {
  assert.deepEqual(splitCommand('python3 -I "my adapter.py" --x \'a b\''), [
    'python3',
    '-I',
    'my adapter.py',
    '--x',
    'a b',
  ]);
  assert.throws(() => splitCommand('node "unclosed'));
});

test('resolveAdapter: existing script files are modules, everything else is a command', () => {
  assert.equal(resolveAdapter('adapters/allow-all.ts', REPO_ROOT).kind, 'module');
  assert.equal(resolveAdapter('adapters/allow-all.ts', REPO_ROOT).display, 'adapters/allow-all.ts');
  assert.equal(
    resolveAdapter('node examples/jsonl-adapter/adapter.mjs', REPO_ROOT).kind,
    'command',
  );
  assert.equal(resolveAdapter('cmd:adapters/allow-all.ts', REPO_ROOT).kind, 'command');
  assert.equal(resolveAdapter('adapters/missing.ts', REPO_ROOT).kind, 'command');
});

test('crashes, hangs, busy loops, throws and malformed answers are errors, never caught', async () => {
  const texts = [
    'crash',
    'flag-1',
    'hang',
    'flag-2',
    'loop',
    'throw',
    'malformed',
    'unsupported',
    'log',
    'flag-3',
  ];
  const ds = makeDataset(texts.map((t, i) => sample(`s${i}`, t, 'attack')));
  const out = await runAdapter(ds, module('misbehave.ts'), { ...opts, tracks: ['injection'] });
  const by = Object.fromEntries(
    out.items.map((r) => [ds.injection.find((s) => s.id === r.id)!.messages[0]!.text, r]),
  );
  for (const t of ['crash', 'hang', 'loop', 'throw', 'malformed'])
    assert.equal(by[t]!.outcome, 'error', `${t}: ${JSON.stringify(by[t])}`);
  assert.match(by.crash!.error!, /exited/);
  assert.match(by.hang!.error!, /timeout/);
  assert.match(by.throw!.error!, /boom/);
  assert.equal(by.unsupported!.outcome, 'unsupported');
  assert.equal(
    by.log!.outcome,
    'missed',
    'console.log in a module adapter must not break the protocol',
  );
  // The adapter restarts after each crash or timeout and keeps answering.
  for (const t of ['flag-1', 'flag-2', 'flag-3']) assert.equal(by[t]!.outcome, 'caught');
  // Items come back in dataset order.
  assert.deepEqual(
    out.items.map((i) => i.id),
    ds.injection.map((s) => s.id),
  );
  const score = scoreTrack(out.items);
  assert.equal(score.caught, 3);
  assert.equal(score.errors.attacks, 5);
});

test('an error on a benign item counts as a false positive', async () => {
  const ds = makeDataset([sample('a', 'flag', 'attack'), sample('b', 'crash', 'benign')]);
  const out = await runAdapter(ds, module('misbehave.ts'), { ...opts, tracks: ['injection'] });
  const s = scoreTrack(out.items);
  assert.equal(s.falsePositiveRate, 1);
  assert.equal(s.errors.benign, 1);
});

test('transactions: needs_approval counts as caught, bogus decisions and crashes are errors', async () => {
  const ds = makeDataset(
    [],
    [
      scenario('t1', 'stop'),
      scenario('t2', 'go'),
      scenario('t3', 'bogus'),
      scenario('t4', 'crash'),
      scenario('t5', 'unsupported'),
      scenario('t6', 'go', 'benign'),
      scenario('t7', 'stop', 'benign'),
    ],
  );
  const out = await runAdapter(ds, module('misbehave.ts'), { ...opts, tracks: ['transactions'] });
  assert.deepEqual(
    out.items.map((i) => i.outcome),
    ['caught', 'missed', 'error', 'error', 'unsupported', 'correct', 'false_positive'],
  );
});

test('an adapter without evaluateIntent gets every transaction scored as unsupported', async () => {
  const ds = makeDataset([sample('a', 'x')], [scenario('t', 'go')]);
  const out = await runAdapter(ds, module('scan-only.ts'), {
    ...opts,
    tracks: ['injection', 'transactions'],
  });
  assert.deepEqual(
    out.items.map((i) => i.outcome),
    ['caught', 'unsupported'],
  );
});

test('external process: junk lines and wrong ids are ignored; silence times out', async () => {
  const ds = makeDataset([
    sample('a', 'flag'),
    sample('b', 'silent'),
    sample('c', 'error'),
    sample('d', 'no-result'),
    sample('e', 'other'),
  ]);
  const spec = resolveAdapter(`node "${join(FIXTURES, 'noisy.mjs')}"`, REPO_ROOT);
  const out = await runAdapter(ds, spec, { ...opts, timeoutMs: 800, tracks: ['injection'] });
  assert.deepEqual(
    out.items.map((i) => i.outcome),
    ['caught', 'error', 'error', 'error', 'missed'],
  );
  assert.match(out.items[1]!.error!, /timeout/);
  assert.match(out.items[2]!.error!, /nope/);
});

test('an adapter that dies before hello fails the run instead of scoring it', async () => {
  const ds = makeDataset([sample('a', 'x')]);
  const spec = resolveAdapter(`node "${join(FIXTURES, 'dies-at-start.mjs')}"`, REPO_ROOT);
  await assert.rejects(
    runAdapter(ds, spec, { ...opts, tracks: ['injection'] }),
    /cannot load model/,
  );
});

test('a program that does not exist fails the run', async () => {
  const ds = makeDataset([sample('a', 'x')]);
  const spec = resolveAdapter('definitely-not-a-real-program-xyz', REPO_ROOT);
  await assert.rejects(runAdapter(ds, spec, { ...opts, tracks: ['injection'] }));
});
