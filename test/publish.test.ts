import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isPublic, parseRepo } from "../src/github.ts";
import { Ledger, writeJsonAtomic } from "../src/ledger.ts";
import { hideHome, publishShift, unpublishShift, type PublishOptions } from "../src/publish.ts";
import { removeDir, tempDir } from "./fixture.ts";

const SHA = "abcdef1234567890abcdef1234567890abcdef12";
const HOME = String.raw`C:\Users\Ada`;
let dir = "";
let sent: Array<{ url: string; body: Record<string, unknown> }> = [];
let options: PublishOptions;

function plan(more: Record<string, unknown> = {}): void {
  writeJsonAtomic(join(dir, "plan.json"), { name: "night", source: "octocat/Hello", replay: false, startedAt: "2026-12-22T09:00:00.000Z", ...more });
}

beforeEach(() => {
  dir = tempDir("custos-publish-");
  sent = [];
  plan();
  const ledger = new Ledger(dir, "night");
  ledger.log("foreman", "shift", "clock-in", "in", { pid: 1234 });
  ledger.log("qa", "p1", "inspected", String.raw`failed in C:\Users\Ada\app and C:/Users/Ada/app`);
  writeJsonAtomic(join(dir, "passes", "p1", "result.json"), {
    pass: "p1", findings: [], fixes: [],
    commits: [{ sha: SHA, short: "abcdef1", author: "Ada", date: "2026-12-22T08:00:00Z", subject: "Add a thing", files: [] }],
    healths: [{ sha: SHA, checks: [], testsPassed: 3, durationMs: 1 }],
  });
  options = {
    site: "http://site.test", home: HOME, isPublic: () => Promise.resolve(true),
    fetch: (url, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push({ url: String(url), body });
      return Promise.resolve(Response.json(body.remove ? { removed: "hello-1" } : { name: "hello-1" }));
    },
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  removeDir(dir);
});

describe("publishShift", () => {
  it("sends the shift without this machine's paths or process id, and keeps its key", async () => {
    expect(await publishShift(dir, options)).toBe("Published at http://site.test/report#hello-1");
    await publishShift(dir, options);
    expect(sent[0]?.url).toBe("http://site.test/api/publish");
    expect(sent[0]?.body.key).toBe(sent[1]?.body.key);
    const text = JSON.stringify(sent[0]?.body);
    expect(text).not.toMatch(/Ada\W+app|1234,|"pid"/);
    expect(text).toContain("https://github.com/octocat/Hello");
  });

  it.each([
    ["a shift marked private", { private: true }, true],
    ["a local folder", { source: "C:/code/app" }, true],
    ["a private repo", {}, false],
  ])("sends nothing for %s", async (_case, more, open) => {
    plan(more);
    expect(await publishShift(dir, { ...options, isPublic: () => Promise.resolve(open) })).toMatch(/^Not published/);
    expect(sent).toEqual([]);
  });

  it("reports trouble instead of throwing", async () => {
    expect(await publishShift(dir, { ...options, fetch: () => Promise.reject(new Error("offline")) })).toBe("Not published: offline");
    expect(await publishShift(dir, { ...options, fetch: () => Promise.resolve(Response.json({ error: "too busy" }, { status: 502 })) })).toBe("Not published: too busy");
    expect(await publishShift(join(dir, "missing"), options)).toMatch(/^Not published: No shift found/);
  });

  it("takes a shift down with the same key", async () => {
    await publishShift(dir, options);
    expect(await unpublishShift(dir, options)).toBe("Removed hello-1");
    expect(sent[1]?.body).toMatchObject({ remove: true, key: sent[0]?.body.key });
  });
});

describe("hideHome", () => {
  it("covers every spelling and leaves longer names alone", () => {
    const text = JSON.stringify([String.raw`C:\Users\Ada\x`, "c:/users/ada/x", "/c/Users/Ada/x", "C:/Users/Adams/x"]);
    expect(JSON.parse(hideHome(text, HOME))).toEqual([String.raw`~\x`, "~/x", "~/x", "C:/Users/Adams/x"]);
    expect(hideHome("/home/ada/x", "/home/ada")).toBe("~/x");
  });
});

describe("GitHub", () => {
  it("tells public from missing, and does not guess when GitHub is in trouble", async () => {
    const repo = parseRepo("octocat/Hello");
    if (!repo) throw new Error("not parsed");
    let status = 200;
    const asked: string[] = [];
    vi.stubGlobal("fetch", (url: URL) => {
      asked.push(String(url));
      return Promise.resolve(new Response(null, { status }));
    });
    expect(await isPublic(repo, "abcdef1")).toBe(true);
    status = 404;
    expect(await isPublic(repo)).toBe(false);
    status = 429;
    await expect(isPublic(repo)).rejects.toThrow("429");
    expect(asked.slice(0, 2)).toEqual(["https://github.com/octocat/Hello/commit/abcdef1", "https://github.com/octocat/Hello"]);
  });
});
