import { describe, expect, it, vi } from "vitest";
import { createHub, type Store } from "../src/hub.ts";

const KEY = "k".repeat(40);
const START = "2026-12-22T09:00:00.000Z";
const NOW = Date.parse("2026-12-22T10:00:00Z");
const commit = { short: "abcdef1", subject: "Add a thing", date: START, pass: "p1", status: "safe", note: "3 tests passed" };
const report = {
  source: "https://github.com/octocat/Hello", startedAt: START, lastEventAt: START, verdict: "Buy my coins", summary: "",
  commits: [commit], results: [{ pass: "p1", findings: [], fixes: [] }], failedPasses: [], finished: false, running: true, replayed: false, resumes: 0, longestGapMinutes: 1,
};
const ledger = [{ ts: START, shift: "mine", pass: "p1", agent: "qa", event: "inspected", message: "ok", data: {} }];

function setUp(isPublic = (_repo: unknown, _commit?: string) => Promise.resolve(true)) {
  const files = new Map<string, string>();
  const store: Store = {
    put: async (path, text) => void files.set(path, text),
    get: async (path) => files.get(path),
    list: async (prefix, limit) => [...files.keys()].filter((path) => path.startsWith(prefix)).sort().slice(0, limit),
    remove: async (paths) => paths.forEach((path) => files.delete(path)),
  };
  const clock = { now: NOW };
  const hub = createHub({ store, isPublic, now: () => clock.now });
  const send = (body: unknown): Promise<Response> =>
    hub.publish(new Request("http://site/api/publish", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
  const ask = (name?: string): Request => new Request("http://site/api/report", name === undefined ? {} : { headers: { "x-shift": name } });
  return { files, clock, hub, send, ask };
}

describe("the public site", () => {
  it("lists a published shift and serves it, with a verdict it counted itself", async () => {
    const { hub, send, ask } = setUp();
    const { name } = (await (await send({ key: KEY, report, ledger })).json()) as { name: string };
    expect(name).toMatch(/^hello-[0-9a-f]{12}$/);
    expect(await (await hub.shifts()).json()).toMatchObject({ hosted: true, shifts: [{ name, source: report.source, startedAt: START }] });
    expect(await (await hub.report(ask(name))).json()).toMatchObject({ shift: name, verdict: "1 of 1 commit safe.", running: true });
    expect(await (await hub.ledger(ask())).json()).toMatchObject([{ shift: name, message: "ok" }]);
  });

  it("updates a shift in place for the same key, and never for another", async () => {
    const { hub, send, ask } = setUp();
    const { name } = (await (await send({ key: KEY, report, ledger })).json()) as { name: string };
    await send({ key: KEY, report: { ...report, finished: true, running: false }, ledger });
    expect(await (await hub.report(ask(name))).json()).toMatchObject({ finished: true });
    await send({ key: "z".repeat(40), report, ledger });
    expect(await (await hub.report(ask(name))).json()).toMatchObject({ finished: true });
    expect(((await (await hub.shifts()).json()) as { shifts: unknown[] }).shifts).toHaveLength(2);
  });

  it("puts the newest shift first", async () => {
    const { hub, send } = setUp();
    for (const startedAt of ["2026-12-20T09:00:00.000Z", START, "2026-12-21T09:00:00.000Z"]) await send({ key: KEY, report: { ...report, startedAt }, ledger });
    const { shifts } = (await (await hub.shifts()).json()) as { shifts: Array<{ startedAt: string }> };
    expect(shifts.map((shift) => shift.startedAt.slice(8, 10))).toEqual(["22", "21", "20"]);
  });

  it("stops calling a silent shift running", async () => {
    const { hub, send, ask, clock } = setUp();
    await send({ key: KEY, report, ledger });
    clock.now += 46 * 60_000;
    expect(await (await hub.report(ask())).json()).toMatchObject({ running: false });
  });

  it("removes a shift only for its own key", async () => {
    const { files, send } = setUp();
    await send({ key: KEY, report, ledger });
    const order = { remove: true, source: report.source, startedAt: START };
    await send({ ...order, key: "z".repeat(40) });
    expect(files.size).toBe(2);
    expect((await send({ ...order, key: KEY })).status).toBe(200);
    expect(files.size).toBe(0);
  });

  it("masks credentials", async () => {
    const { files, send } = setUp();
    await send({ key: KEY, report, ledger: [{ ...ledger[0], message: `token ghp_${"a".repeat(36)}` }] });
    expect([...files.values()].join("")).not.toContain("ghp_");
  });

  it.each([
    ["a private repo", () => Promise.resolve(false)],
    ["commits GitHub does not know", (_repo: unknown, sha?: string) => Promise.resolve(sha === undefined)],
  ])("refuses %s", async (_case, isPublic) => {
    const { files, send } = setUp(isPublic);
    expect((await send({ key: KEY, report, ledger })).status).toBe(400);
    expect(files.size).toBe(0);
  });

  it.each([
    ["no JSON", "{nope"],
    ["a list", []],
    ["no key", { report, ledger }],
    ["no report", { key: KEY, ledger }],
    ["a local folder", { key: KEY, report: { ...report, source: "C:/code/app" }, ledger }],
    ["another site", { key: KEY, report: { ...report, source: "https://evil.example/a/b" }, ledger }],
    ["a start in the future", { key: KEY, report: { ...report, startedAt: "2027-01-01T00:00:00Z" }, ledger }],
    ["no commits", { key: KEY, report: { ...report, commits: [] }, ledger }],
    ["a commit id that is a path", { key: KEY, report: { ...report, commits: [{ ...commit, short: "../../x" }] }, ledger }],
    ["an unknown status", { key: KEY, report: { ...report, commits: [{ ...commit, status: "great" }] }, ledger }],
    ["a pass without fixes", { key: KEY, report: { ...report, results: [{ findings: [] }] }, ledger }],
    ["a fix without a diff", { key: KEY, report: { ...report, results: [{ findings: [], fixes: [{}] }] }, ledger }],
    ["an unknown agent", { key: KEY, report, ledger: [{ ...ledger[0], agent: "boss" }] }],
    ["no log", { key: KEY, report, ledger: [] }],
  ])("refuses %s", async (_case, body) => {
    const { files, send } = setUp();
    expect((await send(body)).status).toBe(400);
    expect(files.size).toBe(0);
  });

  it("keeps approvals, and refuses malformed ones", async () => {
    const stamp = { by: "SonarQube", verdict: "approved", note: "gate passed", at: START };
    const withStamps = (stamps: unknown): unknown => ({ key: KEY, report: { ...report, results: [{ pass: "p1", findings: [], fixes: [{ diff: "x", branch: "b", reasons: [], stamps }] }] }, ledger });
    const good = setUp();
    expect((await good.send(withStamps([stamp]))).status).toBe(200);
    for (const bad of [[{ ...stamp, by: "Boss" }], [{ ...stamp, verdict: "great" }], [{ ...stamp, at: "never" }], "approved"]) {
      expect((await setUp().send(withStamps(bad))).status).toBe(400);
    }
  });

  it("refuses a huge shift, and says when GitHub cannot be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await setUp().send("x".repeat(4_000_001))).status).toBe(413);
    expect((await setUp(() => Promise.reject(new Error("down"))).send({ key: KEY, report, ledger })).status).toBe(502);
    vi.restoreAllMocks();
  });

  it("answers 404 for shifts it does not have", async () => {
    const { hub, ask } = setUp();
    for (const name of [undefined, "nope", "../index"]) {
      expect((await hub.report(ask(name))).status).toBe(404);
      expect((await hub.ledger(ask(name))).status).toBe(404);
    }
  });
});
