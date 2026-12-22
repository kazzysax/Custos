import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join } from "node:path";
import { gzipSync } from "node:zlib";
import { launch, planOrder, runningPid, stop, type Order } from "./launch.ts";
import { Ledger, readJson, readLedger, within } from "./ledger.ts";
import { run } from "./proc.ts";
import { buildReport } from "./report.ts";
import type { Plan } from "./shift.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};
const PAGES: Record<string, string> = { "/": "index.html", "/studio": "studio.html", "/report": "report.html" };
const VENDOR = ["three.module.js", "three.core.js"];
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/;
const MAX_BODY = 4_096;

export interface GitHubSession {
  readonly login: string;
  readonly repos: ReadonlyArray<{ name: string; description: string; pushedAt: string }>;
}

/** Uses the GitHub sign-in already on this machine, so Custos never handles a password or token itself. */
export async function githubSession(): Promise<GitHubSession | undefined> {
  const options = { cwd: process.cwd(), env: { ...process.env }, timeoutMs: 20_000 };
  const user = await run("gh", ["api", "user", "--jq", ".login"], options);
  if (user.code !== 0) return undefined;
  const list = await run("gh", ["repo", "list", "--source", "--limit", "100", "--json", "nameWithOwner,description,pushedAt"], options);
  const repos = list.code === 0
    ? (JSON.parse(list.output) as Array<{ nameWithOwner: string; description: string | null; pushedAt: string }>)
    : [];
  return {
    login: user.output.trim(),
    repos: repos.map((repo) => ({ name: repo.nameWithOwner, description: repo.description ?? "", pushedAt: repo.pushedAt })),
  };
}

interface ShiftEntry {
  readonly name: string;
  readonly source: string;
  readonly startedAt: string;
}

function shifts(runsDir: string): ShiftEntry[] {
  if (!existsSync(runsDir)) return [];
  return readdirSync(runsDir)
    .flatMap((name) => {
      const plan = readJson<Plan>(join(runsDir, name, "plan.json"));
      return plan ? [{ name, source: plan.source, startedAt: plan.startedAt }] : [];
    })
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

interface Asset {
  readonly type: string;
  readonly plain: Buffer;
  readonly zipped?: Buffer;
}

/** Reads every public file once at startup. Requests only pick from this list, so none can reach another file. */
function loadAssets(webDir: string, vendorDir: string): Map<string, Asset> {
  const assets = new Map<string, Asset>();
  const add = (url: string, path: string): void => {
    const type = TYPES[extname(path)];
    if (!type || !existsSync(path)) return;
    const plain = readFileSync(path);
    assets.set(url, { type, plain, ...(/^(?:image\/webp|font)/.test(type) ? {} : { zipped: gzipSync(plain) }) });
  };
  for (const name of readdirSync(webDir)) add(`/${name}`, join(webDir, name));
  for (const name of VENDOR) add(`/vendor/${name}`, join(vendorDir, name));
  for (const [url, name] of Object.entries(PAGES)) {
    const page = assets.get(`/${name}`);
    if (page) assets.set(url, page);
  }
  return assets;
}

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(value));
}

function sendAsset(request: IncomingMessage, response: ServerResponse, asset: Asset | undefined): void {
  if (!asset) {
    response.writeHead(404, { "content-type": "text/plain" });
    response.end("Not found");
    return;
  }
  const zipped = asset.zipped && String(request.headers["accept-encoding"] ?? "").includes("gzip") ? asset.zipped : undefined;
  response.writeHead(200, {
    "content-type": asset.type,
    "cache-control": "no-cache",
    "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
    "x-content-type-options": "nosniff",
    ...(zipped ? { "content-encoding": "gzip" } : {}),
  });
  response.end(zipped ?? asset.plain);
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  let text = "";
  for await (const chunk of request) {
    text += String(chunk);
    if (text.length > MAX_BODY) throw new Error("That request is too large");
  }
  return JSON.parse(text || "{}");
}

/** Only this machine's own page may give orders: other sites cannot send this header or pass as localhost. */
function mayOrder(request: IncomingMessage): boolean {
  const host = request.headers.host ?? "";
  const { origin } = request.headers;
  return LOCAL_HOST.test(host) && request.headers["x-custos"] === "office" && (origin === undefined || origin === `http://${host}`);
}

export interface ServerOptions {
  readonly runsDir: string;
  readonly webDir: string;
  readonly vendorDir?: string;
  /** The shift to show. The newest one when absent. */
  readonly shift?: string;
  readonly session?: () => Promise<GitHubSession | undefined>;
  readonly start?: (order: Order, onCrash: (reason: string) => void) => void;
  /** Shares a shift that was stopped from the page. */
  readonly publish?: (shiftDir: string) => Promise<void>;
}

/** The office: shows any shift from its ledger, and can start or stop one. */
export function createOffice(options: ServerOptions): Server {
  const { runsDir } = options;
  const session = options.session ?? githubSession;
  const start = options.start ?? ((order: Order, onCrash: (reason: string) => void) => launch(order, join(import.meta.dirname, "cli.ts"), runsDir, onCrash));
  let crash: { name: string; reason: string } | null = null;
  const ended = new Set<string>();
  const vendorDir = options.vendorDir ?? join(import.meta.dirname, "..", "node_modules", "three", "build");
  const assets = loadAssets(options.webDir, vendorDir);

  const running = (): { name: string; pid: number } | undefined => {
    for (const { name } of shifts(runsDir).slice(0, 10)) {
      const pid = runningPid(within(runsDir, name));
      if (pid !== undefined) return { name, pid };
    }
    return undefined;
  };

  const read = async (request: IncomingMessage, url: URL, response: ServerResponse): Promise<void> => {
    if (url.pathname === "/api/session") {
      const found = await session();
      json(response, found ? 200 : 401, found ?? { error: "Run `gh auth login` to list your repos" });
      return;
    }
    const all = shifts(runsDir);
    if (url.pathname === "/api/shifts") {
      json(response, 200, { shifts: all, running: running()?.name ?? null, crash });
      return;
    }
    // The request only selects from shifts found on disk. Its text never becomes part of a path.
    const wanted = url.searchParams.get("shift") ?? request.headers["x-shift"] ?? options.shift;
    const chosen = wanted === undefined ? all[0] : all.find((shift) => shift.name === wanted);
    if (!chosen) {
      json(response, 404, { error: "No shift has run yet" });
      return;
    }
    const dir = within(runsDir, chosen.name);
    if (url.pathname === "/api/report") json(response, 200, buildReport(dir));
    else if (url.pathname === "/api/ledger") json(response, 200, readLedger(join(dir, "ledger.jsonl")));
    else json(response, 404, { error: "Not found" });
  };

  const act = async (request: IncomingMessage, url: URL, response: ServerResponse): Promise<void> => {
    if (!mayOrder(request)) {
      json(response, 403, { error: "Orders are only taken from the office itself" });
      return;
    }
    const current = running();
    if (url.pathname === "/api/stop") {
      if (current) {
        ended.add(current.name);
        stop(current.pid);
        new Ledger(within(runsDir, current.name), current.name).log("foreman", "shift", "stopped", "You ended the shift early");
        options.publish?.(within(runsDir, current.name)).catch(console.error);
      }
      json(response, 200, { stopped: current?.name ?? null });
      return;
    }
    if (url.pathname !== "/api/shifts") {
      json(response, 404, { error: "Not found" });
      return;
    }
    if (current) {
      json(response, 409, { error: "The crew is already on a shift. Stop it first" });
      return;
    }
    let order: Order;
    try {
      order = planOrder(await readBody(request), new Date());
    } catch (error) {
      json(response, 400, { error: error instanceof SyntaxError || !(error instanceof Error) ? "That request made no sense" : error.message });
      return;
    }
    crash = null;
    start(order, (reason) => {
      if (!ended.has(order.name)) crash = { name: order.name, reason };
    });
    json(response, 202, { name: order.name, repo: order.repo });
  };

  return createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const fail = (error: unknown): void => {
      console.error(error);
      if (!response.headersSent) json(response, 500, { error: "Something went wrong reading the shift" });
    };
    if (request.method === "GET" && url.pathname.startsWith("/api/")) read(request, url, response).catch(fail);
    else if (request.method === "GET") sendAsset(request, response, assets.get(url.pathname));
    else if (request.method === "POST") act(request, url, response).catch(fail);
    else json(response, 405, { error: "Not allowed" });
  });
}
