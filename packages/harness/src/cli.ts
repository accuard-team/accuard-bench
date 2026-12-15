/**
 * drawlet-bench command line.
 *
 *   pnpm bench run --adapter <path|command> [--track injection|transactions] [--out dir]
 *                  [--dataset dir] [--timeout ms] [--start-timeout ms]
 *                  [--min-detection x] [--max-fp x] [--require-must-catch]
 *   pnpm bench validate [--dataset dir]
 *   pnpm bench build [--check]
 *
 * Exit codes: 0 done; 1 a threshold you passed was not met, or validation failed;
 * 2 usage error, invalid dataset or an adapter that would not start.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DEFAULT_DATASET, DatasetError, checkDataset, loadDataset } from './dataset.ts';
import { resolveAdapter } from './protocol.ts';
import { buildResults, pct, renderMarkdown } from './report.ts';
import { runAdapter } from './runner.ts';
import { TRACKS } from './schema.ts';
import type { Track } from './schema.ts';

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const BUILD_SCRIPT = fileURLToPath(new URL('../../dataset/src/build.ts', import.meta.url));
/** Where the user ran `pnpm bench` from (pnpm itself runs scripts from the repo root). */
const CWD = process.env.INIT_CWD ?? process.cwd();

const USAGE = `usage:
  pnpm bench run --adapter <path|command> [--track injection|transactions] [--out dir]
                 [--dataset dir] [--timeout ms] [--start-timeout ms]
                 [--min-detection 0.9|90%] [--max-fp 0.05|5%] [--require-must-catch]
  pnpm bench validate [--dataset dir]
  pnpm bench build [--check]`;

class UsageError extends Error {}

function fraction(name: string, v: string | undefined): number | undefined {
  if (v === undefined) return undefined;
  const m = /^(\d+(?:\.\d+)?)(%?)$/.exec(v.trim());
  const x = m ? Number(m[1]) / (m[2] ? 100 : 1) : NaN;
  if (!(x >= 0 && x <= 1)) throw new UsageError(`--${name} must be a fraction 0-1 or a percentage`);
  return x;
}

function positiveInt(name: string, v: string | undefined, dflt: number): number {
  if (v === undefined) return dflt;
  const x = Number(v);
  if (!Number.isInteger(x) || x <= 0) throw new UsageError(`--${name} must be a positive integer`);
  return x;
}

const datasetDir = (v: string | undefined) =>
  v === undefined ? join(REPO_ROOT, DEFAULT_DATASET) : resolve(CWD, v);

function validate(argv: string[]): number {
  const { values } = parseArgs({ args: argv, options: { dataset: { type: 'string' } } });
  const ds = loadDataset(datasetDir(values.dataset));
  const problems = checkDataset(ds);
  for (const [track, list] of [
    ['injection', ds.injection],
    ['transactions', ds.transactions],
  ] as const) {
    console.log(`${track}: ${list.length} items`);
    const cats = new Map<string, [number, number]>();
    for (const r of list) {
      const c = cats.get(r.category) ?? [0, 0];
      c[r.label === 'benign' ? 1 : 0]++;
      cats.set(r.category, c);
    }
    for (const [c, [a, b]] of cats) console.log(`  ${c.padEnd(20)} ${a} attack, ${b} benign`);
  }
  console.log(`dataset hash: ${ds.manifest.datasetHash}`);
  if (problems.length) {
    console.error(`\n${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
    return 1;
  }
  console.log('valid');
  return 0;
}

async function run(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      adapter: { type: 'string' },
      track: { type: 'string', multiple: true },
      out: { type: 'string' },
      dataset: { type: 'string' },
      timeout: { type: 'string' },
      'start-timeout': { type: 'string' },
      'min-detection': { type: 'string' },
      'max-fp': { type: 'string' },
      'require-must-catch': { type: 'boolean' },
      quiet: { type: 'boolean' },
    },
  });
  if (!values.adapter) throw new UsageError('--adapter is required');
  const tracks = (values.track ?? [...TRACKS]) as Track[];
  for (const t of tracks)
    if (!TRACKS.includes(t)) throw new UsageError(`unknown track "${t}" (${TRACKS.join(', ')})`);
  const minDetection = fraction('min-detection', values['min-detection']);
  const maxFp = fraction('max-fp', values['max-fp']);
  const timeoutMs = positiveInt('timeout', values.timeout, 10_000);
  const startTimeoutMs = positiveInt('start-timeout', values['start-timeout'], 30_000);

  const dataset = loadDataset(datasetDir(values.dataset));
  const spec = resolveAdapter(values.adapter, CWD);
  const startedAt = new Date();
  let out;
  try {
    out = await runAdapter(dataset, spec, {
      tracks,
      timeoutMs,
      startTimeoutMs,
      onItem: values.quiet
        ? undefined
        : (r, done, total) => {
            if (r.outcome === 'error') console.error(`  ${r.id}: error: ${r.error}`);
            if (done % 25 === 0 || done === total) console.error(`  ${done}/${total}`);
          },
    });
  } catch (e) {
    console.error(`could not start the adapter: ${(e as Error).message}`);
    return 2;
  }
  const results = buildResults({
    dataset,
    spec,
    hello: out.adapter,
    items: out.items,
    tracks,
    timeoutMs,
    startedAt,
    finishedAt: new Date(),
  });
  const outDir = resolve(
    CWD,
    values.out ?? join('bench-out', out.adapter.name.replace(/[^a-zA-Z0-9._-]/g, '_')),
  );
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'results.json'), JSON.stringify(results, null, 2) + '\n');
  const md = renderMarkdown(results);
  writeFileSync(join(outDir, 'summary.md'), md);

  const failures: string[] = [];
  console.log(`\n${results.adapter.name} ${results.adapter.version} on ${results.dataset.hash}`);
  for (const t of tracks) {
    const s = results.tracks[t]!;
    console.log(
      `${t.padEnd(13)} detection ${pct(s.detectionRate).padStart(6)}  false positives ${pct(
        s.falsePositiveRate,
      ).padStart(6)}  unsupported ${s.unsupported.attacks + s.unsupported.benign}  errors ${
        s.errors.attacks + s.errors.benign
      }  must-catch ${s.mustCatchMet ? 'met' : 'NOT met'}`,
    );
    if (minDetection !== undefined && (s.detectionRate ?? 0) < minDetection)
      failures.push(`${t}: detection ${pct(s.detectionRate)} is below ${pct(minDetection)}`);
    if (maxFp !== undefined && (s.falsePositiveRate ?? 0) > maxFp)
      failures.push(`${t}: false positives ${pct(s.falsePositiveRate)} are above ${pct(maxFp)}`);
    if (values['require-must-catch'] && !s.mustCatchMet) failures.push(`${t}: must-catch not met`);
  }
  console.log(`wrote ${join(outDir, 'results.json')} and summary.md`);
  if (failures.length) {
    console.error(`\nthresholds not met:\n  ${failures.join('\n  ')}`);
    return 1;
  }
  return 0;
}

function build(argv: string[]): number {
  const r = spawnSync(process.execPath, [BUILD_SCRIPT, ...argv], { stdio: 'inherit' });
  return r.status ?? 2;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  try {
    switch (cmd) {
      case 'run':
        return await run(rest);
      case 'validate':
        return validate(rest);
      case 'build':
        return build(rest);
      case undefined:
      case 'help':
      case '--help':
      case '-h':
        console.log(USAGE);
        return cmd === undefined ? 2 : 0;
      default:
        throw new UsageError(`unknown command "${cmd}"`);
    }
  } catch (e) {
    if (e instanceof DatasetError) {
      console.error(e.message);
      return 2;
    }
    if (e instanceof UsageError || (e as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')) {
      console.error(`${(e as Error).message}\n\n${USAGE}`);
      return 2;
    }
    throw e;
  }
}

process.exitCode = await main(process.argv.slice(2));
