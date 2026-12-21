import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Ledger, redact, within, writeJsonAtomic } from "../src/ledger.ts";
import { passDir, type PassResult } from "../src/pass.ts";
import { buildReport, saveReport, toMarkdown } from "../src/report.ts";
import type { CommitHealth, Outcome } from "../src/types.ts";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "custos-report-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function commit(short: string) {
  return { sha: short.repeat(5), short, author: "a", date: "2026-01-01T10:00:00Z", subject: `Change | ${short}`, files: [] };
}

function health(sha: string, outcome: Outcome): CommitHealth {
  const failures = outcome === "pass" ? 0 : 1;
  return { sha, checks: [{ name: "typecheck", kind: "script", runs: 1, failures, outcome }], testsPassed: 3, durationMs: 1 };
}

function seed(): void {
  writeJsonAtomic(join(dir, "plan.json"), { name: "night", source: "repo", startedAt: "2026-01-01T18:00:00Z", replay: false });
  const [good, culprit, later] = [commit("aaaaaaa"), commit("bbbbbbb"), commit("ccccccc")];
  const result: PassResult = {
    pass: "p1",
    window: { id: "p1", base: "base", head: later.sha, label: "p1", mode: "live" },
    commits: [good, culprit, later],
    healths: [health("base", "pass"), health(good.sha, "pass"), health(culprit.sha, "fail"), health(later.sha, "fail")],
    findings: [{ id: "T1", kind: "regression", check: "typecheck", culprit: culprit.sha, failures: 2, runs: 2, detail: "" }],
    fixes: [],
    brief: "",
    endedAt: "2026-01-01T19:00:00Z",
  };
  writeJsonAtomic(join(passDir(dir, "p1"), "result.json"), result);
  const ledger = new Ledger(dir, "night");
  ledger.log("foreman", "p1", "pass-failed", "a dropped connection");
  ledger.log("scribe", "p1", "filed", "Filed");
  ledger.log("foreman", "p2", "pass-failed", "never recovered");
}

describe("buildReport", () => {
  it("does not call a commit safe when it still carries an earlier break", () => {
    seed();
    const report = buildReport(dir);
    expect(report.commits.map((row) => row.status)).toEqual(["safe", "broken", "still failing"]);
    expect(report.commits[2]?.note).toBe("Carries the typecheck failure from bbbbbbb");
    expect(report.verdict).toBe("1 of 3 commits safe, 1 still broken, 1 built on a broken one.");
  });

  it("lists only the passes that never recovered", () => {
    seed();
    expect(buildReport(dir).failedPasses).toEqual([{ pass: "p2", message: "never recovered" }]);
  });

  it("escapes table cells in the markdown", () => {
    seed();
    const report = buildReport(dir);
    saveReport(dir, report);
    expect(toMarkdown(report)).toContain(String.raw`Change \| aaaaaaa`);
  });

  it("refuses a folder without a plan", () => {
    expect(() => buildReport(dir)).toThrow("No shift found");
  });
});

describe("redact and within", () => {
  it("masks credentials and leaves commit hashes alone", () => {
    const key = ["sk", "or", "v1", "0123456789abcdef0123"].join("-");
    expect(redact(`key ${key} at 4f40b0c`)).toBe("key [redacted] at 4f40b0c");
  });

  it("keeps names inside their folder", () => {
    expect(within(dir, "night")).toBe(join(dir, "night"));
    expect(() => within(dir, "../elsewhere")).toThrow("is not inside");
    expect(() => within(dir, ".")).toThrow("is not inside");
  });
});
