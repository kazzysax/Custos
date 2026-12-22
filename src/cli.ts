import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Crew } from "./crew.ts";
import { Repo } from "./git.ts";
import { within } from "./ledger.ts";
import { buildReport, saveReport } from "./report.ts";
import { tirionPatcher } from "./repair.ts";
import { createOffice } from "./server.ts";
import { runShift } from "./shift.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RUNS = join(ROOT, "runs");
const USAGE = `custos shift  --repo <url or path> --name <shift> [--last 8 | --hours 6] [--interval 15] [--replay] [--cut <sha>]
custos report --name <shift>
custos serve  [--name <shift>] [--port 4280]

Run the same "shift" command again after a crash and it carries on from the last finished step.`;

function tirionBinary(): string {
  if (process.env.TIRION_BIN) return process.env.TIRION_BIN;
  const installed = join(process.env.LOCALAPPDATA ?? "", "Programs", "tirion", "bin", "tirion.exe");
  return existsSync(installed) ? installed : "tirion";
}

function positive(value: string, name: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`--${name} must be a number above zero`);
  return parsed;
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    repo: { type: "string" },
    name: { type: "string" },
    hours: { type: "string", default: "6" },
    interval: { type: "string", default: "15" },
    last: { type: "string" },
    reruns: { type: "string", default: "3" },
    replay: { type: "boolean", default: false },
    cut: { type: "string", multiple: true, default: [] },
    port: { type: "string", default: "4280" },
  },
});

const [command] = positionals;
const name = values.name ?? "";
if ((command === "shift" || command === "report") && !/^[a-z0-9][a-z0-9-]*$/i.test(name)) {
  throw new Error("--name is required: letters, numbers and dashes");
}

if (command === "shift" && values.repo) {
  if (!process.env.OPENROUTER_API_KEY && !process.env.CUSTOS_MODEL) throw new Error("Set OPENROUTER_API_KEY first");
  const clone = within(join(ROOT, "work"), name);
  await runShift(
    {
      name,
      source: values.repo,
      hours: positive(values.hours, "hours"),
      ...(values.last ? { last: Math.ceil(positive(values.last, "last")) } : {}),
      intervalMinutes: positive(values.interval, "interval"),
      replay: values.replay,
      cuts: values.cut,
      reruns: positive(values.reruns, "reruns"),
      verifyRuns: 5,
      maxAttempts: 2,
    },
    {
      runsDir: RUNS,
      repo: await Repo.open(values.repo, clone),
      crew: new Crew(),
      patcher: tirionPatcher(tirionBinary()),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      now: Date.now,
    },
  );
} else if (command === "report") {
  const shiftDir = within(RUNS, name);
  saveReport(shiftDir, buildReport(shiftDir));
  console.log(`Saved morning-report.md in ${shiftDir}`);
} else if (command === "serve") {
  const port = positive(values.port, "port");
  createOffice({ runsDir: RUNS, webDir: join(ROOT, "web"), ...(name ? { shift: name } : {}) }).listen(port, "127.0.0.1", () => {
    console.log(`The office is open at http://localhost:${port}`);
  });
} else {
  console.log(USAGE);
}
