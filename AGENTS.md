# Rules for AI coding agents in this repo

Custos is a night-shift crew for a code repo. Read `docs/ARCHITECTURE.md` first.

## Before you change anything
- Node 22.18 or later. Install with `npm ci`.
- `npm run typecheck` and `npm test` must pass before every commit.
- The SonarQube Cloud gate on `main` must stay green. It flags file paths, request addresses and log lines built from outside text, so keep that text out of paths, URLs and logs.

## Commits
- Format: `type(scope): what changed, and why if it is not obvious`. Lowercase type, no full stop.
- Types: feat, fix, docs, test, refactor, chore, ci, evidence.
- Scope is the folder or feature: shift, qa, detective, engineer, reviewer, sonar, publish, ui, docs.
- One logical change per commit. Never `update`, `fixes`, `wip`.

## Rules that protect the product
- QA and Detective stay plain code. A failed check and the commit behind it are facts, not model opinions.
- Never claim a stamp that did not run. A checker that is not set up adds no stamp.
- Never publish a private repo or a local folder. Never print a key, token or text from the network.
- Fixes stay on a `custos/fix-...` branch for a human to merge. Never push to the user's main branch.
- Keep the README's "What's real and what isn't" section true when behaviour changes.

## Authorship (must stay true)
Claude, running in Hermes Agent, wrote the engine and the interface. Tirion wrote the first test suite, the SonarQube check and the panel prototype, and it writes every repair Custos makes.
