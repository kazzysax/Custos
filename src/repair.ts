import { inspect } from "./checks.ts";
import type { Crew } from "./crew.ts";
import { describeFinding } from "./crew.ts";
import type { Repo } from "./git.ts";
import type { Ledger } from "./ledger.ts";
import { run } from "./proc.ts";
import type { Commit, CommitHealth, Finding, FixAttempt } from "./types.ts";

export interface PatchResult {
  readonly ok: boolean;
  readonly author: string;
  readonly summary: string;
}

/** Whoever edits the files. Tirion in production, a stand-in in tests. */
export type Patcher = (dir: string, order: string) => Promise<PatchResult>;

const PROTECTED = [/(^|\/)package(-lock)?\.json$/, /(^|\/)tsconfig[^/]*\.json$/, /(^|\/)\.github\//, /(^|\/)\.env/];
const ESCAPES = ["@ts-ignore", "@ts-nocheck", "@ts-expect-error", "eslint-disable", "as any", ".skip(", ".only(", "NOSONAR"];

/** Has Tirion, Sonar's coding agent, make the edit in Custos's own clone. */
export function tirionPatcher(binary = process.env.TIRION_BIN ?? "tirion"): Patcher {
  return async (dir, order) => {
    const prompt =
      `${order}\n\nMake that change in this repository now. Edit only the files the fix needs. Do not commit, ` +
      "do not touch configuration or lockfiles, and do not weaken or skip any test. Finish with one sentence on what you changed.";
    const model = process.env.CUSTOS_TIRION_MODEL ?? "anthropic/claude-sonnet-5.5";
    const result = await run(
      binary,
      [
        "--build-provider-profile", "openrouter",
        "--build-base-model", model,
        "--max-output-tokens", "8000",
        "--max-model-requests", "12",
        "--no-subagents",
        "--no-memory-auto-save",
        "--access", "workspace",
        "--quiet",
        "--prompt", prompt,
      ],
      { cwd: dir, timeoutMs: 600_000 },
    );
    return { ok: result.code === 0, author: "Tirion", summary: result.output.trim().slice(-600) };
  };
}

/** The part of the review no argument can get around: what the patch touched and what it tried to hide. */
export function screenPatch(files: readonly string[], diff: string): string[] {
  const reasons: string[] = [];
  if (files.length === 0) return ["The patch changed nothing."];
  for (const file of files) {
    if (PROTECTED.some((pattern) => pattern.test(file))) reasons.push(`It edits a protected file: ${file}.`);
  }
  const lines = diff.split("\n");
  const added = lines.filter((line) => line.startsWith("+") && !line.startsWith("+++")).join("\n");
  for (const escape of ESCAPES) {
    if (added.includes(escape)) reasons.push(`It adds "${escape}", which hides a problem instead of fixing it.`);
  }
  return reasons;
}

/** Compares the patched code with the broken head: the target must pass and nothing else may get worse. */
export function compareHealth(before: CommitHealth, after: CommitHealth, target: string): string[] {
  const reasons: string[] = [];
  const now = new Map(after.checks.map((check) => [check.name, check]));
  if (now.get(target)?.outcome !== "pass") reasons.push(`"${target}" still does not pass.`);
  for (const check of before.checks) {
    if (check.name === target || check.outcome !== "pass") continue;
    const current = now.get(check.name);
    if (!current) reasons.push(`"${check.name}" disappeared.`);
    else if (current.outcome !== "pass") reasons.push(`"${check.name}" passed before the patch and does not now.`);
  }
  return reasons;
}

export interface RepairContext {
  readonly repo: Repo;
  readonly crew: Crew;
  readonly ledger: Ledger;
  readonly patcher: Patcher;
  readonly pass: string;
  readonly head: string;
  readonly headHealth: CommitHealth;
  readonly commits: readonly Commit[];
  readonly verifyRuns: number;
  readonly maxAttempts: number;
}

/** Engineer proposes, Reviewer disposes. A rejected patch goes back with the reasons until attempts run out. */
export async function repair(finding: Finding, context: RepairContext): Promise<FixAttempt[]> {
  const { repo, crew, ledger, pass } = context;
  const culprit = context.commits.find((commit) => commit.sha === finding.culprit);
  const branch = `custos/fix-${culprit?.short ?? finding.id}-${finding.id.toLowerCase()}`;
  const culpritDiff = culprit ? await repo.git("show", "--format=", culprit.sha) : "";
  const brief = describeFinding(finding, culprit, culpritDiff);
  const attempts: FixAttempt[] = [];

  for (let attempt = 1; attempt <= context.maxAttempts; attempt += 1) {
    await repo.startBranch(branch, context.head);
    const previous = attempts.at(-1)?.reasons.join(" ") ?? "";
    const order = await crew.ask("engineer", previous ? `${brief}\n\nYour last patch was rejected: ${previous}` : brief);
    ledger.log("engineer", pass, "work-order", `${finding.id}: working on ${branch}, attempt ${attempt}`, {
      finding: finding.id,
      order: order.text,
      modelLive: order.live,
    });
    const patch = await context.patcher(repo.dir, order.live ? order.text : brief);
    const files = await repo.changedFiles();
    const diff = await repo.diff();
    ledger.log("engineer", pass, "patched", `${finding.id}: ${patch.author} changed ${files.join(", ") || "nothing"}`, {
      finding: finding.id,
      files,
      summary: patch.summary,
    });
    const reasons = patch.ok ? await review(finding, diff, files, context) : [`${patch.author} failed: ${patch.summary}`];
    const verdict = reasons.length === 0 ? "verified" : "rejected";
    attempts.push({
      findingId: finding.id, attempt, branch, author: patch.author, explanation: order.live ? order.text : patch.summary,
      diff, verdict, reasons, reruns: context.verifyRuns,
    });
    if (verdict === "verified") {
      await repo.git("commit", "--quiet", "--no-verify", "-m", `fix: repair ${finding.check} broken by ${culprit?.short ?? "an earlier commit"}`);
      ledger.log("reviewer", pass, "verified", `${finding.id}: verified, waiting on ${branch}`, { finding: finding.id, branch });
      return attempts;
    }
    ledger.log("reviewer", pass, "rejected", `${finding.id}: sent back. ${reasons.join(" ")}`, { finding: finding.id, reasons });
  }
  await repo.checkout(context.head);
  await repo.git("branch", "--quiet", "-D", branch);
  return attempts;
}

async function review(finding: Finding, diff: string, files: readonly string[], context: RepairContext): Promise<string[]> {
  const screened = screenPatch(files, diff);
  if (screened.length > 0) return screened;
  context.ledger.log("reviewer", context.pass, "retest", `${finding.id}: retesting the patch ${context.verifyRuns} times`, {
    finding: finding.id,
  });
  const health = await inspect(context.repo.dir, "patched", context.verifyRuns);
  const broken = compareHealth(context.headHealth, health, finding.check);
  if (broken.length > 0) return broken;
  const opinion = await context.crew.ask("reviewer", `Problem: ${finding.check}\n${finding.detail}\n\nPatch:\n${diff.slice(0, 14_000)}`);
  // No independent opinion means no approval: the checks alone are not enough to verify a fix.
  if (!opinion.live) return ["The Reviewer could not be reached, so nobody independent approved the patch."];
  const [first = "", ...rest] = opinion.text.split("\n");
  if (first.trim() === "APPROVE") {
    context.ledger.log("reviewer", context.pass, "opinion", `${finding.id}: ${rest.join(" ").trim()}`, { finding: finding.id });
    return [];
  }
  return [rest.join(" ").trim() || opinion.text];
}
