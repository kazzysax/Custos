import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Ledger, readJson, readLedger, writeJsonAtomic } from "../src/ledger.ts";
import { removeDir, tempDir } from "./fixture.ts";

let dir = "";

beforeEach(() => {
  dir = tempDir("custos-ledger-");
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  removeDir(dir);
});

describe("Ledger", () => {
  it("appends entries and reads them back in order", () => {
    const ledger = new Ledger(dir, "night");
    ledger.log("qa", "p1", "inspected", "first", { sha: "abc" });
    ledger.log("scribe", "p1", "filed", "second");
    const entries = readLedger(ledger.file);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ shift: "night", pass: "p1", agent: "qa", event: "inspected", message: "first", data: { sha: "abc" } });
    expect(entries[1]).toMatchObject({ agent: "scribe", event: "filed", message: "second" });
    expect(entries[1] && "data" in entries[1]).toBe(false);
    expect(Number.isNaN(Date.parse(entries[0]?.ts ?? ""))).toBe(false);
  });

  it("creates the shift directory and keeps one line per entry", () => {
    const ledger = new Ledger(join(dir, "nested", "shift"), "night");
    ledger.log("foreman", "shift", "clock-in", "hello");
    const lines = readFileSync(ledger.file, "utf8").split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe("");
  });

  it("appends to a ledger written by an earlier process without a blank line", () => {
    new Ledger(dir, "night").log("qa", "p1", "a", "one");
    const again = new Ledger(dir, "night");
    again.log("qa", "p1", "b", "two");
    expect(readFileSync(again.file, "utf8")).not.toContain("\n\n");
    expect(readLedger(again.file).map((entry) => entry.message)).toEqual(["one", "two"]);
  });

  it("skips a torn last line and still parses the next entry", () => {
    const first = new Ledger(dir, "night");
    first.log("qa", "p1", "a", "before the crash");
    appendFileSync(first.file, '{"ts":"2024-01-01T00:00:00.000Z","shift":"night","pa');
    expect(readLedger(first.file).map((entry) => entry.message)).toEqual(["before the crash"]);

    const second = new Ledger(dir, "night");
    second.log("qa", "p1", "b", "after the restart");
    expect(readLedger(second.file).map((entry) => entry.message)).toEqual(["before the crash", "after the restart"]);
  });

  it("reads nothing from a ledger that does not exist", () => {
    expect(readLedger(join(dir, "missing.jsonl"))).toEqual([]);
  });

  it("ignores blank lines", () => {
    const ledger = new Ledger(dir, "night");
    ledger.log("qa", "p1", "a", "one");
    appendFileSync(ledger.file, "\n   \n");
    expect(readLedger(ledger.file)).toHaveLength(1);
  });
});

describe("writeJsonAtomic and readJson", () => {
  it("round-trips a value", () => {
    const file = join(dir, "state.json");
    const value = { name: "night", list: [1, 2, 3], nested: { ok: true } };
    writeJsonAtomic(file, value);
    expect(readJson<typeof value>(file)).toEqual(value);
  });

  it("creates missing directories and leaves no temporary file", () => {
    const file = join(dir, "a", "b", "state.json");
    writeJsonAtomic(file, { n: 1 });
    expect(existsSync(file)).toBe(true);
    expect(existsSync(`${file}.tmp`)).toBe(false);
  });

  it("replaces an older file completely", () => {
    const file = join(dir, "state.json");
    writeJsonAtomic(file, { long: "x".repeat(500) });
    writeJsonAtomic(file, { short: 1 });
    expect(readJson(file)).toEqual({ short: 1 });
  });

  it("returns undefined for a file that does not exist", () => {
    expect(readJson(join(dir, "nothing.json"))).toBeUndefined();
  });

  it("round-trips a bare string, as the summary file does", () => {
    const file = join(dir, "summary.json");
    writeJsonAtomic(file, "all quiet");
    expect(readJson<string>(file)).toBe("all quiet");
  });

  it("is not confused by a stale temporary file from a crash", () => {
    const file = join(dir, "state.json");
    writeJsonAtomic(file, { v: 1 });
    writeFileSync(`${file}.tmp`, '{"v":');
    expect(readJson(file)).toEqual({ v: 1 });
    writeJsonAtomic(file, { v: 2 });
    expect(readJson(file)).toEqual({ v: 2 });
  });
});
