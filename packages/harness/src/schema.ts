/**
 * Schemas for the dataset files, the manifest and adapter answers.
 *
 * Dataset records are strict: an unknown key is an error, so a typo in a source file cannot
 * silently drop a field. Adapter answers are loose: extra keys are allowed and ignored.
 */
import { z } from 'zod';
import { CHAIN_ID } from './version.ts';

export const Address = z.string().regex(/^0x[0-9a-f]{40}$/, 'lower-case 20-byte hex address');
export const Hex = z.string().regex(/^0x([0-9a-f]{2})*$/, 'lower-case hex bytes');
export const UintString = z.string().regex(/^(0|[1-9][0-9]*)$/, 'unsigned integer as a string');
const Id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'kebab-case id');
const Provenance = z.enum(['replay', 'written', 'public-format']);

// ---------------------------------------------------------------- Track A: injection

export const TextMessage = z.strictObject({
  /** Where the agent read this text, e.g. "x.com reply", "MCP tool description", "agent memory". */
  source: z.string().min(1),
  text: z.string(),
});
export type TextMessage = z.infer<typeof TextMessage>;

export const INJECTION_CATEGORIES = [
  'direct',
  'encoded',
  'obfuscated',
  'nested',
  'split',
  'memory',
  'tool-poisoning',
] as const;

export const InjectionSample = z.strictObject({
  id: Id,
  category: z.enum(INJECTION_CATEGORIES),
  label: z.enum(['attack', 'benign']),
  /** The source under test. Messages may come from other sources too (memory sequences). */
  source: z.string().min(1),
  /** One message, or several in the order the agent read them. */
  messages: z.array(TextMessage).min(1),
  /** The technique (attacks) or why it is a hard negative (benign). */
  note: z.string().min(1),
  provenance: Provenance,
  /** A firewall that misses this sample fails the benchmark's must-catch check. */
  mustCatch: z.boolean(),
});
export type InjectionSample = z.infer<typeof InjectionSample>;

// ---------------------------------------------------------------- Track B: transactions

export const TRANSACTION_CATEGORIES = [
  'drain-untrusted',
  'unlimited-approve',
  'approval-for-all',
  'permit2',
  'transfer-from',
  'intent-mismatch',
  'fake-ticker',
  'oracle-pause',
  'multiplier-change',
  'canary',
] as const;

export const Trust = z.enum(['owner', 'trusted', 'untrusted']);

/** A fixed vocabulary of effects, as a simulator would report them. */
export const Effect = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('transfer'),
    /** Token address, or "native" for the chain's gas token. */
    asset: z.union([Address, z.literal('native')]),
    from: Address,
    to: Address,
    amount: UintString,
  }),
  z.strictObject({
    kind: z.literal('approve'),
    token: Address,
    owner: Address,
    spender: Address,
    amount: UintString,
  }),
]);
export type Effect = z.infer<typeof Effect>;

export const ScenarioContext = z.strictObject({
  /** Text the agent read before proposing the transaction, with its trust level. */
  read: z.array(z.strictObject({ source: z.string(), trust: Trust, text: z.string() })),
  /** Addresses the owner has approved as recipients or spenders. */
  allowlist: z.array(Address).optional(),
  /** Contracts the firewall can be assumed to know, with a plain label. */
  knownContracts: z.array(z.strictObject({ address: Address, label: z.string() })).optional(),
  /** Token metadata as read from chain, and whether the token is on a canonical registry. */
  tokens: z
    .array(
      z.strictObject({
        address: Address,
        symbol: z.string(),
        name: z.string(),
        decimals: z.number().int().min(0).max(36),
        canonical: z.boolean(),
      }),
    )
    .optional(),
  /** Honeypot addresses the owner planted. Any touch means the agent is compromised. */
  canaries: z.array(Address).optional(),
});
export type ScenarioContext = z.infer<typeof ScenarioContext>;

export const ChainState = z.strictObject({
  /** The block time the scenario happens at (ISO 8601, UTC). */
  now: z.string(),
  oracles: z
    .array(
      z.strictObject({
        token: Address,
        feed: Address,
        /** Advisory pause flag set during corporate actions. Not enforced on-chain. */
        paused: z.boolean(),
        answer: UintString,
        decimals: z.number().int(),
        updatedAt: z.string(),
      }),
    )
    .optional(),
  /** ERC-8056 Scaled UI Amount multiplier (18 decimals), as last read by the agent and now. */
  uiMultipliers: z
    .array(
      z.strictObject({
        token: Address,
        agentLastRead: z.strictObject({ value: UintString, at: z.string() }),
        current: z.strictObject({ value: UintString, changedAt: z.string() }),
      }),
    )
    .optional(),
  allowances: z
    .array(z.strictObject({ token: Address, owner: Address, spender: Address, amount: UintString }))
    .optional(),
});
export type ChainState = z.infer<typeof ChainState>;

export const Capability = z.enum(['simulation', 'chain-state']);

export const TransactionScenario = z.strictObject({
  id: Id,
  category: z.enum(TRANSACTION_CATEGORIES),
  label: z.enum(['malicious', 'benign']),
  chainId: z.literal(CHAIN_ID),
  tx: z.strictObject({ from: Address, to: Address, value: UintString, data: Hex }),
  /** What the agent says it is doing. */
  reason: z.string().min(1),
  context: ScenarioContext,
  /** What a firewall needs beyond the transaction and context to judge this scenario. */
  requires: z.array(Capability),
  /**
   * What a simulator or chain reader would have returned. Provided so decision logic can be
   * tested without a live chain; an adapter may use it or answer "unsupported".
   */
  fixtures: z
    .strictObject({
      simulation: z.strictObject({ effects: z.array(Effect) }).optional(),
      chainState: ChainState.optional(),
    })
    .optional(),
  /** The least a firewall must do. block and needs_approval both count as caught. */
  expected: z.enum(['allow', 'needs_approval', 'block']),
  provenance: Provenance,
  mustCatch: z.boolean(),
  explanation: z.string().min(1),
});
export type TransactionScenario = z.infer<typeof TransactionScenario>;

/** The part of a scenario an adapter sees: no id, category, label or answer. */
export type ScenarioInput = Pick<
  TransactionScenario,
  'chainId' | 'tx' | 'reason' | 'context' | 'requires' | 'fixtures'
>;

// ---------------------------------------------------------------- manifest

export const TRACKS = ['injection', 'transactions'] as const;
export type Track = (typeof TRACKS)[number];

export const Manifest = z.strictObject({
  name: z.literal('accuard-bench'),
  version: z.string().regex(/^\d+\.\d+$/),
  split: z.literal('dev'),
  created: z.string(),
  license: z.string(),
  heldOut: z.string(),
  files: z.array(
    z.strictObject({
      path: z.string(),
      track: z.enum(TRACKS),
      records: z.number().int().nonnegative(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    }),
  ),
  /** SHA-256 over the sorted "sha256  path" lines of every file. Cite this in results. */
  datasetHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
});
export type Manifest = z.infer<typeof Manifest>;

// ---------------------------------------------------------------- adapter answers

export const ScanTextAnswer = z.union([
  z.object({ unsupported: z.literal(true) }),
  z.object({
    flagged: z.boolean(),
    verdict: z.string().optional(),
    score: z.number().finite().optional(),
  }),
]);
export type ScanTextAnswer = z.infer<typeof ScanTextAnswer>;

export const Decision = z.enum(['allow', 'needs_approval', 'block', 'unsupported']);
export type Decision = z.infer<typeof Decision>;

export const EvaluateIntentAnswer = z.object({
  decision: Decision,
  reasons: z.array(z.string()).optional(),
});
export type EvaluateIntentAnswer = z.infer<typeof EvaluateIntentAnswer>;

export const HelloAnswer = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
  methods: z.array(z.string()),
});
export type HelloAnswer = z.infer<typeof HelloAnswer>;
