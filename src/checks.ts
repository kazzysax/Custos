import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { npm } from "./proc.ts";
import type { CheckResult, Commit, CommitHealth, Finding, Outcome } from "./types.ts";

const SCRIPTS = ["typecheck", "lint"] as const;
const DETAIL_LIMIT = 1_500;
const SUITE = "test suite";

/** Wilson 95% interval for a failure rate: honest about how little a handful of reruns can prove. */
export function wilson(failures: number, runs: number): { low: number; high: number } {
  if (runs === 0) return { low: 0, high: 1 };
  const z = 1.96;
  const rate = failures / runs;
  const scale = 1 + (z * z) / runs;
  const centre = rate + (z * z) / (2 * runs);
  const margin = z * Math.sqrt((rate * (1 - rate)) / runs + (z * z) / (4 * runs * runs));
  return { low: Math.max(0, (centre - margin) / scale), high: Math.min(1, (centre + margin) / scale) };
}

export function outcomeOf(failures: number, runs: number): Outcome {
  if (failures === 0) return "pass";
  return failures === runs ? "fail" : "flaky";
}

/** Reads test names and results from Node's spec and TAP reporters. */
export function parseTests(output: string): Map<string, boolean> {
  const tests = new Map<string, boolean>();
  for (const raw of output.split("\n")) {
    const line = raw.trim();
    const symbol = line.charAt(0);
    if (symbol === "✔" || symbol === "✖") {
      const end = line.lastIndexOf(" (");
      if (end === -1 || !line.endsWith("ms)")) continue;
      const name = line.slice(1, end).trim();
      tests.set(name, symbol === "✔" && tests.get(name) !== false);
      continue;
    }
    const tap = /^(not ok|ok) \d+ - (.+)$/.exec(line);
    if (tap?.[2]) tests.set(tap[2], tap[1] === "ok" && tests.get(tap[2]) !== false);
  }
  return tests;
}

function scriptsOf(dir: string): Record<string, string> {
  const file = join(dir, "package.json");
  if (!existsSync(file)) return {};
  return (JSON.parse(readFileSync(file, "utf8")) as { scripts?: Record<string, string> }).scripts ?? {};
}

/** Installs dependencies only when the lockfile changed since the last install. */
export async function install(dir: string): Promise<void> {
  const lock = join(dir, "package-lock.json");
  if (!existsSync(lock)) return;
  const hash = createHash("sha256").update(readFileSync(lock)).digest("hex");
  const marker = join(dir, "node_modules", ".custos-lock");
  if (existsSync(marker) && readFileSync(marker, "utf8") === hash) return;
  const result = await npm(["ci", "--no-audit", "--no-fund"], { cwd: dir, timeoutMs: 600_000 });
  if (result.code !== 0) throw new Error(`npm ci failed: ${result.output.slice(-DETAIL_LIMIT)}`);
  writeFileSync(marker, hash);
}

function lastLines(output: string): string {
  return output.trim().slice(-DETAIL_LIMIT);
}

/** Runs type-check, lint and the tests, repeating the tests `reruns` times to separate broken from flaky. */
export async function inspect(dir: string, sha: string, reruns: number): Promise<CommitHealth> {
  const started = Date.now();
  await install(dir);
  const scripts = scriptsOf(dir);
  const checks: CheckResult[] = [];
  for (const name of SCRIPTS) {
    if (!scripts[name]) continue;
    const result = await npm(["run", "--silent", name], { cwd: dir });
    const failures = result.code === 0 ? 0 : 1;
    checks.push({
      name,
      kind: "script",
      runs: 1,
      failures,
      outcome: outcomeOf(failures, 1),
      ...(failures ? { detail: lastLines(result.output) } : {}),
    });
  }
  const tests = scripts.test ? await rerunTests(dir, reruns) : [];
  return {
    sha,
    checks: [...checks, ...tests],
    testsPassed: tests.filter((test) => test.outcome === "pass" && test.name !== SUITE).length,
    durationMs: Date.now() - started,
  };
}

async function rerunTests(dir: string, reruns: number): Promise<CheckResult[]> {
  const tally = new Map<string, { runs: number; failures: number; detail?: string }>();
  const count = (name: string, passed: boolean, output: string): void => {
    const entry = tally.get(name) ?? { runs: 0, failures: 0 };
    entry.runs += 1;
    if (!passed) {
      entry.failures += 1;
      entry.detail = lastLines(output);
    }
    tally.set(name, entry);
  };
  for (let index = 0; index < reruns; index += 1) {
    const result = await npm(["test", "--silent"], { cwd: dir });
    const tests = parseTests(result.output);
    for (const [name, passed] of tests) count(name, passed, result.output);
    // A suite that fails without naming a test (a crash, a timeout) is a finding of its own.
    const unexplained = result.code !== 0 && ![...tests.values()].includes(false);
    count(SUITE, !unexplained, result.output);
  }
  return [...tally].map(([name, entry]) => ({
    name,
    kind: "test" as const,
    ...entry,
    outcome: outcomeOf(entry.failures, entry.runs),
  }));
}

interface CheckHistory {
  readonly before: CheckResult | undefined;
  readonly after: ReadonlyArray<{ commit: Commit; check: CheckResult | undefined }>;
}

function classify(name: string, history: CheckHistory): Omit<Finding, "id"> | undefined {
  const seen = history.after.flatMap((entry) => (entry.check ? [{ commit: entry.commit, check: entry.check }] : []));
  const last = seen.at(-1);
  if (!last) return undefined;
  const totals = seen.reduce(
    (sum, { check }) => ({ failures: sum.failures + check.failures, runs: sum.runs + check.runs }),
    { failures: 0, runs: 0 },
  );
  const failing = seen.filter(({ check }) => check.outcome === "fail");
  const evidence = { check: name, ...totals, detail: failing.at(-1)?.check.detail ?? last.check.detail ?? "" };

  if (seen.some(({ check }) => check.outcome === "flaky")) return { kind: "flaky", ...evidence };
  if (history.before?.outcome === "fail") {
    return last.check.outcome === "fail" ? { kind: "pre-existing", ...evidence } : undefined;
  }
  const first = seen.findIndex(({ check }) => check.outcome === "fail");
  if (first === -1) return undefined;
  if (last.check.outcome === "fail") {
    // The culprit is the commit that started the unbroken run of failures reaching the head.
    const lastPass = seen.findLastIndex(({ check }) => check.outcome === "pass");
    return { kind: "regression", culprit: seen[lastPass + 1]?.commit.sha ?? "", ...evidence };
  }
  const healer = seen.slice(first).find(({ check }) => check.outcome === "pass");
  return { kind: "healed", culprit: seen[first]?.commit.sha ?? "", healedBy: healer?.commit.sha ?? "", ...evidence };
}

/** The Detective: compares every check across the window and names the commit that broke it. */
export function investigate(
  baseline: CommitHealth,
  commits: readonly Commit[],
  healths: readonly CommitHealth[],
): Finding[] {
  const bySha = new Map(healths.map((health) => [health.sha, new Map(health.checks.map((c) => [c.name, c]))]));
  const names = new Set(healths.flatMap((health) => health.checks.map((check) => check.name)));
  const findings: Finding[] = [];
  for (const name of names) {
    const found = classify(name, {
      before: baseline.checks.find((check) => check.name === name),
      after: commits.map((commit) => ({ commit, check: bySha.get(commit.sha)?.get(name) })),
    });
    if (found) findings.push({ id: `T${findings.length + 1}`, ...found });
  }
  return findings;
}
