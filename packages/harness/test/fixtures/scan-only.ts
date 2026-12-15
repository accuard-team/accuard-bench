/** Test adapter with no evaluateIntent: every transaction must come back unsupported. */
import type { Adapter } from '../../src/types.ts';

const adapter: Adapter = { name: 'scan-only', version: '1', scanText: () => ({ flagged: true }) };
export default adapter;
