import { spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readLedger, redact, within } from "./ledger.ts";
import { killTree } from "./proc.ts";

const GITHUB = /^(?:https:\/\/github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/;
const MOST_COMMITS = 30;
const MOST_HOURS = 24;

export interface Order {
  readonly repo: string;
  readonly name: string;
  readonly args: readonly string[];
}

/** Turns what someone typed into a command line, accepting only GitHub repos and sane numbers. */
export function planOrder(input: unknown, now: Date): Order {
  const { repo, commits, hours } = (input ?? {}) as Record<string, unknown>;
  const match = typeof repo === "string" ? GITHUB.exec(repo.trim()) : null;
  if (!match?.[1] || !match[2] || /^\.+$/.test(match[2])) throw new Error("Enter a GitHub repo, such as owner/name");
  const url = `https://github.com/${match[1]}/${match[2]}`;
  const slug = match[2].toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/(?:^-)|(?:-$)/g, "") || "repo";
  const stamp = now.toISOString().slice(5, 19).replaceAll(/\D/g, "");
  const base = ["shift", "--repo", url, "--name", `${slug}-${stamp}`];
  if (hours !== undefined) {
    if (typeof hours !== "number" || !(hours > 0 && hours <= MOST_HOURS)) throw new Error(`Watch for up to ${MOST_HOURS} hours`);
    return { repo: url, name: `${slug}-${stamp}`, args: [...base, "--hours", String(hours)] };
  }
  if (!Number.isInteger(commits) || (commits as number) < 1 || (commits as number) > MOST_COMMITS) {
    throw new Error(`Check between 1 and ${MOST_COMMITS} commits`);
  }
  return { repo: url, name: `${slug}-${stamp}`, args: [...base, "--last", String(commits)] };
}

/** The process id of a shift that is still running, if there is one. */
export function runningPid(shiftDir: string): number | undefined {
  const entries = readLedger(join(shiftDir, "ledger.jsonl"));
  const start = entries.findLast((entry) => entry.event === "clock-in" || entry.event === "clock-in-again");
  const pid = start?.data?.pid;
  if (typeof pid !== "number" || entries.at(-1)?.event === "clock-out" || entries.at(-1)?.event === "stopped") return undefined;
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    return undefined;
  }
}

/** The error a crashed shift printed, without the stack trace. */
export function crashReason(output: string): string {
  const line = /^\w*Error: (.+)$/m.exec(output)?.[1]?.trim();
  return line ? redact(line).slice(0, 200) : "The shift stopped before it could start";
}

/** Starts a shift as its own process, so closing the office does not end the work. */
export function launch(order: Order, cli: string, runsDir: string, onCrash: (reason: string) => void): void {
  const dir = within(runsDir, order.name);
  mkdirSync(dir, { recursive: true });
  const output = join(dir, "console.log");
  const log = openSync(output, "a");
  try {
    const child = spawn(process.execPath, [cli, ...order.args], { detached: true, windowsHide: true, stdio: ["ignore", log, log] });
    child.on("error", (error) => onCrash(error.message));
    child.on("exit", (code) => {
      if (code) onCrash(crashReason(readFileSync(output, "utf8")));
    });
    child.unref();
  } finally {
    closeSync(log);
  }
}

export function stop(pid: number): void {
  killTree(pid);
}
