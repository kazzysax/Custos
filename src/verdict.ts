export const STATUSES = ["safe", "broken", "fix ready", "healed", "still failing", "flaky"] as const;
export type CommitStatus = (typeof STATUSES)[number];

export interface CommitRow {
  readonly short: string;
  readonly subject: string;
  readonly date: string;
  readonly pass: string;
  readonly status: CommitStatus;
  readonly note: string;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** The headline, counted from the rows. */
export function verdictFor(rows: readonly CommitRow[]): string {
  if (rows.length === 0) return "No commits reviewed yet.";
  const count = (status: CommitStatus): number => rows.filter((row) => row.status === status).length;
  const parts = [`${count("safe")} of ${plural(rows.length, "commit")} safe`];
  if (count("fix ready")) parts.push(`${plural(count("fix ready"), "fix")} ready for you to merge`.replace("fixs", "fixes"));
  if (count("broken")) parts.push(`${count("broken")} still broken`);
  if (count("still failing")) parts.push(`${count("still failing")} built on a broken one`);
  if (count("flaky")) parts.push(`${count("flaky")} with flaky tests`);
  if (count("healed")) parts.push(`${count("healed")} broke and were repaired by a later commit`);
  return `${parts.join(", ")}.`;
}
