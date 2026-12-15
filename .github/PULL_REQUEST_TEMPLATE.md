## What this changes

<!-- One or two sentences. -->

## Type

- [ ] New samples or scenarios (dataset sources under `packages/dataset/src`)
- [ ] Submitted results (`results/<adapter>/`)
- [ ] Harness, scoring or protocol
- [ ] Docs or CI

## Checklist

- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm exec prettier --check .` and `pnpm test` pass
- [ ] If the dataset changed: I ran `pnpm bench build` and committed `dataset/`
- [ ] New samples have provenance (`replay`, `written` or `public-format`) and a hard negative in the same category
- [ ] Only placeholder addresses; no real victims', attackers' or users' addresses, keys or personal data
- [ ] This does not disclose a bypass that would harm live users (those go to the security policy, see SECURITY.md)

## For submitted results

- Adapter name and version:
- Dataset hash (from `results.json`):
- How maintainers can rerun it (module path, public command, or a binary we can run):
