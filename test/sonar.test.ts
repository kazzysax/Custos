import { describe, expect, it } from "vitest";
import { openIssues, readGate, sonarReasons, type SonarIssue, type SonarTarget } from "../src/sonar.ts";

const PROJECT: SonarTarget = { projectKey: "kazzysax_custos", pullRequest: 42 };
const TOKEN = "sqa_secret_token_123";
const GATE_URL = "https://sonarcloud.io/api/qualitygates/project_status";
const ISSUES_URL = "https://sonarcloud.io/api/issues/search";

interface Call {
  readonly url: URL;
  readonly headers: Record<string, string>;
  readonly signal: AbortSignal | null | undefined;
}

function fakeFetch(
  handler: (url: URL, headers: Record<string, string>) => Response | Promise<Response>,
  calls: Call[] = [],
): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    const headers = { ...((init?.headers as Record<string, string> | undefined) ?? {}) };
    calls.push({ url, headers, signal: init?.signal });
    return await handler(url, headers);
  };
}

function json(payload: unknown, status = 200): Response {
  return Response.json(payload, { status });
}

function gate(status: string, conditions: ReadonlyArray<Record<string, unknown>> = []): Record<string, unknown> {
  return { projectStatus: { status, conditions } };
}

function issue(more: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    rule: "typescript:S1234",
    severity: "MAJOR",
    component: "kazzysax_custos:src/app.ts",
    line: 17,
    message: "Remove this unused variable",
    ...more,
  };
}

describe("readGate", () => {
  it("asks for one pull request with the project key, a pull request number and a bearer token", async () => {
    const calls: Call[] = [];
    const fetch = fakeFetch(() => json(gate("OK")), calls);
    const result = await readGate(PROJECT, { fetch, token: TOKEN });
    expect(result).toEqual({ status: "OK", failedConditions: [] });
    const call = calls[0];
    if (!call) throw new Error("no request made");
    expect(call.url.origin + call.url.pathname).toBe(GATE_URL);
    expect(call.url.searchParams.get("projectKey")).toBe(PROJECT.projectKey);
    expect(calls[0]?.url.searchParams.get("pullRequest")).toBe("42");
    expect(calls[0]?.url.searchParams.has("projectKey")).toBe(true);
    expect(calls[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("leaves out pullRequest and the header when they are not given", async () => {
    const calls: Call[] = [];
    const fetch = fakeFetch(() => json(gate("OK")), calls);
    await readGate({ projectKey: "kazzysax_custos" }, { fetch });
    expect(calls[0]?.url.searchParams.has("pullRequest")).toBe(false);
    expect(calls[0]?.headers.authorization).toBeUndefined();
  });

  it("returns the failed conditions of an ERROR gate", async () => {
    const fetch = fakeFetch(() => json(gate("ERROR", [
      { status: "ERROR", metricKey: "new_bugs", actualValue: "2", errorThreshold: "0" },
      { status: "OK", metricKey: "new_coverage", actualValue: "90", errorThreshold: "80" },
      { status: "ERROR", metricKey: "new_coverage", actualValue: "41.2", errorThreshold: "80" },
    ])));
    const result = await readGate(PROJECT, { fetch });
    expect(result.status).toBe("ERROR");
    expect(result.failedConditions).toHaveLength(2);
    expect(result.failedConditions[0]).toMatchObject({ metric: "new_bugs", actualValue: "2", threshold: "0", status: "ERROR" });
  });

  it("reports NONE instead of treating it as a pass", async () => {
    const fetch = fakeFetch(() => json(gate("NONE")));
    expect((await readGate(PROJECT, { fetch })).status).toBe("NONE");
  });

  it("throws a short message on HTTP, network and malformed responses", async () => {
    const http = fakeFetch(() => json({ errors: [{ msg: "Unauthorized" }] }, 401));
    await expect(readGate(PROJECT, { fetch: http, token: TOKEN })).rejects.toThrow("SonarQube answered HTTP 401");
    const network = fakeFetch(() => Promise.reject(new Error(`socket closed while sending ${TOKEN}`)));
    const failure = await readGate(PROJECT, { fetch: network, token: TOKEN }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe("SonarQube could not be reached");
    expect((failure as Error).message).not.toContain(TOKEN);
    const malformed = fakeFetch(() => new Response("not json", { status: 200 }));
    await expect(readGate(PROJECT, { fetch: malformed })).rejects.toThrow("unreadable");
  });
});

describe("openIssues", () => {
  it("asks for unresolved issues of the project or pull request and maps the fields", async () => {
    const calls: Call[] = [];
    const fetch = fakeFetch(() => json({ issues: [issue(), issue({ component: "kazzysax_custos:lib/x.ts", line: "9" })] }), calls);
    const issues = await openIssues(PROJECT, { fetch, token: TOKEN });
    const call = calls[0];
    if (!call) throw new Error("no request made");
    expect(call.url.origin + call.url.pathname).toBe(ISSUES_URL);
    expect(call.url.searchParams.get("componentKeys")).toBe(PROJECT.projectKey);
    expect(calls[0]?.url.searchParams.get("resolved")).toBe("false");
    expect(calls[0]?.url.searchParams.get("ps")).toBe("100");
    expect(calls[0]?.url.searchParams.get("pullRequest")).toBe("42");
    expect(issues).toEqual<SonarIssue[]>([
      { rule: "typescript:S1234", severity: "MAJOR", file: "src/app.ts", line: 17, message: "Remove this unused variable" },
      { rule: "typescript:S1234", severity: "MAJOR", file: "lib/x.ts", line: 9, message: "Remove this unused variable" },
    ]);
  });

  it("takes the file after the first colon and works without a line", async () => {
    const fetch = fakeFetch(() => json({ issues: [issue({ component: "my:project:dir/a.ts", line: undefined })] }));
    const issues = await openIssues({ projectKey: "my:project" }, { fetch });
    expect(issues).toEqual([
      { rule: "typescript:S1234", severity: "MAJOR", file: "project:dir/a.ts", message: "Remove this unused variable" },
    ]);
  });
});

describe("sonarReasons", () => {
  it("returns an empty list when the gate passes", async () => {
    const fetch = fakeFetch((url) => json(url.pathname.endsWith("project_status") ? gate("OK") : { issues: [] }));
    expect(await sonarReasons(PROJECT, { fetch, token: TOKEN })).toEqual([]);
  });

  it("gives one reason per failed condition and one per open issue, naming file and line", async () => {
    const fetch = fakeFetch((url) => {
      if (url.pathname.endsWith("project_status")) {
        return json(gate("ERROR", [
          { status: "ERROR", metricKey: "new_bugs", actualValue: "1", errorThreshold: "0" },
          { status: "ERROR", metricKey: "new_coverage", actualValue: "41.2", errorThreshold: "80" },
        ]));
      }
      return json({ issues: [issue(), issue({ component: "kazzysax_custos:lib/config.ts", line: 3, message: "Fix me" })] });
    });
    const reasons = await sonarReasons(PROJECT, { fetch });
    expect(reasons).toHaveLength(4);
    expect(reasons[0]).toContain("new_bugs");
    expect(reasons[1]).toContain("new_coverage");
    expect(reasons[2]).toContain("src/app.ts:17");
    expect(reasons[3]).toContain("lib/config.ts:3");
    expect(reasons[3]).toContain("Fix me");
  });

  it("returns a reason when the gate is ERROR but SonarQube sends no failed conditions and no issues", async () => {
    const fetch = fakeFetch((url) => json(url.pathname.endsWith("project_status") ? gate("ERROR") : { issues: [] }));
    const reasons = await sonarReasons(PROJECT, { fetch, token: TOKEN });
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatch(/SonarQube gate failed/i);
    expect(reasons[0]).toMatch(/no failed conditions or open issues/i);
  });

  it("never treats NONE as a pass", async () => {
    const fetch = fakeFetch((url) => json(url.pathname.endsWith("project_status") ? gate("NONE") : { issues: [] }));
    const reasons = await sonarReasons(PROJECT, { fetch });
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatch(/could not confirm the patch/i);
  });

  it("never treats an HTTP error as a pass", async () => {
    const fetch = fakeFetch((url) => {
      if (url.pathname.endsWith("project_status")) return json(gate("OK"));
      return json({ errors: [{ msg: "Invalid" }] }, 401);
    });
    const reasons = await sonarReasons(PROJECT, { fetch, token: TOKEN });
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatch(/could not confirm the patch/i);
    expect(reasons[0]).toContain("401");
  });

  it("never treats a network error as a pass", async () => {
    const fetch = fakeFetch(() => Promise.reject(new Error("offline")));
    const reasons = await sonarReasons(PROJECT, { fetch, token: TOKEN });
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatch(/could not confirm the patch/i);
  });

  it.each([
    ["bad characters", "bad key&resolved=true", undefined],
    ["empty key", "", undefined],
    ["pull request zero", PROJECT.projectKey, 0],
    ["pull request below zero", PROJECT.projectKey, -2],
    ["fractional pull request", PROJECT.projectKey, 1.5],
    ["non-integer pull request", PROJECT.projectKey, Number.NaN],
  ])("returns a reason for a %s", async (_case, key, pullRequest) => {
    const calls: Call[] = [];
    const fetch = fakeFetch(() => json(gate("OK")), calls);
    const reasons = await sonarReasons({ projectKey: key, ...(pullRequest === undefined ? {} : { pullRequest }) }, { fetch });
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatch(/could not confirm the patch/i);
    expect(calls).toEqual([]);
  });

  it("never leaks the token in reasons even when the API echoes it", async () => {
    const fetch = fakeFetch((url) => {
      if (url.pathname.endsWith("project_status")) {
        return json(gate("ERROR", [
          { status: "ERROR", metricKey: `metric_${TOKEN}`, actualValue: TOKEN, errorThreshold: "0" },
        ]));
      }
      return json({ issues: [issue({ message: `token ${TOKEN} leaked`, file: "", component: `kazzysax_custos:src/${TOKEN}.ts` })] });
    });
    const reasons = await sonarReasons(PROJECT, { fetch, token: TOKEN });
    expect(reasons.length).toBeGreaterThan(0);
    expect(reasons.join(" ")).not.toContain(TOKEN);
    expect(reasons.join(" ")).toContain("[redacted]");
  });

  it("keeps the token out of errors when the API rejects it and fetch echoes it", async () => {
    const broken = fakeFetch(() => Promise.reject(new Error(`denied ${TOKEN}`)));
    const reasons = await sonarReasons(PROJECT, { fetch: broken, token: TOKEN });
    expect(reasons[0]).not.toContain(TOKEN);
    const http = fakeFetch(() => json({ errors: [{ msg: `bad ${TOKEN}` }] }, 401));
    const result = await sonarReasons(PROJECT, { fetch: http, token: TOKEN });
    expect(result[0]).not.toContain(TOKEN);
  });
});
