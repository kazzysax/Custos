// The seven crew members as live 3D figures: clay bodies turned on a lathe, with jointed arms and legs.
import {
  CapsuleGeometry, CatmullRomCurve3, ConeGeometry, CylinderGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial,
  SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3,
} from "/vendor/three.module.js";
import { byId } from "/crew.js";

// Each outline is [radius, height] from the ground up. `face` is the height of the eyes.
const FORMS = {
  foreman: { outline: [[0, 0.2], [0.4, 0.22], [0.56, 0.42], [0.57, 0.72], [0.47, 1.02], [0.43, 1.22], [0.42, 1.42], [0.31, 1.62], [0, 1.7]], face: 1.24, shoulder: 0.86 },
  scout: { outline: [[0, 0.18], [0.36, 0.2], [0.49, 0.4], [0.47, 0.72], [0.38, 1.0], [0.25, 1.28], [0.13, 1.5], [0.09, 1.7], [0.1, 1.84], [0, 1.92]], face: 0.93, shoulder: 0.66, bend: [1.2, 0.85] },
  qa: { outline: [[0, 0.18], [0.4, 0.19], [0.49, 0.32], [0.5, 0.75], [0.49, 1.2], [0.44, 1.48], [0.28, 1.6], [0, 1.62]], face: 1.16, shoulder: 0.8 },
  detective: { outline: [[0, 0.18], [0.44, 0.2], [0.58, 0.42], [0.54, 0.72], [0.4, 1.0], [0.36, 1.18], [0.38, 1.38], [0.3, 1.58], [0, 1.68]], face: 1.3, shoulder: 0.82 },
  engineer: { outline: [[0, 0.16], [0.42, 0.17], [0.62, 0.42], [0.65, 0.74], [0.55, 1.08], [0.32, 1.32], [0, 1.4]], face: 0.94, shoulder: 0.68 },
  reviewer: { outline: [[0, 0.18], [0.42, 0.2], [0.54, 0.42], [0.53, 0.76], [0.45, 1.06], [0.4, 1.28], [0.27, 1.46], [0, 1.52]], face: 1.12, shoulder: 0.76 },
  scribe: { outline: [[0, 0.18], [0.4, 0.2], [0.5, 0.4], [0.46, 0.72], [0.37, 1.02], [0.35, 1.3], [0.33, 1.56], [0.22, 1.72], [0, 1.78]], face: 1.42, shoulder: 0.8 },
};

const clay = (color, extra) => new MeshStandardMaterial({ color, roughness: 0.62, ...extra });
const INK = clay("#17131f", { roughness: 0.12 });
const SHINE = clay("#ffffff", { roughness: 0.2, emissive: "#ffffff", emissiveIntensity: 0.6 });
const BRASS = clay("#d9a94e", { roughness: 0.3, metalness: 0.7 });
const DARK = clay("#2b2a45", { roughness: 0.45 });
const WOOD = clay("#b98452");
const PAPER = clay("#fffdf6", { roughness: 0.8 });

function smoothOutline(points) {
  const curve = new CatmullRomCurve3(points.map(([r, y]) => new Vector3(r, y, 0)), false, "centripetal");
  return curve.getPoints(56).map((p) => new Vector2(Math.max(0, p.x), p.y));
}

function mesh(geometry, material, parent, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1]) {
  const part = new Mesh(geometry, material);
  part.position.set(...position);
  part.rotation.set(...rotation);
  part.scale.set(...scale);
  part.castShadow = true;
  parent.add(part);
  return part;
}

function limb(parent, position, radius, length, material) {
  const joint = new Group();
  joint.position.set(...position);
  parent.add(joint);
  mesh(new CapsuleGeometry(radius, length, 6, 16), material, joint, [0, -length / 2, 0]);
  return joint;
}

const GEAR = {
  foreman({ body, right }) {
    const hat = clay("#ffd34f", { roughness: 0.35 });
    mesh(new SphereGeometry(0.41, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), hat, body, [0, 1.45, -0.01], [0, 0, 0], [1, 0.82, 1]);
    mesh(new CylinderGeometry(0.5, 0.52, 0.045, 48), hat, body, [0, 1.46, 0.05]);
    mesh(new CapsuleGeometry(0.045, 0.5, 4, 12), hat, body, [0, 1.77, -0.01], [Math.PI / 2, 0, 0]);
    mesh(new CylinderGeometry(0.03, 0.03, 0.34, 12), clay("#5c7fd6"), right, [0, -0.36, 0.12], [Math.PI / 2, 0, 0]);
  },
  scout({ body, form }) {
    const y = form.face + 0.17;
    for (const side of [-1, 1]) {
      mesh(new CylinderGeometry(0.1, 0.12, 0.2, 24), DARK, body, [side * 0.12, y + 0.06, 0.32], [Math.PI / 2 - 0.35, 0, 0]);
      mesh(new CylinderGeometry(0.085, 0.085, 0.02, 24), clay("#a8e8ff", { roughness: 0.1 }), body, [side * 0.12, y + 0.095, 0.415], [Math.PI / 2 - 0.35, 0, 0]);
    }
    mesh(new TorusGeometry(0.315, 0.026, 10, 40), DARK, body, [0, y - 0.01, 0], [Math.PI / 2 + 0.12, 0, 0]);
  },
  qa({ right }) {
    const flask = new Group();
    flask.position.set(0, -0.42, 0.1);
    right.add(flask);
    mesh(new ConeGeometry(0.17, 0.3, 28), clay("#4fd08c", { roughness: 0.15, transparent: true, opacity: 0.92 }), flask, [0, 0.02, 0]);
    mesh(new CylinderGeometry(0.045, 0.045, 0.2, 20), clay("#e9fbff", { roughness: 0.1, transparent: true, opacity: 0.8 }), flask, [0, 0.2, 0]);
  },
  detective({ body, right }) {
    const felt = clay("#6d4c9e", { roughness: 0.9 });
    mesh(new CylinderGeometry(0.52, 0.55, 0.04, 48), felt, body, [0, 1.52, 0], [0.06, 0, 0]);
    mesh(new CylinderGeometry(0.27, 0.36, 0.3, 40), felt, body, [0, 1.68, -0.01], [0.06, 0, 0]);
    mesh(new CylinderGeometry(0.363, 0.368, 0.08, 40), clay("#f3d37a"), body, [0, 1.58, 0], [0.06, 0, 0]);
    const lens = new Group();
    lens.position.set(0, -0.5, 0.12);
    right.add(lens);
    mesh(new TorusGeometry(0.16, 0.028, 12, 40), BRASS, lens, [0, -0.12, 0.05]);
    mesh(new CylinderGeometry(0.15, 0.15, 0.012, 32), clay("#cfeaff", { transparent: true, opacity: 0.55, roughness: 0.05 }), lens, [0, -0.12, 0.05], [Math.PI / 2, 0, 0]);
    mesh(new CylinderGeometry(0.028, 0.034, 0.22, 12), WOOD, lens, [0, 0.12, 0.05]);
  },
  engineer({ body }) {
    const shell = clay("#3b4270", { roughness: 0.35 });
    mesh(new TorusGeometry(0.57, 0.04, 12, 48, Math.PI), shell, body, [0, 0.93, -0.03]);
    for (const side of [-1, 1]) mesh(new CylinderGeometry(0.16, 0.16, 0.12, 32), shell, body, [side * 0.61, 0.94, -0.03], [0, 0, Math.PI / 2]);
  },
  reviewer({ body, skin, form }) {
    for (const side of [-1, 1]) {
      mesh(new CapsuleGeometry(0.095, 0.34, 6, 20), skin, body, [side * 0.18, 1.6, 0], [0, 0, side * -0.2]);
      mesh(new CapsuleGeometry(0.045, 0.28, 4, 12), clay("#ffd0dc"), body, [side * 0.187, 1.6, 0.062], [0, 0, side * -0.2]);
      mesh(new TorusGeometry(0.115, 0.017, 10, 32), DARK, body, [side * 0.145, form.face, 0.445], [0, side * 0.32, 0]);
    }
    mesh(new CylinderGeometry(0.014, 0.014, 0.08, 8), DARK, body, [0, form.face + 0.02, 0.475], [0, 0, Math.PI / 2]);
  },
  scribe({ body, right }) {
    const quill = new CatmullRomCurve3([new Vector3(0, -0.16, 0), new Vector3(0.02, 0.1, 0.02), new Vector3(0.1, 0.42, 0.02)]);
    const pen = new Group();
    pen.position.set(0, -0.36, 0.08);
    right.add(pen);
    mesh(new TubeGeometry(quill, 16, 0.014, 8), PAPER, pen);
    mesh(new SphereGeometry(0.075, 20, 14), clay("#8fa8ee"), pen, [0.075, 0.3, 0.02], [0, 0, -0.25], [0.75, 2.7, 0.22]);
    mesh(new TorusGeometry(0.36, 0.062, 14, 44), clay("#5a6fc4", { roughness: 0.95 }), body, [0, 1.12, 0], [Math.PI / 2, 0, 0]);
  },
};

/** Builds one figure facing +z, standing on y = 0. */
export function makeWorker(id) {
  const form = FORMS[id];
  const { color } = byId[id];
  const skin = clay(color);
  const root = new Group();
  const body = new Group();
  root.add(body);

  const outline = smoothOutline(form.outline);
  const shape = new LatheGeometry(outline, 56);
  if (form.bend) {
    const [from, strength] = form.bend;
    const spots = shape.attributes.position;
    for (let index = 0; index < spots.count; index += 1) {
      const over = Math.max(0, spots.getY(index) - from);
      spots.setX(index, spots.getX(index) + strength * over * over);
      spots.setY(index, spots.getY(index) - 0.35 * over * over);
    }
    shape.computeVertexNormals();
  }
  mesh(shape, skin, body);

  const radiusAt = (y) => {
    const near = outline.reduce((best, point) => (Math.abs(point.y - y) < Math.abs(best.y - y) ? point : best));
    return near.x;
  };
  const eyes = new Group();
  eyes.position.y = form.face;
  body.add(eyes);
  const surface = radiusAt(form.face);
  for (const side of [-1, 1]) {
    const turn = side * 0.33;
    const [x, z] = [Math.sin(turn) * surface, Math.cos(turn) * surface];
    mesh(new SphereGeometry(0.052, 20, 16), INK, eyes, [x, 0, z - 0.012], [0, turn, 0], [0.92, 1.3, 0.6]);
    mesh(new SphereGeometry(0.015, 10, 8), SHINE, eyes, [x + 0.014, 0.028, z + 0.018]);
    const cheek = side * 0.62;
    const low = radiusAt(form.face - 0.12);
    mesh(new SphereGeometry(0.062, 16, 12), clay("#ff8f8f", { transparent: true, opacity: 0.38 }), body, [Math.sin(cheek) * low, form.face - 0.12, Math.cos(cheek) * low - 0.012], [0, cheek, 0], [1, 0.62, 0.28]).castShadow = false;
  }
  const lip = radiusAt(form.face - 0.11);
  const mouth = mesh(new TorusGeometry(0.045, 0.011, 8, 18, Math.PI), INK, body, [0, form.face - 0.095, lip - 0.004], [0, 0, Math.PI]);

  const side = radiusAt(form.shoulder) - 0.02;
  const left = limb(body, [-side, form.shoulder, 0.04], 0.092, 0.34, skin);
  const right = limb(body, [side, form.shoulder, 0.04], 0.092, 0.34, skin);
  const legs = [-1, 1].map((foot) => limb(root, [foot * 0.19, 0.3, 0], 0.135, 0.1, skin));
  for (const leg of legs) mesh(new SphereGeometry(0.15, 20, 14), skin, leg, [0, -0.2, 0.06], [0, 0, 0], [1, 0.66, 1.3]);

  const ticket = new Group();
  ticket.position.set(0, form.shoulder + 0.02, radiusAt(form.shoulder) + 0.24);
  mesh(new CylinderGeometry(0.21, 0.21, 0.02, 4, 1), PAPER, ticket, [0, 0, 0], [Math.PI / 2 - 0.35, Math.PI / 4, 0]);
  mesh(new CylinderGeometry(0.05, 0.05, 0.03, 20), clay("#e0526a"), ticket, [0, 0.06, 0.02], [Math.PI / 2 - 0.35, 0, 0]);
  ticket.visible = false;
  body.add(ticket);

  GEAR[id]({ body, left, right, skin, form });
  return { id, root, body, eyes, mouth, left, right, legs, ticket, height: form.outline.at(-1)[1] };
}

const ease = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));

// What each one does with its hands while working: [left x, left z, right x, right z, body lean].
const WORK = {
  foreman: (t) => [-0.25, -0.2, -2.2 + Math.sin(t * 5) * 0.28, 0.25 + Math.sin(t * 2.3) * 0.35, 0.02],
  scout: (t) => [-1.9, 0.35, -1.9, -0.35, Math.sin(t * 0.9) * 0.05],
  qa: (t) => [-0.4, -0.15, -1.35 + Math.sin(t * 11) * 0.12, 0.1 + Math.sin(t * 11) * 0.3, 0.03],
  detective: (t) => [-0.3, -0.2, -1.75 + Math.sin(t * 1.3) * 0.25, Math.sin(t * 1.9) * 0.5, 0.12],
  engineer: (t) => [-1.25 + Math.max(0, Math.sin(t * 17)) * 0.2, 0.12, -1.25 + Math.max(0, Math.sin(t * 17 + 2.4)) * 0.2, -0.12, 0.05],
  reviewer: (t) => {
    const beat = (t % 1.9) / 1.9;
    const stamp = beat < 0.55 ? -2.0 : -0.95;
    return [-0.5, -0.1, stamp, 0, beat < 0.55 ? 0 : 0.1];
  },
  scribe: (t) => [-0.8, 0.15, -1.1 + Math.sin(t * 9) * 0.1, -0.15 + Math.sin(t * 3.1) * 0.28, 0.1],
};

/** Moves a figure's joints for one frame. `mood` is walk, work, wave, cheer or idle. */
export function pose(worker, mood, time, dt) {
  const t = time + worker.id.length * 1.7;
  const { body, left, right, legs, eyes } = worker;
  let [lx, lz, rx, rz, lean] = [-0.05, -0.16, -0.05, 0.16, 0];
  let [lift, roll, stretch, stride] = [0, 0, Math.sin(t * 2.1) * 0.012, 0];
  if (mood === "walk") {
    stride = Math.sin(t * 11);
    lift = Math.abs(Math.cos(t * 11)) * 0.055;
    roll = stride * 0.07;
    [lx, rx, lean] = [stride * 0.6, -stride * 0.6, 0.07];
  } else if (mood === "work") {
    [lx, lz, rx, rz, lean] = WORK[worker.id](t);
    stretch = Math.sin(t * 4) * 0.014;
  } else if (mood === "wave") {
    [rx, rz] = [-0.2, 2.5 + Math.sin(t * 12) * 0.35];
    lift = Math.abs(Math.sin(t * 6)) * 0.1;
  } else if (mood === "cheer") {
    [lz, rz] = [-2.6, 2.6];
    lift = Math.abs(Math.sin(t * 7)) * 0.24;
    stretch = Math.sin(t * 14) * 0.04;
  }
  if (worker.ticket.visible) [lx, rx, lz, rz] = [-1.35, -1.35, 0.3, -0.3];
  const rate = mood === "walk" || mood === "work" ? 22 : 9;
  left.rotation.x = ease(left.rotation.x, lx, rate, dt);
  left.rotation.z = ease(left.rotation.z, lz, rate, dt);
  right.rotation.x = ease(right.rotation.x, rx, rate, dt);
  right.rotation.z = ease(right.rotation.z, rz, rate, dt);
  legs[0].rotation.x = ease(legs[0].rotation.x, worker.seated ? -1.35 : -stride * 0.75, rate, dt);
  legs[1].rotation.x = ease(legs[1].rotation.x, worker.seated ? -1.35 : stride * 0.75, rate, dt);
  body.position.y = ease(body.position.y, lift, 24, dt);
  body.rotation.x = ease(body.rotation.x, lean, 8, dt);
  body.rotation.z = ease(body.rotation.z, roll, 18, dt);
  body.scale.set(1 - stretch * 0.6, 1 + stretch, 1 - stretch * 0.6);
  const blink = (t * 0.27) % 1;
  eyes.scale.y = blink > 0.972 ? 0.12 : 1;
}
