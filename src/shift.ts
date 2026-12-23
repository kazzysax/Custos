import type { Inspector, SonarGate } from "./inspect-patch.ts";
import { join } from "node:path";
import { inspect } from "./checks.ts";
import type { Crew } from "./crew.ts";
import { replayWindows, type Repo } from "./git.ts";
import { Ledger, readJson, readLedger, within, writeJsonAtomic } from "./ledger.ts";
import { loadResult, runPass, type PassContext } from "./pass.ts";
import type { Patcher } from "./repair.ts";
import { buildReport, saveReport } from "./report.ts";
import type { Window } from "./types.ts";

const PASS_TRIES = 2;
const RETRY_PAUSE_MS = 60_000;

export interface ShiftOptions {
  readonly name: string;
  readonly source: string;
  readonly hours: number;
  readonly intervalMinutes: number;
  /** Check only this many recent commits, then clock out. */
  readonly last?: number;
  readonly replay: boolean;
  readonly cuts: readonly string[];
  readonly reruns: number;
  readonly verifyRuns: number;
  readonly maxAttempts: number;
  /** Keep this shift off the public site. */
  readonly private?: boolean;
}

export interface Plan extends ShiftOptions {
  readonly startedAt: string;
  readonly endsAt: string;
  readonly head: string;
  readonly windows: readonly Window[];
}

export interface ShiftDeps {
  readonly runsDir: string;
  readonly repo: Repo;
  readonly crew: Crew;
  readonly patcher: Patcher;
  readonly sonar?: SonarGate;
  readonly inspector?: Inspector;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
  /** Shares the shift as it stands. Called after every pass and at the end. */
  readonly publish?: (shiftDir: string) => Promise<void>;
}

async function recentWindow(repo: Repo, head: string, count: number): Promise<Window[]> {
  const all = await repo.commits(undefined, head);
  const base = all.at(-count - 1) ?? all[0];
  if (!base || base.sha === head) return [];
  const reviewed = Math.min(count, all.length - 1);
  return [{ id: `last-${reviewed}-${head.slice(0, 7)}`, base: base.sha, head, label: `the last ${reviewed} commits`, mode: "live" }];
}

export async function planShift(options: ShiftOptions, repo: Repo, now: number): Promise<Plan> {
  await repo.fetch();
  const head = await repo.remoteHead();
  let windows: Window[] = [];
  if (options.last) windows = await recentWindow(repo, head, options.last);
  else if (options.replay) windows = replayWindows(await repo.commits(undefined, head), options.cuts);
  return {
    ...options,
    startedAt: new Date(now).toISOString(),
    endsAt: new Date(now + options.hours * 3_600_000).toISOString(),
    head,
    windows,
  };
}

function greeting(plan: Plan): string {
  if (plan.last) return `Clocked in to check ${plan.windows[0]?.label ?? "a repo with nothing to compare yet"}`;
  return `Clocked in for ${plan.hours} hours, ${plan.windows.length} windows queued`;
}

/**
 * The Foreman: runs the whole shift. The plan is written once, so starting the same shift again after
 * a crash continues it: finished passes are skipped and the interrupted one resumes at its checkpoint.
 */
export async function runShift(options: ShiftOptions, deps: ShiftDeps): Promise<void> {
  const { repo, now } = deps;
  const shiftDir = within(deps.runsDir, options.name);
  const planFile = join(shiftDir, "plan.json");
  const existing = readJson<Plan>(planFile);
  const plan = existing ?? (await planShift(options, repo, now()));
  if (!existing) writeJsonAtomic(planFile, plan);

  const ledger = new Ledger(shiftDir, plan.name);
  ledger.log(
    "foreman", "shift", existing ? "clock-in-again" : "clock-in",
    existing ? "The process restarted. Picking the shift back up" : greeting(plan),
    { pid: process.pid, endsAt: plan.endsAt },
  );
  const context: PassContext = {
    repo, ledger, shiftDir, crew: deps.crew, patcher: deps.patcher,
    ...(deps.sonar ? { sonar: deps.sonar } : {}), ...(deps.inspector ? { inspector: deps.inspector } : {}),
    reruns: plan.reruns, verifyRuns: plan.verifyRuns, maxAttempts: plan.maxAttempts,
  };
  const end = plan.last ? Number.POSITIVE_INFINITY : Date.parse(plan.endsAt);
  const interval = plan.last ? 0 : plan.intervalMinutes * 60_000;
  const refresh = async (): Promise<void> => {
    saveReport(shiftDir, buildReport(shiftDir));
    await deps.publish?.(shiftDir);
  };

  const attempt = async (window: Window): Promise<void> => {
    if (loadResult(shiftDir, window.id)) return;
    const started = now();
    let failures = readLedger(ledger.file).filter((entry) => entry.pass === window.id && entry.event === "pass-failed").length;
    if (failures >= PASS_TRIES) return;
    // A retry resumes at the step that failed, so a dropped connection costs one step and not the pass.
    while (failures < PASS_TRIES) {
      try {
        await runPass(window, context);
        break;
      } catch (error) {
        failures += 1;
        const message = error instanceof Error ? error.message : String(error);
        ledger.log("foreman", window.id, "pass-failed", `Pass failed, try ${failures} of ${PASS_TRIES}: ${message.slice(0, 500)}`);
        if (failures < PASS_TRIES) await deps.sleep(RETRY_PAUSE_MS);
      }
    }
    await refresh();
    await deps.sleep(Math.max(0, Math.min(interval - (now() - started), end - now())));
  };

  for (const window of plan.windows) {
    if (now() >= end) break;
    await attempt(window);
  }
  while (!plan.last && now() < end) {
    const started = now();
    const fresh = await patrol(plan, context);
    if (fresh) await attempt(fresh);
    await refresh();
    await deps.sleep(Math.max(0, Math.min(interval - (now() - started), end - now())));
  }

  const report = buildReport(shiftDir);
  const summary = await deps.crew.ask("scribe", JSON.stringify(report.facts));
  writeJsonAtomic(join(shiftDir, "summary.json"), summary.live ? summary.text : "");
  ledger.log("foreman", "shift", "clock-out", "Shift over. The morning report is on your desk");
  await refresh();
}

/** Between passes: look for new commits; when there are none, keep hunting flaky tests on the head. */
async function patrol(plan: Plan, context: PassContext): Promise<Window | undefined> {
  const { repo, ledger, shiftDir } = context;
  const headFile = join(shiftDir, "live-head.json");
  const known = readJson<string>(headFile) ?? plan.head;
  try {
    await repo.fetch();
    const head = await repo.remoteHead();
    if (head !== known) {
      const window: Window = { id: `live-${head.slice(0, 7)}`, base: known, head, label: "commits made tonight", mode: "live" };
      ledger.log("scout", window.id, "new-commits", `New commits arrived: ${known.slice(0, 7)} to ${head.slice(0, 7)}`);
      writeJsonAtomic(headFile, head);
      return window;
    }
    await repo.checkout(head);
    const health = await inspect(repo.dir, head, context.reruns);
    const bad = health.checks.filter((check) => check.outcome !== "pass").map((check) => check.name);
    ledger.log(
      "qa", "patrol", "patrol",
      bad.length === 0
        ? `No new commits. Reran ${health.testsPassed} tests ${context.reruns} times on ${head.slice(0, 7)}, all steady`
        : `No new commits, but ${head.slice(0, 7)} wobbled: ${bad.join(", ")}`,
      { sha: head, testsPassed: health.testsPassed, runs: context.reruns, bad },
    );
  } catch (error) {
    ledger.log("foreman", "patrol", "patrol-failed", error instanceof Error ? error.message.slice(0, 500) : String(error));
  }
  return undefined;
}
