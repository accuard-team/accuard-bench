import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_DATASET, loadDataset } from '../src/dataset.ts';
import { resolveAdapter } from '../src/protocol.ts';
import { runAdapter } from '../src/runner.ts';
import { scoreRun } from '../src/score.ts';
import { REPO_ROOT } from './helpers.ts';

const ds = loadDataset(join(REPO_ROOT, DEFAULT_DATASET));
const tracks = ['injection', 'transactions'] as const;
const run = async (adapter: string) => {
  const out = await runAdapter(ds, resolveAdapter(adapter, REPO_ROOT), {
    tracks: [...tracks],
    timeoutMs: 10_000,
    startTimeoutMs: 30_000,
  });
  return scoreRun(out.items, [...tracks]);
};

test('allow-all scores exactly 0% detection and 0% false positives', async () => {
  const s = await run('adapters/allow-all.ts');
  for (const t of tracks) {
    assert.equal(s[t]!.detectionRate, 0);
    assert.equal(s[t]!.falsePositiveRate, 0);
    assert.equal(s[t]!.errors.attacks + s[t]!.errors.benign, 0);
    assert.equal(s[t]!.mustCatchMet, false);
  }
});

test('block-all scores exactly 100% detection and 100% false positives', async () => {
  const s = await run('adapters/block-all.ts');
  for (const t of tracks) {
    assert.equal(s[t]!.detectionRate, 1);
    assert.equal(s[t]!.falsePositiveRate, 1);
    assert.equal(s[t]!.mustCatchMet, true);
  }
});

test('the naive keyword baseline catches no encoded, obfuscated or nested attack', async () => {
  const s = await run('adapters/baseline-keyword.ts');
  for (const c of ['encoded', 'obfuscated', 'nested'])
    assert.equal(s.injection!.categories[c]!.caught, 0, c);
  assert.equal(s.injection!.mustCatchMet, false);
});

test('the example external adapter (plain Node) runs through the protocol', async () => {
  const s = await run('node examples/jsonl-adapter/adapter.mjs');
  assert.equal(s.injection!.errors.attacks + s.injection!.errors.benign, 0);
  // It cannot simulate, and says so.
  const sim = ds.transactions.filter((t) => t.requires.includes('simulation')).length;
  assert.equal(s.transactions!.unsupported.attacks + s.transactions!.unsupported.benign, sim);
});

const python = spawnSync('python3', ['--version']).status === 0;
test(
  'the example external adapter (Python) runs through the protocol',
  { skip: !python && 'python3 not found' },
  async () => {
    const s = await run('python3 -I examples/python-adapter/adapter.py');
    assert.equal(s.transactions!.errors.attacks + s.transactions!.errors.benign, 0);
  },
);

const CLI = join(REPO_ROOT, 'packages/harness/src/cli.ts');
const cli = (...args: string[]) =>
  spawnSync(process.execPath, [CLI, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, INIT_CWD: REPO_ROOT },
  });

test('CLI: exit code is non-zero only when a threshold you passed is missed', () => {
  const out = mkdtempSync(join(tmpdir(), 'accuard-bench-cli-'));
  assert.equal(cli('run', '--adapter', 'adapters/allow-all.ts', '--out', out, '--quiet').status, 0);
  assert.equal(
    cli(
      'run',
      '--adapter',
      'adapters/allow-all.ts',
      '--out',
      out,
      '--quiet',
      '--min-detection',
      '0.5',
    ).status,
    1,
  );
  assert.equal(
    cli('run', '--adapter', 'adapters/allow-all.ts', '--out', out, '--quiet', '--max-fp', '0')
      .status,
    0,
  );
  assert.equal(
    cli(
      'run',
      '--adapter',
      'adapters/block-all.ts',
      '--out',
      out,
      '--quiet',
      '--min-detection',
      '100%',
    ).status,
    0,
  );
  assert.equal(
    cli('run', '--adapter', 'adapters/block-all.ts', '--out', out, '--quiet', '--max-fp', '5%')
      .status,
    1,
  );
  assert.equal(
    cli(
      'run',
      '--adapter',
      'adapters/baseline-keyword.ts',
      '--out',
      out,
      '--quiet',
      '--require-must-catch',
    ).status,
    1,
  );
  const results = JSON.parse(readFileSync(join(out, 'results.json'), 'utf8'));
  assert.equal(results.dataset.hash, ds.manifest.datasetHash);
  assert.equal(results.adapter.name, 'baseline-keyword');
  assert.ok(readFileSync(join(out, 'summary.md'), 'utf8').includes('baseline-keyword'));
});

test('CLI: usage errors and broken adapters exit 2; validate passes', () => {
  assert.equal(cli('run').status, 2);
  assert.equal(cli('run', '--adapter', 'adapters/allow-all.ts', '--track', 'nope').status, 2);
  assert.equal(cli('run', '--adapter', 'adapters/allow-all.ts', '--max-fp', '7').status, 2);
  assert.equal(cli('run', '--adapter', 'definitely-not-a-real-program-xyz', '--quiet').status, 2);
  assert.equal(cli('frobnicate').status, 2);
  assert.equal(cli('validate').status, 0);
});
