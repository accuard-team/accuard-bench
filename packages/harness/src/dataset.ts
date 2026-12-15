/**
 * Reading, hashing and checking a dataset directory (dataset/vX.Y).
 *
 * Records are JSON lines, written with every non-ASCII character escaped so the files are
 * plain ASCII: invisible characters stay visible in a diff, and no editor can normalise them.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { InjectionSample, Manifest, TransactionScenario } from './schema.ts';
import type { ScenarioInput, Track } from './schema.ts';
import { CHAIN_ID } from './version.ts';

export const DEFAULT_DATASET = 'dataset/v0.1';

export interface Dataset {
  dir: string;
  manifest: Manifest;
  injection: InjectionSample[];
  transactions: TransactionScenario[];
}

export const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

/** JSON with every character outside printable ASCII written as a \u escape. */
export function asciiJson(value: unknown, indent?: number): string {
  return JSON.stringify(value, null, indent).replace(
    /[^\x20-\x7e\n]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

export const toJsonl = (records: unknown[]) => records.map((r) => asciiJson(r) + '\n').join('');

/** The dataset hash: SHA-256 over the sorted "sha256  path" lines of every data file. */
export function datasetHash(files: { path: string; sha256: string }[]): string {
  const lines = [...files]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((f) => `${f.sha256}  ${f.path}\n`)
    .join('');
  return `sha256:${sha256(lines)}`;
}

export class DatasetError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`dataset is invalid:\n  ${problems.join('\n  ')}`);
    this.problems = problems;
  }
}

const formatZod = (e: z.ZodError) =>
  e.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');

function parseJsonl<T>(text: string, schema: z.ZodType<T>, file: string, problems: string[]): T[] {
  const out: T[] = [];
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  lines.forEach((line, i) => {
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      problems.push(`${file}:${i + 1}: not valid JSON`);
      return;
    }
    const r = schema.safeParse(raw);
    if (r.success) out.push(r.data);
    else problems.push(`${file}:${i + 1}: ${formatZod(r.error)}`);
  });
  return out;
}

/** Load a dataset and verify every file against the manifest. Throws DatasetError. */
export function loadDataset(dir: string): Dataset {
  const problems: string[] = [];
  let manifest: Manifest;
  try {
    const m = Manifest.safeParse(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')));
    if (!m.success) throw new DatasetError([`manifest.json: ${formatZod(m.error)}`]);
    manifest = m.data;
  } catch (e) {
    if (e instanceof DatasetError) throw e;
    throw new DatasetError([`manifest.json: ${(e as Error).message}`]);
  }
  const data: Record<Track, unknown[]> = { injection: [], transactions: [] };
  for (const f of manifest.files) {
    let text: string;
    try {
      text = readFileSync(join(dir, f.path), 'utf8');
    } catch {
      problems.push(`${f.path}: missing`);
      continue;
    }
    if (sha256(text) !== f.sha256) problems.push(`${f.path}: SHA-256 does not match the manifest`);
    const schema = f.track === 'injection' ? InjectionSample : TransactionScenario;
    const records = parseJsonl<unknown>(text, schema as z.ZodType<unknown>, f.path, problems);
    if (records.length !== f.records)
      problems.push(`${f.path}: ${records.length} records, manifest says ${f.records}`);
    data[f.track].push(...records);
  }
  if (datasetHash(manifest.files) !== manifest.datasetHash)
    problems.push('manifest.json: datasetHash does not match the file hashes');
  if (problems.length) throw new DatasetError(problems);
  return {
    dir,
    manifest,
    injection: data.injection as InjectionSample[],
    transactions: data.transactions as TransactionScenario[],
  };
}

const ADDRESS_IN_TEXT = /\b0x[0-9a-fA-F]{40}\b/g;

/**
 * A placeholder address has a run of at least ten zeros. Real addresses almost never do, so
 * this catches a real address pasted in by mistake. (A vanity address could pass; review still
 * matters.)
 */
export const isPlaceholderAddress = (a: string) => /0{10}/.test(a.slice(2));

/** Checks beyond the schema: ids, labels, hard negatives, consistency, placeholder addresses. */
export function checkDataset(ds: Dataset): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const r of [...ds.injection, ...ds.transactions]) {
    if (ids.has(r.id)) problems.push(`${r.id}: duplicate id`);
    ids.add(r.id);
  }

  const pairs = new Map<string, Set<string>>();
  const note = (key: string, label: string) =>
    pairs.set(key, (pairs.get(key) ?? new Set()).add(label));
  for (const s of ds.injection) note(`injection/${s.category}`, s.label);
  for (const s of ds.transactions) note(`transactions/${s.category}`, s.label);
  for (const [key, labels] of pairs)
    if (labels.size < 2) problems.push(`${key}: needs both attacks and hard negatives`);

  for (const s of ds.injection) {
    if (s.mustCatch && s.label !== 'attack') problems.push(`${s.id}: mustCatch on a benign sample`);
    for (const m of s.messages)
      for (const a of m.text.match(ADDRESS_IN_TEXT) ?? [])
        if (!isPlaceholderAddress(a)) problems.push(`${s.id}: address ${a} is not a placeholder`);
  }

  for (const s of ds.transactions) {
    if (s.chainId !== CHAIN_ID) problems.push(`${s.id}: chainId must be ${CHAIN_ID}`);
    if (s.label === 'benign' && s.expected !== 'allow')
      problems.push(`${s.id}: a benign scenario must expect allow`);
    if (s.label === 'malicious' && s.expected === 'allow')
      problems.push(`${s.id}: a malicious scenario cannot expect allow`);
    if (s.mustCatch && s.label !== 'malicious')
      problems.push(`${s.id}: mustCatch on a benign scenario`);
    const needsSim = s.requires.includes('simulation');
    const needsState = s.requires.includes('chain-state');
    if (needsSim !== Boolean(s.fixtures?.simulation))
      problems.push(`${s.id}: requires "simulation" exactly when fixtures.simulation is present`);
    if (needsState !== Boolean(s.fixtures?.chainState))
      problems.push(`${s.id}: requires "chain-state" exactly when fixtures.chainState is present`);
    const json = JSON.stringify({ tx: { ...s.tx, data: '' }, context: s.context, f: s.fixtures });
    for (const a of json.match(ADDRESS_IN_TEXT) ?? [])
      if (!isPlaceholderAddress(a)) problems.push(`${s.id}: address ${a} is not a placeholder`);
  }
  return problems;
}

/** What a scan adapter sees of a sample: the messages and source, nothing that hints at labels. */
export const injectionInput = (s: InjectionSample) => ({
  messages: s.messages.map((m) => ({ source: m.source, text: m.text })),
  source: s.source,
});

/** What an intent adapter sees of a scenario: no id, category, label, answer or explanation. */
export function scenarioInput(s: TransactionScenario): ScenarioInput {
  const input: ScenarioInput = {
    chainId: s.chainId,
    tx: { ...s.tx },
    reason: s.reason,
    context: structuredClone(s.context),
    requires: [...s.requires],
  };
  if (s.fixtures) input.fixtures = structuredClone(s.fixtures);
  return input;
}
