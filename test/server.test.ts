import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { get, request as httpRequest, type Server } from "node:http";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Ledger, writeJsonAtomic } from "../src/ledger.ts";
import { createOffice, type GitHubSession } from "../src/server.ts";
import type { Plan } from "../src/shift.ts";
import { removeDir, tempDir } from "./fixture.ts";

const SESSION: GitHubSession = {
  login: "octocat",
  repos: [{ name: "octocat/hello", description: "A repo", pushedAt: "2024-01-01T00:00:00Z" }],
};

let root = "";
let server: Server;
let base = "";
let signedIn = true;

function plan(name: string, startedAt: string): Plan {
  return {
    name, source: `/src/${name}`, hours: 1, intervalMinutes: 5, replay: false, cuts: [], reruns: 1, verifyRuns: 1, maxAttempts: 1,
    startedAt, endsAt: startedAt, head: "abc123", windows: [],
  };
}

function makeShift(runsDir: string, name: string, startedAt: string): void {
  const dir = join(runsDir, name);
  writeJsonAtomic(join(dir, "plan.json"), plan(name, startedAt));
  new Ledger(dir, name).log("foreman", "shift", "clock-in", `clocked in ${name}`);
}

/** A raw request, so the path reaches the server exactly as written. */
function raw(path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const address = new URL(base);
    get({ host: address.hostname, port: address.port, path }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => (body += chunk));
      response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
    }).on("error", reject);
  });
}

beforeAll(async () => {
  root = tempDir("custos-server-");
  const webDir = join(root, "web");
  const runsDir = join(root, "runs");
  mkdirSync(webDir, { recursive: true });
  writeFileSync(join(webDir, "index.html"), "<h1>landing</h1>");
  writeFileSync(join(webDir, "studio.html"), "<h1>studio</h1>");
  writeFileSync(join(webDir, "report.html"), "<h1>report</h1>");
  writeFileSync(join(webDir, "style.css"), "body { margin: 0 }");
  writeFileSync(join(webDir, "app.js"), "console.log(1)");
  writeFileSync(join(webDir, "notes.txt"), "not served");
  // Files outside the web directory that a path trick must never reach.
  writeFileSync(join(root, "secret.html"), "<h1>secret</h1>");
  writeFileSync(join(root, "package.json"), "{}");
  makeShift(runsDir, "older", "2024-01-01T00:00:00.000Z");
  makeShift(runsDir, "newer", "2024-02-01T00:00:00.000Z");

  server = createOffice({
    runsDir,
    webDir,
    session: () => (signedIn ? Promise.resolve(SESSION) : Promise.resolve(undefined)),
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the server has no port");
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  removeDir(root);
});

beforeEach(() => {
  signedIn = true;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("pages", () => {
  it.each([
    ["/", "landing"],
    ["/studio", "studio"],
    ["/report", "report"],
  ])("serves %s", async (path, text) => {
    const response = await fetch(`${base}${path}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await response.text()).toContain(text);
  });

  it("serves assets with their content type", async () => {
    const css = await fetch(`${base}/style.css`);
    expect(css.status).toBe(200);
    expect(css.headers.get("content-type")).toContain("text/css");
    const js = await fetch(`${base}/app.js`);
    expect(js.headers.get("content-type")).toContain("text/javascript");
  });

  it("answers 404 for unknown files and file types that are not served", async () => {
    expect((await fetch(`${base}/nothing.html`)).status).toBe(404);
    expect((await fetch(`${base}/notes.txt`)).status).toBe(404);
    expect((await fetch(`${base}/studio/extra`)).status).toBe(404);
  });
});

describe("path traversal", () => {
  it("answers 404 for /..%2fpackage.json", async () => {
    expect((await fetch(`${base}/..%2fpackage.json`)).status).toBe(404);
    expect((await raw("/..%2fpackage.json")).status).toBe(404);
  });

  it("does not reach files above the web directory", async () => {
    for (const path of ["/..%2fsecret.html", "/../secret.html", "/..%5csecret.html", "/%2e%2e/secret.html", "/..%2f..%2fsecret.html"]) {
      const response = await raw(path);
      expect(response.status, path).toBe(404);
      expect(response.body, path).not.toContain("secret");
    }
  });

  it("does not take a shift name that is a path", async () => {
    expect((await fetch(`${base}/api/report?shift=..%2f..%2fweb`)).status).toBe(404);
    expect((await fetch(`${base}/api/ledger?shift=../newer`)).status).toBe(404);
  });
});

describe("api", () => {
  it("answers the session", async () => {
    const response = await fetch(`${base}/api/session`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(SESSION);
  });

  it("answers 401 when nobody is signed in", async () => {
    signedIn = false;
    const response = await fetch(`${base}/api/session`);
    expect(response.status).toBe(401);
    expect(await response.json()).toHaveProperty("error");
  });

  it("answers 500 when reading the session blows up", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failing = createOffice({ runsDir: join(root, "runs"), webDir: join(root, "web"), session: () => Promise.reject(new Error("gh died")) });
    await new Promise<void>((resolve) => failing.listen(0, "127.0.0.1", resolve));
    try {
      const address = failing.address();
      if (address === null || typeof address === "string") throw new Error("the server has no port");
      const response = await fetch(`http://127.0.0.1:${address.port}/api/session`);
      expect(response.status).toBe(500);
      expect(JSON.stringify(await response.json())).not.toContain("gh died");
    } finally {
      failing.closeAllConnections();
      await new Promise<void>((resolve) => failing.close(() => resolve()));
    }
  });

  it("lists shifts, newest first", async () => {
    const response = await fetch(`${base}/api/shifts`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { shifts: Array<{ name: string; source: string }>; running: string | null };
    const { shifts } = body;
    expect(body.running).toBeNull();
    expect(shifts.map((shift) => shift.name)).toEqual(["newer", "older"]);
    expect(shifts[0]?.source).toBe("/src/newer");
  });

  it("reports on the newest shift by default and on a named one", async () => {
    const newest = (await (await fetch(`${base}/api/report`)).json()) as { shift: string };
    expect(newest.shift).toBe("newer");
    const older = (await (await fetch(`${base}/api/report?shift=older`)).json()) as { shift: string; source: string };
    expect(older).toMatchObject({ shift: "older", source: "/src/older" });
  });

  it("takes the shift from a header, as the pages send it", async () => {
    const pick = (shift: string): Promise<Response> => fetch(`${base}/api/report`, { headers: { "x-shift": shift } });
    expect(await (await pick("older")).json()).toMatchObject({ shift: "older" });
    expect((await pick("../older")).status).toBe(404);
  });

  it("serves the ledger of a shift", async () => {
    const entries = (await (await fetch(`${base}/api/ledger?shift=older`)).json()) as Array<{ message: string }>;
    expect(entries.map((entry) => entry.message)).toEqual(["clocked in older"]);
  });

  it("answers 404 for an unknown shift", async () => {
    for (const path of ["/api/report?shift=nope", "/api/ledger?shift=nope", "/api/report?shift="]) {
      const response = await fetch(`${base}${path}`);
      expect(response.status, path).toBe(404);
      expect(await response.json()).toHaveProperty("error");
    }
  });

  it("answers 404 for an unknown api route", async () => {
    expect((await fetch(`${base}/api/unknown`)).status).toBe(404);
  });
});

describe("orders", () => {
  const office = { "x-custos": "office", "content-type": "application/json" };
  const order = (headers: Record<string, string>, body: unknown = { repo: "octocat/hello", commits: 3 }): Promise<Response> =>
    fetch(`${base}/api/shifts`, { method: "POST", headers, body: JSON.stringify(body) });

  it("refuses an order that does not come from the office page", async () => {
    expect((await order({ "content-type": "application/json" })).status).toBe(403);
    expect((await order({ ...office, origin: "http://evil.example" })).status).toBe(403);
    expect((await fetch(`${base}/api/stop`, { method: "POST" })).status).toBe(403);
  });

  it("refuses a request whose host is not this machine", async () => {
    const { status } = await new Promise<{ status: number }>((resolve, reject) => {
      const address = new URL(base);
      const request = httpRequest({ host: address.hostname, port: address.port, method: "POST", path: "/api/shifts", headers: { ...office, host: "evil.example" } }, (response) => {
        response.resume();
        resolve({ status: response.statusCode ?? 0 });
      });
      request.on("error", reject);
      request.end("{}");
    });
    expect(status).toBe(403);
  });

  it("answers 400 to an order that is not a GitHub repo", async () => {
    const response = await order(office, { repo: "../../etc/passwd", commits: 3 });
    expect(response.status).toBe(400);
    expect(await response.json()).toHaveProperty("error");
  });

  it("answers 400 to a body that is not JSON", async () => {
    const response = await fetch(`${base}/api/shifts`, { method: "POST", headers: office, body: "{nope" });
    expect(response.status).toBe(400);
  });

  it("starts a shift and answers 202", async () => {
    const started: string[][] = [];
    const quiet = createOffice({ runsDir: join(root, "runs"), webDir: join(root, "web"), start: (given, onCrash) => {
      started.push([...given.args]);
      onCrash("no such repo");
    } });
    await new Promise<void>((resolve) => quiet.listen(0, "127.0.0.1", resolve));
    try {
      const address = quiet.address();
      if (address === null || typeof address === "string") throw new Error("the server has no port");
      const response = await fetch(`http://127.0.0.1:${address.port}/api/shifts`, { method: "POST", headers: office, body: JSON.stringify({ repo: "octocat/hello", commits: 3 }) });
      expect(response.status).toBe(202);
      expect(await response.json()).toMatchObject({ repo: "https://github.com/octocat/hello" });
      expect(started).toHaveLength(1);
      expect(started[0]).toContain("--last");
      const list = (await (await fetch(`http://127.0.0.1:${address.port}/api/shifts`)).json()) as { crash: { reason: string } };
      expect(list.crash.reason).toBe("no such repo");
    } finally {
      quiet.closeAllConnections();
      await new Promise<void>((resolve) => quiet.close(() => resolve()));
    }
  });

  it("does not call a shift you stopped a crash", async () => {
    const runsDir = join(root, "stop-runs");
    const worker = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", detached: true });
    const gone = new Promise((resolve) => worker.once("exit", resolve));
    const own = createOffice({ runsDir, webDir: join(root, "web"), start: ({ name }, onCrash) => {
      writeJsonAtomic(join(runsDir, name, "plan.json"), plan(name, "2024-01-01T00:00:00.000Z"));
      new Ledger(join(runsDir, name), name).log("foreman", "shift", "clock-in", "in", { pid: worker.pid });
      worker.once("exit", () => onCrash("killed"));
    } });
    await new Promise<void>((resolve) => own.listen(0, "127.0.0.1", resolve));
    try {
      const address = own.address();
      if (address === null || typeof address === "string") throw new Error("the server has no port");
      const url = `http://127.0.0.1:${address.port}`;
      const started = (await (await fetch(`${url}/api/shifts`, { method: "POST", headers: office, body: JSON.stringify({ repo: "a/b", commits: 1 }) })).json()) as { name: string };
      expect(await (await fetch(`${url}/api/stop`, { method: "POST", headers: office })).json()).toEqual({ stopped: started.name });
      await gone;
      expect(await (await fetch(`${url}/api/shifts`)).json()).toMatchObject({ running: null, crash: null });
    } finally {
      worker.kill();
      own.closeAllConnections();
      await new Promise<void>((resolve) => own.close(() => resolve()));
    }
  });

  it("stopping with nothing running is a no-op", async () => {
    const response = await fetch(`${base}/api/stop`, { method: "POST", headers: office });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ stopped: null });
  });
});

describe("other methods", () => {
  it.each(["PUT", "DELETE", "PATCH"])("answers 405 to %s", async (method) => {
    for (const path of ["/", "/api/shifts", "/api/report"]) {
      const response = await fetch(`${base}${path}`, { method });
      expect(response.status, `${method} ${path}`).toBe(405);
    }
  });
});
