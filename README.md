# Custos

**Custos checks every commit overnight, names the one that broke your build, and gets Tirion to write a verified fix for you to merge in the morning.**

Built for the [Night Shift hackathon](https://www.wemakedevs.org/hackathons/nightshift) · Team [@kazzysax](https://github.com/kazzysax) · MIT

[![CI](https://github.com/kazzysax/Custos/actions/workflows/ci.yml/badge.svg)](https://github.com/kazzysax/Custos/actions/workflows/ci.yml)
[![Quality Gate](https://sonarcloud.io/api/project_badges/measure?project=kazzysax_Custos&metric=alert_status)](https://sonarcloud.io/project/overview?id=kazzysax_Custos)

| | |
| --- | --- |
| Live app and reports | [custos-coral.vercel.app](https://custos-coral.vercel.app) |
| A real report | [the Cerebra `4f40b0c` shift](https://custos-coral.vercel.app/report#cerebra-347b941ada93) |
| Architecture | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Judging map | [docs/JUDGING.md](docs/JUDGING.md) |
| Evidence | [evidence/](evidence/README.md) |

**Start here:** open the live report above. It needs no install or sign-in.

![The Custos landing page](docs/screenshots/hero.png)

> A commit can pass every test and still break your build. Custos finds that commit, not just the failure.

## Results

| Scenario | Before | After | Evidence |
| --- | --- | --- | --- |
| Cerebra commit `4f40b0c` | 34 tests pass, type-check fails | Culprit named, Tirion's one-file fix verified 101 s after the finding: type-check green in 5 reruns, 34 tests pass, three stamps approved | [ledger](runs/cerebra-long-run-2h/ledger.jsonl) |
| Unattended shift on Cerebra, 2h06m | 35 commits, unreviewed | 33 safe, 1 verified fix waiting on a branch, 1 still broken. 10 passes filed, 0 failed, 0 restarts | [report](runs/cerebra-long-run-2h/morning-report.md) |
| Process killed mid-check | One step half done | Restarted with "3 steps already done", resumed at the interrupted step, no finished step ran again | [ledger](evidence/pull-the-plug/ledger.jsonl) |
| Custos's own code | n/a | 226 tests pass. SonarQube Cloud gate passes with 0 open issues | [screenshot](docs/screenshots/sonar-gate.png) |

## How it works

1. **Foreman** opens the shift and plans one pass per day of commits.
2. **Scout** ranks the day's commits by risk.
3. **QA** type-checks, lints and tests the baseline and every commit, with reruns.
4. **Detective** names the first commit where a check went from passing to failing.
5. **Engineer** writes a work order and **Tirion** edits the code on a `custos/fix-...` branch.
6. Every repair collects stamps: **Checks** (rules and 5 reruns), **SonarQube**, a second read-only **Tirion** inspection, and the **Reviewer**. A refusal goes back to the Engineer with the reasons.
7. **Scribe** writes the morning report. Nothing merges without you.

```mermaid
flowchart LR
  QA --> Detective --> Engineer --> Tirion --> Stamps --> Report
  Stamps -- refused --> Engineer
```

QA and Detective use no model on purpose: whether a test failed, and since which commit, are facts. Every number in a report is computed from the ledger; the model only writes the summary. Full diagram: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## How it uses each tool

- **Omega** runs each pass as a workflow with one step per commit and saves a checkpoint after every step. After a crash, `runner.resume` continues from it.
- **Tirion** is the Engineer's hands. It edits in Custos's own clone and never sees the Reviewer's opinion until a patch is sent back. A second, read-only Tirion session inspects each patch.
- **SonarQube** gates Custos's own code on every push. It can also scan each repair when you give Custos a token, and a failed scan goes back to Tirion with its reasons.

## Features mapped to the judging criteria

See [docs/JUDGING.md](docs/JUDGING.md) for each criterion, the file behind it, and whether it was proven live.

## What's real and what isn't yet

- **Real:** the Cerebra break, its fix, the 2h06m run, the kill-and-resume drill, the green SonarQube gate on Custos's own code, and 226 passing tests.
- **A replay:** Cerebra is a real project by the same author and its commits are unedited, but they are from September. Custos works through them one day at a time. The cut right after `4f40b0c` is ours (`--cut`); without it, that day's window also contains the author's own fix.
- **No clean 6-hour run.** The run log we submitted to the hackathon, [`runs/long-run`](runs/long-run), lasted 4h32m on a different machine. It has 8 failed passes (`npm` was not found next to node) and 6 restarts, and filed 3 of its 7 passes. Our clean unattended run is 2h06m: [`runs/cerebra-long-run-2h`](runs/cerebra-long-run-2h).
- **SonarQube approving repairs is built, not proven live.** The check is written and tested against a local SonarQube, but it did not run in the recorded shifts, so their repairs carry Checks, Tirion and Reviewer stamps and no SonarQube stamp. A stamp appears only if its check ran.
- **One repair was refused:** commit `b66d8c1` is still broken. Tirion changed nothing on both attempts, so the report shows it as broken.
- **The Tirion engine rebuild in the video is a separate demo build**, not what runs the app.

## Quickstart

You need Node 22.18 or later, Git, [Tirion](https://github.com/tirioncode/tirion) signed in to OpenRouter, and an OpenRouter key. Copy `.env.example` for the optional variables.

```
npm ci
export OPENROUTER_API_KEY=...
npm run custos -- shift --repo https://github.com/kazzysax/CEREBRA --name my-shift --hours 6 --replay --cut 4f40b0c
npm run custos -- serve
```

Then open http://localhost:4280. It shows the newest shift; add `--name my-shift` to `serve` to pick one. Leave out `--replay` to watch a repo for new commits only. The repo picker uses the GitHub CLI's sign-in, so run `gh auth login` if it can't find you.

**To make SonarQube approve repairs**, set `SONAR_TOKEN` and `SONAR_HOST_URL` to your own SonarQube Cloud or local SonarQube. Custos's own account is never used on your code.

**Pull the plug yourself:** `node scripts/pull-the-plug.mjs https://github.com/kazzysax/CEREBRA` starts a shift, kills it in the middle of a step, restarts it, and fails if any finished step ran again.

### The public site

Shifts on **public GitHub repos** are published to [custos-coral.vercel.app](https://custos-coral.vercel.app) after every pass: the commit results, the findings, the patches and the crew's log. This is on by default.

- Add `--private` to a shift, or set `CUSTOS_PRIVATE=1`, to keep everything on your machine.
- Custos asks GitHub, without signing in, whether the repo is public before it sends anything. Private repos and local folders are never published.
- Credentials and your home folder's path are masked first.
- `npm run custos -- publish --name my-shift --remove` takes a shift down again.

The site checks that the repo and its latest commits exist on GitHub. It can't prove that a shift ran as reported. The site is view-only: you run Custos on your own machine, and the local studio at `localhost:4280` shows the live animation, including for private repos.

## Repo layout

```
src/        the engine: shift, crew, repair, inspect-patch, sonar, report, server
web/        the studio, morning report and landing page
test/       226 tests (the first suite was written by Tirion)
scripts/    pull-the-plug.mjs, snapshot.ts
docs/       ARCHITECTURE, DECISIONS, DEMO_SCRIPT, JUDGING, screenshots/
evidence/   the proof behind every number here
runs/       shift logs and reports
art/        the meadow render source
```

## Guardrails

- Custos works in its own clone, whose push address is disabled. Fixes wait on a local `custos/fix-...` branch for you to merge.
- A patch is rejected if it edits configuration or lockfiles, adds something like `@ts-ignore` or `.skip(`, removes a test, or breaks any check that passed before.
- If the Reviewer can't be reached, nothing is approved.
- The repo's scripts run without your keys or tokens in their environment. They do still run on your machine, so only point Custos at code you trust.

## Limitations

- It checks Node projects with npm scripts named `typecheck`, `lint` and `test`.
- A step that was cut off starts again from its beginning.
- A few reruns can miss a rarely flaky test. The ledger records a 95% interval for each flaky test it finds.
- It is a tool you run yourself, not a hosted service. The public site only displays finished shifts.
- Each shift calls models through your OpenRouter key, so a long shift costs money.

## Credits and prior work

- **Authorship:** the engine and the interface were written with Claude, running in Hermes Agent. Tirion wrote the first test suite, the SonarQube check and a panel prototype, and it writes every repair Custos makes.
- **AI models used:** the crew's agents (Scout, Engineer, Reviewer, Scribe) default to Claude Sonnet 5.5 through OpenRouter. Tirion ran repairs and inspections on DeepSeek V4.1 Flash in the recorded runs, and the panel prototype was polished on Claude Opus inside Tirion. The video voice is generated with ElevenLabs, and its sound effects come from SJC SFX Pack Vol 1.
- Built on [Omega](https://www.npmjs.com/package/@future-agi/omega-core), [Tirion](https://github.com/tirioncode/tirion), SonarQube Cloud and [three.js](https://threejs.org). Fonts: Gabarito and Figtree (SIL Open Font License).
- Demo project: [Cerebra](https://github.com/kazzysax/CEREBRA).

## License

MIT. See [LICENSE](LICENSE).
