# Morning report: long-run

**33 of 35 commits safe, 1 fix ready for you to merge, 1 still broken.**

Two commits need you: 4f40b0c broke typecheck but has a verified fix on custos/fix-4f40b0c-t1 ready for you to merge, and b66d8c1 broke test\app.test.ts with no patch surviving review, so it is still broken. The other 33 of 35 commits are safe. Custos filed 10 passes across 3 patrols with 0 failed passes and 0 process restarts, and these commits were replayed from history.

- Repo: https://github.com/kazzysax/CEREBRA
- Shift: 2026-12-23T16:05:40.702Z to 2026-12-23T18:11:45.246Z
- Passes filed: 10, failed: 0
- Process restarts: 0, longest quiet gap in the log: 10 min
- The commits are real history, replayed day by day as if each day had just ended.

## Commits

| Commit | Status | What we found | Subject |
| --- | --- | --- | --- |
| c912840 | safe | 16 tests passed | Build Cerebra multi-agent decision court |
| b1dfb51 | safe | 18 tests passed | Complete agent identity, MCP court tools, and deployment setup |
| 0c9c79a | safe | 21 tests passed | Add persistent agent memory and durable court jobs |
| 61c1a3c | safe | 22 tests passed | Add doctrine outcomes and remove demo court UI |
| d6b3e0b | safe | 22 tests passed | Normalize duplicated Qwen evidence path segments |
| 1083a9f | safe | 22 tests passed | Add evidence-bound advisory recommendations |
| ea27b31 | safe | 22 tests passed | Recommend evidence-bound alternatives for opposed rulings |
| f503142 | safe | 22 tests passed | Add owner-scoped court run history |
| 8c94634 | safe | 22 tests passed | Test private court history isolation |
| 6604827 | safe | 30 tests passed | Close the loop: judge confidence self-calibrates from resolved outcomes |
| 7851982 | safe | 30 tests passed | Fix a broken portal, reposition the pitch, and add a live progress view |
| c6a9db1 | safe | 30 tests passed | Add a Railway-deployable Next.js twin of the frontend |
| 4f40b0c | fix ready | Broke typecheck; verified fix on custos/fix-4f40b0c-t1 | Rate-limit anonymous court requests before opening the door to them |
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
| b66d8c1 | broken | Broke test\app.test.ts; no patch survived review | Give judges a computed plan standard so clean setups can be approved |
| 19a3e36 | safe | 66 tests passed | Offer the trend-side plan when the Analyst stands aside or fights the trend |
| 04fa0ab | safe | 65 tests passed | Remove the court-supplied alternative route; keep alternatives the judges' call |
| 6963440 | safe | 70 tests passed | Add optional judge-proposed better levels; label remembered context by age |
| 3405a84 | safe | 71 tests passed | Accept empty JSON bodies on action routes |
| 7490c2d | safe | 71 tests passed | Give judges a separate target limit so they stop comparing it with the stop limit |
| 6faeb4a | safe | 82 tests passed | Add a verifiable public record of court rulings |
| db8b507 | safe | 87 tests passed | Stop the court drifting toward counter-trend shorts |
| fd5a09b | safe | 88 tests passed | Label drift-based results as drift, not as stop or target hits |
| 6ed7f17 | safe | 88 tests passed | Add MIT License |

## Fix ready: custos/fix-4f40b0c-t1, attempt 1

Written by Tirion. Tests rerun 5 times by the Reviewer.

| Checker | Verdict | Why | When |
| --- | --- | --- | --- |
| Checks | approved | "typecheck" passes in 5 reruns, and 34 tests passed | 2026-12-23T16:38:24.074Z |
| Tirion | approved | Widening the callee's option type aligns it with the caller's declared `anonymousRateLimit` option shape without hiding any error or altering runtime behavior. | 2026-12-23T16:38:36.003Z |
| Reviewer | approved | The error comes from `exactOptionalPropertyTypes` rejecting an explicit `undefined` passed to optional properties. The patch widens the parameter type to accept `undefined`, and the body already handles it with `??` defaults. This fixes the root cause at the declaration without casts or suppressions, and runtime behaviour is unchanged. | 2026-12-23T16:38:38.802Z |

Work order: Work order: fix TS2345 in the anonymous rate limit options (exactOptionalPropertyTypes).  Root cause: In src/app.ts, `buildApp` declares `anonymousRateLimit` with explicit `\| undefined` on each property. `createAnonymousRateLimit` in src/security/anonymous-rate-limit.ts declares its options as `{ windowMs?: number; maxRequests?: number; now?: () => number }`. With exactOptionalPropertyTypes on, `number \| undefined` is not assignable to an optional `number`. This is why app.ts line 115 fails.  File to change: src/security/anonymous-rate-limit.ts only.  Smallest correct change: in the options parameter type of `createAnonymousRateLimit`, add `\| undefined` to each property, giving `windowMs?: number \| undefined`, `maxRequests?: number \| undefined` and `now?: (() => number) \| undefined`. This matches the repo's existing convention (see CaseRouteOptions). The `??` defaults already handle undefined, so no logic changes.  Do not edit tsconfig or cast. Then run typecheck and the anonymous-rate-limit tests.

```diff
diff --git a/src/security/anonymous-rate-limit.ts b/src/security/anonymous-rate-limit.ts
index 5a16985..33bdfca 100644
--- a/src/security/anonymous-rate-limit.ts
+++ b/src/security/anonymous-rate-limit.ts
@@ -19,9 +19,9 @@ function clientKey(request: FastifyRequest): string {
 }
 
 export function createAnonymousRateLimit(options: {
-  windowMs?: number;
-  maxRequests?: number;
-  now?: () => number;
+  windowMs?: number | undefined;
+  maxRequests?: number | undefined;
+  now?: (() => number) | undefined;
 } = {}) {
   const windowMs = options.windowMs ?? WINDOW_MS;
   const maxRequests = options.maxRequests ?? MAX_REQUESTS_PER_WINDOW;
```

## Rejected patch: custos/fix-b66d8c1-t1, attempt 1

Written by Tirion. The patch changed nothing.

| Checker | Verdict | Why | When |
| --- | --- | --- | --- |
| Checks | refused | The patch changed nothing. | 2026-12-23T17:10:11.392Z |
| Tirion | not reached | An earlier checker sent the patch back | 2026-12-23T17:10:11.392Z |
| Reviewer | not reached | An earlier checker sent the patch back | 2026-12-23T17:10:11.392Z |

Work order: **Work order: fix test\app.test.ts after the doctrine v3 bump (b66d8c1)**  **Caveat:** the log shows only "test failed" for the file, not the assertion. The diagnosis below is the most likely cause, so confirm it first.  **Likely root cause:** b66d8c1 changed `advisoryDoctrineV2.version` from "v2" to "v3" in `src/court/doctrine.ts`. `test/app.test.ts` probably still asserts the old version, either as a literal "v2" or in a stored or serialized ruling that includes the doctrine.  **Steps:** 1. Run `test/app.test.ts` alone and read the actual assertion error. 2. Search that file for "v2", doctrine version, and any expected judge prompt or payload that lacks `planStandard`. 3. If it is the version, update the expectation in `test/app.test.ts` to "v3". Better, read the version from the exported doctrine instead of hardcoding it. 4. If the failure is something else, fix the real cause. `planStandard` already handles null or undefined routes, so don't loosen it.  Don't change the doctrine text or skip the test.

```diff

```

## Rejected patch: custos/fix-b66d8c1-t1, attempt 2

Written by Tirion. The patch changed nothing.

| Checker | Verdict | Why | When |
| --- | --- | --- | --- |
| Checks | refused | The patch changed nothing. | 2026-12-23T17:11:16.275Z |
| Tirion | not reached | An earlier checker sent the patch back | 2026-12-23T17:11:16.275Z |
| Reviewer | not reached | An earlier checker sent the patch back | 2026-12-23T17:11:16.275Z |

Work order: **Work order: fix test\app.test.ts**  **Root cause (best evidence, unconfirmed):** Commit b66d8c1 bumped `advisoryDoctrineV2.version` from "v2" to "v3" in `src/court/doctrine.ts`. The summary shows only "test failed" with no assertion text. The most likely cause is that `test/app.test.ts` still hardcodes the old doctrine version "v2". The bump was intentional, so the test is stale, not the source.  **Steps:** 1. Run only `test/app.test.ts` and read the actual assertion error. Confirm it concerns the doctrine version. 2. In `test/app.test.ts`, change each expectation of the doctrine version from "v2" to "v3". Check for any doctrine id/version pair in fixtures or response-shape assertions as well. 3. Do not touch `doctrine.ts`, and do not weaken or skip the assertion. 4. If the error is something else, such as a changed judge prompt payload, update that expectation to include `planStandard`. Report what you found. 5. Re-run the full suite.

```diff

```
