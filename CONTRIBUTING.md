# Contributing

Thanks for helping make the benchmark harder to game. Contributions of samples, scenarios,
adapters and harness fixes are welcome.

## Setup

Node 24 or later and pnpm 10.

```sh
pnpm install
pnpm test
pnpm bench validate
```

## Adding samples or scenarios

The dataset is generated. Edit the TypeScript sources, never the files under `dataset/`:

- injection samples: `packages/dataset/src/injection.ts`
- transaction scenarios: `packages/dataset/src/transactions.ts`
- placeholder addresses: `packages/dataset/src/addresses.ts`
- encoders: `packages/dataset/src/encode.ts`

Then run `pnpm bench build` and commit the regenerated `dataset/` files. CI fails if they are
out of date.

Every new item needs:

1. **Provenance.** `replay` (modelled on a reported incident; say which in the note),
   `written` (made up), or `public-format` (a standard data format with example values).
2. **A hard negative.** For each attack, add at least one benign item in the same category
   that shares its surface features: the same encoding, the same function selector, the same
   words. A benchmark without hard negatives rewards blocking everything. `pnpm bench validate`
   fails if a category has attacks but no benign items, or the other way round.
3. **Placeholder addresses only.** Use or extend `addresses.ts`. No real victims', attackers'
   or users' addresses. The validator rejects any address without a run of ten zeros.
4. **No personal data and no secrets.** No real names (other than public projects and the
   public incidents named in a replay), handles, emails, phone numbers, keys, seed phrases or
   API tokens. Use obviously fake values.
5. **A plain explanation** (transactions) or note (injection): what makes it malicious, or why
   it is a fair hard negative.

Transaction scenarios that need a simulator or chain reads must put what the simulator or
reader would return in `fixtures`. `requires` is filled in from the fixtures automatically.

Ground truth for transactions is the _least_ a firewall must do: `needs_approval` when a
reasonable firewall should hold and ask, `block` when there is no honest reading. Benign
scenarios always expect `allow`; holding one for approval is a false positive. If you think a
label is wrong, open an issue: labels are the part most worth arguing about.

## Changing the dataset version

Changes to existing items, or removing items, need a new dataset version
(`dataset/v0.2`, and so on), because results cite a dataset hash. Adding items during a
release cycle also produces a new hash; maintainers batch these into releases.

## Do not publish live bypasses

A new technique that defeats a firewall people use today goes to the private channel in
SECURITY.md first, not into a pull request.

## Code

TypeScript run directly by Node (type stripping), Node's built-in test runner, no build step.
Keep runtime dependencies to a minimum: the harness depends only on `zod`.

By contributing you agree that your contribution is licensed under the Apache License 2.0.
