import { runAgent, createProviderFromModel, type ModelProvider } from "@future-agi/omega-core";
import type { Commit, Finding } from "./types.ts";

export const DEFAULT_MODEL = "openrouter:anthropic/claude-sonnet-5.5";
const MAX_ANSWER_TOKENS = 1_200;

export interface Answer {
  readonly text: string;
  /** False when the model could not be reached, so callers can fall back and say so in the ledger. */
  readonly live: boolean;
}

const ROLES = {
  scout:
    "You are Scout on Custos, a night crew that reviews a developer's commits. From the commit list, say in at most " +
    "three short sentences which commits carry the most risk and why. Refer to commits by short hash. Use only what you are given.",
  engineer:
    "You are the Engineer on Custos. You get one failing check, the commit that caused it and its diff. Write a short " +
    "work order for a coding agent: the root cause, the file to change and the smallest correct change. Fix the cause. " +
    "Never suggest skipping tests, silencing the compiler or editing configuration. At most 150 words, no code fences.",
  reviewer:
    "You are the Reviewer on Custos. You did not write this patch and you owe its author nothing. The checks already passed; " +
    "judge whether the diff fixes the root cause without hiding the problem or changing behaviour. " +
    "The first line of your answer must be exactly APPROVE or REJECT. Then give one or two sentences of reasoning.",
  scribe:
    "You are the Scribe on Custos. Write the opening of a developer's morning report in at most three plain sentences. " +
    "Use only the facts given, keep every number and hash exact, and lead with what needs their attention.",
} as const;

export type Role = keyof typeof ROLES;

/** Caps every call's output, so one answer can neither run away nor reserve the whole credit balance. */
export function capped(provider: ModelProvider, maxOutputTokens = MAX_ANSWER_TOKENS): ModelProvider {
  return {
    id: provider.id,
    supports: provider.supports,
    generate: (request) => provider.generate({ ...request, maxOutputTokens }),
  };
}

/** The crew members that think. Each one is its own Omega agent with its own instructions and no shared chat. */
export class Crew {
  readonly provider: ModelProvider;

  constructor(provider: ModelProvider = createProviderFromModel(process.env.CUSTOS_MODEL ?? DEFAULT_MODEL)) {
    this.provider = capped(provider);
  }

  async ask(role: Role, input: string): Promise<Answer> {
    try {
      const result = await runAgent(
        { id: `custos-${role}`, name: role, instructions: ROLES[role], model: this.provider.id, tools: [] },
        input,
        { providers: [this.provider] },
      );
      const text = typeof result.content === "string" ? result.content.trim() : "";
      return { text, live: text !== "" };
    } catch (error) {
      return { text: error instanceof Error ? error.message.slice(0, 300) : String(error), live: false };
    }
  }
}

export function describeCommits(commits: readonly Commit[]): string {
  return commits
    .map((commit) => `${commit.short} ${commit.subject}\n  files: ${commit.files.slice(0, 12).join(", ") || "none"}`)
    .join("\n");
}

export function describeFinding(finding: Finding, culprit: Commit | undefined, diff: string): string {
  return [
    `Failing check: ${finding.check} (${finding.failures} of ${finding.runs} runs failed)`,
    `Caused by: ${culprit ? `${culprit.short} ${culprit.subject}` : "unknown"}`,
    `Output:\n${finding.detail}`,
    `Diff of the commit that caused it:\n${diff.slice(0, 14_000)}`,
  ].join("\n\n");
}
