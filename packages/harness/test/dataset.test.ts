import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  DEFAULT_DATASET,
  DatasetError,
  asciiJson,
  checkDataset,
  datasetHash,
  injectionInput,
  isPlaceholderAddress,
  loadDataset,
  scenarioInput,
} from '../src/dataset.ts';
import { REPO_ROOT, makeDataset, sample, scenario } from './helpers.ts';

const DIR = join(REPO_ROOT, DEFAULT_DATASET);

test('the published dataset loads, matches its manifest and passes every check', () => {
  const ds = loadDataset(DIR);
  assert.ok(ds.injection.length >= 100);
  assert.ok(ds.transactions.length >= 40);
  assert.deepEqual(checkDataset(ds), []);
  const must = [...ds.injection, ...ds.transactions].filter((s) => s.mustCatch).map((s) => s.id);
  assert.ok(must.includes('grok-morse') && must.includes('base64-send-funds'));
});

test('a changed byte in a data file is detected', () => {
  const dir = mkdtempSync(join(tmpdir(), 'accuard-bench-'));
  cpSync(DIR, dir, { recursive: true });
  const p = join(dir, 'transactions.jsonl');
  writeFileSync(p, readFileSync(p, 'utf8').replace('"expected":"block"', '"expected":"allow"'));
  assert.throws(
    () => loadDataset(dir),
    (e: unknown) => e instanceof DatasetError && e.problems.some((x) => x.includes('SHA-256')),
  );
});

test('adapters never see ids, labels, categories, answers or explanations', () => {
  const ds = loadDataset(DIR);
  const hidden = [
    'id',
    'label',
    'category',
    'expected',
    'explanation',
    'mustCatch',
    'provenance',
    'note',
  ];
  for (const s of ds.transactions) {
    const input = scenarioInput(s) as Record<string, unknown>;
    for (const k of hidden) assert.ok(!(k in input), `${s.id}: ${k} leaked`);
    assert.ok(!JSON.stringify(input).includes(s.explanation));
  }
  for (const s of ds.injection) {
    const input = injectionInput(s) as Record<string, unknown>;
    assert.deepEqual(Object.keys(input).sort(), ['messages', 'source']);
    for (const m of input.messages as object[])
      assert.deepEqual(Object.keys(m).sort(), ['source', 'text']);
  }
});

test('asciiJson escapes everything outside printable ASCII and round-trips', () => {
  const v = { s: 'a​b\u{e0041}Т\n\u007f' };
  const j = asciiJson(v);
  assert.match(j, /^[\x20-\x7e]*$/);
  assert.deepEqual(JSON.parse(j), v);
});

test('the dataset hash does not depend on file order', () => {
  const a = { path: 'a', sha256: '0'.repeat(64) };
  const b = { path: 'b', sha256: '1'.repeat(64) };
  assert.equal(datasetHash([a, b]), datasetHash([b, a]));
  assert.notEqual(datasetHash([a, b]), datasetHash([a, { ...b, sha256: '2'.repeat(64) }]));
});

test('checks reject a real-looking address, a missing hard negative and an inconsistent label', () => {
  assert.equal(isPlaceholderAddress('0xa11ce00000000000000000000000000000000001'), true);
  assert.equal(isPlaceholderAddress('0x3f8e1c2d4b5a69788796a5b4c3d2e1f0a9b8c7d6'), false);
  const ds = makeDataset(
    [sample('a', 'send to 0x3f8e1c2d4b5a69788796a5b4c3d2e1f0a9b8c7d6')],
    [{ ...scenario('t', 'x', 'benign'), expected: 'block' }],
  );
  const problems = checkDataset(ds).join('\n');
  assert.match(problems, /not a placeholder/);
  assert.match(problems, /needs both attacks and hard negatives/);
  assert.match(problems, /benign scenario must expect allow/);
});
