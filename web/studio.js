import { CREW, blobMarkup, byId, clock, element, load } from "./crew.js";

const $ = (selector) => document.querySelector(selector);
const LIVE_WINDOW = 20 * 60_000;

// ---- The room: a small isometric projection. x runs right, y runs left, z runs up. ----
const UNIT = 46;
const point = (x, y, z = 0) => [500 + (x - y) * UNIT * 0.866, 236 + (x + y) * UNIT * 0.5 - z * UNIT];
const poly = (points, fill, extra = "") => `<polygon points="${points.map((p) => p.map((n) => n.toFixed(1)).join(",")).join(" ")}" fill="${fill}" ${extra}/>`;

function box(x, y, z, w, d, h, [top, left, right]) {
  const p = (a, b, c) => point(x + a, y + b, z + c);
  return poly([p(0, 0, h), p(w, 0, h), p(w, d, h), p(0, d, h)], top) +
    poly([p(0, d, h), p(w, d, h), p(w, d, 0), p(0, d, 0)], left) +
    poly([p(w, 0, h), p(w, d, h), p(w, d, 0), p(w, 0, 0)], right);
}

const WHITE = ["#fffdf9", "#efe8de", "#e0d7ca"];
const WOOD = ["#e9cfae", "#cfae87", "#bb976f"];
const DARK = ["#4a4f78", "#353a5e", "#2a2e4d"];

function plant(x, y, z = 0) {
  const [cx, cy] = point(x, y, z);
  const leaves = [-52, -26, 0, 26, 52].map((angle) => `<path d="M0 0C-9 -18 -5 -36 0 -46C5 -36 9 -18 0 0Z" fill="${angle % 52 ? "#4f9b68" : "#3c8257"}" transform="rotate(${angle})"/>`).join("");
  return `<g transform="translate(${cx} ${cy})"><ellipse cy="2" rx="17" ry="7" fill="#6b5b48" opacity=".16"/><g transform="translate(0 -22)">${leaves}</g><path d="M-13 -24H13L10 0Q0 6 -10 0Z" fill="#f4ede2"/><ellipse cy="-24" rx="13" ry="5" fill="#ded2c0"/></g>`;
}

// A flat panel on the back-right wall (y = 0), from x to x+w.
const wallRight = (x, z, w, h, fill, extra) => poly([point(x, 0, z), point(x + w, 0, z), point(x + w, 0, z + h), point(x, 0, z + h)], fill, extra);
// A flat panel on the back-left wall (x = 0), from y to y+w.
const wallLeft = (y, z, w, h, fill, extra) => poly([point(0, y, z), point(0, y + w, z), point(0, y + w, z + h), point(0, y, z + h)], fill, extra);

function shelves() {
  const colors = ["#e2744a", "#6fa8ee", "#f0c24b", "#43b5a0", "#a98be8"];
  let books = "";
  for (let index = 0; index < 11; index += 1) books += box(0.18, 1.0 + index * 0.17, 1.15, 0.34, 0.12, 0.42 + (index % 3) * 0.08, [colors[index % 5], colors[index % 5], colors[(index + 1) % 5]]);
  return box(0, 0.8, 0, 0.75, 2.3, 1.15, WHITE) + books;
}

const EDGE = 'stroke="#cbbfae" stroke-width="2"';
// Things are listed back to front, so nearer ones cover farther ones. `at` is where a worker's feet are.
const SCENE = [
  { draw: shelves },
  { draw: () => plant(0.6, 0.55) },
  { draw: () => wallRight(2.1, 1.1, 2.4, 1.45, "#fff", EDGE) + [[2.35, 2.2, 0.8], [2.35, 1.85, 1.3], [3.3, 1.45, 0.9]].map(([x, z, w]) => wallRight(x, z, w, 0.13, "#ffb98f")).join("") },
  { draw: () => wallRight(5.6, 1.0, 2.3, 1.6, "#d9b98f", EDGE) + [[5.85, 1.95, "#fff"], [6.75, 2.05, "#ffe28a"], [6.4, 1.25, "#fff"], [7.2, 1.35, "#c9e4ff"]].map(([x, z, c]) => wallRight(x, z, 0.45, 0.4, c)).join("") + `<polyline points="${[[6.07, 2.15], [6.97, 2.25], [6.62, 1.45], [7.42, 1.55]].map(([x, z]) => point(x, 0, z).join(",")).join(" ")}" fill="none" stroke="#e0526a" stroke-width="2.5"/>` },
  { draw: () => wallLeft(4.7, 1.2, 2.1, 1.4, "#29285f", EDGE) + `<circle cx="${point(0, 5.4, 2.15)[0]}" cy="${point(0, 5.4, 2.15)[1]}" r="11" fill="#fff0c9"/>` },
  { worker: "foreman", at: [3.35, 0.95] },
  { worker: "scout", at: [1.25, 3.65] },
  { worker: "detective", at: [6.7, 0.95] },
  { draw: () => box(0.2, 5.1, 0, 0.9, 2.2, 0.85, WHITE) + box(0.5, 5.4, 0.85, 0.18, 0.18, 0.4, ["#b9f0cf", "#57d08d", "#3fb877"]) + box(0.5, 6.0, 0.85, 0.18, 0.18, 0.3, ["#ffd6e4", "#ea7f9f", "#d9628a"]) + box(0.5, 6.6, 0.85, 0.18, 0.18, 0.45, ["#cfe3ff", "#6fa8ee", "#4d86cf"]) },
  { draw: () => plant(0.75, 7.85) },
  { worker: "qa", at: [1.75, 6.35] },
  { worker: "engineer", at: [4.15, 4.0] },
  { draw: () => box(4.75, 3.0, 0, 0.95, 2.0, 0.6, WHITE) + box(5.2, 3.2, 0.6, 0.08, 0.95, 0.6, DARK) },
  { draw: () => box(7.2, 2.7, 0, 0.8, 1.3, 0.8, WOOD) + box(7.4, 2.95, 0.8, 0.4, 0.3, 0.06, ["#fff", "#eee", "#ddd"]) },
  { worker: "reviewer", at: [7.0, 4.7] },
  { worker: "scribe", at: [4.5, 7.1] },
  { draw: () => box(5.15, 6.5, 0, 0.8, 1.5, 0.55, WOOD) + box(5.35, 6.9, 0.55, 0.36, 0.5, 0.08, ["#fff", "#e8e2d8", "#d8cfc2"]) },
];

function drawRoom() {
  const size = 8.4;
  const wall = 3;
  const floor = box(0, 0, -0.28, size, size, 0.28, ["#f6efe5", "#ddd0be", "#cbbca8"]);
  const rug = poly([point(3.1, 2.6), point(6.3, 2.6), point(6.3, 5.5), point(3.1, 5.5)], "#e4def6");
  const walls = poly([point(0, 0), point(size, 0), point(size, 0, wall), point(0, 0, wall)], "#efe6d9") + poly([point(0, 0), point(0, size), point(0, size, wall), point(0, 0, wall)], "#f8f1e7");
  const items = SCENE.map((item) => {
    if (item.draw) return item.draw();
    const [x, y] = point(...item.at);
    const width = 72;
    return `<svg class="blob" data-agent="${item.worker}" x="${x - width / 2}" y="${y - 91}" width="${width}" height="${width * 1.317}" viewBox="0 0 120 158" overflow="visible">${blobMarkup(item.worker)}</svg>`;
  }).join("");
  const labels = SCENE.filter((item) => item.worker).map((item) => {
    const [x, y] = point(...item.at);
    const { name } = byId[item.worker];
    const width = name.length * 7.4 + 30;
    return `<g class="label" data-label="${item.worker}" transform="translate(${x} ${y - (item.worker === "engineer" ? 84 : 104)})"><rect x="${-width / 2}" y="-12" width="${width}" height="24" rx="8"/><circle cx="${-width / 2 + 12}" r="4"/><text x="${-width / 2 + 21}" y="4.500">${name}</text></g>`;
  }).join("");
  $("#room").innerHTML = `<svg viewBox="150 84 700 556" role="img" aria-label="The crew at their stations">${floor}${walls}${rug}${items}${labels}</svg><p id="speech" class="speech" hidden></p>`;
}

// ---- State: everything on screen is derived from ledger entries up to the chosen moment. ----
let entries = [];
let following = true;
let playing;

const COLUMNS = { finding: "Diagnosed", "work-order": "Being fixed", patched: "Being fixed", retest: "In review", rejected: "Sent back", verified: "Verified" };

function ticketsFrom(seen) {
  const tickets = new Map();
  for (const entry of seen) {
    const id = entry.data?.finding;
    if (!id || !COLUMNS[entry.event]) continue;
    const key = `${entry.pass}/${id}`;
    const ticket = tickets.get(key) ?? { id, title: entry.message.replace(/^T\d+: /, "") };
    ticket.stage = entry.event === "finding" && entry.data.kind !== "regression" ? "Noted" : COLUMNS[entry.event];
    ticket.branch = entry.data.branch ?? ticket.branch;
    tickets.set(key, ticket);
  }
  return [...tickets.values()].reverse();
}

function render(index) {
  const seen = entries.slice(0, index + 1);
  const last = seen.at(-1);
  if (!last) return;
  const atEnd = index === entries.length - 1;
  const fresh = Date.now() - Date.parse(last.ts) < LIVE_WINDOW;
  const over = last.event === "clock-out";
  const active = !over && (!atEnd || fresh) ? last.agent : undefined;

  for (const { id } of CREW) {
    $(`[data-agent="${id}"]`).classList.toggle("busy", id === active);
    $(`[data-label="${id}"]`).classList.toggle("busy", id === active);
    const own = seen.findLast((entry) => entry.agent === id);
    const card = $(`[data-strip="${id}"]`);
    card.classList.toggle("busy", id === active);
    let state = own ? `Done ${clock(own.ts)}` : "Waiting";
    if (id === active) state = "Working";
    card.querySelector("small").textContent = state;
  }

  const speech = $("#speech");
  speech.hidden = !active;
  if (active) {
    speech.textContent = `${byId[active].name}: ${last.message}`;
    speech.style.setProperty("--color", byId[active].color);
  }
  $("#moment").textContent = clock(last.ts);
  $("#time").value = String(index);
  const inspected = seen.filter((entry) => entry.event === "inspected").length;
  $("#status").textContent = `Shift "${last.shift}": ${inspected} checks run, ${seen.filter((entry) => entry.event === "filed").length} passes filed`;
  const lamp = $("#lamp");
  lamp.textContent = { true: "Replay" }[!atEnd] ?? (active ? "Live" : "Clocked out");
  lamp.className = `lamp ${active && atEnd ? "live" : ""}`;

  const tickets = ticketsFrom(seen);
  $("#tickets").replaceChildren(...(tickets.length > 0 ? tickets.map((ticket) => {
    const card = element("article", `ticket ${ticket.stage.toLowerCase().replace(" ", "-")}`);
    card.append(element("b", "", ticket.stage), element("p", "", ticket.title));
    if (ticket.branch) card.append(element("code", "", ticket.branch));
    return card;
  }) : [element("p", "empty", "No tickets. Nothing has broken so far.")]));

  $("#log").replaceChildren(...seen.slice(-14).reverse().map((entry) => {
    const row = element("li");
    row.style.setProperty("--color", byId[entry.agent].color);
    row.append(element("time", "", clock(entry.ts)), element("b", "", byId[entry.agent].name), element("span", "", entry.message));
    return row;
  }));
}

function stopReplay() {
  clearInterval(playing);
  playing = undefined;
  $("#play").textContent = "Replay";
}

function startReplay() {
  let index = following ? 0 : Number($("#time").value);
  following = false;
  $("#play").textContent = "Pause";
  playing = setInterval(() => {
    render(index);
    index += 1;
    if (index >= entries.length) {
      following = true;
      stopReplay();
    }
  }, 700);
}

async function refresh() {
  try {
    entries = await load("/api/ledger");
    $("#time").max = String(entries.length - 1);
    if (following) render(entries.length - 1);
  } catch (error) {
    $("#status").textContent = error.message;
  }
}

// ---- Repos ----
let repos = [];

function chooseRepo(name) {
  const source = /^[\w.-]+\/[\w.-]+$/.test(name) ? `https://github.com/${name}` : name;
  const shift = `${source.split("/").at(-1).replace(/\.git$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 10)}`;
  $("#command").textContent = `npm run custos -- shift --repo ${source} --name ${shift}`;
  $("#start").hidden = false;
}

function listRepos() {
  const query = $("#repo").value.trim().toLowerCase();
  if (/^https:\/\/\S+\/\S+/.test(query)) chooseRepo($("#repo").value.trim());
  $("#repo-list").replaceChildren(...repos.filter((repo) => repo.name.toLowerCase().includes(query)).slice(0, 8).map((repo) => {
    const row = element("li");
    const pick = element("button");
    pick.type = "button";
    pick.append(element("b", "", repo.name), element("span", "", repo.description));
    pick.addEventListener("click", () => chooseRepo(repo.name));
    row.append(pick);
    return row;
  }));
}

async function signIn() {
  try {
    const session = await load("/api/session");
    repos = session.repos;
    $("#account").textContent = `Signed in as ${session.login}`;
    listRepos();
  } catch (error) {
    $("#account").textContent = error.message;
  }
}

drawRoom();
$("#strip").replaceChildren(...CREW.map((member) => {
  const card = element("li");
  card.dataset.strip = member.id;
  card.style.setProperty("--color", member.color);
  const text = element("div");
  text.append(element("b", "", member.name), element("small", "", "Waiting"));
  card.append(element("i"), text);
  return card;
}));
$("#play").addEventListener("click", () => (playing ? stopReplay() : startReplay()));
$("#time").addEventListener("input", (event) => {
  stopReplay();
  const index = Number(event.target.value);
  following = index === entries.length - 1;
  render(index);
});
$("#open-repos").addEventListener("click", () => $("#repos").showModal());
$("#repo").addEventListener("input", listRepos);
$("#copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("#command").textContent);
  $("#copy").textContent = "Copied";
});
await Promise.all([signIn(), refresh()]);
setInterval(refresh, 3_000);
