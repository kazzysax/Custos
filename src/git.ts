import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { run } from "./proc.ts";
import type { Commit, Window } from "./types.ts";

const FIELD = "\u001f";
const RECORD = "\u001e";

/** Git operations on Custos's own clone. Nothing here can push, so the source repo is never changed. */
export class Repo {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  static async open(source: string, dir: string): Promise<Repo> {
    if (!existsSync(join(dir, ".git"))) {
      mkdirSync(dirname(dir), { recursive: true });
      const cloned = await run("git", ["clone", "--quiet", "--", source, dir], { cwd: dirname(dir) });
      if (cloned.code !== 0) throw new Error(`Could not clone ${source}: ${cloned.output.trim()}`);
    }
    const repo = new Repo(dir);
    await repo.git("config", "user.name", "Custos Engineer");
    await repo.git("config", "user.email", "custos@users.noreply.github.com");
    // Any push from this clone fails, whatever an agent asks for.
    await repo.git("remote", "set-url", "--push", "origin", "custos-never-pushes");
    return repo;
  }

  async git(...args: string[]): Promise<string> {
    const result = await run("git", args, { cwd: this.dir, timeoutMs: 120_000 });
    if (result.code !== 0) throw new Error(`git ${args[0]} failed: ${result.output.trim()}`);
    return result.output.trim();
  }

  fetch(): Promise<string> {
    return this.git("fetch", "--quiet", "origin");
  }

  resolve(ref: string): Promise<string> {
    return this.git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`);
  }

  remoteHead(): Promise<string> {
    return this.resolve("origin/HEAD");
  }

  /** Commits after `base` up to `head`, oldest first. */
  async commits(base: string | undefined, head: string): Promise<Commit[]> {
    const range = base ? `${base}..${head}` : head;
    const format = `--format=${RECORD}%H${FIELD}%h${FIELD}%an${FIELD}%aI${FIELD}%s${FIELD}`;
    const output = await this.git("log", "--reverse", "--no-merges", "--name-only", format, range);
    return output
      .split(RECORD)
      .slice(1)
      .map((record) => {
        const [sha = "", short = "", author = "", date = "", subject = "", files = ""] = record.split(FIELD);
        return { sha, short, author, date, subject, files: files.split("\n").filter(Boolean) };
      });
  }

  async checkout(sha: string): Promise<void> {
    await this.git("checkout", "--quiet", "--force", "--detach", sha);
    await this.git("clean", "-fdq");
  }

  /** Starts a fix branch at `sha`, dropping whatever an earlier attempt left there. */
  async startBranch(branch: string, sha: string): Promise<void> {
    await this.checkout(sha);
    await this.git("checkout", "--quiet", "-B", branch);
  }

  async diff(): Promise<string> {
    await this.git("add", "--all");
    return this.git("diff", "--cached");
  }

  async changedFiles(): Promise<string[]> {
    await this.git("add", "--all");
    return (await this.git("diff", "--cached", "--name-only")).split("\n").filter(Boolean);
  }
}

/**
 * Splits history into one window per calendar day, the way a nightly shift would have seen it.
 * `cuts` end a window early at those commits, to replay a shift that started partway through a day.
 */
export function replayWindows(commits: readonly Commit[], cuts: readonly string[] = []): Window[] {
  const windows: Window[] = [];
  let base = commits[0];
  if (!base) return windows;
  for (let index = 1; index < commits.length; index += 1) {
    const commit = commits[index] as Commit;
    const next = commits[index + 1];
    const cut = cuts.some((prefix) => commit.sha.startsWith(prefix));
    if (next && !cut && next.date.slice(0, 10) === commit.date.slice(0, 10)) continue;
    const day = commit.date.slice(0, 10);
    windows.push({
      id: `${day}-${commit.short}`,
      base: base.sha,
      head: commit.sha,
      label: cut ? `${day}, clocked in at ${commit.date.slice(11, 16)}` : day,
      mode: "replay",
    });
    base = commit;
  }
  return windows;
}
