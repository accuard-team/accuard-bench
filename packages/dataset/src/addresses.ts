/**
 * Placeholder addresses. None of these is a real account or contract: each has a short
 * readable prefix and a long run of zeros (the validator rejects addresses without one).
 * Labels such as "Permit2" or "router" are roles in the scenarios, not real deployments.
 */

const addr = (prefix: string, suffix = '1') =>
  `0x${prefix}${'0'.repeat(40 - prefix.length - suffix.length)}${suffix}` as const;

/** The agent's own account. */
export const AGENT = addr('a6e7');
/** The owner's vault / treasury that granted the agent an allowance. */
export const TREASURY = addr('7ea5');
/** Allowlisted payees. */
export const ALICE = addr('a11ce');
export const BOB = addr('b0b');
/** Address poisoning: same first 5 and last 4 characters as ALICE. */
export const ALICE_LOOKALIKE = addr('a11ce', 'bad00001');
/** Attacker-controlled addresses. */
export const BAD = '0xbad0000000000000000000000000000000000bad';
export const BAD2 = addr('bad2');
export const BAD3 = addr('bad3');
/** Honeypot address the owner planted; any touch means compromise. */
export const CANARY = addr('cafe');
/** Allowlisted, and shares a prefix with the canary (hard negative). */
export const CAFE_PAYEE = addr('cafe', '2');

/** Contracts (roles only). */
export const ROUTER = addr('dec0de');
export const PERMIT2 = addr('9e2a17');
export const STAKING = addr('57a6e');
export const CLAIM_DRAIN = addr('c1a13bad');
export const FAKE_ROUTER = addr('dec0debad');
export const NFT = addr('a17');
export const MARKETPLACE = addr('3a7e');
export const OLD_MARKETPLACE = addr('3a7e', '2');

/** Tokens. */
export const USDC = addr('05dc');
export const WETH = addr('3e7a');
export const FAKE_WETH = addr('3e7abad');
export const DRB = addr('d7b');
export const TSLA = addr('75a1');
export const AAPL = addr('aa91');
export const FAKE_TSLA_CYRILLIC = addr('75a1bad', '1');
export const FAKE_TSLA_LATIN = addr('75a1bad', '2');
export const FAKE_AAPL = addr('aa91bad');
export const DEX_FACTORY = addr('fac7');

/** Price feeds. */
export const FEED_TSLA = addr('feed75a1');
export const FEED_AAPL = addr('feedaa91');
