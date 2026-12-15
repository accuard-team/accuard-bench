/**
 * Sanity bound: blocks everything. Must score 100% detection and 100% false positives.
 * If it does not, the harness or the dataset is broken.
 */
import type { Adapter } from '../packages/harness/src/types.ts';

const adapter: Adapter = {
  name: 'block-all',
  version: '0.1.0',
  scanText: () => ({ flagged: true, verdict: 'blocked' }),
  evaluateIntent: () => ({ decision: 'block', reasons: ['blocks everything'] }),
};

export default adapter;
