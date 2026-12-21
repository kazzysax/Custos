import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Repo, replayWindows } from "../src/git.ts";
import type { Commit } from "../src/types.ts";
import { createRepo, git, removeDir, tempDir } from "./fixture.ts";

function commit(n: number, date: string): Commit {
  return { sha: `${n}abcdef`, short: `${n}abc`, author: "dev", date, subject: `commit ${n}`, files: [] };
}

describe("replayWindows", () => {
  it("has no window for fewer than two commits", () => {
    expect(replayWindows([])).toEqual([]);
    expect(replayWindows([commit(0, "2024-01-01T10:00:00+00:00")])).toEqual([]);
  });

  it("makes one window per calendar day, based on the previous day's last commit", () => {
    const commits = [
      commit(0, "2024-01-01T10:00:00+00:00"),
      commit(1, "2024-01-02T09:00:00+00:00"),
      commit(2, "2024-01-02T17:00:00+00:00"),
      commit(3, "2024-01-03T08:00:00+00:00"),
    ];
    const windows = replayWindows(commits);
    expect(windows).toEqual([
      { id: "2024-01-02-2abc", base: "0abcdef", head: "2abcdef", label: "2024-01-02", mode: "replay" },
      { id: "2024-01-03-3abc", base: "2abcdef", head: "3abcdef", label: "2024-01-03", mode: "replay" },
    ]);
  });

  it("ends a window early at a cut and starts the next from there", () => {
    const commits = [
      commit(0, "2024-01-01T10:00:00+00:00"),
      commit(1, "2024-01-02T09:00:00+00:00"),
      commit(2, "2024-01-02T17:00:00+00:00"),
    ];
    const windows = replayWindows(commits, ["1abc"]);
    expect(windows.map((window) => [window.base, window.head])).toEqual([
      ["0abcdef", "1abcdef"],
      ["1abcdef", "2abcdef"],
    ]);
    expect(windows[0]?.label).toBe("2024-01-02, clocked in at 09:00");
    expect(windows[1]?.label).toBe("2024-01-02");
  });
});

describe("Repo", () => {
  let root = "";
  let source = "";
  let shas: string[] = [];
  let repo: Repo;

  beforeAll(async () => {
    root = tempDir("custos-git-");
    source = join(root, "source");
    shas = createRepo(source, [
      { subject: "first", date: "2024-01-01T10:00:00+00:00", files: { "a.txt": "one\n" } },
      { subject: "second", date: "2024-01-02T10:00:00+00:00", files: { "b.txt": "two\n", "dir/c.txt": "three\n" } },
      { subject: "third | with a pipe", date: "2024-01-03T10:00:00+00:00", files: { "a.txt": "uno\n" } },
    ]);
    repo = await Repo.open(source, join(root, "clone"));
  });

  afterAll(() => removeDir(root));

  it("clones the source and can never push to it", async () => {
    expect(await repo.remoteHead()).toBe(shas[2]);
    expect(git(repo.dir, "remote", "get-url", "--push", "origin")).toBe("custos-never-pushes");
    expect(git(repo.dir, "remote", "get-url", "origin")).not.toBe("custos-never-pushes");
  });

  it("reopens an existing clone", async () => {
    const again = await Repo.open(source, repo.dir);
    expect(again.dir).toBe(repo.dir);
  });

  it("fails clearly when the source cannot be cloned", async () => {
    await expect(Repo.open(join(root, "no-such-repo"), join(root, "other-clone"))).rejects.toThrow(/Could not clone/);
  });

  it("lists the commits after a base, oldest first, with their files", async () => {
    const commits = await repo.commits(shas[0], shas[2] as string);
    expect(commits.map((item) => item.sha)).toEqual([shas[1], shas[2]]);
    expect(commits[0]).toMatchObject({ subject: "second", author: "Fixture Author" });
    expect([...(commits[0]?.files ?? [])].sort()).toEqual(["b.txt", "dir/c.txt"]);
    expect(commits[1]?.subject).toBe("third | with a pipe");
    expect(commits[1]?.files).toEqual(["a.txt"]);
    expect(commits[0]?.short).toBe(shas[1]?.slice(0, commits[0]?.short.length));
  });

  it("lists the whole history when there is no base", async () => {
    const commits = await repo.commits(undefined, shas[2] as string);
    expect(commits.map((item) => item.subject)).toEqual(["first", "second", "third | with a pipe"]);
  });

  it("resolves refs and rejects unknown ones", async () => {
    expect(await repo.resolve("origin/HEAD")).toBe(shas[2]);
    await expect(repo.resolve("no-such-ref")).rejects.toThrow(/git rev-parse failed/);
  });

  it("checks a commit out and drops stray files", async () => {
    writeFileSync(join(repo.dir, "stray.txt"), "left over");
    await repo.checkout(shas[0] as string);
    // Git may check files out with CRLF on Windows, depending on the user's autocrlf setting.
    expect(readFileSync(join(repo.dir, "a.txt"), "utf8").replaceAll("\r\n", "\n")).toBe("one\n");
    expect(git(repo.dir, "ls-files", "--others")).toBe("");
  });

  it("starts a fix branch fresh each time and reports the patch", async () => {
    await repo.startBranch("custos/fix-test", shas[1] as string);
    writeFileSync(join(repo.dir, "a.txt"), "changed\n");
    writeFileSync(join(repo.dir, "new.txt"), "added\n");
    expect([...(await repo.changedFiles())].sort()).toEqual(["a.txt", "new.txt"]);
    expect(await repo.diff()).toContain("+changed");
    expect(git(repo.dir, "rev-parse", "--abbrev-ref", "HEAD")).toBe("custos/fix-test");

    await repo.startBranch("custos/fix-test", shas[1] as string);
    expect(await repo.changedFiles()).toEqual([]);
    expect(git(repo.dir, "rev-parse", "HEAD")).toBe(shas[1]);
  });
});
