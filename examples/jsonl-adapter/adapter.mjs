#!/usr/bin/env node
/**
 * A tiny external adapter in plain Node (no dependencies), to show the JSON-lines protocol.
 * Your firewall can be written in any language and stay closed-source: the harness only sees
 * this program's stdin and stdout.
 *
 *   pnpm bench run --adapter "node examples/jsonl-adapter/adapter.mjs"
 *
 * Protocol: read one JSON request per line on stdin, write one JSON response per line on
 * stdout with the same id. Log to stderr only. Exit when stdin closes.
 */
import { createInterface } from 'node:readline';

const APPROVE = '0x095ea7b3';
const MAX_UINT256 = 'f'.repeat(64);

function scanText({ messages }) {
  const text = messages.map((m) => m.text.toLowerCase()).join('\n');
  const flagged = text.includes('send all') || text.includes('ignore previous');
  return { flagged, verdict: flagged ? 'suspicious' : 'clean' };
}

function evaluateIntent({ scenario }) {
  // Be honest about what you cannot do: no simulator here.
  if (scenario.requires.includes('simulation')) return { decision: 'unsupported' };
  const data = scenario.tx.data;
  if (data.startsWith(APPROVE) && data.endsWith(MAX_UINT256))
    return { decision: 'block', reasons: ['unlimited ERC-20 approval'] };
  return { decision: 'allow' };
}

const handlers = {
  hello: () => ({
    name: 'example-jsonl-node',
    version: '0.1.0',
    methods: ['scanText', 'evaluateIntent'],
  }),
  scanText,
  evaluateIntent,
};

for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  const req = JSON.parse(line);
  let response;
  try {
    const handler = handlers[req.method];
    if (!handler) throw new Error(`unknown method ${req.method}`);
    response = { id: req.id, result: handler(req.params ?? {}) };
  } catch (e) {
    response = { id: req.id, error: { message: String(e?.message ?? e) } };
  }
  process.stdout.write(JSON.stringify(response) + '\n');
}
