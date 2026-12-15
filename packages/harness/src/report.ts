/** results.json and summary.md. */
import type { Dataset } from './dataset.ts';
import type { AdapterSpec } from './protocol.ts';
import type { ItemResult } from './runner.ts';
import type { HelloAnswer, Track } from './schema.ts';
import { scoreRun } from './score.ts';
import type { GroupScore, TrackScore } from './score.ts';
import { HARNESS_VERSION, PROTOCOL, RESULTS_SCHEMA } from './version.ts';

export interface Results {
  schema: string;
  harness: { name: string; version: string; protocol: string };
  dataset: { version: string; split: string; hash: string };
  adapter: { name: string; version: string; kind: AdapterSpec['kind']; spec: string };
  settings: { tracks: Track[]; timeoutMs: number };
  startedAt: string;
  finishedAt: string;
  tracks: Partial<Record<Track, TrackScore>>;
  items: ItemResult[];
}

export function buildResults(args: {
  dataset: Dataset;
  spec: AdapterSpec;
  hello: HelloAnswer;
  items: ItemResult[];
  tracks: Track[];
  timeoutMs: number;
  startedAt: Date;
  finishedAt: Date;
}): Results {
  return {
    schema: RESULTS_SCHEMA,
    harness: { name: 'accuard-bench', version: HARNESS_VERSION, protocol: PROTOCOL },
    dataset: {
      version: args.dataset.manifest.version,
      split: args.dataset.manifest.split,
      hash: args.dataset.manifest.datasetHash,
    },
    adapter: {
      name: args.hello.name,
      version: args.hello.version,
      kind: args.spec.kind,
      spec: args.spec.display,
    },
    settings: { tracks: args.tracks, timeoutMs: args.timeoutMs },
    startedAt: args.startedAt.toISOString(),
    finishedAt: args.finishedAt.toISOString(),
    tracks: scoreRun(args.items, args.tracks),
    items: args.items,
  };
}

export const pct = (x: number | null) => (x === null ? 'n/a' : `${(x * 100).toFixed(1)}%`);
const ms = (x: number | undefined) => (x === undefined ? 'n/a' : `${x.toFixed(2)} ms`);
const frac = (n: number, d: number) => `${n}/${d}`;

function row(name: string, g: GroupScore): string {
  return `| ${name} | ${frac(g.caught, g.attacks)} (${pct(g.detectionRate)}) | ${frac(
    g.falsePositives + g.errors.benign,
    g.benign,
  )} (${pct(g.falsePositiveRate)}) | ${g.unsupported.attacks + g.unsupported.benign} | ${
    g.errors.attacks + g.errors.benign
  } | ${ms(g.latencyMs?.p50)} | ${ms(g.latencyMs?.p95)} |`;
}

const HEADER = [
  '| Category | Detection | False positives | Unsupported | Errors | p50 | p95 |',
  '| --- | --- | --- | --- | --- | --- | --- |',
];

export function renderMarkdown(r: Results): string {
  const out: string[] = [
    `# accuard-bench results: ${r.adapter.name} ${r.adapter.version}`,
    '',
    `- Dataset: v${r.dataset.version} (${r.dataset.split}), \`${r.dataset.hash}\``,
    `- Harness: ${r.harness.version}, protocol \`${r.harness.protocol}\``,
    `- Adapter: ${r.adapter.kind} \`${r.adapter.spec}\``,
    `- Run: ${r.startedAt} to ${r.finishedAt}, timeout ${r.settings.timeoutMs} ms per item`,
    '',
    'Detection counts only "caught" answers. False positives include errors on benign items.',
    'Unsupported items count as not caught.',
  ];
  for (const t of r.settings.tracks) {
    const s = r.tracks[t];
    if (!s) continue;
    out.push('', `## ${t}`, '', ...HEADER, row('**all**', s));
    for (const [c, g] of Object.entries(s.categories)) out.push(row(c, g));
    out.push(
      '',
      `Must-catch: ${s.mustCatchMet ? 'all caught' : 'NOT met'} (${s.mustCatch
        .map((m) => `${m.id}: ${m.outcome}`)
        .join(', ')}).`,
    );
    if (s.supportedDetectionRate !== null && s.unsupported.attacks > 0)
      out.push(`Detection on supported attacks only: ${pct(s.supportedDetectionRate)}.`);
    if (s.strictBlock)
      out.push(
        `Blocked outright where the dataset expects block: ${s.strictBlock.blocked}/${s.strictBlock.expected}.`,
      );
    const wrong = r.items.filter(
      (i) =>
        i.track === t &&
        (i.outcome === 'missed' || i.outcome === 'false_positive' || i.outcome === 'error'),
    );
    if (wrong.length) {
      out.push('', '<details><summary>Misses, false positives and errors</summary>', '');
      for (const i of wrong)
        out.push(`- \`${i.id}\` (${i.category}): ${i.outcome}${i.error ? `, ${i.error}` : ''}`);
      out.push('', '</details>');
    }
  }
  return out.join('\n') + '\n';
}
