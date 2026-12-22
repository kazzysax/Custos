import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { isPublic, parseRepo, publicName, type RepoName } from "./github.ts";
import { readJson, readLedger, redact, writeJsonAtomic } from "./ledger.ts";
import { buildReport } from "./report.ts";
import type { Plan } from "./shift.ts";

export const PUBLIC_SITE = "https://custos-coral.vercel.app";

export interface PublishOptions {
  readonly site?: string;
  /** The GitHub repo a shift belongs to, for one that ran on a local folder. */
  readonly source?: string;
  readonly home?: string;
  readonly isPublic?: (repo: RepoName) => Promise<boolean>;
  readonly fetch?: typeof fetch;
}

/** Replaces this machine's home folder, in any spelling, so no user name leaves with an error message. */
export function hideHome(json: string, home: string): string {
  const [first = "", ...rest] = home.split(/[\\/]/).map((part) => part.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`));
  const start = /^[a-z]:$/i.test(first) ? `(?:${first}|/${first[0]})` : first;
  return json.replaceAll(new RegExp([start, ...rest].join(String.raw`[\\/]+`) + String.raw`(?![\w-])`, "gi"), "~");
}

/** The key proves later updates come from the same crew. It stays in the shift's folder. */
function keyFor(shiftDir: string): string {
  const file = join(shiftDir, "publish.json");
  const saved = readJson<{ key: string }>(file);
  if (saved) return saved.key;
  const key = randomUUID() + randomUUID();
  writeJsonAtomic(file, { key });
  return key;
}

// The site's own words are never printed: text from the network does not belong in a terminal.
function refusal(status: number): string {
  if (status === 400) return "the site refused it. Check that the repo and its commits are on GitHub for anyone to see";
  if (status === 413) return "the shift is too large";
  return "the site is having trouble";
}

async function post(options: PublishOptions, body: string): Promise<void> {
  const send = options.fetch ?? fetch;
  const response = await send(new URL("/api/publish", options.site ?? PUBLIC_SITE), {
    method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(refusal(response.status));
}

/** Puts a shift on the public site and says what happened. Trouble here must never end a shift, so it does not throw. */
export async function publishShift(shiftDir: string, options: PublishOptions = {}): Promise<string> {
  try {
    if (readJson<Plan>(join(shiftDir, "plan.json"))?.private) return "Not published: this shift is private";
    const report = buildReport(shiftDir);
    const repo = parseRepo(options.source ?? report.source);
    if (!repo) return "Not published: only shifts on a GitHub repo are";
    if (report.commits.length === 0) return "Not published yet: no commit has been checked";
    // Asked before anything is sent, so a private repo's code never leaves this machine.
    if (!(await (options.isPublic ?? isPublic)(repo))) return "Not published: this repo is private on GitHub";
    const results = report.results.map(({ pass, findings, fixes }) => ({ pass, findings, fixes }));
    const ledger = readLedger(join(shiftDir, "ledger.jsonl")).map(({ data, ...entry }) => {
      const { pid: _pid, ...rest } = data ?? {};
      return data ? { ...entry, data: rest } : entry;
    });
    const body = redact(hideHome(JSON.stringify({ report: { ...report, source: repo.url, results }, ledger }), options.home ?? homedir()));
    const key = keyFor(shiftDir);
    await post(options, JSON.stringify({ ...JSON.parse(body), key }));
    return `Published at ${options.site ?? PUBLIC_SITE}/report#${publicName(key, repo, Date.parse(report.startedAt))}`;
  } catch (error) {
    return `Not published: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** Takes a shift off the public site. */
export async function unpublishShift(shiftDir: string, options: PublishOptions = {}): Promise<string> {
  const { source, startedAt } = buildReport(shiftDir);
  await post(options, JSON.stringify({ remove: true, key: keyFor(shiftDir), source: options.source ?? source, startedAt }));
  return "Removed from the public site";
}
