import { CREW, clock, element, load, portrait } from "./crew.js";

// Where each one stands in the picture: x and y of the feet in percent, and size, larger when nearer.
const SPOTS = {
  scout: [50, 62, 0.62], detective: [82, 64, 0.72], scribe: [63, 69, 0.82], qa: [73, 79, 1.04],
  foreman: [46, 84, 1.18], reviewer: [87, 90, 1.34], engineer: [61, 96, 1.42],
};

function placeCrew() {
  const scene = document.querySelector("#scene");
  const nearestLast = [...CREW].sort((a, b) => SPOTS[a.id][1] - SPOTS[b.id][1]);
  for (const member of nearestLast) {
    const [x, y, size] = SPOTS[member.id];
    const place = `--x:${x}%;--y:${y}%;--size:${size};--color:${member.color};z-index:${y}`;
    const worker = element("button", x > 78 ? "worker edge" : "worker");
    worker.type = "button";
    worker.style.cssText = place;
    const tag = element("span", "tag");
    tag.append(element("i", "dot"), element("b", "", member.name), element("span", "", member.verb));
    const card = element("span", "worker-card");
    card.append(element("strong", "", member.job), element("span", "", member.hands), element("span", "", member.checked));
    worker.append(card, tag, portrait(member.id));
    const blooms = element("i", "blooms");
    blooms.style.cssText = place;
    scene.append(worker, blooms);
  }
}

/** Lines each patch of flowers up with the picture behind it. */
function alignBlooms() {
  const scene = document.querySelector("#scene").getBoundingClientRect();
  for (const blooms of document.querySelectorAll(".blooms")) {
    const box = blooms.getBoundingClientRect();
    blooms.style.backgroundPosition = `${scene.left - box.left}px ${scene.top - box.top}px`;
  }
}

async function showProof() {
  const proof = document.querySelector("#proof");
  try {
    const report = await load("/api/report");
    if (report.commits.length === 0) return;
    proof.querySelector("h2").textContent = report.verdict;
    proof.querySelector("p").textContent =
      `${report.source.split(/[\\/]/).at(-1)}, ${clock(report.startedAt)} to ${clock(report.lastEventAt)}. ` +
      `${report.results.length} pass${report.results.length === 1 ? "" : "es"} filed.`;
    proof.hidden = false;
  } catch {
    proof.hidden = true;
  }
}

placeCrew();
alignBlooms();
new ResizeObserver(alignBlooms).observe(document.querySelector("#scene"));
await showProof();
