import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { locate } from "../src/proc.ts";

const GIT = locate("git");

export function tempDir(prefix = "custos-test-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/** Removes a directory tree; git leaves read-only files behind on Windows, hence the retries. */
export function removeDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

export function git(dir: string, ...args: string[]): string {
  return execFileSync(GIT, args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

export interface FixtureCommit {
  readonly subject: string;
  /** ISO timestamp with an explicit offset, so the calendar day does not depend on the machine's time zone. */
  readonly date: string;
  readonly files: Readonly<Record<string, string>>;
}

/** Builds a throwaway repository on branch `main` and returns the sha of every commit, oldest first. */
export function createRepo(dir: string, commits: readonly FixtureCommit[]): string[] {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "--quiet", "-b", "main");
  git(dir, "config", "user.name", "Fixture Author");
  git(dir, "config", "user.email", "fixture@example.com");
  git(dir, "config", "commit.gpgsign", "false");
  git(dir, "config", "core.autocrlf", "false");
  const shas: string[] = [];
  for (const commit of commits) {
    for (const [name, text] of Object.entries(commit.files)) {
      const path = join(dir, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    }
    git(dir, "add", "--all");
    execFileSync(GIT, ["commit", "--quiet", "--no-verify", "-m", commit.subject], {
      cwd: dir,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_AUTHOR_DATE: commit.date, GIT_COMMITTER_DATE: commit.date },
    });
    shas.push(git(dir, "rev-parse", "HEAD"));
  }
  return shas;
}
