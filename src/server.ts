import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { extname, join } from "node:path";
import { readJson, readLedger, within } from "./ledger.ts";
import { run } from "./proc.ts";
import { buildReport } from "./report.ts";
import type { Plan } from "./shift.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};
const PAGES: Record<string, string> = { "/": "index.html", "/studio": "studio.html", "/report": "report.html" };

export interface GitHubSession {
  readonly login: string;
  readonly repos: ReadonlyArray<{ name: string; description: string; pushedAt: string }>;
}

/** Uses the GitHub sign-in already on this machine, so Custos never handles a password or token itself. */
export async function githubSession(): Promise<GitHubSession | undefined> {
  const env = { ...process.env };
  const options = { cwd: process.cwd(), env, timeoutMs: 20_000 };
  const user = await run("gh", ["api", "user", "--jq", ".login"], options);
  if (user.code !== 0) return undefined;
  const list = await run("gh", ["repo", "list", "--source", "--limit", "50", "--json", "nameWithOwner,description,pushedAt"], options);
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

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(value));
}

function file(response: ServerResponse, webDir: string, name: string): void {
  const path = join(webDir, name);
  if (!/^[a-z0-9-]+\.(html|css|js|svg)$/.test(name) || !existsSync(path) || !statSync(path).isFile()) {
    response.writeHead(404, { "content-type": "text/plain" });
    response.end("Not found");
    return;
  }
  response.writeHead(200, {
    "content-type": TYPES[extname(name)] ?? "application/octet-stream",
    "cache-control": "no-cache",
    "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
    "x-content-type-options": "nosniff",
  });
  response.end(readFileSync(path));
}

export interface ServerOptions {
  readonly runsDir: string;
  readonly webDir: string;
  /** The shift to show. The newest one when absent. */
  readonly shift?: string;
  readonly session?: () => Promise<GitHubSession | undefined>;
}

/** A read-only window onto the ledger. It cannot start work or change a repo. */
export function createOffice(options: ServerOptions): Server {
  const session = options.session ?? githubSession;
  const api = async (url: URL, response: ServerResponse): Promise<void> => {
    if (url.pathname === "/api/session") {
      const found = await session();
      json(response, found ? 200 : 401, found ?? { error: "Sign in with `gh auth login` first." });
      return;
    }
    const all = shifts(options.runsDir);
    if (url.pathname === "/api/shifts") {
      json(response, 200, all);
      return;
    }
    // The request only selects from shifts found on disk. Its text never becomes part of a path.
    const wanted = url.searchParams.get("shift") ?? options.shift;
    const chosen = wanted === undefined ? all[0] : all.find((shift) => shift.name === wanted);
    if (!chosen) {
      json(response, 404, { error: "No shift has run yet." });
      return;
    }
    const dir = within(options.runsDir, chosen.name);
    if (url.pathname === "/api/report") json(response, 200, buildReport(dir));
    else if (url.pathname === "/api/ledger") json(response, 200, readLedger(join(dir, "ledger.jsonl")));
    else json(response, 404, { error: "Not found" });
  };

  return createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (request.method !== "GET") {
      json(response, 405, { error: "The office is read-only." });
    } else if (url.pathname.startsWith("/api/")) {
      api(url, response).catch((error: unknown) => {
        console.error(error);
        if (!response.headersSent) json(response, 500, { error: "Something went wrong reading the shift." });
      });
    } else {
      file(response, options.webDir, PAGES[url.pathname] ?? url.pathname.slice(1));
    }
  });
}
