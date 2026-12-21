import { describe, expect, it } from "vitest";
import { investigate, outcomeOf, parseTests, wilson } from "../src/checks.ts";
import type { CheckResult, Commit, CommitHealth, Finding, Outcome } from "../src/types.ts";

function check(name: string, outcome: Outcome, runs = 3): CheckResult {
  const failures = outcome === "pass" ? 0 : outcome === "fail" ? runs : 1;
  return { name, kind: "script", runs, failures, outcome, ...(outcome === "pass" ? {} : { detail: `${name} ${outcome}` }) };
}

function commit(n: number): Commit {
  return { sha: `sha${n}`, short: `s${n}`, author: "dev", date: "2024-01-02T10:00:00+00:00", subject: `commit ${n}`, files: [] };
}

function health(sha: string, ...checks: CheckResult[]): CommitHealth {
  return { sha, checks, testsPassed: 0, durationMs: 0 };
}

/** One check followed over a window: its outcome before the window, then at each commit. */
function follow(before: Outcome, after: readonly Outcome[], name = "typecheck"): Finding[] {
  const commits = after.map((_, index) => commit(index + 1));
  const healths = after.map((outcome, index) => health(`sha${index + 1}`, check(name, outcome)));
  return investigate(health("base", check(name, before)), commits, healths);
}

describe("wilson", () => {
  it("knows nothing without runs", () => {
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
  });

  it("stays inside 0..1 and keeps low below high", () => {
    for (const [failures, runs] of [[0, 1], [1, 1], [0, 10], [3, 10], [10, 10], [1, 100]] as const) {
      const { low, high } = wilson(failures, runs);
      expect(low).toBeGreaterThanOrEqual(0);
      expect(high).toBeLessThanOrEqual(1);
      expect(low).toBeLessThanOrEqual(high);
    }
  });

  it("cannot rule out a failure after a few clean runs", () => {
    const { low, high } = wilson(0, 5);
    expect(low).toBe(0);
    expect(high).toBeGreaterThan(0.4);
  });

  it("narrows as evidence grows", () => {
    const few = wilson(1, 10);
    const many = wilson(10, 100);
    expect(many.high - many.low).toBeLessThan(few.high - few.low);
  });

  it("brackets the observed rate", () => {
    const { low, high } = wilson(5, 10);
    expect(low).toBeLessThan(0.5);
    expect(high).toBeGreaterThan(0.5);
    expect(low + high).toBeCloseTo(1, 10);
  });

  it("puts always-failing checks near 1", () => {
    const { low, high } = wilson(20, 20);
    expect(high).toBeCloseTo(1, 10);
    expect(low).toBeGreaterThan(0.8);
  });
});

describe("outcomeOf", () => {
  it("passes with no failures", () => {
    expect(outcomeOf(0, 3)).toBe("pass");
  });

  it("fails when every run failed", () => {
    expect(outcomeOf(3, 3)).toBe("fail");
    expect(outcomeOf(1, 1)).toBe("fail");
  });

  it("is flaky when only some runs failed", () => {
    expect(outcomeOf(1, 3)).toBe("flaky");
    expect(outcomeOf(2, 3)).toBe("flaky");
  });
});

describe("parseTests", () => {
  it("reads the spec reporter", () => {
    const output = [
      "▶ math",
      "  ✔ adds (0.5ms)",
      "  ✖ subtracts (1.2ms)",
      "✖ math (3.1ms)",
      "ℹ tests 2",
    ].join("\n");
    const tests = parseTests(output);
    expect(tests.get("adds")).toBe(true);
    expect(tests.get("subtracts")).toBe(false);
  });

  it("ignores spec lines that are not test results", () => {
    const tests = parseTests("✖ failing tests:\n✔ done\nsome noise (12ms)\n");
    expect(tests.size).toBe(0);
  });

  it("reads TAP output", () => {
    const output = ["TAP version 13", "ok 1 - adds", "not ok 2 - subtracts", "    ok 3 - nested", "1..3", "# pass 2"].join("\n");
    const tests = parseTests(output);
    expect(tests.get("adds")).toBe(true);
    expect(tests.get("subtracts")).toBe(false);
    expect(tests.get("nested")).toBe(true);
    expect(tests.size).toBe(3);
  });

  it("copes with Windows line endings", () => {
    const tests = parseTests("ok 1 - adds\r\nnot ok 2 - subtracts\r\n✔ spec (1ms)\r\n");
    expect(tests.get("adds")).toBe(true);
    expect(tests.get("subtracts")).toBe(false);
    expect(tests.get("spec")).toBe(true);
  });

  it("counts a duplicate name that fails once as failed, in either order (spec)", () => {
    expect(parseTests("✔ same (1ms)\n✖ same (1ms)\n").get("same")).toBe(false);
    expect(parseTests("✖ same (1ms)\n✔ same (1ms)\n").get("same")).toBe(false);
    expect(parseTests("✔ same (1ms)\n✔ same (1ms)\n").get("same")).toBe(true);
  });

  it("counts a duplicate name that fails once as failed, in either order (TAP)", () => {
    expect(parseTests("ok 1 - same\nnot ok 2 - same\n").get("same")).toBe(false);
    expect(parseTests("not ok 1 - same\nok 2 - same\n").get("same")).toBe(false);
    expect(parseTests("ok 1 - same\nok 2 - same\n").get("same")).toBe(true);
  });

  it("returns nothing for empty output", () => {
    expect(parseTests("").size).toBe(0);
  });
});

describe("investigate", () => {
  it("finds nothing when everything passes", () => {
    expect(follow("pass", ["pass", "pass"])).toEqual([]);
  });

  it("names the commit that started a regression", () => {
    const findings = follow("pass", ["pass", "fail", "fail"]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      id: "T1", kind: "regression", check: "typecheck", culprit: "sha2", failures: 6, runs: 9, detail: "typecheck fail",
    });
  });

  it("blames the first commit of the final failing run, not an earlier failure that recovered", () => {
    const [finding] = follow("pass", ["fail", "pass", "fail", "fail"]);
    expect(finding?.kind).toBe("regression");
    expect(finding?.culprit).toBe("sha3");
  });

  it("blames the head when only the last commit fails", () => {
    expect(follow("pass", ["pass", "pass", "fail"])[0]?.culprit).toBe("sha3");
  });

  it("blames the only commit of a one-commit window", () => {
    expect(follow("pass", ["fail"])[0]).toMatchObject({ kind: "regression", culprit: "sha1" });
  });

  it("reports a break that a later commit repaired as healed", () => {
    const [finding] = follow("pass", ["pass", "fail", "pass"]);
    expect(finding).toMatchObject({ kind: "healed", culprit: "sha2", healedBy: "sha3" });
  });

  it("names the first failing commit as culprit of a healed check", () => {
    expect(follow("pass", ["fail", "fail", "pass"])[0]).toMatchObject({ kind: "healed", culprit: "sha1", healedBy: "sha3" });
  });

  it("reports a check that wobbles as flaky, with no culprit", () => {
    const [finding] = follow("pass", ["pass", "flaky", "pass"]);
    expect(finding?.kind).toBe("flaky");
    expect(finding?.culprit).toBeUndefined();
    expect(finding?.failures).toBe(1);
    expect(finding?.runs).toBe(9);
  });

  it("prefers flaky over regression when the check wobbled somewhere in the window", () => {
    expect(follow("pass", ["flaky", "fail"])[0]?.kind).toBe("flaky");
  });

  it("calls a failure that was already there before the window pre-existing", () => {
    const [finding] = follow("fail", ["fail", "fail"]);
    expect(finding?.kind).toBe("pre-existing");
    expect(finding?.culprit).toBeUndefined();
  });

  it("numbers findings in order and keeps checks apart", () => {
    const commits = [commit(1), commit(2)];
    const healths = [
      health("sha1", check("lint", "pass"), check("typecheck", "flaky"), check("unit", "pass")),
      health("sha2", check("lint", "pass"), check("typecheck", "pass"), check("unit", "fail")),
    ];
    const baseline = health("base", check("lint", "pass"), check("typecheck", "pass"), check("unit", "pass"));
    const findings = investigate(baseline, commits, healths);
    expect(findings.map((finding) => [finding.id, finding.check, finding.kind])).toEqual([
      ["T1", "typecheck", "flaky"],
      ["T2", "unit", "regression"],
    ]);
    expect(findings[1]?.culprit).toBe("sha2");
  });

  it("uses the detail of the last failing commit", () => {
    const commits = [commit(1), commit(2)];
    const first = { ...check("typecheck", "fail"), detail: "old error" };
    const second = { ...check("typecheck", "fail"), detail: "new error" };
    const findings = investigate(health("base", check("typecheck", "pass")), commits, [health("sha1", first), health("sha2", second)]);
    expect(findings[0]?.detail).toBe("new error");
    expect(findings[0]?.culprit).toBe("sha1");
  });
});
