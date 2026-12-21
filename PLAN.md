# Custos plan v2 (Night Shift hackathon) - DRAFT, awaiting approval

Deadline: Wed 23 Dec 23:59 IST = 19:29 WAT. Plan date: Mon 21 Dec.

## Pitch
Builders ship one or two changes a day, and each change can quietly break something. Custos works the night shift: it reviews every commit from the day, tests it, finds what broke, fixes it, retests, and leaves a morning report saying which commits are safe.

## Nightly pipeline (all on Omega, model anthropic/claude-sonnet-5.5 via OpenRouter)
1. Scout: collects commits since the last shift (git log), their diffs, and maps changed files to tests.
2. QA: runs build, type-check, lint and the full test suite on the day's start commit (baseline) and on HEAD. Failing tests are classified:
   - regression: passes on baseline, fails on HEAD every rerun
   - flaky: mixed results across N reruns (flake rate + Wilson 95% interval)
   - pre-existing: fails on both
3. Detective: for each regression, git bisect across the day's commits to name the commit that caused it.
4. Engineer: writes a patch on a branch `custos/fix-<id>` (never on main), with a short explanation.
5. Reviewer (independent of Engineer): retests the patch: the failing test passes K times, the full suite passes, build/type/lint are clean, no new failures versus baseline, SonarQube new-code issues not increased. Rejects and reverts otherwise.
6. Scribe (LLM agent): writes the morning report from the ledger.

## Durability (pull-the-plug requirement)
- Every step is appended to a JSONL ledger and checkpointed atomically (temp file, fsync, rename).
- Each pass has a run ID and a step list; steps are idempotent.
- On start Custos reads the checkpoint, skips finished steps, resumes the first unfinished one.
- Launcher runs a pass every 15 min for 6h+.
- OPEN ITEM (Spike 1): does Omega have a native resume primitive? Use it if yes; otherwise build the ledger on top and say so.

## Morning report (md + html)
Verdict line first. Then a per-commit table (clean / regression / flaky), culprit commit for each regression, fix branch and evidence (reruns, before/after), rejected fixes with reasons, failed pass IDs, shift start/end.

## Quality gate
TypeScript on Node, vitest + coverage (lcov), target >=85% on new code. Switch SonarQube Cloud to CI analysis via GitHub Actions. Default gate untouched. Tirion writes the code; sessions recorded.

## Custos as a workplace (v3)
Custos is a small company of named agents, each with a role, a desk, a step/token budget and a ledger entry for every decision (inspired by Syncly's "business run by agents" idea; Syncly is for small businesses, Custos is for developers).
- Foreman: runs the shift, hands out tickets, owns checkpoints, decides what is done.
- Scout: reads the day's commits. QA: runs tests and classifies failures. Detective: bisects to the culprit commit.
- Engineer: writes the fix on a branch. Reviewer: separate agent, can reject the Engineer's fix. Scribe: writes the morning report.
- Ticket board: Found > Diagnosed > Fix in progress > In review > Verified / Rejected. Every finding is a ticket.
- Guardrails: no agent can push to main; per-agent night budget; everything logged.
- Office dashboard: local web page reading the ledger, showing agents and the board live (used in the demo).

## Target repo: B = Cerebra (chosen)
Facts checked: C:\Users\HP\Cerebra, TypeScript, `npm test` (node test runner), `npm run typecheck`, `npm run build`. Repo is PUBLIC. No commits in the last 30 days, so there is nothing for Custos to review overnight unless Kazzysax ships real changes, or Custos replays Cerebra's real history (disclosed in README). Fix branches go to a Custos working clone, not to main.

## Old target options (kept for reference)
Needs real commits and ideally a real regression, no staging. Options:
A. Real OSS Node repo (fork): replay a real day of its history that contains a commit later reverted/fixed. Disclose the replay in the README.
B. Kazzysax's own repo with real daily commits (e.g. Cerebra), if he is happy for it to be tested and for safe logs to be public.
C. Dogfood: Custos watches its own repo.
Honesty rule: no planted bugs presented as organic. An all-clean night is a valid report.

## Schedule
- Mon 21 Dec: approve plan, Spike 1, skeleton + CI + first green Sonar gate, Scout + QA working.
- Tue 22 Dec AM: Detective, Engineer, Reviewer, Scribe, pull-the-plug test.
- Tue 22 Dec by 14:00: start 6h unattended run (latest 16:00).
- Wed 23 Dec: demo (<=3 min), README, feedback form, submit by 15:00.

## Risks
- Laptop awake 6h+, or cloud box.
- OpenRouter spend: cap the key.
- Scope: cut order if late: culprit bisect last, flaky classification stays, Sonar new-issue check can fall back to lint/type.
- Exposed key: rotate after the event.
