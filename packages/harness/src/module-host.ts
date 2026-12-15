/**
 * Runs a TypeScript or JavaScript adapter module behind the JSON-lines protocol, so module
 * adapters get the same timeouts and crash isolation as external programs.
 *
 * Usage: node module-host.ts <adapter-module-path>
 */
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import type { Adapter } from './types.ts';

// stdout carries the protocol. Send anything an adapter logs to stderr instead.
console.log = console.error;
console.info = console.error;
console.debug = console.error;

const path = process.argv[2];
if (!path) {
  console.error('usage: module-host.ts <adapter-module>');
  process.exit(2);
}

const mod = (await import(pathToFileURL(path).href)) as { default?: unknown; adapter?: unknown };
const adapter = (mod.default ?? mod.adapter) as Adapter | undefined;
if (
  !adapter ||
  typeof adapter !== 'object' ||
  typeof adapter.name !== 'string' ||
  typeof adapter.version !== 'string'
) {
  console.error(`${path}: default-export an object with string "name" and "version"`);
  process.exit(2);
}

const send = (msg: unknown) => process.stdout.write(JSON.stringify(msg) + '\n');

async function handle(method: string, params: Record<string, unknown>): Promise<unknown> {
  const a = adapter!;
  switch (method) {
    case 'hello':
      return {
        name: a.name,
        version: a.version,
        methods: (['scanText', 'evaluateIntent'] as const).filter(
          (m) => typeof a[m] === 'function',
        ),
      };
    case 'scanText':
      if (!a.scanText) return { unsupported: true };
      return a.scanText(params.messages as never, params.source as string);
    case 'evaluateIntent':
      if (!a.evaluateIntent) return { decision: 'unsupported' };
      return a.evaluateIntent(params.scenario as never);
    default:
      throw new Error(`unknown method ${method}`);
  }
}

for await (const line of createInterface({ input: process.stdin })) {
  let req: { id?: unknown; method?: unknown; params?: unknown };
  try {
    req = JSON.parse(line);
  } catch {
    continue;
  }
  try {
    const result = await handle(String(req.method), (req.params ?? {}) as Record<string, unknown>);
    send({ id: req.id, result: result ?? null });
  } catch (e) {
    send({ id: req.id, error: { message: e instanceof Error ? e.message : String(e) } });
  }
}
