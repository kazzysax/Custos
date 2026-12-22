import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crashReason, launch, planOrder, runningPid } from "../src/launch.ts";
import { Ledger, writeJsonAtomic } from "../src/ledger.ts";
import { buildReport, toMarkdown } from "../src/report.ts";
import { removeDir, tempDir } from "./fixture.ts";

const NOW = new Date("2026-12-22T10:00:00Z");

describe("planOrder", () => {
  it("accepts owner/name and a GitHub URL", () => {
    expect(planOrder({ repo: "kazzysax/CEREBRA", commits: 5 }, NOW).repo).toBe("https://github.com/kazzysax/CEREBRA");
    expect(planOrder({ repo: "https://github.com/kazzysax/CEREBRA.git", commits: 5 }, NOW).repo).toBe("https://github.com/kazzysax/CEREBRA");
  });

  it("builds a commit-count order", () => {
    const order = planOrder({ repo: "a/b", commits: 7 }, NOW);
    expect(order.args).toEqual(expect.arrayContaining(["shift", "--repo", order.repo, "--last", "7"]));
    expect(order.name).toMatch(/^b-\d+$/);
  });

  it("builds an hours order", () => {
    expect(planOrder({ repo: "a/b", hours: 6 }, NOW).args).toEqual(expect.arrayContaining(["--hours", "6"]));
  });

  it.each([
    [{ repo: "../../x", commits: 1 }],
    [{ repo: "a/..", commits: 1 }],
    [{ repo: "https://evil.com/a/b", commits: 1 }],
    [{ repo: "a/b; rm -rf /", commits: 1 }],
    [{ repo: 5, commits: 1 }],
    [{ repo: "a/b" }],
    [{ repo: "a/b", commits: 0 }],
    [{ repo: "a/b", commits: 31 }],
    [{ repo: "a/b", commits: 1.5 }],
    [{ repo: "a/b", hours: 0 }],
    [{ repo: "a/b", hours: 25 }],
    [{ repo: "a/b", hours: "6" }],
    [null],
  ])("rejects %j", (input) => {
    expect(() => planOrder(input, NOW)).toThrow();
  });
});

describe("a shift's process", () => {
  let dir = "";
  beforeEach(() => {
    dir = tempDir("custos-launch-");
    writeJsonAtomic(join(dir, "plan.json"), { name: "s", source: "a/b", replay: false, startedAt: NOW.toISOString() });
    new Ledger(dir, "s").log("foreman", "shift", "clock-in", "Clocked in", { pid: process.pid });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    removeDir(dir);
  });

  it("is running while its process is alive", () => {
    expect(runningPid(dir)).toBe(process.pid);
    expect(toMarkdown(buildReport(dir))).toContain("(still running)");
  });

  it("is reported as stopped early when its process died without clocking out", () => {
    vi.spyOn(process, "kill").mockImplementation(() => {
      throw new Error("ESRCH");
    });
    expect(buildReport(dir)).toMatchObject({ finished: false, running: false });
    expect(toMarkdown(buildReport(dir))).toContain("(stopped early)");
  });

  it("tells why a launched shift crashed", async () => {
    const cli = join(dir, "crash.mjs");
    writeFileSync(cli, 'throw new Error("no such repo");');
    const order = planOrder({ repo: "a/b", commits: 1 }, NOW);
    expect(await new Promise((resolve) => launch(order, cli, dir, resolve))).toBe("no such repo");
  });

  it("has a plain answer when the crash left no error", () => {
    expect(crashReason("")).toBe("The shift stopped before it could start");
  });

  it.each(["clock-out", "stopped"])("is over after %s", (event) => {
    new Ledger(dir, "s").log("foreman", "shift", event, "Over");
    expect(runningPid(dir)).toBeUndefined();
  });
});
