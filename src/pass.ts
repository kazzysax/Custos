import type { Inspector, SonarGate } from "./inspect-patch.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  AgentWorkflowRunner,
  OmegaRuntime,
  ToolRegistry,
  defineWorkflow,
  inputStep,
  outputStep,
  tool,
  toolStep,
  type AgentWorkflowCheckpoint,
} from "@future-agi/omega-core";
import { inspect, investigate, wilson } from "./checks.ts";
import { describeCommits, type Crew } from "./crew.ts";
import type { Repo } from "./git.ts";
import { readJson, writeJsonAtomic, type Ledger } from "./ledger.ts";
import { repair, type Patcher } from "./repair.ts";
import type { Commit, CommitHealth, Finding, FixAttempt, Window } from "./types.ts";

export interface PassContext {
  readonly repo: Repo;
  readonly crew: Crew;
  readonly ledger: Ledger;
  readonly patcher: Patcher;
  readonly shiftDir: string;
  readonly reruns: number;
  readonly verifyRuns: number;
  readonly maxAttempts: number;
  readonly sonar?: SonarGate;
  readonly inspector?: Inspector;
}

export interface PassResult {
  readonly pass: string;
  readonly window: Window;
  readonly commits: readonly Commit[];
  readonly healths: readonly CommitHealth[];
  readonly findings: readonly Finding[];
  readonly fixes: readonly FixAttempt[];
  readonly brief: string;
  readonly endedAt: string;
}

const KEPT_DIFF = 20_000;

export function passDir(shiftDir: string, pass: string): string {
  return join(shiftDir, "passes", pass);
}

export function loadResult(shiftDir: string, pass: string): PassResult | undefined {
  return readJson<PassResult>(join(passDir(shiftDir, pass), "result.json"));
}

/** Runs one pass as an Omega workflow, or picks it up from its last checkpoint if it was cut off. */
export async function runPass(window: Window, context: PassContext): Promise<PassResult> {
  const { repo, ledger, crew } = context;
  const pass = window.id;
  const dir = passDir(context.shiftDir, pass);
  const file = (name: string): string => join(dir, `${name}.json`);
  const need = <T>(name: string): T => {
    const value = readJson<T>(file(name));
    if (value === undefined) throw new Error(`Pass ${pass} has no saved ${name}`);
    return value;
  };

  // The commit list decides the shape of the graph, so it is saved once and reused by every resume.
  let commits = readJson<Commit[]>(file("commits"));
  if (!commits) {
    commits = await repo.commits(window.base, window.head);
    writeJsonAtomic(file("commits"), commits);
  }
  const list = commits;
  const healthOf = (sha: string): CommitHealth => need<CommitHealth>(`health-${sha.slice(0, 12)}`);

  const inspectCommit = async (sha: string, title: string): Promise<{ ok: boolean }> => {
    ledger.log("qa", pass, "inspecting", `Checking ${title}`, { sha });
    await repo.checkout(sha);
    const health = await inspect(repo.dir, sha, context.reruns);
    writeJsonAtomic(file(`health-${sha.slice(0, 12)}`), health);
    const bad = health.checks.filter((check) => check.outcome !== "pass").map((check) => check.name);
    const verdict = bad.length === 0 ? `clean, ${health.testsPassed} tests passed` : `problems in ${bad.join(", ")}`;
    ledger.log("qa", pass, "inspected", `${title}: ${verdict}`, { sha, bad, testsPassed: health.testsPassed });
    return { ok: bad.length === 0 };
  };

  const steps: Record<string, { description: string; execute: () => Promise<{ ok: boolean }> }> = {
    scout: {
      description: "Read the window's commits and point at the risky ones.",
      execute: async () => {
        const answer = await crew.ask("scout", describeCommits(list));
        const brief = answer.live ? answer.text : "";
        writeJsonAtomic(file("brief"), brief);
        ledger.log("scout", pass, "brief", brief || `Read ${list.length} commits. No risk note: the model was unavailable.`, {
          commits: list.map((commit) => ({ short: commit.short, subject: commit.subject })),
          modelLive: answer.live,
          ...(answer.live ? {} : { error: answer.text }),
        });
        return { ok: true };
      },
    },
    qa_baseline: {
      description: "Check the commit the window starts from.",
      execute: () => inspectCommit(window.base, `baseline ${window.base.slice(0, 7)}`),
    },
  };
  for (const commit of list) {
    steps[`qa_${commit.sha.slice(0, 12)}`] = {
      description: `Check commit ${commit.short}.`,
      execute: () => inspectCommit(commit.sha, `${commit.short} "${commit.subject}"`),
    };
  }
  steps.detective = {
    description: "Name the commit behind every problem.",
    execute: async () => {
      const findings = investigate(healthOf(window.base), list, list.map((commit) => healthOf(commit.sha)));
      writeJsonAtomic(file("findings"), findings);
      if (findings.length === 0) ledger.log("detective", pass, "clear", "Nothing broke in this window");
      for (const finding of findings) {
        const culprit = list.find((commit) => commit.sha === finding.culprit)?.short;
        const cause = culprit ? `, caused by ${culprit}` : "";
        ledger.log("detective", pass, "finding", `${finding.id}: ${finding.kind} in "${finding.check}"${cause}`, {
          finding: finding.id, kind: finding.kind, check: finding.check, culprit,
          ...(finding.kind === "flaky" ? { rate: wilson(finding.failures, finding.runs) } : {}),
        });
      }
      return { ok: findings.length === 0 };
    },
  };
  steps.repair = {
    description: "Fix what is still broken, with an independent review of each patch.",
    execute: async () => {
      const fixes: FixAttempt[] = [];
      for (const finding of need<Finding[]>("findings").filter((item) => item.kind === "regression")) {
        fixes.push(...(await repair(finding, {
          ...context, pass, head: window.head, headHealth: healthOf(window.head), commits: list,
        })));
      }
      writeJsonAtomic(file("fixes"), fixes);
      return { ok: fixes.length === 0 || fixes.at(-1)?.verdict === "verified" };
    },
  };
  steps.scribe = {
    description: "File the pass.",
    execute: async () => {
      const result: PassResult = {
        pass, window, commits: list,
        healths: [window.base, ...list.map((commit) => commit.sha)].map(healthOf),
        findings: need("findings"),
        fixes: need<FixAttempt[]>("fixes").map((fix) => ({ ...fix, diff: fix.diff.slice(0, KEPT_DIFF) })),
        brief: need("brief"),
        endedAt: new Date().toISOString(),
      };
      writeJsonAtomic(file("result"), result);
      ledger.log("scribe", pass, "filed", `Filed ${window.label}: ${list.length} commits reviewed`);
      return { ok: true };
    },
  };

  const tools = new ToolRegistry();
  for (const [name, step] of Object.entries(steps)) {
    tools.register(tool({ name, description: step.description, inputSchema: {}, execute: () => step.execute() }));
  }
  const { workflow } = defineWorkflow({
    id: `custos-${pass}`,
    name: `Custos pass ${pass}`,
    steps: [inputStep(), ...Object.keys(steps).map((name) => toolStep(name, name, { arguments: {} })), outputStep("done")],
  });
  const checkpointFile = file("checkpoint");
  const runner = new AgentWorkflowRunner({
    runtime: new OmegaRuntime({ tools }),
    // Every step may be repeated safely, so an interrupted one simply runs again and needs no tool journal.
    journal: false,
    maxSupersteps: Object.keys(steps).length + 8,
    onEvent: (event) => {
      if (event.kind !== "workflow.checkpointed" || !event.checkpoint || event.checkpoint.phase === "failed") return;
      writeJsonAtomic(checkpointFile, event.checkpoint);
    },
  });

  const saved = existsSync(checkpointFile) ? readJson<AgentWorkflowCheckpoint>(checkpointFile) : undefined;
  if (saved) {
    const finished = saved.completedNodeIds.filter((id) => id in steps);
    ledger.log("foreman", pass, "resumed", `Power is back. ${finished.length} steps already done, resuming at ${saved.nextNodeIds.join(", ")}`, {
      completed: finished, next: saved.nextNodeIds, checkpoint: saved.id,
    });
  } else {
    ledger.log("foreman", pass, "started", `Opening ${window.label}: ${list.length} commits (${window.mode})`, {
      steps: Object.keys(steps), window: { ...window },
    });
  }
  const run = saved
    ? await runner.resume(workflow, { input: pass }, { checkpoint: saved })
    : await runner.run(workflow, { input: pass });
  const result = loadResult(context.shiftDir, pass);
  if (run.status !== "succeeded" || !result) {
    const failed = run.steps.find((step) => step.status === "failed");
    throw new Error(`Pass ${pass} ${run.status}${failed ? ` at ${failed.nodeId}: ${JSON.stringify(failed.error ?? "")}` : ""}`);
  }
  return result;
}
