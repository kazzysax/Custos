import { describe, expect, it } from "vitest";
import { compareHealth, screenPatch } from "../src/repair.ts";
import type { CheckResult, CommitHealth, Outcome } from "../src/types.ts";

const GOOD_DIFF = ["--- a/src/a.ts", "+++ b/src/a.ts", "@@ -1 +1 @@", "-const a = 1;", "+const a = 2;"].join("\n");

function diffAdding(line: string): string {
  return ["--- a/src/a.ts", "+++ b/src/a.ts", "@@ -1 +1,2 @@", " const a = 1;", `+${line}`].join("\n");
}

describe("screenPatch", () => {
  it("accepts an ordinary change", () => {
    expect(screenPatch(["src/a.ts"], GOOD_DIFF)).toEqual([]);
  });

  it("rejects an empty patch", () => {
    expect(screenPatch([], "")).toEqual(["The patch changed nothing."]);
  });

  it.each([
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "tsconfig.build.json",
    ".github/workflows/ci.yml",
    ".env",
    ".env.local",
    "web/package.json",
    "packages/app/tsconfig.base.json",
  ])("rejects an edit to the protected file %s", (file) => {
    const reasons = screenPatch([file], GOOD_DIFF);
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toContain(file);
  });

  it("does not mistake look-alike names for protected files", () => {
    expect(screenPatch(["src/package.json.ts", "src/environment.ts", "src/my-package.json.md"], GOOD_DIFF)).toEqual([]);
  });

  it("reports every protected file", () => {
    expect(screenPatch(["package.json", "src/a.ts", ".env"], GOOD_DIFF)).toHaveLength(2);
  });

  it("rejects an added @ts-ignore", () => {
    const reasons = screenPatch(["src/a.ts"], diffAdding("// @ts-ignore"));
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toContain("@ts-ignore");
  });

  it.each(["@ts-nocheck", "@ts-expect-error", "eslint-disable", "as any", ".skip(", ".only(", "NOSONAR"])(
    "rejects an added %s",
    (escape) => {
      const reasons = screenPatch(["src/a.ts"], diffAdding(`foo(); // ${escape}`));
      expect(reasons.some((reason) => reason.includes(`"${escape}"`))).toBe(true);
    },
  );

  it("allows a patch that removes an @ts-ignore", () => {
    const diff = ["--- a/src/a.ts", "+++ b/src/a.ts", "@@ -1,2 +1 @@", "-// @ts-ignore", " const a = 1;"].join("\n");
    expect(screenPatch(["src/a.ts"], diff)).toEqual([]);
  });

  it("allows an @ts-ignore that is only unchanged context", () => {
    const diff = ["--- a/src/a.ts", "+++ b/src/a.ts", "@@ -1,2 +1,2 @@", " // @ts-ignore", "-const a = 1;", "+const a = 2;"].join("\n");
    expect(screenPatch(["src/a.ts"], diff)).toEqual([]);
  });

  it("combines protected-file and escape reasons", () => {
    expect(screenPatch(["package.json"], diffAdding("// @ts-ignore"))).toHaveLength(2);
  });
});

function check(name: string, outcome: Outcome): CheckResult {
  return { name, kind: "script", runs: 3, failures: outcome === "pass" ? 0 : outcome === "fail" ? 3 : 1, outcome };
}

function health(...checks: CheckResult[]): CommitHealth {
  return { sha: "head", checks, testsPassed: 0, durationMs: 0 };
}

describe("compareHealth", () => {
  it("accepts a patch that fixes the target and breaks nothing", () => {
    const before = health(check("typecheck", "fail"), check("unit", "pass"));
    const after = health(check("typecheck", "pass"), check("unit", "pass"));
    expect(compareHealth(before, after, "typecheck")).toEqual([]);
  });

  it("rejects a patch when the target still fails", () => {
    const before = health(check("typecheck", "fail"));
    expect(compareHealth(before, health(check("typecheck", "fail")), "typecheck")).toEqual(['"typecheck" still does not pass.']);
  });

  it("rejects a patch when the target is only flaky now", () => {
    const before = health(check("typecheck", "fail"));
    expect(compareHealth(before, health(check("typecheck", "flaky")), "typecheck")).toHaveLength(1);
  });

  it("rejects a patch when the target is gone", () => {
    const before = health(check("typecheck", "fail"));
    expect(compareHealth(before, health(), "typecheck")).toEqual(['"typecheck" still does not pass.']);
  });

  it("rejects a patch that breaks a check that was passing", () => {
    const before = health(check("typecheck", "fail"), check("unit", "pass"));
    const after = health(check("typecheck", "pass"), check("unit", "fail"));
    expect(compareHealth(before, after, "typecheck")).toEqual(['"unit" passed before the patch and does not now.']);
  });

  it("rejects a patch that makes a passing check flaky", () => {
    const before = health(check("typecheck", "fail"), check("unit", "pass"));
    const after = health(check("typecheck", "pass"), check("unit", "flaky"));
    expect(compareHealth(before, after, "typecheck")).toHaveLength(1);
  });

  it("rejects a patch that makes a check disappear", () => {
    const before = health(check("typecheck", "fail"), check("unit", "pass"));
    const after = health(check("typecheck", "pass"));
    expect(compareHealth(before, after, "typecheck")).toEqual(['"unit" disappeared.']);
  });

  it("does not hold the patch to checks that were already failing", () => {
    const before = health(check("typecheck", "fail"), check("lint", "fail"), check("unit", "flaky"));
    const after = health(check("typecheck", "pass"), check("lint", "fail"));
    expect(compareHealth(before, after, "typecheck")).toEqual([]);
  });

  it("lists every problem", () => {
    const before = health(check("typecheck", "fail"), check("unit", "pass"), check("lint", "pass"));
    const after = health(check("typecheck", "fail"), check("unit", "fail"));
    expect(compareHealth(before, after, "typecheck")).toHaveLength(3);
  });

  it("accepts new checks appearing after the patch", () => {
    const before = health(check("typecheck", "fail"));
    const after = health(check("typecheck", "pass"), check("new test", "pass"));
    expect(compareHealth(before, after, "typecheck")).toEqual([]);
  });
});
