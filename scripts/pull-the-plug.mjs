// The pull-the-plug drill: start a shift, SIGKILL it in the middle of a step, start it again.
// Usage: node scripts/pull-the-plug.mjs <repo> [shift-name]
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [repo, name = `drill-${Date.now()}`] = process.argv.slice(2);
if (!repo) throw new Error("Usage: node scripts/pull-the-plug.mjs <repo> [shift-name]");

const ledgerFile = join(root, "runs", name, "ledger.jsonl");
if (existsSync(ledgerFile)) throw new Error(`Shift ${name} already exists. Pick a new name.`);
const args = ["src/cli.ts", "shift", "--repo", repo, "--name", name, "--hours", "0.05", "--interval", "0.02", "--replay", "--reruns", "1"];
const start = () => spawn(process.execPath, args, { cwd: root, stdio: "inherit" });
const ledger = () =>
  existsSync(ledgerFile)
    ? readFileSync(ledgerFile, "utf8").split("\n").filter((line) => line.endsWith("}")).map((line) => JSON.parse(line))
    : [];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (test) => {
  for (let tries = 0; tries < 600; tries += 1) {
    if (test(ledger())) return;
    await wait(250);
  }
  throw new Error("The shift never reached that point.");
};

const first = start();
// Wait until the current pass has two finished checks and a third is under way.
await until((entries) => {
  const last = entries.at(-1);
  return last?.event === "inspecting" && entries.filter((e) => e.event === "inspected" && e.pass === last.pass).length >= 2;
});
await wait(1_500);
const interrupted = ledger().at(-1);
first.kill("SIGKILL");
await new Promise((resolve) => first.once("exit", resolve));
console.log(`\n>>> PLUG PULLED: process ${first.pid} killed during "${interrupted.message}"\n`);
await wait(3_000);

const before = ledger().length;
console.log(">>> POWER BACK: running the same command again\n");
const second = start();
await until((entries) => entries.slice(before).some((e) => e.event === "filed"));
second.kill("SIGKILL");
await new Promise((resolve) => second.once("exit", resolve));

const after = ledger().slice(before);
const resumed = after.find((e) => e.event === "resumed");
const redone = after.filter((e) => e.event === "inspecting" && e.pass === interrupted.pass).map((e) => e.data.sha);
const doneBefore = ledger().slice(0, before).filter((e) => e.event === "inspected" && e.pass === interrupted.pass).map((e) => e.data.sha);
const repeated = redone.filter((sha) => doneBefore.includes(sha));
console.log(`\n>>> ${resumed ? resumed.message : "It did not resume."}`);
console.log(`>>> Finished steps that ran again: ${repeated.length}`);
process.exitCode = resumed && repeated.length === 0 ? 0 : 1;
