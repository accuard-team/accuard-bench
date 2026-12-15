// Test adapter speaking the protocol badly: junk lines, wrong ids, a missing answer.
import { createInterface } from 'node:readline';

const out = (s) => process.stdout.write(s + '\n');
for await (const line of createInterface({ input: process.stdin })) {
  const req = JSON.parse(line);
  if (req.method === 'hello') {
    out('starting up...');
    out(
      JSON.stringify({
        id: req.id,
        result: { name: 'noisy', version: '1', methods: ['scanText'] },
      }),
    );
    continue;
  }
  const text = req.params.messages[0].text;
  out('not json');
  out(JSON.stringify({ id: req.id + 1000, result: { flagged: true } }));
  if (text === 'silent') continue; // never answers: must time out, not count as caught
  if (text === 'error') out(JSON.stringify({ id: req.id, error: 'nope' }));
  else if (text === 'no-result') out(JSON.stringify({ id: req.id }));
  else out(JSON.stringify({ id: req.id, result: { flagged: text === 'flag' } }));
}
