import { CREW, blob, clock, element, load } from "./crew.js";

// Where each one stands: x and y in percent of the field, and size, larger when nearer.
const SPOTS = {
  scout: [47, 53, 0.5], detective: [90, 60, 0.62], scribe: [60, 66, 0.72], qa: [76, 74, 0.86],
  foreman: [47, 80, 0.98], reviewer: [90, 88, 1.08], engineer: [66, 93, 1.14],
};

function random(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const HILLS = [
  { y: 0.43, height: 0.07, waves: 1.3, shift: 0.4, top: "#8a6fae", bottom: "#4b4587", rim: "#ffc07a" },
  { y: 0.47, height: 0.08, waves: 1.0, shift: 2.4, top: "#a27497", bottom: "#3e3a7c", rim: "#ffb061" },
  { y: 0.52, height: 0.06, waves: 1.6, shift: 4.1, top: "#5f569c", bottom: "#2b2a66", rim: "#f79d62" },
];
const PETALS = ["#4a55d6", "#5d6bf0", "#7a7cf5", "#8d6bea", "#6a48cf", "#b286f2", "#f095cf", "#ffb8d9"];

function ridge(hill, x) {
  return hill.y - hill.height * (0.5 + 0.5 * Math.sin(x * Math.PI * 2 * hill.waves + hill.shift)) * (0.75 + 0.25 * Math.sin(x * 9 + hill.shift));
}

function paintSky(ctx, w, h, next) {
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.5);
  for (const [stop, color] of [[0, "#0d1038"], [0.4, "#2a2566"], [0.7, "#6f4a8f"], [0.88, "#d77f7c"], [1, "#ffc07c"]]) sky.addColorStop(stop, color);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  for (let index = 0; index < 170; index += 1) {
    const y = next() ** 1.6 * h * 0.3;
    ctx.globalAlpha = (0.25 + next() * 0.7) * (1 - y / (h * 0.36));
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(next() * w, y, 0.4 + next() * 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const [mx, my, radius] = [w * 0.8, h * 0.15, Math.min(w, h) * 0.042];
  const glow = ctx.createRadialGradient(mx, my, radius * 0.6, mx, my, radius * 6);
  glow.addColorStop(0, "rgba(255,240,205,.5)");
  glow.addColorStop(1, "rgba(255,240,205,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(mx - radius * 6, my - radius * 6, radius * 12, radius * 12);
  ctx.fillStyle = "#fff3d6";
  ctx.beginPath();
  ctx.arc(mx, my, radius, 0, Math.PI * 2);
  ctx.fill();
}

function paintHills(ctx, w, h) {
  for (const hill of HILLS) {
    const trace = () => {
      ctx.beginPath();
      for (let x = 0; x <= w; x += 4) ctx.lineTo(x, ridge(hill, x / w) * h);
    };
    trace();
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    const shade = ctx.createLinearGradient(0, (hill.y - hill.height) * h, 0, (hill.y + 0.09) * h);
    shade.addColorStop(0, hill.top);
    shade.addColorStop(1, hill.bottom);
    ctx.fillStyle = shade;
    ctx.fill();
    trace();
    // The rim light fades out on the left so it never runs through the headline.
    const rim = ctx.createLinearGradient(0, 0, w, 0);
    rim.addColorStop(0.3, `${hill.rim}00`);
    rim.addColorStop(0.55, hill.rim);
    ctx.strokeStyle = rim;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.75;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function paintFlowers(ctx, w, h, next) {
  const horizon = 0.5;
  const ground = ctx.createLinearGradient(0, horizon * h, 0, h);
  for (const [stop, color] of [[0, "#39378a"], [0.35, "#252a70"], [1, "#0d1540"]]) ground.addColorStop(stop, color);
  ctx.fillStyle = ground;
  ctx.beginPath();
  for (let x = 0; x <= w; x += 6) ctx.lineTo(x, (horizon + 0.018 * Math.sin((x / w) * 5 + 1)) * h);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.fill();
  const count = Math.min(15000, Math.round((w * h) / 85));
  for (let index = 0; index < count; index += 1) {
    const depth = (index / count) ** 1.25;
    const x = next() * w;
    const y = (horizon + 0.025 + depth * (1 - horizon)) * h + (next() - 0.5) * 10;
    const size = 0.7 + depth * 4.4;
    const patch = Math.sin((x / w) * 7 + depth * 5) + Math.sin((x / w) * 17 - depth * 9) * 0.5;
    const tint = next() + patch * 0.16;
    if (depth > 0.22) {
      ctx.strokeStyle = next() > 0.5 ? "#1f4a5c" : "#234169";
      ctx.lineWidth = Math.max(0.5, size * 0.22);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (next() - 0.5) * size, y + size * 3.2);
      ctx.stroke();
    }
    ctx.fillStyle = PETALS[Math.max(0, Math.min(PETALS.length - 1, Math.floor(tint * PETALS.length)))];
    ctx.globalAlpha = 0.6 + next() * 0.4;
    if (size < 2.3) {
      ctx.fillRect(x, y, size, size * 0.85);
      continue;
    }
    ctx.beginPath();
    for (let petal = 0; petal < 5; petal += 1) {
      const angle = (petal / 5) * Math.PI * 2 + tint;
      ctx.moveTo(x, y);
      ctx.arc(x + Math.cos(angle) * size * 0.52, y + Math.sin(angle) * size * 0.42, size * 0.46, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = "#ffe2a0";
    ctx.fillRect(x - size * 0.13, y - size * 0.13, size * 0.26, size * 0.26);
  }
  ctx.globalAlpha = 1;
}

function paint() {
  const canvas = document.querySelector("#field");
  const ratio = Math.min(devicePixelRatio, 2);
  const { width, height } = canvas.getBoundingClientRect();
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  const next = random(20261221);
  paintSky(ctx, width, height, next);
  paintHills(ctx, width, height);
  paintFlowers(ctx, width, height, next);
}

function placeCrew() {
  const field = document.querySelector("#crew");
  for (const member of CREW) {
    const [x, y, size] = SPOTS[member.id];
    const spot = element("button", "worker");
    spot.type = "button";
    spot.style.cssText = `--x:${x}%;--y:${y}%;--size:${size};--color:${member.color};z-index:${Math.round(y)}`;
    const tag = element("span", "tag");
    tag.append(element("i", "dot"), element("b", "", member.name), element("span", "", member.verb));
    const card = element("span", "worker-card");
    card.append(element("strong", "", member.job), element("span", "", member.hands), element("span", "", member.checked));
    spot.append(card, tag, blob(member.id));
    field.append(spot);
  }
}

async function showProof() {
  const proof = document.querySelector("#proof");
  try {
    const report = await load("/api/report");
    proof.querySelector("h2").textContent = report.verdict;
    proof.querySelector("p").textContent =
      `From shift "${report.shift}", ${clock(report.startedAt)} to ${clock(report.lastEventAt)}. ` +
      `${report.results.length} passes filed, ${report.resumes} process restarts.`;
    proof.hidden = false;
  } catch {
    proof.hidden = true;
  }
}

placeCrew();
paint();
let timer;
new ResizeObserver(() => {
  clearTimeout(timer);
  timer = setTimeout(paint, 80);
}).observe(document.querySelector("#field"));
await showProof();
