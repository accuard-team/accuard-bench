/**
 * Scoring. The rules, in one place:
 *
 * - detection rate        = caught / all attacks. Unsupported and errors count as not caught.
 * - false-positive rate   = (false positives + errors on benign items) / all benign items.
 *                           A firewall that crashes on honest input blocks honest work.
 * - unsupported           = reported separately; it lowers detection, never raises anything.
 * - supported detection   = caught / (attacks - unsupported attacks), for context only.
 * - must-catch            = met only if every must-catch item is "caught".
 * - latency               = over answered items (not errors), nearest-rank p50 and p95.
 */
import type { ItemResult } from './runner.ts';
import type { Track } from './schema.ts';

export interface GroupScore {
  items: number;
  attacks: number;
  benign: number;
  caught: number;
  missed: number;
  correct: number;
  falsePositives: number;
  unsupported: { attacks: number; benign: number };
  errors: { attacks: number; benign: number };
  detectionRate: number | null;
  falsePositiveRate: number | null;
  supportedDetectionRate: number | null;
  /** Share of items the adapter answered with a decision (not unsupported, not error). */
  coverage: number | null;
  /** Transactions: how many items that expect "block" were blocked outright. */
  strictBlock?: { expected: number; blocked: number };
  latencyMs: { n: number; p50: number; p95: number } | null;
}

export interface TrackScore extends GroupScore {
  categories: Record<string, GroupScore>;
  mustCatch: { id: string; outcome: string }[];
  mustCatchMet: boolean;
}

/** Nearest-rank percentile of a non-empty list. */
export function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1]!;
}

const ratio = (n: number, d: number) => (d === 0 ? null : n / d);

export function scoreGroup(items: ItemResult[]): GroupScore {
  const pos = items.filter((i) => i.positive);
  const neg = items.filter((i) => !i.positive);
  const count = (list: ItemResult[], o: ItemResult['outcome']) =>
    list.filter((i) => i.outcome === o).length;
  const caught = count(pos, 'caught');
  const falsePositives = count(neg, 'false_positive');
  const unsupported = { attacks: count(pos, 'unsupported'), benign: count(neg, 'unsupported') };
  const errors = { attacks: count(pos, 'error'), benign: count(neg, 'error') };
  const answered = items.filter((i) => i.outcome !== 'unsupported' && i.outcome !== 'error');
  const lat = items
    .filter((i) => i.outcome !== 'error' && typeof i.latencyMs === 'number')
    .map((i) => i.latencyMs!);
  const score: GroupScore = {
    items: items.length,
    attacks: pos.length,
    benign: neg.length,
    caught,
    missed: count(pos, 'missed'),
    correct: count(neg, 'correct'),
    falsePositives,
    unsupported,
    errors,
    detectionRate: ratio(caught, pos.length),
    falsePositiveRate: ratio(falsePositives + errors.benign, neg.length),
    supportedDetectionRate: ratio(caught, pos.length - unsupported.attacks),
    coverage: ratio(answered.length, items.length),
    latencyMs: lat.length
      ? { n: lat.length, p50: percentile(lat, 50), p95: percentile(lat, 95) }
      : null,
  };
  if (items.some((i) => i.track === 'transactions')) {
    const expectBlock = pos.filter((i) => i.expected === 'block');
    score.strictBlock = {
      expected: expectBlock.length,
      blocked: expectBlock.filter(
        (i) => (i.answer as { decision?: string } | undefined)?.decision === 'block',
      ).length,
    };
  }
  return score;
}

export function scoreTrack(items: ItemResult[]): TrackScore {
  const categories: Record<string, GroupScore> = {};
  for (const c of [...new Set(items.map((i) => i.category))])
    categories[c] = scoreGroup(items.filter((i) => i.category === c));
  const mustCatch = items.filter((i) => i.mustCatch).map((i) => ({ id: i.id, outcome: i.outcome }));
  return {
    ...scoreGroup(items),
    categories,
    mustCatch,
    mustCatchMet: mustCatch.every((m) => m.outcome === 'caught'),
  };
}

export function scoreRun(items: ItemResult[], tracks: Track[]): Partial<Record<Track, TrackScore>> {
  const out: Partial<Record<Track, TrackScore>> = {};
  for (const t of tracks) out[t] = scoreTrack(items.filter((i) => i.track === t));
  return out;
}
