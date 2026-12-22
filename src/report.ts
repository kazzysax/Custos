import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runningPid } from "./launch.ts";
import { readJson, readLedger, redact, writeJsonAtomic } from "./ledger.ts";
import { loadResult, type PassResult } from "./pass.ts";
import type { Plan } from "./shift.ts";
import type { Finding, LedgerEntry } from "./types.ts";

export type CommitStatus = "safe" | "broken" | "fix ready" | "healed" | "still failing" | "flaky";

export interface CommitRow {
  readonly short: string;
  readonly subject: string;
  readonly date: string;
  readonly pass: string;
  readonly status: CommitStatus;
  readonly note: string;
}

export interface Report {
  readonly shift: string;
  readonly source: string;
  readonly verdict: string;
  readonly summary: string;
  readonly facts: Record<string, unknown>;
  readonly commits: readonly CommitRow[];
  readonly results: readonly PassResult[];
  readonly failedPasses: ReadonlyArray<{ pass: string; message: string }>;
  readonly startedAt: string;
  readonly lastEventAt: string;
  readonly finished: boolean;
  /** The process is alive right now. Neither finished nor running means it was cut off. */
  readonly running: boolean;
  readonly resumes: number;
  readonly longestGapMinutes: number;
  readonly replayed: boolean;
}

function noteFor(finding: Finding, status: CommitStatus, result: PassResult): string {
  if (status === "healed") {
    const healer = result.commits.find((commit) => commit.sha === finding.healedBy)?.short ?? "a later commit";
    return `Broke ${finding.check}; ${healer} already repaired it`;
  }
  const fix = result.fixes.findLast((attempt) => attempt.findingId === finding.id);
  if (status === "fix ready") return `Broke ${finding.check}; verified fix on ${fix?.branch}`;
  return `Broke ${finding.check}; ${fix ? "no patch survived review" : "not fixed yet"}`;
}

function rowsFor(result: PassResult): CommitRow[] {
  return result.commits.map((commit) => {
    const base = { short: commit.short, subject: commit.subject, date: commit.date, pass: result.pass };
    const own = result.findings.filter((finding) => finding.culprit === commit.sha);
    const verified = (finding: Finding): boolean =>
      result.fixes.some((fix) => fix.findingId === finding.id && fix.verdict === "verified");
    const open = own.find((finding) => finding.kind === "regression" && !verified(finding));
    const fixed = own.find((finding) => finding.kind === "regression");
    const healed = own.find((finding) => finding.kind === "healed");
    if (open) return { ...base, status: "broken", note: noteFor(open, "broken", result) };
    if (fixed) return { ...base, status: "fix ready", note: noteFor(fixed, "fix ready", result) };
    if (healed) return { ...base, status: "healed", note: noteFor(healed, "healed", result) };
    const health = result.healths.find((item) => item.sha === commit.sha);
    // Not this commit's doing, but its code still does not pass, so it must not be called safe.
    const inherited = health?.checks.find((check) => check.outcome === "fail");
    if (inherited) {
      const origin = result.findings.find((finding) => finding.check === inherited.name)?.culprit;
      const from = result.commits.find((item) => item.sha === origin)?.short ?? "before this window";
      return { ...base, status: "still failing", note: `Carries the ${inherited.name} failure from ${from}` };
    }
    const flaky = health?.checks.find((check) => check.outcome === "flaky");
    if (flaky) return { ...base, status: "flaky", note: `"${flaky.name}" failed ${flaky.failures} of ${flaky.runs} runs` };
    return { ...base, status: "safe", note: `${health?.testsPassed ?? 0} tests passed` };
  });
}

function longestGap(entries: readonly LedgerEntry[]): number {
  let longest = 0;
  for (let index = 1; index < entries.length; index += 1) {
    const gap = Date.parse(entries[index]?.ts ?? "") - Date.parse(entries[index - 1]?.ts ?? "");
    longest = Math.max(longest, gap);
  }
  return Math.round(longest / 60_000);
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function verdictFor(rows: readonly CommitRow[]): string {
  if (rows.length === 0) return "No commits reviewed yet.";
  const count = (status: CommitStatus): number => rows.filter((row) => row.status === status).length;
  const parts = [`${count("safe")} of ${plural(rows.length, "commit")} safe`];
  if (count("fix ready")) parts.push(`${plural(count("fix ready"), "fix")} ready for you to merge`.replace("fixs", "fixes"));
  if (count("broken")) parts.push(`${count("broken")} still broken`);
  if (count("still failing")) parts.push(`${count("still failing")} built on a broken one`);
  if (count("flaky")) parts.push(`${count("flaky")} with flaky tests`);
  if (count("healed")) parts.push(`${count("healed")} broke and were repaired by a later commit`);
  return `${parts.join(", ")}.`;
}

/** Everything in the report is computed from saved evidence. Only `summary` is written by a model. */
export function buildReport(shiftDir: string): Report {
  const plan = readJson<Plan>(join(shiftDir, "plan.json"));
  if (!plan) throw new Error(`No shift found in ${shiftDir}`);
  const entries = readLedger(join(shiftDir, "ledger.jsonl"));
  const passes = [...new Set(entries.map((entry) => entry.pass))];
  const results = passes.flatMap((pass) => loadResult(shiftDir, pass) ?? []);
  const commits = results.flatMap(rowsFor);
  const failedPasses = entries
    .filter((entry) => entry.event === "pass-failed" && !results.some((result) => result.pass === entry.pass))
    .map((entry) => ({ pass: entry.pass, message: entry.message }));
  const lastEventAt = entries.at(-1)?.ts ?? plan.startedAt;
  const resumes = entries.filter((entry) => entry.event === "clock-in-again").length;
  const verdict = verdictFor(commits);
  const patrols = entries.filter((entry) => entry.event === "patrol").length;
  return {
    shift: plan.name,
    source: plan.source,
    verdict,
    summary: readJson<string>(join(shiftDir, "summary.json")) ?? "",
    facts: {
      verdict,
      needsAttention: commits.filter((row) => row.status !== "safe"),
      passesFiled: results.length,
      failedPasses: failedPasses.length,
      patrols,
      processRestarts: resumes,
      commitsWereReplayedFromHistory: plan.replay,
    },
    commits,
    results,
    failedPasses,
    startedAt: plan.startedAt,
    lastEventAt,
    finished: entries.some((entry) => entry.event === "clock-out"),
    running: runningPid(shiftDir) !== undefined,
    resumes,
    longestGapMinutes: longestGap(entries),
    replayed: plan.replay,
  };
}

function cell(text: string): string {
  return text.replaceAll("|", String.raw`\|`).replaceAll("\n", " ");
}

function endingOf(report: Report): string {
  if (report.finished) return "";
  return report.running ? " (still running)" : " (stopped early)";
}

export function toMarkdown(report: Report): string {
  const lines = [
    `# Morning report: ${report.shift}`, "", `**${report.verdict}**`, "",
    ...(report.summary ? [report.summary, ""] : []),
    `- Repo: ${report.source}`,
    `- Shift: ${report.startedAt} to ${report.lastEventAt}${endingOf(report)}`,
    `- Passes filed: ${report.results.length}, failed: ${report.failedPasses.length}`,
    `- Process restarts: ${report.resumes}, longest quiet gap in the log: ${report.longestGapMinutes} min`,
    ...(report.replayed ? ["- The commits are real history, replayed day by day as if each day had just ended."] : []),
    "", "## Commits", "", "| Commit | Status | What we found | Subject |", "| --- | --- | --- | --- |",
    ...report.commits.map((row) => `| ${row.short} | ${row.status} | ${cell(row.note)} | ${cell(row.subject)} |`),
  ];
  for (const result of report.results) {
    for (const fix of result.fixes) {
      lines.push(
        "", `## ${fix.verdict === "verified" ? "Fix ready" : "Rejected patch"}: ${fix.branch}, attempt ${fix.attempt}`, "",
        `Written by ${fix.author}. ${fix.verdict === "verified" ? `Tests rerun ${fix.reruns} times by the Reviewer.` : fix.reasons.join(" ")}`,
        "", "```diff", fix.diff.trimEnd(), "```",
      );
    }
  }
  if (report.failedPasses.length > 0) {
    lines.push("", "## Failed passes", "", ...report.failedPasses.map((item) => `- ${item.pass}: ${cell(item.message)}`));
  }
  return `${lines.join("\n")}\n`;
}

export function saveReport(shiftDir: string, report: Report): void {
  mkdirSync(shiftDir, { recursive: true });
  writeJsonAtomic(join(shiftDir, "report.json"), report);
  writeFileSync(join(shiftDir, "morning-report.md"), redact(toMarkdown(report)));
}
