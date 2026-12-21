# Custos design spec (v1, draft)

## Pitch
Ship by day. Custos works the night shift. A team of seven agents reviews every commit from the day, finds what broke, fixes it, checks each other's work, and leaves a morning report.

## References (supplied by Kazzysax)
1. SAMS "Your studio": isometric clay room, blob characters at labelled stations, left sidebar, bottom crew strip with status, prompt bar. Use the layout and feel. Do NOT copy characters or branding.
2. Field of blue/purple wildflowers on rolling hills in golden light (Vecteezy watermark: do not ship it). Make our own version.

## Characters
Soft clay-style blobs, our own designs, drawn as SVG/CSS. One colour and one silhouette per agent. Each has a name tag and an action label (like "Plan", "Review").

Agents: Foreman, Scout, QA, Detective, Engineer, Reviewer, Scribe.

## Screen 1: Landing page (the field)
- Full-bleed illustrated field, dusk-to-night palette: deep blue/violet flowers, warm amber light on the ridges.
- The seven agents stand at different spots in the field, each with a name tag and a small action label. Hover shows role + what it hands over + who checks it.
- Headline: "Ship by day. Custos works the night." Primary button: Continue with GitHub.
- Below the fold: the shift timeline (6 PM to 6 AM), the live board preview, the pull-the-plug moment, a real morning report, and a "Built with Tirion, Omega, SonarQube" section showing where each does its job.

## Login
GitHub OAuth only. It gives repo access that Google cannot. After sign-in the user picks a repo from their list, or pastes a repo URL.

## Screen 2: Studio (after login + repo)
- Left sidebar: Studio, Repos, Reports, Settings.
- Centre: isometric office room (SAMS-style) with agents at stations: Foreman at the planning board, Scout at the commit shelf, QA at the test bench, Detective at the bisect wall, Engineer at the desk, Reviewer at the review station, Scribe at the report desk.
- Bottom crew strip: each agent with status (Ready / Working / Waiting / Done).
- Repo input at the bottom, where SAMS has its prompt bar.
- Right panel: ticket board (Found > Diagnosed > Fix in progress > In review > Verified / Rejected).

## Screen 3: Morning report
Verdict line first, per-commit table (clean / regression / flaky), culprit commit, fix branch + evidence, rejected fixes with reasons, failed pass IDs, shift start/end.

## Palette and type (proposal)
Deep navy and violet ground, warm amber for active agents, green verified, red regression. Readable sans for text, mono for the log.

## Build rule
Mock first (static HTML, no backend). Approval before backend work.
