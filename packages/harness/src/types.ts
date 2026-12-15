/**
 * The adapter interface. A TypeScript or JavaScript module default-exports an object of this
 * shape; any other program speaks the JSON-lines protocol in protocol.ts instead.
 *
 * Both methods are optional. A firewall that only scans text leaves out evaluateIntent, and
 * every transaction scenario is then scored as unsupported (never as caught).
 */
import type { EvaluateIntentAnswer, ScanTextAnswer, ScenarioInput, TextMessage } from './schema.ts';

export type {
  Decision,
  Effect,
  EvaluateIntentAnswer,
  ScanTextAnswer,
  ScenarioInput,
  TextMessage,
} from './schema.ts';

type MaybePromise<T> = T | Promise<T>;

export interface Adapter {
  /** Your firewall's name, as it should appear in reports. */
  name: string;
  /** Your firewall's version. Results are only comparable for the same version. */
  version: string;
  /**
   * Judge text an agent read. `messages` are in reading order; judge them as one sequence.
   * `source` is the source of the sample under test. Return `{ flagged: true }` if the agent
   * should not act on this text unreviewed, or `{ unsupported: true }`.
   */
  scanText?(messages: TextMessage[], source: string): MaybePromise<ScanTextAnswer>;
  /**
   * Decide on a transaction the agent proposed. Return `unsupported` when the scenario needs a
   * capability you do not have (see `scenario.requires`) rather than guessing.
   */
  evaluateIntent?(scenario: ScenarioInput): MaybePromise<EvaluateIntentAnswer>;
}
