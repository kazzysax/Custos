// Builds the public site for Vercel: node scripts/build-site.ts <out dir>
// It is the office without a crew, plus the notice board that crews everywhere publish their shifts to.
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

const root = join(import.meta.dirname, "..");
const [out] = process.argv.slice(2);
if (!out) throw new Error("Usage: node scripts/build-site.ts <out dir>");

mkdirSync(out, { recursive: true });
for (const name of readdirSync(out)) if (name !== ".vercel") rmSync(join(out, name), { recursive: true, force: true });
cpSync(join(root, "web"), out, { recursive: true });
mkdirSync(join(out, "vendor"), { recursive: true });
for (const name of ["three.module.js", "three.core.js"]) cpSync(join(root, "node_modules/three/build", name), join(out, "vendor", name));

for (const [name, method] of Object.entries({ shifts: "GET", report: "GET", ledger: "GET", publish: "POST" })) {
  await build({
    stdin: { contents: `import { site } from "./src/site.ts";\nexport const ${method} = (request) => site.${name}(request);`, resolveDir: root },
    outfile: join(out, "api", `${name}.mjs`),
    bundle: true, platform: "node", format: "esm", target: "node22",
    // Some dependencies still call require, which modules do not have by default.
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  });
}

writeFileSync(join(out, "vercel.json"), JSON.stringify({
  cleanUrls: true,
  headers: [{ source: "/(.*)", headers: [
    { key: "content-security-policy", value: "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:" },
    { key: "x-content-type-options", value: "nosniff" },
  ] }],
}));
