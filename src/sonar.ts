// SonarQube Cloud checks for the Reviewer. A failed or unverified gate must never look like a pass.

const BASE_URL = "https://sonarcloud.io";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);
const TIMEOUT_MS = 20_000;
const PROJECT_KEY = /^[A-Za-z0-9._:-]{1,400}$/;
const GATE_STATUSES = ["OK", "ERROR", "WARN", "NONE"] as const;

export type GateStatus = (typeof GATE_STATUSES)[number];

export interface SonarTarget {
  readonly projectKey: string;
  readonly pullRequest?: number;
}

export interface SonarOptions {
  readonly fetch?: typeof fetch;
  readonly token?: string;
  /** Another SonarQube server. Only https, or http on this machine. */
  readonly baseUrl?: string;
  /** Judge only issues in the new code period, such as a patch scanned after its base. */
  readonly newCode?: boolean;
}

/** One quality gate condition that did not pass. */
export interface FailedCondition {
  readonly metric: string;
  readonly status: string;
  readonly actualValue: string;
  readonly threshold: string;
}

export interface GateResult {
  readonly status: GateStatus;
  readonly failedConditions: readonly FailedCondition[];
}

/** One open SonarQube issue in the project or pull request. */
export interface SonarIssue {
  readonly rule: string;
  readonly severity: string;
  readonly file: string;
  readonly line?: number;
  readonly message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isGateStatus(value: unknown): value is GateStatus {
  return GATE_STATUSES.some((status) => status === value);
}

function asText(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return fallback;
}

/** Keeps the token out of any text this module returns or throws. */
function cleanse(text: string, token?: string): string {
  return token ? text.replaceAll(token, "[redacted]") : text;
}

function validateTarget(target: SonarTarget): void {
  if (typeof target.projectKey !== "string" || !PROJECT_KEY.test(target.projectKey)) {
    throw new Error("Invalid SonarQube project key");
  }
  const { pullRequest } = target;
  if (pullRequest !== undefined && (!Number.isSafeInteger(pullRequest) || pullRequest < 1)) {
    throw new Error("Invalid SonarQube pull request number");
  }
}

function serverOf(baseUrl: string | undefined): string {
  const address = new URL(baseUrl ?? BASE_URL);
  if (address.protocol !== "https:" && !(address.protocol === "http:" && LOCAL_HOSTS.has(address.hostname))) {
    throw new Error("SonarQube must be reached over https, or http on this machine");
  }
  return address.origin;
}

function sonarUrl(path: string, params: ReadonlyArray<readonly [string, string]>, baseUrl?: string): URL {
  const url = new URL(path, serverOf(baseUrl));
  for (const [key, value] of params) url.searchParams.set(key, value);
  return url;
}

async function getJson(url: URL, options: SonarOptions): Promise<unknown> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.token) {
    if (/[\r\n]/.test(options.token)) throw new Error("Invalid SonarQube token");
    headers.authorization = `Bearer ${options.token}`;
  }
  const send = options.fetch ?? fetch;
  let response: Response;
  try {
    response = await send(url, { method: "GET", headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    // Never rethrow the injected fetch's text: it could carry credentials.
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") throw new Error("SonarQube did not answer in time");
    throw new Error("SonarQube could not be reached");
  }
  if (!response.ok) throw new Error(`SonarQube answered HTTP ${response.status}`);
  let text: string;
  try {
    text = await response.text();
  } catch {
    throw new Error("SonarQube could not be reached");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error("SonarQube answered with unreadable data");
  }
}

function buildGate(result: unknown, token?: string): GateResult {
  if (!isRecord(result) || !isGateStatus(result.status)) {
    throw new Error("SonarQube answered with an unreadable quality gate");
  }
  const rawConditions = Array.isArray(result.conditions) ? result.conditions : [];
  const failedConditions: FailedCondition[] = rawConditions.flatMap((condition) => {
    if (!isRecord(condition) || condition.status === "OK") return [];
    return [{
      metric: cleanse(asText(condition.metricKey), token),
      status: cleanse(asText(condition.status), token),
      actualValue: cleanse(asText(condition.actualValue), token),
      threshold: cleanse(asText(condition.errorThreshold ?? condition.warningThreshold), token),
    }];
  });
  return { status: result.status, failedConditions };
}

/** Asks SonarQube Cloud for the quality gate of a project or one of its pull requests. */
export async function readGate(target: SonarTarget, options: SonarOptions = {}): Promise<GateResult> {
  validateTarget(target);
  const params: Array<[string, string]> = [["projectKey", target.projectKey]];
  if (target.pullRequest !== undefined) params.push(["pullRequest", String(target.pullRequest)]);
  const body = await getJson(sonarUrl("/api/qualitygates/project_status", params, options.baseUrl), options);
  if (!isRecord(body) || !isRecord(body.projectStatus)) {
    throw new Error("SonarQube answered with an unreadable quality gate");
  }
  return buildGate(body.projectStatus, options.token);
}

/** Lists the open issues SonarQube Cloud reports for a project or one of its pull requests. */
export async function openIssues(target: SonarTarget, options: SonarOptions = {}): Promise<SonarIssue[]> {
  validateTarget(target);
  const params: Array<[string, string]> = [
    ["componentKeys", target.projectKey],
    ["resolved", "false"],
    ["ps", "100"],
  ];
  if (target.pullRequest !== undefined) params.push(["pullRequest", String(target.pullRequest)]);
  if (options.newCode) params.push(["inNewCodePeriod", "true"]);
  const body = await getJson(sonarUrl("/api/issues/search", params, options.baseUrl), options);
  if (!isRecord(body) || !Array.isArray(body.issues)) {
    throw new Error("SonarQube answered with an unreadable issue list");
  }
  return body.issues.map((raw): SonarIssue => {
    if (!isRecord(raw)) throw new Error("SonarQube answered with an unreadable issue");
    const component = asText(raw.component);
    const colon = component.indexOf(":");
    // SonarQube component keys are "<project>:<path>"; only the path is useful to the Reviewer.
    const file = colon >= 0 ? component.slice(colon + 1) : component;
    let line: number | undefined;
    if (typeof raw.line === "number" && Number.isFinite(raw.line)) line = raw.line;
    else if (typeof raw.line === "string" && /^\d+$/.test(raw.line)) line = Number(raw.line);
    return {
      rule: cleanse(asText(raw.rule), options.token),
      severity: cleanse(asText(raw.severity), options.token),
      file: cleanse(file, options.token),
      ...(line !== undefined ? { line } : {}),
      message: cleanse(asText(raw.message), options.token),
    };
  });
}

/** Returns why a patch must be rejected; an empty list means SonarQube passed it. */
export async function sonarReasons(target: SonarTarget, options: SonarOptions = {}): Promise<string[]> {
  try {
    validateTarget(target);
  } catch (error) {
    const detail = cleanse(error instanceof Error ? error.message : String(error), options.token);
    return [`SonarQube could not confirm the patch: ${detail}.`];
  }
  try {
    const [gate, issues] = await Promise.all([readGate(target, options), openIssues(target, options)]);
    if (gate.status === "OK") return [];
    if (gate.status !== "ERROR") {
      return [`SonarQube could not confirm the patch: the quality gate reported ${gate.status}.`];
    }
    const reasons: string[] = [];
    for (const condition of gate.failedConditions) {
      const threshold = condition.threshold ? ` (threshold ${condition.threshold})` : "";
      reasons.push(cleanse(
        `SonarQube gate failed: ${condition.metric} is ${condition.actualValue}${threshold} (${condition.status}).`,
        options.token,
      ));
    }
    for (const issue of issues) {
      const where = issue.line === undefined ? issue.file : `${issue.file}:${issue.line}`;
      reasons.push(cleanse(
        `SonarQube issue in ${where}: [${issue.severity}] ${issue.rule} - ${issue.message}`,
        options.token,
      ));
    }
    if (reasons.length === 0) {
      reasons.push("SonarQube gate failed: no failed conditions or open issues were reported.");
    }
    return reasons;
  } catch (error) {
    const detail = cleanse(error instanceof Error ? error.message : String(error), options.token);
    return [`SonarQube could not confirm the patch: ${detail}.`];
  }
}
