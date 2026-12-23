import { sonarGate, tirionInspector, type SonarGate } from "./inspect-patch.ts";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Crew } from "./crew.ts";
import { Repo } from "./git.ts";
import { within } from "./ledger.ts";
import { publishShift, unpublishShift } from "./publish.ts";
import { buildReport, saveReport } from "./report.ts";
import { tirionPatcher } from "./repair.ts";
import { createOffice } from "./server.ts";
import { runShift } from "./shift.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RUNS = join(ROOT, "runs");
const USAGE = `custos shift  --repo <url or path> --name <shift> [--last 8 | --hours 6] [--interval 15] [--replay] [--cut <sha>] [--private]
custos report --name <shift>
custos serve  [--name <shift>] [--port 4280]
custos publish --name <shift> [--repo <GitHub repo>] [--remove]

Shifts on public GitHub repos appear on the public site as they run. Use --private, or set CUSTOS_PRIVATE=1, to keep them here.

Run the same "shift" command again after a crash and it carries on from the last finished step.`;

/** Repairs are scanned by the user's own SonarQube, with their own token. Without one the report claims no SonarQube approval. */
function sonarSetup(): { sonar?: SonarGate } {
  const token = process.env.SONAR_TOKEN;
  if (!token) {
    console.log("SonarQube is not checking repairs: set SONAR_TOKEN, and SONAR_HOST_URL if it is not SonarCloud");
    return {};
  }
  const baseUrl = process.env.SONAR_HOST_URL ?? "https://sonarcloud.io";
  const scanner = [process.execPath, join(ROOT, "node_modules", "@sonar", "scan", "bin", "sonar-scanner.js")];
  return { sonar: sonarGate({ baseUrl, token, scanner }) };
}

const site = process.env.CUSTOS_SITE ? { site: process.env.CUSTOS_SITE } : {};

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
    private: { type: "boolean", default: false },
    remove: { type: "boolean", default: false },
  },
});

const share = async (shiftDir: string): Promise<void> => console.log(await publishShift(shiftDir, site));

const [command] = positionals;
const name = values.name ?? "";
if (["shift", "report", "publish"].includes(command ?? "") && !/^[a-z0-9][a-z0-9-]*$/i.test(name)) {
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
      private: values.private || process.env.CUSTOS_PRIVATE === "1",
    },
    {
      runsDir: RUNS,
      repo: await Repo.open(values.repo, clone),
      crew: new Crew(),
      patcher: tirionPatcher(tirionBinary()),
      inspector: tirionInspector(tirionBinary()),
      ...sonarSetup(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      now: Date.now,
      publish: share,
    },
  );
} else if (command === "report") {
  const shiftDir = within(RUNS, name);
  saveReport(shiftDir, buildReport(shiftDir));
  console.log(`Saved morning-report.md in ${shiftDir}`);
} else if (command === "publish") {
  const options = { ...site, ...(values.repo ? { source: values.repo } : {}) };
  console.log(await (values.remove ? unpublishShift : publishShift)(within(RUNS, name), options));
} else if (command === "serve") {
  const port = positive(values.port, "port");
  createOffice({ runsDir: RUNS, webDir: join(ROOT, "web"), publish: share, ...(name ? { shift: name } : {}) }).listen(port, "127.0.0.1", () => {
    console.log(`The office is open at http://localhost:${port}`);
  });
} else {
  console.log(USAGE);
}
