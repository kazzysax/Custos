import { parseRepo, publicName, type RepoName } from "./github.ts";
import { redact } from "./redact.ts";
import { STATUSES, verdictFor, type CommitRow } from "./verdict.ts";

/** Where published shifts are kept. */
export interface Store {
  put(path: string, text: string): Promise<void>;
  get(path: string): Promise<string | undefined>;
  /** Paths under a prefix, in alphabetical order. */
  list(prefix: string, limit: number): Promise<string[]>;
  remove(paths: string[]): Promise<void>;
}

export interface HubOptions {
  readonly store: Store;
  readonly isPublic: (repo: RepoName, commit?: string) => Promise<boolean>;
  readonly now?: () => number;
}

type Fields = Record<string, unknown>;

const AGENTS = new Set(["foreman", "scout", "qa", "detective", "engineer", "reviewer", "scribe"]);
const MOST_BYTES = 4_000_000;
const MOST_TEXT = 40_000;
const MOST_SHOWN = 50;
const COMMITS_LOOKED_UP = 5;
const FIRST_DAY = Date.parse("2026-01-01T00:00:00Z");
// A crew reports at least every pass. One that has been silent this long is no longer working.
const SILENT_MS = 45 * 60_000;
const LAST_TIME = 9_999_999_999_999;

class Refused extends Error {}

function demand(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Refused(message);
}

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const areFields = (value: unknown): value is Fields[] => Array.isArray(value) && value.every(isFields);
const isTime = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));

/** Masks credentials and cuts endless strings, however deep they sit. */
function tidy(value: unknown): unknown {
  if (typeof value === "string") return redact(value).slice(0, MOST_TEXT);
  if (Array.isArray(value)) return value.map(tidy);
  if (isFields(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, tidy(item)]));
  return value;
}

function commitRows(value: unknown): CommitRow[] {
  demand(areFields(value) && value.length > 0 && value.length <= 1_000, "The report has no commits");
  for (const row of value) {
    demand(typeof row.short === "string" && /^[0-9a-f]{7,40}$/.test(row.short), "A commit has no valid id");
    demand([row.subject, row.note, row.date, row.pass].every((text) => typeof text === "string"), "A commit is incomplete");
    demand(STATUSES.some((status) => status === row.status), "A commit has an unknown status");
  }
  return value as unknown as CommitRow[];
}

const STAMP_BY = ["Checks", "SonarQube", "Tirion", "Reviewer"];
const STAMP_VERDICTS = ["approved", "refused", "not reached"];

function checkStamps(value: unknown): void {
  demand(areFields(value) && value.length <= 8, "The approvals are malformed");
  for (const stamp of value) {
    const ok = STAMP_BY.includes(String(stamp.by)) && STAMP_VERDICTS.includes(String(stamp.verdict));
    demand(ok && typeof stamp.note === "string" && isTime(stamp.at), "An approval is malformed");
  }
}

function checkResults(value: unknown): void {
  demand(areFields(value), "The passes are missing");
  for (const { findings, fixes } of value) {
    demand(areFields(findings) && areFields(fixes), "A pass is incomplete");
    for (const fix of fixes) {
      demand(typeof fix.diff === "string" && typeof fix.branch === "string" && Array.isArray(fix.reasons), "A fix is incomplete");
      if (fix.stamps !== undefined) checkStamps(fix.stamps);
    }
  }
}

function checkLedger(value: unknown): void {
  demand(areFields(value) && value.length > 0, "The log is missing");
  for (const entry of value) {
    const known = typeof entry.agent === "string" && AGENTS.has(entry.agent);
    demand(known && isTime(entry.ts) && typeof entry.event === "string" && typeof entry.message === "string", "The log has a line that makes no sense");
  }
}

function json(status: number, value: unknown): Response {
  return Response.json(value, { status, headers: { "cache-control": "no-store" } });
}

/**
 * The public notice board. Any crew can pin its shifts here. A shift is only taken when GitHub shows its
 * repo and commits to strangers, and only the crew holding its key can change or remove it.
 */
export function createHub({ store, isPublic, now = Date.now }: HubOptions) {
  const file = (name: string): string => `shifts/${name}.json`;

  const identify = (body: Fields): { repo: RepoName; name: string; started: number; index: string } => {
    const { key, source, startedAt } = body;
    demand(typeof key === "string" && key.length >= 32 && key.length <= 100, "The key is missing");
    const repo = parseRepo(source);
    demand(repo !== undefined, "Only GitHub repos can be published");
    demand(isTime(startedAt), "The start time is missing");
    const started = Date.parse(startedAt);
    demand(started >= FIRST_DAY && started <= now() + 300_000, "The start time cannot be right");
    const name = publicName(key, repo, started);
    // Counting down puts the newest first in the store's alphabetical order.
    return { repo, name, started, index: `index/${LAST_TIME - started}~${repo.owner}~${repo.repo}~${name}` };
  };

  const save = async (body: Fields): Promise<Response> => {
    const { report, ledger } = body;
    demand(isFields(report), "The report is missing");
    const { repo, name, started, index } = identify({ key: body.key, source: report.source, startedAt: report.startedAt });
    demand(isTime(report.lastEventAt), "The end time is missing");
    const commits = commitRows(report.commits);
    checkResults(report.results);
    checkLedger(ledger);
    demand(await isPublic(repo), "GitHub does not show that repo to the public");
    const latest = [...new Set(commits.map((commit) => commit.short))].slice(-COMMITS_LOOKED_UP);
    const found = await Promise.all(latest.map((commit) => isPublic(repo, commit)));
    demand(found.every(Boolean), "GitHub does not know those commits");

    const clean = tidy({
      report: {
        shift: name, source: repo.url, startedAt: new Date(started).toISOString(), lastEventAt: report.lastEventAt,
        verdict: verdictFor(commits), summary: typeof report.summary === "string" ? report.summary : "",
        commits, results: report.results, failedPasses: areFields(report.failedPasses) ? report.failedPasses : [],
        finished: report.finished === true, running: report.running === true, replayed: report.replayed === true,
        resumes: Number(report.resumes) || 0, longestGapMinutes: Number(report.longestGapMinutes) || 0,
      },
      ledger: (ledger as Fields[]).map((entry) => ({ ...entry, shift: name })),
    }) as Fields;
    await store.put(file(name), JSON.stringify({ ...clean, publishedAt: now() }));
    await store.put(index, name);
    return json(200, { name });
  };

  const publish = async (request: Request): Promise<Response> => {
    try {
      const text = await request.text();
      if (text.length > MOST_BYTES) return json(413, { error: "That shift is too large to publish" });
      const body: unknown = JSON.parse(text);
      demand(isFields(body), "That request made no sense");
      if (body.remove !== true) return await save(body);
      const { name, index } = identify(body);
      await store.remove([index, file(name)]);
      return json(200, { removed: name });
    } catch (error) {
      if (error instanceof Refused) return json(400, { error: error.message });
      if (error instanceof SyntaxError) return json(400, { error: "That request made no sense" });
      console.error(error);
      return json(502, { error: "Could not publish right now" });
    }
  };

  const listed = async (): Promise<Array<{ name: string; source: string; startedAt: string }>> => {
    const paths = await store.list("index/", MOST_SHOWN);
    return paths.flatMap((path) => {
      const [time, owner, repo, name] = path.slice("index/".length).split("~");
      if (!time || !owner || !repo || !name) return [];
      return [{ name, source: `https://github.com/${owner}/${repo}`, startedAt: new Date(LAST_TIME - Number(time)).toISOString() }];
    });
  };

  const open = async (request: Request): Promise<{ report: Fields; ledger: Fields[]; publishedAt: number } | undefined> => {
    const name = request.headers.get("x-shift") ?? (await listed())[0]?.name;
    if (!name || !/^[a-z0-9-]{1,130}$/.test(name)) return undefined;
    const text = await store.get(file(name));
    return text === undefined ? undefined : JSON.parse(text);
  };

  return {
    publish,
    shifts: async (): Promise<Response> => json(200, { shifts: await listed(), running: null, crash: null, hosted: true }),
    report: async (request: Request): Promise<Response> => {
      const found = await open(request);
      if (!found) return json(404, { error: "No such shift here" });
      return json(200, { ...found.report, running: found.report.running === true && now() - found.publishedAt < SILENT_MS });
    },
    ledger: async (request: Request): Promise<Response> => {
      const found = await open(request);
      return found ? json(200, found.ledger) : json(404, { error: "No such shift here" });
    },
  };
}
