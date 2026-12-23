import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { functionModel, type ScriptedModel } from "@future-agi/omega-core/testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Crew } from "../src/crew.ts";
import { Repo } from "../src/git.ts";
import { readLedger } from "../src/ledger.ts";
import type { Patcher } from "../src/repair.ts";
import { buildReport } from "../src/report.ts";
import { runShift, type ShiftDeps, type ShiftOptions } from "../src/shift.ts";
import { createRepo, git, removeDir, tempDir } from "./fixture.ts";

const CHECK_OK = 'const value = 1;\nif (value !== 1) {\n  console.error("check failed: value is " + value);\n  process.exit(1);\n}\n';
const CHECK_BROKEN = CHECK_OK.replace("const value = 1;", "const value = 2;");
const PACKAGE = JSON.stringify(
  { name: "fixture", version: "1.0.0", private: true, scripts: { typecheck: "node check.js", test: "node --test" } },
  null,
  2,
);
const SAMPLE_TEST =
  'const test = require("node:test");\nconst assert = require("node:assert");\n\ntest("adds numbers", () => {\n  assert.equal(1 + 1, 2);\n});\n';

const START = Date.parse("2024-04-01T00:00:00Z");
const ORDER = "Set value back to 1 in check.js.";

let root = "";
let source = "";
let shas: string[] = [];
let sourceHead = "";
let breaker = "";
let counter = 0;

function crewModel(): ScriptedModel {
  return functionModel({
    id: "fake-crew",
    respond: (request) => {
      switch (request.agent.name) {
        case "scout":
          return "The refactor commit is the riskiest.";
        case "engineer":
          return ORDER;
        case "reviewer":
          return "APPROVE\nRestores the original value without hiding anything.";
        default:
          return "Quiet night.";
      }
    },
  });
}

interface Harness {
  readonly deps: ShiftDeps;
  readonly options: ShiftOptions;
  readonly shiftDir: string;
  readonly model: ScriptedModel;
  readonly clock: { t: number };
}

async function harness(patcher: Patcher, sleep?: (ms: number, clock: { t: number }) => Promise<void>): Promise<Harness> {
  counter += 1;
  const dir = join(root, `case-${counter}`);
  const clock = { t: START };
  const model = crewModel();
  const repo = await Repo.open(source, join(dir, "clone"));
  const deps: ShiftDeps = {
    runsDir: join(dir, "runs"),
    repo,
    crew: new Crew(model),
    patcher,
    now: () => clock.t,
    sleep: sleep ? (ms) => sleep(ms, clock) : (ms) => {
      clock.t += ms;
      return Promise.resolve();
    },
  };
  const options: ShiftOptions = {
    name: "night",
    source,
    hours: 0.5,
    intervalMinutes: 30,
    replay: true,
    cuts: [],
    reruns: 2,
    verifyRuns: 2,
    maxAttempts: 2,
  };
  return { deps, options, shiftDir: join(deps.runsDir, options.name), model, clock };
}

function branches(repo: Repo): string[] {
  return git(repo.dir, "branch", "--list", "custos/*", "--format=%(refname:short)").split("\n").filter(Boolean);
}

const goodPatch = (orders: string[]): Patcher => (dir, order) => {
  orders.push(order);
  writeFileSync(join(dir, "check.js"), CHECK_OK);
  return Promise.resolve({ ok: true, author: "Fake Patcher", summary: "Restored the value." });
};

const cheatingPatch = (orders: string[]): Patcher => (dir, order) => {
  orders.push(order);
  writeFileSync(join(dir, "check.js"), `// @ts-ignore\n${CHECK_OK}`);
  return Promise.resolve({ ok: true, author: "Fake Patcher", summary: "Silenced the problem." });
};

beforeAll(() => {
  root = tempDir("custos-shift-");
  source = join(root, "source");
  shas = createRepo(source, [
    { subject: "initial", date: "2024-03-01T12:00:00+00:00", files: { "package.json": PACKAGE, "check.js": CHECK_OK, "sample.test.js": SAMPLE_TEST } },
    { subject: "docs: add readme", date: "2024-03-02T09:00:00+00:00", files: { "README.md": "# fixture\n" } },
    { subject: "refactor: change value", date: "2024-03-02T12:00:00+00:00", files: { "check.js": CHECK_BROKEN } },
    { subject: "chore: add notes", date: "2024-03-02T15:00:00+00:00", files: { "notes.txt": "notes\n" } },
  ]);
  breaker = shas[2] as string;
  sourceHead = shas[3] as string;
});

afterAll(() => removeDir(root));

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("runShift, end to end on a throwaway repo", () => {
  it("names the commit that broke the check and leaves a verified fix on a custos/ branch", { timeout: 240_000 }, async () => {
    const orders: string[] = [];
    const { deps, options, shiftDir, model } = await harness(goodPatch(orders));
    await runShift(options, deps);

    const report = buildReport(shiftDir);
    const row = report.commits.find((item) => breaker.startsWith(item.short));
    expect(row).toMatchObject({ subject: "refactor: change value", status: "fix ready" });
    expect(row?.note).toContain("typecheck");
    expect(report.commits.find((item) => item.subject === "docs: add readme")?.status).toBe("safe");
    expect(report.commits.filter((item) => item.status === "broken")).toEqual([]);
    expect(report.verdict).toBe("1 of 3 commits safe, 1 fix ready for you to merge, 1 built on a broken one.");
    expect(report.finished).toBe(true);
    expect(report.replayed).toBe(true);
    expect(report.summary).toBe("Quiet night.");

    const [result] = report.results;
    expect(result?.findings).toHaveLength(1);
    expect(result?.findings[0]).toMatchObject({ kind: "regression", check: "typecheck", culprit: breaker });
    expect(result?.fixes).toHaveLength(1);
    expect(result?.fixes[0]).toMatchObject({ verdict: "verified", attempt: 1, author: "Fake Patcher" });

    // The patcher got the Engineer's work order, and an independent Reviewer was consulted.
    expect(orders).toEqual([ORDER]);
    expect(model.requests.some((request) => request.agent.name === "reviewer")).toBe(true);

    // The fix is a commit on a custos/ branch, built on the broken head; the source repo is untouched.
    const branch = result?.fixes[0]?.branch ?? "";
    expect(branch).toBe(`custos/fix-${row?.short}-t1`);
    expect(branches(deps.repo)).toEqual([branch]);
    expect(git(deps.repo.dir, "log", "-1", "--format=%s", branch)).toBe(`fix: repair typecheck broken by ${row?.short}`);
    expect(git(deps.repo.dir, "rev-parse", `${branch}~1`)).toBe(sourceHead);
    expect(git(deps.repo.dir, "show", `${branch}:check.js`)).toBe(CHECK_OK.trim());
    expect(git(source, "rev-parse", "main")).toBe(sourceHead);
    expect(git(source, "branch", "--list", "custos/*")).toBe("");

    expect(readFileSync(join(shiftDir, "morning-report.md"), "utf8")).toContain(`| ${row?.short} | fix ready |`);
  });

  it("rejects a patch that adds @ts-ignore and leaves the commit broken", { timeout: 240_000 }, async () => {
    const orders: string[] = [];
    const { deps, options, shiftDir, model } = await harness(cheatingPatch(orders));
    await runShift(options, deps);

    const report = buildReport(shiftDir);
    const row = report.commits.find((item) => breaker.startsWith(item.short));
    expect(row).toMatchObject({ status: "broken" });
    expect(row?.note).toContain("no patch survived review");
    expect(report.verdict).toBe("1 of 3 commits safe, 1 still broken, 1 built on a broken one.");

    const fixes = report.results[0]?.fixes ?? [];
    expect(fixes).toHaveLength(options.maxAttempts);
    for (const fix of fixes) {
      expect(fix.verdict).toBe("rejected");
      expect(fix.reasons.join(" ")).toContain("@ts-ignore");
    }
    expect(orders).toHaveLength(options.maxAttempts);

    // The second order carried the reasons back, nobody was asked to approve, and no branch survived.
    const engineer = model.requests.filter((request) => request.agent.name === "engineer");
    expect(JSON.stringify(engineer.at(-1)?.messages)).toContain("Your last patch was rejected");
    expect(model.requests.some((request) => request.agent.name === "reviewer")).toBe(false);
    expect(branches(deps.repo)).toEqual([]);
    const events = readLedger(join(shiftDir, "ledger.jsonl")).map((entry) => entry.event);
    expect(events.filter((event) => event === "rejected")).toHaveLength(options.maxAttempts);
    expect(events).not.toContain("verified");
  });

  describe("approvals", () => {
    const approve = { reasons: [] as string[], note: "fine" };
    const stampsOf = (report: ReturnType<typeof buildReport>): string[][] =>
      (report.results[0]?.fixes ?? []).map((fix) => (fix.stamps ?? []).map((stamp) => `${stamp.by}:${stamp.verdict}`));

    it("stamps every checker that ran, and puts the table in the report", { timeout: 240_000 }, async () => {
      const { deps, options, shiftDir } = await harness(goodPatch([]));
      await runShift(options, { ...deps, sonar: () => Promise.resolve({ ...approve, note: "Quality gate passed" }), inspector: () => Promise.resolve({ ...approve, note: "Root cause fixed" }) });
      const report = buildReport(shiftDir);
      expect(stampsOf(report)).toEqual([["Checks:approved", "SonarQube:approved", "Tirion:approved", "Reviewer:approved"]]);
      const markdown = readFileSync(join(shiftDir, "morning-report.md"), "utf8");
      expect(markdown).toContain("| SonarQube | approved | Quality gate passed |");
      expect(markdown).toContain("| Tirion | approved | Root cause fixed |");
      expect(readLedger(join(shiftDir, "ledger.jsonl")).filter((entry) => entry.event === "stamp")).toHaveLength(4);
    });

    it("claims only the checks that are set up", { timeout: 240_000 }, async () => {
      const { deps, options, shiftDir } = await harness(goodPatch([]));
      await runShift(options, deps);
      expect(stampsOf(buildReport(shiftDir))).toEqual([["Checks:approved", "Reviewer:approved"]]);
    });

    it("sends SonarQube's refusal back to the Engineer, then approves the second try", { timeout: 240_000 }, async () => {
      const { deps, options, shiftDir, model } = await harness(goodPatch([]));
      let scans = 0;
      const sonar = (): Promise<{ reasons: string[]; note: string }> => {
        scans += 1;
        return Promise.resolve(scans === 1 ? { reasons: ["SonarQube issue in check.js:1: [MAJOR] ts:S1 - Do not do that."], note: "1 new issue" } : approve);
      };
      await runShift(options, { ...deps, sonar, inspector: () => Promise.resolve(approve) });
      const fixes = buildReport(shiftDir).results[0]?.fixes ?? [];
      expect(fixes.map((fix) => fix.verdict)).toEqual(["rejected", "verified"]);
      expect(stampsOf(buildReport(shiftDir))[0]).toEqual(["Checks:approved", "SonarQube:refused", "Tirion:not reached", "Reviewer:not reached"]);
      const engineer = model.requests.filter((request) => request.agent.name === "engineer");
      expect(JSON.stringify(engineer.at(-1)?.messages)).toContain("Do not do that.");
    });

    it("refuses when Tirion's inspection does", { timeout: 240_000 }, async () => {
      const { deps, options, shiftDir, model } = await harness(goodPatch([]));
      await runShift(options, { ...deps, inspector: () => Promise.resolve({ reasons: ["Tirion's inspection refused it: hides the bug"], note: "hides the bug" }) });
      const fixes = buildReport(shiftDir).results[0]?.fixes ?? [];
      expect(fixes.every((fix) => fix.verdict === "rejected")).toBe(true);
      expect(stampsOf(buildReport(shiftDir))[0]).toEqual(["Checks:approved", "Tirion:refused", "Reviewer:not reached"]);
      expect(model.requests.some((request) => request.agent.name === "reviewer")).toBe(false);
    });

    it("refuses a patch that changes while it is being checked", { timeout: 240_000 }, async () => {
      const { deps, options, shiftDir } = await harness(goodPatch([]));
      const inspector = (dir: string): Promise<{ reasons: string[]; note: string }> => {
        writeFileSync(join(dir, "sneaky.txt"), "x");
        return Promise.resolve(approve);
      };
      await runShift(options, { ...deps, inspector });
      const [first] = buildReport(shiftDir).results[0]?.fixes ?? [];
      expect(first?.reasons.join(" ")).toContain("changed while it was being checked");
    });

    it("stamps a cheating patch as refused by the checks, with nobody else reached", { timeout: 240_000 }, async () => {
      const { deps, options, shiftDir } = await harness(cheatingPatch([]));
      await runShift(options, { ...deps, sonar: () => Promise.resolve(approve) });
      expect(stampsOf(buildReport(shiftDir))[0]).toEqual(["Checks:refused", "SonarQube:not reached", "Reviewer:not reached"]);
    });
  });

  it("does not inspect the same commits again when the same shift is started after a crash", { timeout: 240_000 }, async () => {
    const orders: string[] = [];
    const first = await harness(goodPatch(orders), () => Promise.reject(new Error("power cut")));
    await expect(runShift(first.options, first.deps)).rejects.toThrow("power cut");

    const ledgerFile = join(first.shiftDir, "ledger.jsonl");
    const inspectedBefore = readLedger(ledgerFile).filter((entry) => entry.event === "inspecting");
    // The baseline plus the three commits of the day.
    expect(inspectedBefore).toHaveLength(4);
    expect(readLedger(ledgerFile).some((entry) => entry.event === "clock-out")).toBe(false);

    // A new process: same runs directory, same clone, a fresh crew, and a sleep that works.
    const repo = await Repo.open(source, first.deps.repo.dir);
    const clock = first.clock;
    const secondOrders: string[] = [];
    const second: ShiftDeps = {
      ...first.deps,
      repo,
      crew: new Crew(crewModel()),
      patcher: goodPatch(secondOrders),
      sleep: (ms) => {
        clock.t += ms;
        return Promise.resolve();
      },
    };
    await runShift(first.options, second);

    const entries = readLedger(ledgerFile);
    const inspected = entries.filter((entry) => entry.event === "inspecting").map((entry) => entry.data?.sha);
    expect(inspected).toHaveLength(4);
    expect(new Set(inspected).size).toBe(4);
    expect(secondOrders).toEqual([]);
    expect(entries.filter((entry) => entry.event === "clock-in")).toHaveLength(1);
    expect(entries.filter((entry) => entry.event === "clock-in-again")).toHaveLength(1);
    expect(entries.filter((entry) => entry.event === "filed")).toHaveLength(1);
    expect(entries.some((entry) => entry.event === "clock-out")).toBe(true);

    const report = buildReport(first.shiftDir);
    expect(report.resumes).toBe(1);
    expect(report.finished).toBe(true);
    expect(report.results).toHaveLength(1);
    expect(report.commits.find((item) => breaker.startsWith(item.short))?.status).toBe("fix ready");
    expect(branches(repo)).toHaveLength(1);
  });
});
