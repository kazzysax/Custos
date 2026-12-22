// Saves the seven figures from the studio as 3D models for art/meadow.py. Run: node art/export-crew.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

// The exporter expects a browser's FileReader.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
};

const out = new URL("../work/glb/", import.meta.url);
mkdirSync(out, { recursive: true });
// The web files import by site address, so copies with Node's names are used here.
for (const name of ["crew", "figures"]) {
  const source = readFileSync(new URL(`../web/${name}.js`, import.meta.url), "utf8");
  writeFileSync(new URL(`${name}.mjs`, out), source.replace("/vendor/three.module.js", "three").replace('"/crew.js"', '"./crew.mjs"'));
}
const { makeWorker, pose } = await import(new URL("figures.mjs", out).href);
const { CREW } = await import(new URL("crew.mjs", out).href);

for (const { id } of CREW) {
  const worker = makeWorker(id);
  worker.body.remove(worker.ticket);
  for (let step = 0; step < 60; step += 1) pose(worker, id === "foreman" ? "wave" : "idle", 0.4 + step * 0.001, 0.05);
  worker.eyes.scale.y = 1;
  worker.root.updateMatrixWorld(true);
  const model = await new GLTFExporter().parseAsync(worker.root, { binary: true });
  writeFileSync(new URL(`${id}.glb`, out), Buffer.from(model));
}
