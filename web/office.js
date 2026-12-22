// The live office: a rendered room as the backdrop, with the crew moving through it in matching 3D.
import {
  BoxGeometry, CanvasTexture, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial,
  NeutralToneMapping, OrthographicCamera, PCFShadowMap, PlaneGeometry, Raycaster, SRGBColorSpace, Scene, ShadowMaterial, SphereGeometry,
  Vector2, Vector3, WebGLRenderer,
} from "/vendor/three.module.js";
import { CREW, byId } from "/crew.js";
import { makeWorker, pose } from "/figures.js";

const toCamera = Math.PI / 4;

// Where each one works. `rest` and `busy` are headings; `door` is the first step away from the furniture.
export const HOMES = {
  foreman: { at: [4.35, 1.3], rest: 0.55, busy: -0.75, fx: [3.2, 2.2, 0.3] },
  scout: { at: [1.8, 2.7], rest: 0.95, busy: 1.35, fx: [1.9, 2.1, 2.9] },
  qa: { at: [1.95, 6.9], rest: 1.0, busy: 0.35, fx: [0.55, 1.6, 5.95] },
  detective: { at: [8.55, 1.3], rest: 0.6, busy: -0.55, fx: [7.9, 2.3, 0.4] },
  engineer: { at: [4.55, 4.75], rest: 1.2, busy: 1.45, seat: 0.34, door: [4.5, 2.7], fx: [5.7, 2.3, 4.75] },
  reviewer: { at: [7.75, 5.05], rest: 1.0, busy: 1.45, fx: [8.9, 1.4, 5.5] },
  scribe: { at: [3.6, 9.0], rest: 1.05, busy: 1.4, seat: 0.12, door: [3.1, 7.9], fx: [5.3, 0.9, 9.0] },
};

// A ring of clear floor around the Engineer's desk. Everyone walks along it.
const RING = [[3.0, 2.3], [5.4, 2.25], [7.3, 2.3], [7.2, 4.0], [7.2, 6.9], [5.2, 7.5], [3.1, 7.4], [2.8, 4.8]];
const SIGHTS = [[5.3, 1.85, Math.PI], [1.6, 5.2, -1.9], [6.9, 7.8, toCamera], [2.6, 5.9, -1.6]];

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const nearest = (spot) => RING.reduce((best, node, index) => (distance(node, spot) < distance(RING[best], spot) ? index : best), 0);

/** A walk from one spot to another along the ring, the short way round. */
export function route(from, to) {
  const [start, end] = [nearest(from), nearest(to)];
  const size = RING.length;
  const ahead = (end - start + size) % size;
  const step = ahead <= size / 2 ? 1 : -1;
  const count = Math.min(ahead, size - ahead);
  const path = Array.from({ length: count + 1 }, (_, index) => RING[(start + step * index + size * 2) % size]);
  return [...path, to];
}

function turnTowards(from, to, amount) {
  const gap = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + gap * amount;
}

// Invisible stand-ins for the rendered furniture, so it hides whoever walks behind it.
const SOLIDS = [
  [0, 0.86, 0, 1.3, 1.2, 4.7], [0, 1.12, 0.98, 1.08, 5.5, 8.9], [0, 1.1, 0, 1, 8.73, 8.85], [0, 1.1, 0, 1, 5.55, 5.67], [0.1, 1.03, 0.3, 1, 7.55, 8.7],
  [5.2, 6.55, 0.94, 1.06, 3.15, 6.5], [5.2, 6.55, 0, 1, 3.15, 3.28], [5.2, 6.55, 0, 1, 6.37, 6.5], [5.98, 6.07, 1.32, 2.28, 3.95, 5.55], [6.05, 6.13, 1.06, 1.5, 4.62, 4.88],
  [8.45, 9.6, 1, 1.12, 3.4, 6.2], [8.55, 9.5, 0, 1.02, 3.5, 6.1], [4.5, 6.5, 0.56, 0.66, 8.45, 9.55], [5.75, 6.25, 0.66, 0.86, 8.7, 9.15],
];

function occluders() {
  const hidden = new MeshBasicMaterial({ colorWrite: false });
  const group = new Group();
  for (const [x0, x1, y0, y1, z0, z1] of SOLIDS) {
    const part = new Mesh(new BoxGeometry(x1 - x0, y1 - y0, z1 - z0), hidden);
    part.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    part.renderOrder = -1;
    group.add(part);
  }
  const pot = new Mesh(new CylinderGeometry(0.4, 0.3, 0.63, 24), hidden);
  pot.position.set(5.45, 0.32, 0.75);
  pot.renderOrder = -1;
  group.add(pot);
  return group;
}

/** A canvas shown on a surface in the room. The rendered board stays visible behind the ink. */
function surface(width, height, pixels, position, turn) {
  const canvas = document.createElement("canvas");
  canvas.width = pixels;
  canvas.height = Math.round((pixels * height) / width);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  const plane = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false }));
  plane.position.set(...position);
  plane.rotation.y = turn;
  return { plane, canvas, texture, ctx: canvas.getContext("2d") };
}

const MARKS = { clean: ["#2f9e68", "✓"], bad: ["#d2405a", "✕"], now: ["#d98a1e", "●"], todo: ["#b9b4c9", "○"] };

function drawBoard(board, plan) {
  const { ctx, canvas, texture } = board;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#33305a";
  ctx.font = "600 54px 'Segoe Print', 'Segoe UI', cursive";
  ctx.fillText(plan.title, 44, 84);
  ctx.strokeStyle = "#e07c55";
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(46, 108);
  ctx.quadraticCurveTo(230, 98, 44 + Math.min(620, ctx.measureText(plan.title).width), 106);
  ctx.stroke();
  const rows = plan.rows.slice(-6);
  for (const [index, row] of rows.entries()) {
    const y = 176 + index * 66;
    const [color, mark] = MARKS[row.state];
    ctx.fillStyle = color;
    ctx.font = "700 44px 'Segoe UI Symbol', sans-serif";
    ctx.fillText(mark, 46, y);
    ctx.fillStyle = row.state === "todo" ? "#9a95ad" : "#3d3a60";
    ctx.font = "600 38px Consolas, monospace";
    ctx.fillText(row.short, 106, y);
    ctx.font = "400 34px 'Segoe Print', 'Segoe UI', cursive";
    let text = row.text;
    while (text.length > 4 && ctx.measureText(text).width > canvas.width - 330) text = `${text.slice(0, -4).trimEnd()}…`;
    ctx.fillText(text, 290, y);
  }
  texture.needsUpdate = true;
}

function drawTrace(monitor, time, active) {
  const { ctx, canvas, texture } = monitor;
  const { width, height } = canvas;
  ctx.fillStyle = "#10262c";
  ctx.fillRect(0, 0, width, height);
  for (let bar = 0; bar < 9; bar += 1) {
    const level = active ? 0.25 + 0.6 * Math.abs(Math.sin(time * 2.4 + bar * 0.9)) : 0.12;
    ctx.fillStyle = active && bar === Math.floor(time * 5) % 9 ? "#f7c35c" : "#54d796";
    ctx.fillRect(14 + (bar * (width - 24)) / 9, height - 12 - level * (height - 34), (width - 60) / 9, level * (height - 34));
  }
  texture.needsUpdate = true;
}

class Sparks {
  constructor(scene) {
    this.items = Array.from({ length: 46 }, () => {
      const item = new Mesh(new SphereGeometry(0.06, 12, 10), new MeshBasicMaterial({ transparent: true, toneMapped: false }));
      item.visible = false;
      scene.add(item);
      return { item, life: 0, speed: [0, 0, 0] };
    });
  }

  emit(at, color, power = 1) {
    const spare = this.items.find((entry) => entry.life <= 0);
    if (!spare) return;
    const spread = () => (Math.random() - 0.5) * power;
    spare.item.position.set(at[0] + spread() * 0.35, at[1], at[2] + spread() * 0.35);
    spare.item.material.color.set(color);
    spare.item.scale.setScalar(0.45 + Math.random() * 0.75);
    spare.speed = [spread() * 0.7, 0.5 + Math.random() * 0.6 * power, spread() * 0.7];
    spare.life = 1;
  }

  step(dt) {
    for (const spark of this.items) {
      if (spark.life <= 0) continue;
      spark.life -= dt * 0.75;
      spark.item.visible = spark.life > 0;
      spark.item.material.opacity = Math.min(1, spark.life * 1.8) * 0.85;
      spark.item.position.x += spark.speed[0] * dt;
      spark.item.position.y += spark.speed[1] * dt;
      spark.item.position.z += spark.speed[2] * dt;
    }
  }
}

export class Office {
  constructor(stage, view, { onPick }) {
    this.stage = stage;
    this.view = view;
    this.onPick = onPick;
    this.calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.ratio = Math.min(devicePixelRatio || 1, 1.5);
    this.scene = new Scene();
    this.setCamera();
    this.setLights();
    this.scene.add(occluders());
    this.board = surface(2.96, 1.62, 1024, [2.9, 2.05, 0.108], 0);
    this.monitor = surface(0.68, 0.54, 200, [0.38, 1.45, 8.25], Math.PI / 2);
    this.scene.add(this.board.plane, this.monitor.plane);
    this.sparks = new Sparks(this.scene);
    this.workers = new Map(CREW.map(({ id }) => [id, this.hire(id)]));
    this.active = undefined;
    this.pointer = new Vector2(9, 9);
    this.time = 0;
    this.nextStroll = 6;
    stage.querySelector("canvas")?.remove();
    stage.append(this.renderer.domElement);
    this.listen();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(stage);
    this.renderer.setAnimationLoop(() => this.frame());
  }

  setCamera() {
    const { target, direction, width, height } = this.view;
    this.camera = new OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 1, 80);
    this.camera.position.set(...target.map((value, axis) => value + direction[axis] * 30));
    this.camera.lookAt(...target);
    this.camera.updateMatrixWorld();
  }

  setLights() {
    this.scene.add(new HemisphereLight("#f1f4ff", "#e9d9c6", 2.1));
    const key = new DirectionalLight("#fff1dc", 2.5);
    key.position.set(3, 13, 15);
    key.target.position.set(4.5, 0, 4.5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.radius = 5;
    key.shadow.bias = -0.002;
    Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 36 });
    const rim = new DirectionalLight("#dfe6ff", 0.8);
    rim.position.set(14, 7, 1);
    const floor = new Mesh(new PlaneGeometry(10, 10), new ShadowMaterial({ color: "#5a4632", opacity: 0.24 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(5, 0.045, 5);
    floor.receiveShadow = true;
    this.scene.add(key, key.target, rim, floor);
  }

  hire(id) {
    const home = HOMES[id];
    const worker = makeWorker(id);
    worker.root.position.set(home.at[0], home.seat ?? 0, home.at[1]);
    worker.root.rotation.y = home.rest;
    worker.root.scale.setScalar(0.98);
    worker.seated = home.seat !== undefined;
    worker.path = [];
    worker.errand = undefined;
    worker.moodUntil = 0;
    worker.root.traverse((part) => {
      part.userData.worker = id;
    });
    const label = document.createElement("button");
    label.type = "button";
    label.className = "name";
    label.style.setProperty("--color", byId[id].color);
    label.append(document.createElement("i"), byId[id].name);
    label.addEventListener("click", () => this.pick(id));
    this.stage.append(label);
    worker.label = label;
    this.scene.add(worker.root);
    return worker;
  }

  listen() {
    const ray = new Raycaster();
    const find = (event) => {
      const box = this.renderer.domElement.getBoundingClientRect();
      this.pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
      ray.setFromCamera(this.pointer, this.camera);
      const roots = [...this.workers.values()].map((worker) => worker.root);
      return ray.intersectObjects(roots, true)[0]?.object.userData.worker;
    };
    this.stage.addEventListener("pointermove", (event) => {
      this.hovered = find(event);
      this.stage.classList.toggle("pointing", Boolean(this.hovered));
    });
    this.stage.addEventListener("pointerleave", () => {
      this.hovered = undefined;
      this.pointer.set(9, 9);
    });
    this.renderer.domElement.addEventListener("click", (event) => {
      const id = find(event);
      if (id) this.pick(id);
      else this.onPick(undefined);
    });
  }

  pick(id) {
    this.feel(id, "wave", 1.8);
    this.onPick(id);
  }

  feel(id, mood, seconds) {
    const worker = this.workers.get(id);
    worker.mood = mood;
    worker.moodUntil = this.time + seconds;
  }

  celebrate() {
    for (const { id } of CREW) this.feel(id, "cheer", 2.4);
    for (let index = 0; index < 34; index += 1) this.sparks.emit([5 + (Math.random() - 0.5) * 6, 1.6, 5 + (Math.random() - 0.5) * 6], CREW[index % 7].color, 2.4);
  }

  /** Makes `id` the one at work. Whoever just finished walks the ticket over. */
  setActive(id) {
    if (id === this.active) return;
    const last = this.active;
    this.active = id;
    if (id) this.sendHome(this.workers.get(id));
    if (last && id && !this.calm) this.deliver(this.workers.get(last), id);
  }

  sendHome(worker) {
    if (worker.path.length === 0 && !worker.errand) return;
    worker.ticket.visible = false;
    worker.errand = { kind: "home" };
    worker.path = this.wayHome(worker);
  }

  wayHome(worker) {
    const home = HOMES[worker.id];
    const here = [worker.root.position.x, worker.root.position.z];
    return [...route(here, home.door ?? home.at), ...(home.door ? [home.at] : [])];
  }

  leave(worker, to) {
    const home = HOMES[worker.id];
    worker.path = [...(home.door ? [home.door] : []), ...route(home.door ?? home.at, to)];
  }

  deliver(worker, to) {
    if (worker.errand) return;
    const target = HOMES[to];
    const [x, z] = target.door ?? target.at;
    const [nodeX, nodeZ] = RING[nearest([x, z])];
    const gap = Math.max(0.01, distance([x, z], [nodeX, nodeZ]));
    const reach = target.door ? 0.2 : Math.min(1.15, gap);
    worker.ticket.visible = true;
    worker.errand = { kind: "deliver", to };
    this.leave(worker, [x + ((nodeX - x) / gap) * reach, z + ((nodeZ - z) / gap) * reach]);
  }

  stroll() {
    const free = [...this.workers.values()].filter((worker) => worker.id !== this.active && !worker.errand);
    const worker = free[Math.floor(Math.random() * free.length)];
    const taken = new Set([...this.workers.values()].map((other) => other.errand?.sight));
    const sight = SIGHTS.find((_, index) => !taken.has(index));
    if (!worker || !sight) return;
    worker.errand = { kind: "look", sight: SIGHTS.indexOf(sight), heading: sight[2] };
    this.leave(worker, [sight[0], sight[1]]);
  }

  arrive(worker) {
    const { errand } = worker;
    if (errand.kind === "home") {
      worker.errand = undefined;
      return;
    }
    if (errand.kind === "deliver") {
      worker.ticket.visible = false;
      this.feel(errand.to, "wave", 0.9);
      for (let index = 0; index < 5; index += 1) this.sparks.emit([worker.root.position.x, 1.2, worker.root.position.z], byId[errand.to].color);
      errand.until = this.time + 0.6;
    } else {
      errand.until = this.time + 3 + Math.random() * 3;
    }
    errand.kind = "pause";
  }

  move(worker, dt) {
    const home = HOMES[worker.id];
    const { position, rotation } = worker.root;
    if (worker.path.length > 0) {
      const [x, z] = worker.path[0];
      const gap = distance([position.x, position.z], [x, z]);
      const stride = Math.min(gap, dt * (worker.id === this.active ? 5.2 : 2.7));
      if (gap > 0.001) {
        position.x += ((x - position.x) / gap) * stride;
        position.z += ((z - position.z) / gap) * stride;
        rotation.y = turnTowards(rotation.y, Math.atan2(x - position.x, z - position.z), 1 - Math.exp(-9 * dt));
      }
      if (gap - stride < 0.03) {
        worker.path.shift();
        if (worker.path.length === 0) this.arrive(worker);
      }
      worker.seated = false;
      position.y += (0 - position.y) * (1 - Math.exp(-10 * dt));
      return "walk";
    }
    if (worker.errand?.kind === "pause") {
      rotation.y = turnTowards(rotation.y, worker.errand.heading ?? rotation.y, 1 - Math.exp(-6 * dt));
      if (this.time > worker.errand.until) this.sendHome(worker);
      return "idle";
    }
    worker.seated = home.seat !== undefined;
    position.y += ((home.seat ?? 0) - position.y) * (1 - Math.exp(-10 * dt));
    const working = worker.id === this.active;
    let heading = working ? home.busy : home.rest;
    // Anyone with nothing to do keeps half an eye on your cursor.
    if (!working && Math.abs(this.pointer.x) <= 1) heading += (this.pointer.x * this.view.width * 0.5 - worker.screenX) * 0.055;
    rotation.y = turnTowards(rotation.y, heading, 1 - Math.exp(-6 * dt));
    return working ? "work" : "idle";
  }

  frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - (this.lastFrame ?? now)) / 1000);
    this.lastFrame = now;
    this.time += dt;
    if (document.hidden) return;
    if (!this.calm && this.time > this.nextStroll) {
      this.stroll();
      this.nextStroll = this.time + 7 + Math.random() * 7;
    }
    for (const worker of this.workers.values()) {
      let mood = this.move(worker, dt);
      if (mood !== "walk" && worker.moodUntil > this.time) mood = worker.mood;
      if (!this.calm || this.time < 1) pose(worker, mood, this.time, dt);
      this.place(worker);
    }
    if (this.active && !this.calm && Math.random() < dt * 5) this.sparks.emit(HOMES[this.active].fx, byId[this.active].color, 0.8);
    this.sparks.step(dt);
    if (Math.floor(this.time * 12) !== this.lastTrace) {
      this.lastTrace = Math.floor(this.time * 12);
      drawTrace(this.monitor, this.time, this.active === "qa");
    }
    this.renderer.render(this.scene, this.camera);
    this.watchSpeed(dt);
  }

  /** Drops the resolution a little when frames run long, so motion stays smooth on weak graphics. */
  watchSpeed(dt) {
    this.pace = (this.pace ?? 0.016) * 0.97 + dt * 0.03;
    if (this.pace > 0.034 && this.ratio > 0.8 && this.time > (this.nextCheck ?? 3)) {
      this.ratio -= 0.2;
      this.nextCheck = this.time + 2;
      this.resize();
    }
  }

  place(worker) {
    const spot = new Vector3(worker.root.position.x, worker.root.position.y + worker.height + 0.42, worker.root.position.z).project(this.camera);
    worker.screenX = (spot.x * this.view.width) / 2;
    worker.label.style.transform = `translate(-50%, -50%) translate(${((spot.x + 1) / 2) * this.width}px, ${((1 - spot.y) / 2) * this.height}px)`;
    if (worker.id === this.speaker) {
      const bubble = this.stage.querySelector(".bubble");
      const half = bubble.offsetWidth / 2 + 6;
      const x = Math.max(half, Math.min(this.width - half, ((spot.x + 1) / 2) * this.width));
      bubble.style.transform = `translate(-50%, -100%) translate(${x}px, ${((1 - spot.y) / 2) * this.height - 20}px)`;
    }
    worker.label.classList.toggle("busy", worker.id === this.active);
    worker.label.classList.toggle("near", worker.id === this.hovered);
  }

  resize() {
    this.width = this.stage.clientWidth;
    this.height = this.stage.clientHeight;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.width, this.height, false);
  }

  /** Shows what the active worker is doing in a bubble that follows them around. */
  say(id, text) {
    const bubble = this.stage.querySelector(".bubble");
    this.speaker = id;
    bubble.hidden = !id;
    if (bubble.textContent !== text) bubble.textContent = text;
  }

  setPlan(plan) {
    const key = JSON.stringify(plan);
    if (key === this.planKey) return;
    this.planKey = key;
    drawBoard(this.board, plan);
  }
}
