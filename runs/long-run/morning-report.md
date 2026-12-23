# Morning report: night-run-dec23

**18 of 18 commits safe.**

- Repo: https://github.com/kazzysax/CEREBRA
- Shift: 2026-12-23T13:28:42.095Z to 2026-12-23T18:01:10.518Z (still running)
- Passes filed: 3, failed: 8
- Process restarts: 6, longest quiet gap in the log: 100 min
- The commits are real history, replayed day by day as if each day had just ended.

## Commits

| Commit | Status | What we found | Subject |
| --- | --- | --- | --- |
| 22794d1 | safe | 34 tests passed | Fix exactOptionalPropertyTypes mismatch that broke the Railway build |
| 1784306 | safe | 41 tests passed | Fix two hitches in the Analyst/Challenger/Judge sequence |
| 64e708e | safe | 41 tests passed | Zoom the site out 15% so more fits above the fold |
| 25e6309 | safe | 41 tests passed | Dial zoom back to 0.9 and scale content width to match |
| da8374f | safe | 46 tests passed | Harden and surface the pre-decision record check |
| ad50e04 | safe | 46 tests passed | Make this a stock-only build: drop crypto, expand tickers, retheme card 03 |
| 4d59352 | safe | 46 tests passed | Replace static brain hero with a rotating video render, labels removed |
| b7e4d7d | safe | 46 tests passed | Trim the brain hero's zoomed first frame and blend its edges into the page |
| dd53604 | safe | 60 tests passed | Make the court judge the measured setup, and close the learning loop |
| ed89c52 | safe | 61 tests passed | Hand the agent's saved strategy and beliefs to the court |
| 848dfb4 | safe | 62 tests passed | Spell out plan levels and what a judge's vote means |
| 66d1bd1 | safe | 63 tests passed | Stop models misreading reference plans, and flag stale market data |
| b66d8c1 | safe | 64 tests passed | Give judges a computed plan standard so clean setups can be approved |
| 19a3e36 | safe | 66 tests passed | Offer the trend-side plan when the Analyst stands aside or fights the trend |
| 04fa0ab | safe | 65 tests passed | Remove the court-supplied alternative route; keep alternatives the judges' call |
| 6963440 | safe | 70 tests passed | Add optional judge-proposed better levels; label remembered context by age |
| 3405a84 | safe | 71 tests passed | Accept empty JSON bodies on action routes |
| 7490c2d | safe | 71 tests passed | Give judges a separate target limit so they stop comparing it with the stop limit |

## Failed passes

- 2026-09-17-c912840: Pass failed, try 1 of 2: Pass 2026-09-17-c912840 failed at qa_c912840c6b6f: "npm was not found next to /usr/bin/node"
- 2026-09-17-c912840: Pass failed, try 2 of 2: Pass 2026-09-17-c912840 failed at qa_c912840c6b6f: "npm was not found next to /usr/bin/node"
- 2026-09-18-0c9c79a: Pass failed, try 1 of 2: Pass 2026-09-18-0c9c79a failed at qa_baseline: "npm was not found next to /usr/bin/node"
- 2026-09-18-0c9c79a: Pass failed, try 2 of 2: Pass 2026-09-18-0c9c79a failed at qa_baseline: "npm was not found next to /usr/bin/node"
- 2026-09-20-8c94634: Pass failed, try 1 of 2: Pass 2026-09-20-8c94634 failed at qa_baseline: "npm was not found next to /usr/bin/node"
- 2026-09-20-8c94634: Pass failed, try 2 of 2: Pass 2026-09-20-8c94634 failed at qa_baseline: "npm was not found next to /usr/bin/node"
- 2026-09-22-4f40b0c: Pass failed, try 1 of 2: Pass 2026-09-22-4f40b0c failed at qa_baseline: "npm was not found next to /home/hatch/workspace/night-shift/bin/node"
- 2026-09-22-4f40b0c: Pass failed, try 2 of 2: Pass 2026-09-22-4f40b0c failed at qa_baseline: "npm was not found next to /home/hatch/workspace/night-shift/bin/node"
