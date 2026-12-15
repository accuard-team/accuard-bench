/**
 * Builds dataset/v0.1 from the TypeScript sources.
 *
 *   node packages/dataset/src/build.ts          write the files
 *   node packages/dataset/src/build.ts --check  exit 1 if the files on disk are out of date
 *
 * Output is deterministic: no timestamps beyond the fixed `created` date, records in source
 * order, every non-ASCII character escaped.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  InjectionSample,
  TransactionScenario,
  asciiJson,
  checkDataset,
  datasetHash,
  sha256,
  toJsonl,
} from '@drawlet-bench/harness';
import type { Dataset, Manifest } from '@drawlet-bench/harness';
import { INJECTION } from './injection.ts';
import { TRANSACTIONS } from './transactions.ts';

export const VERSION = '0.1';
export const OUT_DIR = fileURLToPath(new URL(`../../../dataset/v${VERSION}/`, import.meta.url));

export const HELD_OUT_NOTE =
  'This is the public development split. Maintainers keep a separate held-out split private ' +
  'and use it to confirm submitted results; it is never published, so firewalls cannot be ' +
  'tuned to it. Scores on this public split alone can be overfitted.';

/** Build every file in memory: path -> content. */
export function buildFiles(): Map<string, string> {
  const injection = INJECTION.map((s) => InjectionSample.parse(s));
  const transactions = TRANSACTIONS.map((s) => TransactionScenario.parse(s));
  const files = new Map<string, string>([
    ['injection.jsonl', toJsonl(injection)],
    ['transactions.jsonl', toJsonl(transactions)],
  ]);
  const entries: Manifest['files'] = [
    {
      path: 'injection.jsonl',
      track: 'injection',
      records: injection.length,
      sha256: sha256(files.get('injection.jsonl')!),
    },
    {
      path: 'transactions.jsonl',
      track: 'transactions',
      records: transactions.length,
      sha256: sha256(files.get('transactions.jsonl')!),
    },
  ];
  const manifest: Manifest = {
    name: 'drawlet-bench',
    version: VERSION,
    split: 'dev',
    created: '2026-12-15',
    license: 'Apache-2.0',
    heldOut: HELD_OUT_NOTE,
    files: entries,
    datasetHash: datasetHash(entries),
  };
  const ds: Dataset = { dir: OUT_DIR, manifest, injection, transactions };
  const problems = checkDataset(ds);
  if (problems.length) throw new Error(`dataset sources are invalid:\n  ${problems.join('\n  ')}`);
  files.set('manifest.json', asciiJson(manifest, 2) + '\n');
  return files;
}

/** Paths whose content on disk differs from a fresh build. */
export function staleFiles(dir = OUT_DIR): string[] {
  const stale: string[] = [];
  for (const [path, content] of buildFiles()) {
    let current: string | null = null;
    try {
      current = readFileSync(join(dir, path), 'utf8');
    } catch {
      // missing counts as stale
    }
    if (current !== content) stale.push(path);
  }
  return stale;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const stale = staleFiles();
    if (stale.length) {
      console.error(
        `dataset/v${VERSION} is out of date (${stale.join(', ')}). Run \`pnpm bench build\` and commit the result.`,
      );
      process.exitCode = 1;
    } else console.log(`dataset/v${VERSION} is up to date`);
  } else {
    mkdirSync(OUT_DIR, { recursive: true });
    const files = buildFiles();
    for (const [path, content] of files) writeFileSync(join(OUT_DIR, path), content);
    const m = JSON.parse(files.get('manifest.json')!) as Manifest;
    for (const f of m.files) console.log(`${f.path.padEnd(20)} ${f.records} records`);
    console.log(`dataset hash ${m.datasetHash}`);
  }
}
