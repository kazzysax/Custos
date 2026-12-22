// Builds a view-only copy of the office for static hosting: node scripts/snapshot.ts <out dir> <shift>...
// It holds real saved shifts and nothing else: no crew, no keys, no GitHub session.
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readLedger, redact, within } from "../src/ledger.ts";
import { buildReport } from "../src/report.ts";

const root = join(import.meta.dirname, "..");
const [out, ...names] = process.argv.slice(2);
if (!out || names.length === 0) throw new Error("Usage: node scripts/snapshot.ts <out dir> <shift>...");

const save = (path: string, value: unknown): void => writeFileSync(join(out, path), redact(JSON.stringify(value)));

mkdirSync(out, { recursive: true });
for (const name of readdirSync(out)) if (name !== ".vercel") rmSync(join(out, name), { recursive: true, force: true });
cpSync(join(root, "web"), out, { recursive: true });
mkdirSync(join(out, "vendor"), { recursive: true });
for (const name of ["three.module.js", "three.core.js"]) cpSync(join(root, "node_modules/three/build", name), join(out, "vendor", name));

const shifts = names.map((name) => {
  const dir = within(join(root, "runs"), name);
  const full = buildReport(dir);
  // A local folder is shown by its name only, never its path on this machine.
  const source = full.source.startsWith("https://") ? full.source : (full.source.split(/[\\/]/).at(-1) ?? "repo");
  mkdirSync(join(out, "data", name), { recursive: true });
  save(`data/${name}/report.json`, { ...full, source });
  save(`data/${name}/ledger.json`, readLedger(join(dir, "ledger.jsonl")));
  return { name, source, startedAt: full.startedAt };
}).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
save("data/shifts.json", { shifts, running: null, crash: null, hosted: true });

const latest = shifts[0]?.name;
const pick = (kind: string): object[] => [
  { source: `/api/${kind}`, has: [{ type: "header", key: "x-shift", value: "(?<shift>[a-zA-Z0-9-]+)" }], destination: `/data/:shift/${kind}.json` },
  { source: `/api/${kind}`, destination: `/data/${latest}/${kind}.json` },
];
save("vercel.json", {
  cleanUrls: true,
  rewrites: [{ source: "/api/shifts", destination: "/data/shifts.json" }, ...pick("report"), ...pick("ledger")],
  headers: [{ source: "/(.*)", headers: [
    { key: "content-security-policy", value: "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:" },
    { key: "x-content-type-options", value: "nosniff" },
  ] }, { source: "/api/(.*)", headers: [{ key: "cache-control", value: "no-store" }] }],
});
