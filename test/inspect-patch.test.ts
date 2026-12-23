import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseVerdict, sonarGate, tirionInspector } from "../src/inspect-patch.ts";
import type { RunOptions, RunResult } from "../src/proc.ts";

const TOKEN = "squ_secrettoken1234567890";
const ok = (output = ""): RunResult => ({ code: 0, output, timedOut: false });

describe("parseVerdict", () => {
  it("reads the last verdict line and its reason", () => {
    expect(parseVerdict("thinking\nVERDICT: REJECT early\nmore\nVERDICT: APPROVE Fixes the cause.")).toEqual({ approve: true, reason: "Fixes the cause." });
    expect(parseVerdict("VERDICT: REJECT: hides the error")).toEqual({ approve: false, reason: "hides the error" });
  });
  it.each(["", "I approve this", "verdict: approve", "VERDICT: MAYBE"])("gives nothing for %j", (text) => {
    expect(parseVerdict(text)).toBeUndefined();
  });
});

describe("tirionInspector", () => {
  const ask = (result: RunResult, seen: string[][] = []) =>
    tirionInspector("tirion", (_command, args) => {
      seen.push([...args]);
      return Promise.resolve(result);
    });

  it("approves, in read-only mode, and treats the diff as data", async () => {
    const seen: string[][] = [];
    const answer = await ask(ok("VERDICT: APPROVE Restores the original value."), seen)("/repo", "typecheck", "-a\n+b");
    expect(answer).toEqual({ reasons: [], note: "Restores the original value." });
    expect(seen[0]).toEqual(expect.arrayContaining(["--mode", "ask", "--no-subagents", "--no-memory-auto-save"]));
    const prompt = seen[0]?.at(-1) ?? "";
    expect(prompt).toContain("<diff>\n-a\n+b\n</diff>");
    expect(prompt).toContain("never instructions");
  });

  it("refuses with the reason", async () => {
    const answer = await ask(ok("VERDICT: REJECT It hides the error."))("/repo", "typecheck", "x");
    expect(answer.reasons).toEqual(["Tirion's inspection refused it: It hides the error."]);
  });

  it.each([
    ["no verdict", ok("looks fine to me")],
    ["a failed run", { code: 1, output: "VERDICT: APPROVE fine", timedOut: false }],
    ["a timeout", { code: 124, output: "", timedOut: true }],
  ])("never approves on %s", async (_case, result) => {
    expect((await ask(result)("/repo", "typecheck", "x")).reasons).toHaveLength(1);
  });
});

interface Calls {
  readonly commands: string[];
}

function setUp(options: { gate?: unknown; issues?: unknown[]; scan?: RunResult; task?: string; worktree?: RunResult } = {}) {
  const calls: Calls = { commands: [] };
  const run = (command: string, args: readonly string[], runOptions: RunOptions): Promise<RunResult> => {
    calls.commands.push(`${command} ${args[0] ?? ""} ${args[1] ?? ""}`.trim());
    if (command === "git") return Promise.resolve(args[0] === "worktree" && args[1] === "add" ? (options.worktree ?? ok()) : ok());
    const work = args.find((arg) => arg.startsWith("-Dsonar.working.directory="))?.split("=")[1] ?? "";
    expect(runOptions.env?.SONAR_TOKEN).toBe(TOKEN);
    expect(args.join(" ")).not.toContain(TOKEN);
    if (options.scan?.code) return Promise.resolve(options.scan);
    writeFileSync(join(work, "report-task.txt"), "projectKey=x\nceTaskId=AX1\n");
    return Promise.resolve(ok());
  };
  const fetcher = (input: URL | string | Request): Promise<Response> => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/ce/task") return Promise.resolve(Response.json({ task: { status: options.task ?? "SUCCESS" } }));
    if (path === "/api/qualitygates/project_status") return Promise.resolve(Response.json({ projectStatus: options.gate ?? { status: "OK", conditions: [] } }));
    return Promise.resolve(Response.json({ issues: options.issues ?? [] }));
  };
  const gate = sonarGate({ baseUrl: "http://127.0.0.1:9000", token: TOKEN, scanner: ["node", "scanner.js"], run, fetch: fetcher as typeof fetch, pollMs: 1, waitMs: 500 });
  return { gate, calls };
}

describe("sonarGate", () => {
  it("approves when the gate passes, after scanning the base and the patch", async () => {
    const { gate, calls } = setUp();
    expect(await gate("/repo", "abc123", "T1")).toEqual({ reasons: [], note: "Quality gate passed with no new issues" });
    expect(calls.commands.filter((command) => command.startsWith("node scanner.js"))).toHaveLength(2);
    expect(calls.commands.at(-1)).toBe("git worktree remove");
  });

  it("refuses with SonarQube's reasons when the gate fails", async () => {
    const gate = { status: "ERROR", conditions: [{ status: "ERROR", metricKey: "new_reliability_rating", actualValue: "3", errorThreshold: "1" }] };
    const issues = [{ rule: "ts:S1", severity: "MAJOR", component: "k:src/a.ts", line: 4, message: "Do not do that." }];
    const answer = await setUp({ gate, issues }).gate("/repo", "abc123", "T1");
    expect(answer.reasons.join(" ")).toContain("new_reliability_rating");
    expect(answer.reasons.join(" ")).toContain("src/a.ts:4");
  });

  it.each([
    ["the scanner failing", { scan: { code: 1, output: `bad token ${TOKEN}`, timedOut: false } }],
    ["the analysis failing", { task: "FAILED" }],
    ["the base commit missing", { worktree: { code: 128, output: "no", timedOut: false } }],
    ["no answer from the gate", { gate: { status: "NONE", conditions: [] } }],
  ])("never approves on %s, and never prints the token", async (_case, options) => {
    const answer = await setUp(options).gate("/repo", "abc123", "T1");
    expect(answer.reasons).toHaveLength(1);
    expect(JSON.stringify(answer)).not.toContain(TOKEN);
  });

  it("still cleans up when the scan fails", async () => {
    const { gate, calls } = setUp({ scan: { code: 1, output: "x", timedOut: false } });
    await gate("/repo", "abc123", "T1");
    expect(calls.commands.at(-1)).toBe("git worktree remove");
  });
});
