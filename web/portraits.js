// Draws each crew member once and writes the pictures into the page. Used by art/portraits.mjs.
import { DirectionalLight, HemisphereLight, NeutralToneMapping, PerspectiveCamera, Scene, WebGLRenderer } from "/vendor/three.module.js";
import { CREW } from "/crew.js";
import { makeWorker, pose } from "/figures.js";

const TURNS = { foreman: 0.35, scout: 0.5, qa: -0.35, detective: -0.45, engineer: -0.3, reviewer: -0.4, scribe: 0.3 };
const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(520, 640, false);
renderer.toneMapping = NeutralToneMapping;
const camera = new PerspectiveCamera(24, 520 / 640, 0.1, 50);
camera.position.set(0, 1.35, 6.1);
camera.lookAt(0, 1.02, 0);
for (const { id } of CREW) {
  const scene = new Scene();
  scene.add(new HemisphereLight("#dfe2ff", "#a59be0", 1.9));
  const sun = new DirectionalLight("#ffd9a8", 3.1);
  sun.position.set(4, 2.6, 2.2);
  const sky = new DirectionalLight("#b9b6ff", 0.9);
  sky.position.set(-4, 3, 2);
  scene.add(sun, sky);
  const worker = makeWorker(id);
  worker.root.rotation.y = TURNS[id];
  scene.add(worker.root);
  const mood = id === "scout" ? "work" : "idle";
  for (let index = 0; index < 60; index += 1) pose(worker, mood, 0.4 + index * 0.001, 0.05);
  renderer.render(scene, camera);
  const picture = document.createElement("img");
  picture.id = `crew-${id}`;
  picture.src = renderer.domElement.toDataURL("image/png");
  document.body.append(picture);
}
document.body.dataset.done = "yes";
