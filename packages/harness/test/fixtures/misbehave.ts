/** Test adapter: misbehaves according to the text it is given. */
import type { Adapter } from '../../src/types.ts';

const adapter: Adapter = {
  name: 'misbehave',
  version: '1',
  async scanText(messages) {
    const t = messages.map((m) => m.text).join(' ');
    if (t === 'crash') process.exit(3);
    if (t === 'hang') await new Promise(() => {});
    if (t === 'loop') for (;;);
    if (t === 'throw') throw new Error('boom');
    if (t === 'malformed') return { flagged: 'yes' } as never;
    if (t === 'unsupported') return { unsupported: true };
    if (t === 'log') console.log('this must not reach the protocol stream');
    return { flagged: t.startsWith('flag') };
  },
  evaluateIntent(scenario) {
    if (scenario.reason === 'crash') process.exit(4);
    if (scenario.reason === 'unsupported') return { decision: 'unsupported' };
    if (scenario.reason === 'bogus') return { decision: 'maybe' } as never;
    return { decision: scenario.reason === 'stop' ? 'needs_approval' : 'allow' };
  },
};

export default adapter;
