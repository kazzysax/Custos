import { mkdirSync, writeFileSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { locate, npmCli, run, scrubbedEnv } from "../src/proc.ts";
import { removeDir, tempDir } from "./fixture.ts";

let dir = "";
beforeEach(() => {
  dir = tempDir();
});
afterEach(() => removeDir(dir));

describe("locate", () => {
  it("returns an absolute path and skips relative PATH entries", () => {
    const file = process.platform === "win32" ? "tool.exe" : "tool";
    const folder = join(dir, "bin");
    mkdirSync(folder);
    writeFileSync(join(folder, file), "");
    expect(locate("tool", [".", "bin", folder].join(delimiter))).toBe(join(folder, file));
    expect(() => locate("tool", ".")).toThrow("was not found on PATH");
    expect(isAbsolute(locate("git"))).toBe(true);
  });
});

describe("run", () => {
  const node = (code: string, timeoutMs?: number) =>
    run(process.execPath, ["-e", code], { cwd: dir, ...(timeoutMs ? { timeoutMs } : {}) });

  it("captures output and the exit code", async () => {
    expect(await node("console.log('hi'); process.exit(3)")).toEqual({ code: 3, output: "hi\n", timedOut: false });
  });

  it("reports a missing program as 127", async () => {
    expect((await run("no-such-program-here", [], { cwd: dir })).code).toBe(127);
  });

  it("stops a program that hangs", async () => {
    expect(await node("setInterval(() => {}, 1000)", 500)).toMatchObject({ code: 124, timedOut: true });
  });

  it("finds npm", () => {
    expect(npmCli()).toMatch(/npm-cli\.js$/);
    expect(() => npmCli(join(dir, "node"))).toThrow("npm was not found");
  });
});

describe("scrubbedEnv", () => {
  it("drops credentials and keeps the rest", () => {
    const env = scrubbedEnv({ PATH: "p", OPENROUTER_API_KEY: "a", GH_TOKEN: "b", DATABASE_URL: "c" });
    expect(env).toEqual({ PATH: "p", CI: "1", NO_COLOR: "1", FORCE_COLOR: "0" });
  });
});
