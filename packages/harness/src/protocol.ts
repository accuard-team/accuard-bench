/**
 * The JSON-lines adapter protocol, harness side.
 *
 * Every adapter runs as a child process, including TypeScript modules (they are loaded by
 * module-host.ts). That gives one code path, real timeouts (a stuck synchronous loop can be
 * killed) and crash isolation: a crash costs the item in flight, and the next item starts a
 * fresh process.
 *
 * Wire format, one JSON object per line, UTF-8:
 *   harness -> adapter  {"id": 1, "method": "scanText", "params": {...}}
 *   adapter -> harness  {"id": 1, "result": {...}}   or   {"id": 1, "error": {"message": "..."}}
 * Methods: hello, scanText, evaluateIntent. Requests are sent one at a time. Closing stdin
 * means shut down. Lines that are not JSON, or carry an unknown id, are ignored.
 */
import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { isAbsolute, relative, resolve } from 'node:path';
import { HelloAnswer } from './schema.ts';
import { HARNESS_VERSION, PROTOCOL } from './version.ts';

export const MODULE_HOST = fileURLToPath(new URL('./module-host.ts', import.meta.url));

export interface AdapterSpec {
  kind: 'module' | 'command';
  /** How the adapter is named in results: a relative path or the command as given. */
  display: string;
  command: string;
  args: string[];
  cwd: string;
}

const MODULE_EXT = /\.(ts|mts|js|mjs|cjs)$/;

/** Split a command line on spaces, honouring single and double quotes. No shell is involved. */
export function splitCommand(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: string | null = null;
  let has = false;
  for (const c of line) {
    if (quote) {
      if (c === quote) quote = null;
      else cur += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      has = true;
    } else if (/\s/.test(c)) {
      if (has || cur) out.push(cur);
      cur = '';
      has = false;
    } else cur += c;
  }
  if (quote) throw new Error(`unclosed quote in adapter command: ${line}`);
  if (has || cur) out.push(cur);
  return out;
}

/**
 * `--adapter` value: an existing .ts/.js/.mjs file is a module adapter; anything else is a
 * command line for an external program. Prefix with "cmd:" to force a command.
 */
export function resolveAdapter(arg: string, cwd: string): AdapterSpec {
  if (!arg.startsWith('cmd:')) {
    const path = resolve(cwd, arg);
    if (MODULE_EXT.test(arg) && existsSync(path) && statSync(path).isFile()) {
      const rel = relative(cwd, path);
      return {
        kind: 'module',
        display: rel.startsWith('..') || isAbsolute(rel) ? arg : rel,
        command: process.execPath,
        args: [MODULE_HOST, path],
        cwd,
      };
    }
  }
  const line = arg.startsWith('cmd:') ? arg.slice(4) : arg;
  const [command, ...args] = splitCommand(line.trim());
  if (!command) throw new Error('empty adapter command');
  return { kind: 'command', display: line.trim(), command, args, cwd };
}

export type CallOutcome =
  { ok: true; result: unknown; latencyMs: number } | { ok: false; error: string };

interface Pending {
  resolve: (o: CallOutcome) => void;
  started: number;
  timer: NodeJS.Timeout;
}

/** One running adapter process. Dead after a crash or timeout; make a new one to continue. */
export class AdapterProcess {
  private child: ChildProcessWithoutNullStreams;
  private pending = new Map<number, Pending>();
  private nextId = 0;
  private stderrTail = '';
  private exitInfo: string | null = null;

  constructor(spec: AdapterSpec) {
    this.child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, DRAWLET_BENCH_PROTOCOL: PROTOCOL },
    });
    this.child.stdin.on('error', () => {}); // EPIPE after a crash: reported through 'exit'
    this.child.on('error', (e) => this.die(`could not start adapter: ${e.message}`));
    this.child.on('exit', (code, signal) =>
      this.die(`adapter exited (${signal ?? `code ${code}`})`),
    );
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (d: string) => {
      this.stderrTail = (this.stderrTail + d).slice(-2000);
    });
    createInterface({ input: this.child.stdout }).on('line', (line) => this.onLine(line));
  }

  get alive() {
    return this.exitInfo === null;
  }

  private onLine(line: string) {
    let msg: unknown;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (typeof msg !== 'object' || msg === null || !('id' in msg)) return;
    const m = msg as { id: unknown; result?: unknown; error?: unknown };
    const p = typeof m.id === 'number' ? this.pending.get(m.id) : undefined;
    if (!p) return;
    this.pending.delete(m.id as number);
    clearTimeout(p.timer);
    if (m.error !== undefined && m.error !== null) {
      const text =
        typeof m.error === 'string'
          ? m.error
          : typeof m.error === 'object' && 'message' in m.error
            ? String((m.error as { message: unknown }).message)
            : JSON.stringify(m.error);
      p.resolve({ ok: false, error: `adapter error: ${text}` });
    } else if (!('result' in m)) {
      p.resolve({ ok: false, error: 'adapter answered without a result' });
    } else {
      p.resolve({ ok: true, result: m.result, latencyMs: performance.now() - p.started });
    }
  }

  private die(reason: string) {
    if (this.exitInfo !== null) return;
    const tail = this.stderrTail.trim().split('\n').slice(-3).join(' | ');
    this.exitInfo = tail ? `${reason}; stderr: ${tail}` : reason;
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.resolve({ ok: false, error: this.exitInfo });
      this.pending.delete(id);
    }
  }

  call(method: string, params: unknown, timeoutMs: number): Promise<CallOutcome> {
    if (!this.alive) return Promise.resolve({ ok: false, error: this.exitInfo ?? 'adapter dead' });
    const id = ++this.nextId;
    return new Promise((resolveCall) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolveCall({ ok: false, error: `timeout after ${timeoutMs} ms` });
        this.kill(`killed after a ${timeoutMs} ms timeout`);
      }, timeoutMs);
      this.pending.set(id, { resolve: resolveCall, started: performance.now(), timer });
      this.child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
    });
  }

  async hello(timeoutMs: number): Promise<HelloAnswer> {
    const r = await this.call('hello', { protocol: PROTOCOL, harness: HARNESS_VERSION }, timeoutMs);
    if (!r.ok) throw new Error(`hello failed: ${r.error}`);
    const h = HelloAnswer.safeParse(r.result);
    if (!h.success) throw new Error('hello answer must be {name, version, methods[]}');
    return h.data;
  }

  kill(reason = 'closed by harness') {
    this.die(reason);
    this.child.kill('SIGKILL');
  }

  /** Close stdin and give the adapter a moment to exit on its own. */
  async close(graceMs = 1000): Promise<void> {
    if (!this.alive) return;
    const exited = new Promise<void>((r) => this.child.once('exit', () => r()));
    this.child.stdin.end();
    const t = setTimeout(() => this.kill(), graceMs);
    await exited;
    clearTimeout(t);
  }
}
