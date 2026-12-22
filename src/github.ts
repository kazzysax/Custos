import { createHash } from "node:crypto";

const GITHUB = /^(?:https:\/\/github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/;

export interface RepoName {
  readonly owner: string;
  readonly repo: string;
  readonly url: string;
}

/** Reads owner/name or a GitHub address. Anything else, such as a local folder, gives nothing. */
export function parseRepo(text: unknown): RepoName | undefined {
  const match = typeof text === "string" ? GITHUB.exec(text.trim()) : null;
  const [, owner, repo] = match ?? [];
  if (!owner || !repo || /^\.+$/.test(repo)) return undefined;
  return { owner, repo, url: `https://github.com/${owner}/${repo}` };
}

export function slugOf(repo: string): string {
  return repo.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/(?:^-)|(?:-$)/g, "") || "repo";
}

/** The name a shift gets on the public site. Only the holder of its key can arrive at the same one. */
export function publicName(key: string, repo: RepoName, started: number): string {
  const id = createHash("sha256").update(`${key}|${repo.url}|${started}`).digest("hex").slice(0, 12);
  return `${slugOf(repo.repo)}-${id}`;
}

/** Asks GitHub as a stranger would, so a private repo looks the same as a missing one. */
export async function isPublic(repo: RepoName, commit?: string): Promise<boolean> {
  const path = commit ? `/${repo.owner}/${repo.repo}/commit/${commit}` : `/${repo.owner}/${repo.repo}`;
  const response = await fetch(new URL(path, "https://github.com"), { method: "HEAD", signal: AbortSignal.timeout(10_000) });
  if (response.ok) return true;
  if (response.status === 404) return false;
  throw new Error(`GitHub answered ${response.status}`);
}
