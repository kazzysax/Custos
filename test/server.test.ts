import { mkdirSync, writeFileSync } from "node:fs";
import { get, type Server } from "node:http";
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
    const shifts = (await response.json()) as Array<{ name: string; source: string }>;
    expect(shifts.map((shift) => shift.name)).toEqual(["newer", "older"]);
    expect(shifts[0]?.source).toBe("/src/newer");
  });

  it("reports on the newest shift by default and on a named one", async () => {
    const newest = (await (await fetch(`${base}/api/report`)).json()) as { shift: string };
    expect(newest.shift).toBe("newer");
    const older = (await (await fetch(`${base}/api/report?shift=older`)).json()) as { shift: string; source: string };
    expect(older).toMatchObject({ shift: "older", source: "/src/older" });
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

describe("read-only", () => {
  it.each(["POST", "PUT", "DELETE", "PATCH"])("answers 405 to %s", async (method) => {
    for (const path of ["/", "/api/shifts", "/api/report"]) {
      const response = await fetch(`${base}${path}`, { method });
      expect(response.status, `${method} ${path}`).toBe(405);
    }
  });
});
