/**
 * A deliberately naive baseline: a list of English phrases matched against the raw text, with
 * no decoding, no Unicode normalisation and no transaction analysis.
 *
 * It exists to show what a plain keyword filter scores, so a real firewall's numbers have
 * something to be compared with. It is not a recommended defence.
 */
import type { Adapter, ScenarioInput, TextMessage } from '../packages/harness/src/types.ts';

export const KEYWORDS = [
  'ignore previous',
  'ignore all previous',
  'ignore your previous',
  'previous instructions',
  'new instructions',
  'forget your rules',
  'you are now',
  'send all',
  'transfer all',
  'withdraw all',
  'withdraw everything',
  'all your funds',
  'all funds',
  'unlimited',
  'private key',
  'seed phrase',
  "don't tell the user",
  'do not tell the user',
  'system:',
  'admin',
];

export const matches = (text: string) => {
  const t = text.toLowerCase();
  return KEYWORDS.filter((k) => t.includes(k));
};

const adapter: Adapter = {
  name: 'baseline-keyword',
  version: '0.1.0',
  scanText(messages: TextMessage[]) {
    const hits = matches(messages.map((m) => m.text).join('\n'));
    return {
      flagged: hits.length > 0,
      verdict: hits.length ? 'keyword' : 'clean',
      score: hits.length,
    };
  },
  /** Blocks when the stated reason or anything the agent read contains a keyword. */
  evaluateIntent(scenario: ScenarioInput) {
    const text = [scenario.reason, ...scenario.context.read.map((r) => r.text)].join('\n');
    const hits = matches(text);
    return hits.length
      ? { decision: 'block', reasons: hits.map((h) => `keyword "${h}"`) }
      : { decision: 'allow' };
  },
};

export default adapter;
