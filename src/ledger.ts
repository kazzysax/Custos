import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AgentName, LedgerEntry } from "./types.ts";

function writeDurably(file: string, flags: "a" | "w", text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const handle = openSync(file, flags);
  try {
    writeSync(handle, text);
    fsyncSync(handle);
  } finally {
    closeSync(handle);
  }
}

/** Writes JSON so that a kill at any moment leaves either the old file or the new one, never half. */
export function writeJsonAtomic(file: string, value: unknown): void {
  const temporary = `${file}.tmp`;
  writeDurably(temporary, "w", JSON.stringify(value, null, 2));
  renameSync(temporary, file);
}

export function readJson<T>(file: string): T | undefined {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : undefined;
}

/** Reads a ledger, skipping a last line that was cut off by a crash. */
export function readLedger(file: string): LedgerEntry[] {
  if (!existsSync(file)) return [];
  const entries: LedgerEntry[] = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    try {
      entries.push(JSON.parse(line) as LedgerEntry);
    } catch {
      // A torn line can only come from a crash mid-write; the step it described runs again.
    }
  }
  return entries;
}

/** The append-only record of everything the crew does. The UI and the report read only this. */
export class Ledger {
  readonly file: string;
  readonly shift: string;

  constructor(shiftDir: string, shift: string) {
    this.file = join(shiftDir, "ledger.jsonl");
    this.shift = shift;
    // Start on a fresh line in case the previous process died while writing one.
    if (existsSync(this.file) && !readFileSync(this.file, "utf8").endsWith("\n")) {
      writeDurably(this.file, "a", "\n");
    }
  }

  log(agent: AgentName, pass: string, event: string, message: string, data?: Record<string, unknown>): void {
    const entry: LedgerEntry = {
      ts: new Date().toISOString(),
      shift: this.shift,
      pass,
      agent,
      event,
      message,
      ...(data ? { data } : {}),
    };
    writeDurably(this.file, "a", `${JSON.stringify(entry)}\n`);
    console.log(`${entry.ts.slice(11, 19)} ${agent.padEnd(9)} ${message}`);
  }
}
