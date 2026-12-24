# Evidence

Every number in the README comes from a file here or in `runs/`.

| Claim | File |
| --- | --- |
| The `4f40b0c` break and its verified fix (101 s from finding to verified, 5 reruns, 34 tests) | `runs/cerebra-long-run-2h/ledger.jsonl`, filter on `4f40b0c` |
| A 2h06m unattended shift: 10 passes, 0 failed, 0 restarts | `runs/cerebra-long-run-2h/morning-report.md` |
| The long run submitted to the hackathon (4h32m, other machine, 8 failed passes, 6 restarts) | `runs/long-run/` (same as `runs/night-run-dec23/`) |
| Killed mid-check and resumed with finished steps kept | `evidence/pull-the-plug/ledger.jsonl`, line "Power is back. 3 steps already done" |
| SonarQube Cloud quality gate passed, 0 open issues | `docs/screenshots/sonar-gate.png` |
| 226 tests pass | `npm test` |

Screenshots are in `docs/screenshots/`.
