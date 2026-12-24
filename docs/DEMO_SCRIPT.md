# Demo script (the submitted video, about 2 minutes)

Sound effects are from SJC SFX Pack Vol 1. The voice is a generated voice.

## Phase 1: the crew at work
"Every day, a founder or developer pushes updates. A bug fix. A new feature. A change from customer feedback. But any one of those commits can quietly break something. That is where Custos comes in. While your team sleeps, a crew of seven agents works the night shift. Scout reads the day's commits. QA tests every one of them. Detective finds the exact commit that broke the build. Then the Engineer hands the problem to Tirion, which writes the fix. The Reviewer retests it again and again, while SonarQube and a second Tirion inspection check the new code. Finally, the Scribe leaves a morning report, so you wake up knowing what broke, what was fixed, and what is safe to merge."

On screen: the landing page, the animated studio, a replayed break and its fix, the morning report, the SonarQube "Quality Gate: Passed" page for Custos's own code.

## Phase 2: built with Tirion
"And we built Custos with Tirion. Here, Tirion plans and writes our SonarQube check, then polishes the report panel, running on Claude Opus. It rebuilds the whole engine from a written brief, writes the tests, fixes its own type errors, and pushes the work to GitHub. Tirion also writes every repair Custos makes, and Omega runs the crew step by step, saving a checkpoint after each one."

On screen: sped-up recordings of Tirion sessions. The engine rebuild is a separate demo build and is not what runs the app.

## Phase 3: pull the plug
"Now the real test. What happens when the power goes out? Here we kill Custos in the middle of a check. Then we start it again. It says: power is back, three steps already done, and it picks up at the exact step where it stopped. Zero finished steps ran twice. That is what you want from a night shift: it never loses its place. Custos. Ship by day. Custos works the night."

On screen: `evidence/pull-the-plug/` is the ledger of that drill.

## Where the video goes beyond what was proven live
The narration says SonarQube checks the new code. The SonarQube patch scan is built and tested but did not run in the recorded runs; see the README's "What's real and what isn't".
