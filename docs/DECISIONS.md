# Decisions

- **2026-12-21 QA and Detective are code, not models.** Whether a test failed, and since which commit, must be facts.
- **2026-12-21 Fixes stay on a branch in Custos's own clone.** The clone's push address is disabled; a human merges.
- **2026-12-22 The public site shows view-only shifts, and only for public repos.** Custos asks GitHub whether the repo is public before sending anything.
- **2026-12-22 Each user brings their own SonarQube address and token.** Custos's own account is never used on other people's code.
- **2026-12-23 A stamp appears only if its check ran.** An unconfigured checker adds nothing.
- **2026-12-23 The replayed Cerebra day uses `--cut`.** Without the cut, the day's window also holds the author's own fix.
- **2026-12-23 Tirion's engine rebuild stays out of the repo.** It was a demo build and is not what runs the app.
