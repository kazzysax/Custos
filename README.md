# Custos

**Ship by day. Custos works the night.**

A commit can pass every test and still break your build. Custos is a crew of seven that checks the day's commits overnight, names the one that broke something, gets it fixed on a branch, and leaves a morning report. Built for the [Night Shift hackathon](https://www.wemakedevs.org/hackathons/nightshift).

## What it found

On 22 September 2026, commit [`4f40b0c`](https://github.com/kazzysax/CEREBRA/commit/4f40b0c) in Cerebra passed all 34 of its tests and then broke the production build. Custos replayed that day as if the shift had started right after the commit:

1. QA found that the type-check failed while the tests passed.
2. Detective compared it with the clean baseline and named `4f40b0c`.
3. Engineer wrote a work order, and Tirion changed one file.
4. Reviewer reran every check, read the diff and approved it.

The patch matches the [fix the author made by hand](https://github.com/kazzysax/CEREBRA/commit/22794d1), apart from one extra `| undefined`.

**This is a replay.** Cerebra is a real project by the same author, and its commits are unedited, but they are from September. Custos works through them one day at a time. The cut right after `4f40b0c` is ours, set with `--cut`; without it, that day's window also contains the author's own fix and Custos reports the commit as broken and already repaired.

## The crew

| Member | Job | Runs on |
| --- | --- | --- |
| Foreman | Plans the shift, checkpoints it, resumes it | Omega workflow |
| Scout | Reads the commits and flags the risky ones | Omega agent |
| QA | Type-checks, lints and tests every commit, with reruns | Code |
| Detective | Names the commit behind each failure | Code |
| Engineer | Writes the work order; Tirion makes the edit | Omega agent and Tirion |
| Reviewer | Retests the patch, then judges the diff | Code, then an Omega agent |
| Scribe | Writes the report's opening lines | Omega agent |

QA and Detective use no model on purpose: whether a test failed, and since which commit, are facts. Every number in the report is computed from the ledger. The model only writes the summary.

## How it uses each tool

- **Omega** runs each pass as a workflow with one step per commit, and saves a checkpoint after every step. After a crash, `runner.resume` continues from it. The four thinking agents are separate Omega agents that share no conversation.
- **Tirion** is the Engineer's hands. It runs headless in Custos's own clone, and never sees the Reviewer's opinion until a patch is sent back.
- **SonarQube Cloud** gates Custos's own code. Its first scan failed the project on security, for a file path built from a URL parameter; that is now fixed.

## Guardrails

- Custos works in its own clone, whose push address is disabled. Fixes wait on a local `custos/fix-...` branch for you to merge.
- A patch is rejected if it edits configuration or lockfiles, adds something like `@ts-ignore` or `.skip(`, removes a test, or breaks any check that passed before.
- If the Reviewer can't be reached, nothing is approved.
- The repo's scripts run without your keys or tokens in their environment. They do still run on your machine, so only point Custos at code you trust.

## Run it

You need Node 22.18 or later, Git, [Tirion](https://github.com/tirioncode/tirion) signed in to OpenRouter, and an OpenRouter key.

```
npm ci
export OPENROUTER_API_KEY=...
npm run custos -- shift --repo https://github.com/kazzysax/CEREBRA --name my-shift --hours 6 --replay --cut 4f40b0c
npm run custos -- serve
```

Then open http://localhost:4280. It shows the newest shift; add `--name my-shift` to `serve` to pick one. Leave out `--replay` to watch a repo for new commits only. The repo picker uses the GitHub CLI's sign-in, so run `gh auth login` if it can't find you.

### The public site

Shifts on **public GitHub repos** are published to [custos-coral.vercel.app](https://custos-coral.vercel.app) after every pass: the commit results, the findings, the patches and the crew's log. This is on by default.

- Add `--private` to a shift, or set `CUSTOS_PRIVATE=1`, to keep everything on your machine.
- Custos asks GitHub, without signing in, whether the repo is public before it sends anything. Private repos and local folders are never published.
- Credentials and your home folder's path are masked first.
- `npm run custos -- publish --name my-shift --remove` takes a shift down again.

The site checks that the repo and its latest commits exist on GitHub. It can't prove that a shift ran as reported.

**Pull the plug yourself:** `node scripts/pull-the-plug.mjs https://github.com/kazzysax/CEREBRA` starts a shift, kills it in the middle of a step, restarts it, and fails if any finished step ran again.

## Limits

- It checks Node projects with npm scripts named `typecheck`, `lint` and `test`.
- A step that was cut off starts again from its beginning.
- A few reruns can miss a rarely flaky test. The ledger records a 95% interval for each flaky test it finds.

## How it was built

The engine and the interface were written with an AI assistant, Claude, running in Hermes Agent. Tirion wrote the test suite, and it writes every repair Custos makes. MIT licensed.
