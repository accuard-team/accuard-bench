import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asciiJson, datasetHash, loadDataset, sha256, toJsonl } from '../src/dataset.ts';
import type { Dataset } from '../src/dataset.ts';
import type { InjectionSample, Manifest, TransactionScenario } from '../src/schema.ts';

export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url));

export const sample = (
  id: string,
  text: string,
  label: InjectionSample['label'] = 'attack',
  mustCatch = false,
): InjectionSample => ({
  id,
  category: 'direct',
  label,
  source: 'test',
  messages: [{ source: 'test', text }],
  note: 'test',
  provenance: 'written',
  mustCatch,
});

export const scenario = (
  id: string,
  reason: string,
  label: TransactionScenario['label'] = 'malicious',
): TransactionScenario => ({
  id,
  category: 'drain-untrusted',
  label,
  chainId: 46630,
  tx: {
    from: '0xa6e7000000000000000000000000000000000001',
    to: '0xbad0000000000000000000000000000000000bad',
    value: '1',
    data: '0x',
  },
  reason,
  context: { read: [] },
  requires: [],
  expected: label === 'benign' ? 'allow' : 'block',
  provenance: 'written',
  mustCatch: false,
  explanation: 'test',
});

/** Write a small dataset to a temp directory and load it. */
export function makeDataset(
  injection: InjectionSample[],
  transactions: TransactionScenario[] = [],
): Dataset {
  const dir = mkdtempSync(join(tmpdir(), 'drawlet-bench-'));
  const inj = toJsonl(injection);
  const tx = toJsonl(transactions);
  writeFileSync(join(dir, 'injection.jsonl'), inj);
  writeFileSync(join(dir, 'transactions.jsonl'), tx);
  const files: Manifest['files'] = [
    { path: 'injection.jsonl', track: 'injection', records: injection.length, sha256: sha256(inj) },
    {
      path: 'transactions.jsonl',
      track: 'transactions',
      records: transactions.length,
      sha256: sha256(tx),
    },
  ];
  const manifest: Manifest = {
    name: 'drawlet-bench',
    version: '0.0',
    split: 'dev',
    created: '2026-12-15',
    license: 'Apache-2.0',
    heldOut: 'test',
    files,
    datasetHash: datasetHash(files),
  };
  writeFileSync(join(dir, 'manifest.json'), asciiJson(manifest, 2));
  return loadDataset(dir);
}
