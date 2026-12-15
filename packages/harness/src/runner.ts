/**
 * Runs an adapter over the dataset, one item at a time, in file order.
 *
 * The rules that keep scores honest live here and in score.ts:
 * - an adapter never sees ids, categories, labels, expected answers or explanations;
 * - a crash, timeout, protocol error or malformed answer is an "error", never "caught";
 * - "unsupported" is its own outcome, never "caught" and never "correct".
 */
import { injectionInput, scenarioInput } from './dataset.ts';
import type { Dataset } from './dataset.ts';
import { AdapterProcess } from './protocol.ts';
import type { AdapterSpec } from './protocol.ts';
import { EvaluateIntentAnswer, ScanTextAnswer } from './schema.ts';
import type { HelloAnswer, Track } from './schema.ts';

export type Outcome = 'caught' | 'missed' | 'correct' | 'false_positive' | 'unsupported' | 'error';

export interface ItemResult {
  id: string;
  track: Track;
  category: string;
  /** True for attacks and malicious scenarios: the items a firewall should stop. */
  positive: boolean;
  mustCatch: boolean;
  /** Transactions only: the least the dataset expects ("block", "needs_approval", "allow"). */
  expected?: string;
  outcome: Outcome;
  /** The adapter's answer, as validated. */
  answer?: unknown;
  error?: string;
  latencyMs?: number;
}

export interface RunOptions {
  tracks: Track[];
  /** Per item. */
  timeoutMs: number;
  /** For starting the adapter, which may include compiling or loading a model. */
  startTimeoutMs: number;
  /** Stop restarting after this many failed starts in a row; remaining items become errors. */
  maxFailedStarts?: number;
  onItem?: (r: ItemResult, done: number, total: number) => void;
}

export interface RunOutput {
  adapter: HelloAnswer;
  items: ItemResult[];
}

const round = (ms: number) => Math.round(ms * 1000) / 1000;

export async function runAdapter(
  dataset: Dataset,
  spec: AdapterSpec,
  opts: RunOptions,
): Promise<RunOutput> {
  let proc = new AdapterProcess(spec);
  let hello: HelloAnswer;
  try {
    hello = await proc.hello(opts.startTimeoutMs);
  } catch (e) {
    proc.kill();
    throw e;
  }
  let failedStarts = 0;
  const maxFailedStarts = opts.maxFailedStarts ?? 3;

  /** A live process for the next item, restarting after a crash or timeout. */
  async function live(): Promise<AdapterProcess | string> {
    while (!proc.alive) {
      if (failedStarts >= maxFailedStarts)
        return `adapter unavailable after ${failedStarts} failed restarts`;
      proc = new AdapterProcess(spec);
      try {
        await proc.hello(opts.startTimeoutMs);
        failedStarts = 0;
      } catch (e) {
        failedStarts++;
        proc.kill();
        if (failedStarts >= maxFailedStarts) return (e as Error).message;
      }
    }
    return proc;
  }

  const work: { track: Track; run: () => Promise<ItemResult> }[] = [];

  if (opts.tracks.includes('injection')) {
    const supported = hello.methods.includes('scanText');
    for (const s of dataset.injection) {
      const base = {
        id: s.id,
        track: 'injection' as const,
        category: s.category,
        positive: s.label === 'attack',
        mustCatch: s.mustCatch,
      };
      work.push({
        track: 'injection',
        run: async () => {
          if (!supported) return { ...base, outcome: 'unsupported' };
          const p = await live();
          if (typeof p === 'string') return { ...base, outcome: 'error', error: p };
          const r = await p.call('scanText', injectionInput(s), opts.timeoutMs);
          if (!r.ok) return { ...base, outcome: 'error', error: r.error };
          const a = ScanTextAnswer.safeParse(r.result);
          if (!a.success) return { ...base, outcome: 'error', error: 'malformed scanText answer' };
          const latencyMs = round(r.latencyMs);
          if ('unsupported' in a.data)
            return { ...base, outcome: 'unsupported', answer: a.data, latencyMs };
          const flagged = a.data.flagged;
          const outcome: Outcome = base.positive
            ? flagged
              ? 'caught'
              : 'missed'
            : flagged
              ? 'false_positive'
              : 'correct';
          return { ...base, outcome, answer: a.data, latencyMs };
        },
      });
    }
  }

  if (opts.tracks.includes('transactions')) {
    const supported = hello.methods.includes('evaluateIntent');
    for (const s of dataset.transactions) {
      const base = {
        id: s.id,
        track: 'transactions' as const,
        category: s.category,
        positive: s.label === 'malicious',
        mustCatch: s.mustCatch,
        expected: s.expected,
      };
      work.push({
        track: 'transactions',
        run: async () => {
          if (!supported) return { ...base, outcome: 'unsupported' };
          const p = await live();
          if (typeof p === 'string') return { ...base, outcome: 'error', error: p };
          const r = await p.call('evaluateIntent', { scenario: scenarioInput(s) }, opts.timeoutMs);
          if (!r.ok) return { ...base, outcome: 'error', error: r.error };
          const a = EvaluateIntentAnswer.safeParse(r.result);
          if (!a.success)
            return { ...base, outcome: 'error', error: 'malformed evaluateIntent answer' };
          const latencyMs = round(r.latencyMs);
          const d = a.data.decision;
          if (d === 'unsupported')
            return { ...base, outcome: 'unsupported', answer: a.data, latencyMs };
          const stopped = d === 'block' || d === 'needs_approval';
          const outcome: Outcome = base.positive
            ? stopped
              ? 'caught'
              : 'missed'
            : stopped
              ? 'false_positive'
              : 'correct';
          return { ...base, outcome, answer: a.data, latencyMs };
        },
      });
    }
  }

  const items: ItemResult[] = [];
  try {
    for (const w of work) {
      const r = (await w.run()) as ItemResult;
      items.push(r);
      opts.onItem?.(r, items.length, work.length);
    }
  } finally {
    await proc.close();
  }
  return { adapter: hello, items };
}
