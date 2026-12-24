# Architecture

Custos checks a repo's commits overnight. One **shift** is made of **passes**, one pass per day of commits. Every pass is an Omega workflow that saves a checkpoint after each step, so a killed process resumes at the step it was on.

```mermaid
flowchart TD
  F[Foreman: plans the shift, clocks in and out] --> S[Scout: ranks the day's commits by risk]
  S --> Q[QA: type-check, lint and test the baseline and every commit, with reruns]
  Q --> D{Detective: did a check go from passing to failing?}
  D -- no --> C[Clear: nothing broke] --> R[Scribe: morning report]
  D -- yes, first bad commit named --> E[Engineer: writes a work order]
  E --> T[Tirion edits the code on custos/fix-... in Custos's own clone]
  T --> K[Checks: block edits to tests, config, lockfiles and ts-ignore, then rerun 5 times]
  K --> N[SonarQube scan of the patch, when configured]
  N --> I[Second Tirion session inspects the patch, read-only]
  I --> V[Reviewer agent gives its opinion]
  V -- every stamp approves --> OK[Verified fix waits on a branch for a human]
  K -- refused --> E
  N -- refused --> E
  I -- refused --> E
  V -- refused --> E
  OK --> R
```

## Who is code and who is a model
| Member | Runs on | Why |
| --- | --- | --- |
| Foreman | Omega workflow | Plans, checkpoints, resumes |
| Scout | Omega agent | Judgement about risk |
| QA | Code | A failed check is a fact |
| Detective | Code | The first commit where a check flipped is a fact |
| Engineer | Omega agent, then Tirion | Writes the order; Tirion edits |
| Reviewer | Code, then an Omega agent | Rules first, opinion second |
| Scribe | Omega agent | Summary only; every number is computed from the ledger |

## Stamps
Each repair carries one stamp per checker: Checks, SonarQube, Tirion, Reviewer. A stamp is `approved`, `refused` or `not reached`. A checker that is not set up adds no stamp, so the report never claims a check that did not run.

## Data
- `runs/<shift>/ledger.jsonl`: append-only log of everything the crew did.
- `runs/<shift>/passes/<day>/`: checkpoint, commits, results.
- `runs/<shift>/morning-report.md` and `report.json`: the report.
- The studio (`web/`) reads these files; `serve` runs it on localhost. Public-repo shifts are also published to the hosted site.

## Source map
`src/shift.ts` shift and pass workflow, `src/crew.ts` the Omega agents, `src/repair.ts` the Tirion bridge, `src/inspect-patch.ts` the second inspection, `src/sonar.ts` the SonarQube check, `src/verdict.ts` and `src/report.ts` the report, `src/ledger.ts` the log, `src/server.ts` the studio server, `web/` the interface.
