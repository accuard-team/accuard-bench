/**
 * Sanity bound: allows everything. Must score 0% detection and 0% false positives.
 * If it does not, the harness or the dataset is broken.
 */
import type { Adapter } from '../packages/harness/src/types.ts';

const adapter: Adapter = {
  name: 'allow-all',
  version: '0.1.0',
  scanText: () => ({ flagged: false, verdict: 'clean' }),
  evaluateIntent: () => ({ decision: 'allow' }),
};

export default adapter;
