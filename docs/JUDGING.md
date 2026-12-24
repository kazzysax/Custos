# Judging map

Criteria as listed on the submission form, each mapped to a file or log line. Where something is partial, it says so.

| Criterion | Where to look | State |
| --- | --- | --- |
| Uses Tirion | `src/repair.ts` (every repair), `src/inspect-patch.ts` (second read-only inspection); `test/` written by Tirion; `src/sonar.ts` and `web/sonar-panel.*` written by Tirion | Repairs and inspection ran live: stamp "Tirion approved" in `runs/cerebra-long-run-2h/ledger.jsonl` |
| Uses Omega | `src/shift.ts`, `src/crew.ts`: workflow with a checkpoint after every step, `runner.resume` after a crash | Proven: `evidence/pull-the-plug/ledger.jsonl` |
| Uses SonarQube | Cloud gate on `main`: `docs/screenshots/sonar-gate.png`; `src/sonar.ts` scans each repair when a token is set | Gate passes, 0 open issues. The repair scan is built and tested, but did not run in a recorded run, so the "approve every repair" claim is not proven live |
| Run log, unattended | `runs/long-run/` (submitted), `runs/cerebra-long-run-2h/` (clean) | Not 6 hours clean: the submitted log is 4h32m on another machine with 8 failed passes and 6 restarts; our clean run is 2h06m |
| Morning report | `runs/cerebra-long-run-2h/morning-report.md`, `docs/screenshots/morning-report.png`, live: custos-coral.vercel.app/report | Real |
| Demo video | Linked at the top of the README | See README |
| Feedback on Tirion and Omega | Submission form | Submitted |
