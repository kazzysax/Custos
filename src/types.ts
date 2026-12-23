export type AgentName =
  | "foreman"
  | "scout"
  | "qa"
  | "detective"
  | "engineer"
  | "reviewer"
  | "scribe";

export interface Commit {
  readonly sha: string;
  readonly short: string;
  readonly author: string;
  readonly date: string;
  readonly subject: string;
  readonly files: readonly string[];
}

/** One stretch of commits Custos reviews in a single pass: everything after `base`, up to `head`. */
export interface Window {
  readonly id: string;
  readonly base: string;
  readonly head: string;
  readonly label: string;
  /** "replay" windows come from existing history; "live" ones are commits made during the shift. */
  readonly mode: "replay" | "live";
}

export type Outcome = "pass" | "fail" | "flaky";

/** One named check (a script such as typecheck, or a single test) with every rerun counted. */
export interface CheckResult {
  readonly name: string;
  readonly kind: "script" | "test";
  readonly runs: number;
  readonly failures: number;
  readonly outcome: Outcome;
  readonly detail?: string;
}

export interface CommitHealth {
  readonly sha: string;
  readonly checks: readonly CheckResult[];
  readonly testsPassed: number;
  readonly durationMs: number;
}

export type FindingKind = "regression" | "flaky" | "pre-existing" | "healed";

export interface Finding {
  readonly id: string;
  readonly kind: FindingKind;
  readonly check: string;
  readonly culprit?: string;
  readonly healedBy?: string;
  readonly failures: number;
  readonly runs: number;
  readonly detail: string;
}

/** One checker's decision about a patch. A stamp exists only if that check really ran or was skipped by an earlier refusal. */
export interface Stamp {
  readonly by: "Checks" | "SonarQube" | "Tirion" | "Reviewer";
  readonly verdict: "approved" | "refused" | "not reached";
  readonly note: string;
  readonly at: string;
}

export interface FixAttempt {
  readonly findingId: string;
  readonly attempt: number;
  readonly branch: string;
  readonly author: string;
  readonly explanation: string;
  readonly diff: string;
  readonly verdict: "verified" | "rejected";
  readonly reasons: readonly string[];
  readonly reruns: number;
  /** Absent in reports saved before approvals were recorded. */
  readonly stamps?: readonly Stamp[];
}

export interface LedgerEntry {
  readonly ts: string;
  readonly shift: string;
  readonly pass: string;
  readonly agent: AgentName;
  readonly event: string;
  readonly message: string;
  readonly data?: Record<string, unknown>;
}
