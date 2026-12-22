import { CREW, byId, clock, element, load, portrait, send } from "./crew.js";

const $ = (selector) => document.querySelector(selector);
const STAGES = { finding: "Diagnosed", "work-order": "Being fixed", patched: "Being fixed", retest: "In review", rejected: "Sent back", verified: "Verified" };
// How long a replay rests on an event, in milliseconds. The big moments get room to land.
const PAUSES = { finding: 3400, verified: 4200, rejected: 3400, patched: 2600, "work-order": 2400, retest: 2400, brief: 2600, started: 2000, resumed: 3400 };

let entries = [];
let shifts = [];
let shown;
let running;
let hosted = false;
let following = true;
let playing;
let office;
let picked;
let repos = [];
let celebrated = new Set();

const repoName = (source) => source.split(/[\\/]/).at(-1).replace(/\.git$/, "");

// ---- What the ledger says at a given moment ----
function ticketsFrom(seen) {
  const tickets = new Map();
  for (const entry of seen) {
    const id = entry.data?.finding;
    if (!id || !STAGES[entry.event]) continue;
    const key = `${entry.pass}/${id}`;
    const ticket = tickets.get(key) ?? { title: entry.message.replace(/^T\d+: /, "") };
    ticket.stage = entry.event === "finding" && entry.data.kind !== "regression" ? "Noted" : STAGES[entry.event];
    ticket.branch = entry.data.branch ?? ticket.branch;
    tickets.set(key, ticket);
  }
  return [...tickets.values()].reverse();
}

function boardPlan(seen) {
  const brief = seen.findLast((entry) => entry.event === "brief");
  if (!brief) return { title: "Nothing planned yet", rows: [] };
  const own = seen.filter((entry) => entry.pass === brief.pass);
  const rows = brief.data.commits.map(({ short, subject }) => {
    const done = own.find((entry) => entry.event === "inspected" && entry.data.sha.startsWith(short));
    const begun = own.some((entry) => entry.event === "inspecting" && entry.data.sha.startsWith(short));
    let state = begun ? "now" : "todo";
    if (done) state = done.data.bad.length > 0 ? "bad" : "clean";
    return { short, text: subject, state };
  });
  const reached = rows.findLastIndex((row) => row.state !== "todo");
  const first = Math.max(0, Math.min(reached - 3, rows.length - 6));
  return { title: `${rows.length} commit${rows.length === 1 ? "" : "s"} to check`, rows: rows.slice(first, first + 6) };
}

function renderTickets(seen) {
  const cards = ticketsFrom(seen).map((ticket) => {
    const card = element("article", `ticket ${ticket.stage.toLowerCase().replace(" ", "-")}`);
    card.append(element("b", "", ticket.stage), element("p", "", ticket.title));
    if (ticket.branch) card.append(element("code", "", ticket.branch));
    return card;
  });
  $("#tickets").replaceChildren(...(cards.length > 0 ? cards : [element("p", "empty", "Nothing has broken so far.")]));
}

function renderLog(seen) {
  $("#log").replaceChildren(...seen.slice(-24).reverse().map((entry) => {
    const row = element("li");
    row.style.setProperty("--color", byId[entry.agent].color);
    row.append(element("b", "", byId[entry.agent].name), element("time", "", clock(entry.ts)), element("span", "", entry.message));
    return row;
  }));
}

function renderCard(seen) {
  const card = $("#card");
  card.hidden = !picked;
  if (!picked) return;
  const member = byId[picked];
  const close = element("button", "", "Close");
  close.type = "button";
  close.addEventListener("click", () => pick(undefined));
  const list = element("ul");
  const own = seen.filter((entry) => entry.agent === picked).slice(-3).reverse();
  list.append(...own.map((entry) => element("li", "", entry.message)));
  card.style.setProperty("--color", member.color);
  card.replaceChildren(close, element("h2", "", member.name), element("p", "", `${member.job}. ${member.checked}.`));
  if (own.length > 0) card.append(element("h3", "", "Latest"), list);
}

function statusLine(seen, last) {
  const checks = seen.filter((entry) => entry.event === "inspected").length;
  const passes = seen.filter((entry) => entry.event === "filed").length;
  const plan = shifts.find((shift) => shift.name === last.shift);
  return `${plan ? repoName(plan.source) : last.shift}: ${checks} checks run, ${passes} pass${passes === 1 ? "" : "es"} filed`;
}

function lampFor(atEnd, live) {
  if (!atEnd) return ["Replay", ""];
  return live ? ["On shift", "live"] : ["Clocked out", ""];
}

function render(index) {
  const seen = entries.slice(0, index + 1);
  const last = seen.at(-1);
  if (!last) return;
  const atEnd = index === entries.length - 1;
  const live = running === shown;
  const over = last.event === "clock-out" || last.event === "stopped";
  const active = !over && (!atEnd || live) ? last.agent : undefined;

  office?.setActive(active);
  office?.setPlan(boardPlan(seen));
  office?.say(active, last.message);
  if (last.event === "verified" && !celebrated.has(last.ts)) {
    celebrated.add(last.ts);
    office?.celebrate();
  }
  for (const { id } of CREW) {
    const own = seen.findLast((entry) => entry.agent === id);
    const item = $(`[data-strip="${id}"]`);
    item.classList.toggle("busy", id === active);
    let state = own ? `Done ${clock(own.ts)}` : "Ready";
    if (id === active) state = "Working";
    item.querySelector("small").textContent = state;
  }
  $("#moment").textContent = clock(last.ts);
  $("#time").value = String(index);
  $("#status").textContent = statusLine(seen, last);
  const [text, tone] = lampFor(atEnd, live);
  $("#lamp").textContent = text;
  $("#lamp").className = `lamp ${tone}`;
  renderTickets(seen);
  renderLog(seen);
  renderCard(seen);
}

const current = () => (following ? entries.length - 1 : Number($("#time").value));

function pick(id) {
  picked = id;
  render(current());
}

// ---- Replay ----
function stopReplay() {
  clearTimeout(playing);
  playing = undefined;
  $("#play").textContent = "Replay";
}

function step(index) {
  if (index >= entries.length) {
    following = true;
    stopReplay();
    render(entries.length - 1);
    return;
  }
  render(index);
  playing = setTimeout(() => step(index + 1), PAUSES[entries[index].event] ?? 1100);
}

function startReplay() {
  const from = following ? 0 : Number($("#time").value);
  following = false;
  celebrated = new Set();
  $("#play").textContent = "Pause";
  step(from);
}

// ---- Shifts ----
function show(name) {
  shown = name;
  following = true;
  entries = [];
  stopReplay();
  $("#report-link").href = `/report#${encodeURIComponent(name)}`;
  return refresh();
}

function renderShifts() {
  $("#shifts").replaceChildren(...shifts.slice(0, 9).map((shift) => {
    const item = element("li");
    const button = element("button", shift.name === shown ? "on" : "");
    button.type = "button";
    button.append(element("b", "", repoName(shift.source)), element("small", "", shift.name === running ? "On shift now" : new Date(shift.startedAt).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })));
    button.addEventListener("click", () => show(shift.name));
    item.append(button);
    return item;
  }));
}

function renderOrder() {
  const busy = Boolean(running);
  $("#order").classList.toggle("running", busy);
  $("#go").setAttribute("aria-label", busy ? "Stop the shift" : "Start the shift");
  $("#repo").disabled = busy;
  $("#scope").disabled = busy;
  if (busy) $("#repo").value = `Checking ${repoName(shifts.find((shift) => shift.name === running)?.source ?? running)}`;
  else if ($("#repo").value.startsWith("Checking ")) $("#repo").value = "";
}

async function refresh() {
  try {
    const list = await load("/api/shifts");
    shifts = list.shifts;
    running = list.running ?? undefined;
    hosted = Boolean(list.hosted);
    shown ??= running ?? shifts[0]?.name;
    renderShifts();
    renderOrder();
    if (!shown) {
      $("#status").textContent = "Pick a repo below and the crew will get to work";
      return;
    }
    if (list.crash?.name === shown) {
      $("#status").textContent = "The shift could not go on";
      note(list.crash.reason);
    }
    if (!shifts.some((shift) => shift.name === shown)) {
      if (list.crash?.name === shown) return;
      $("#status").textContent = "The crew is fetching the repo…";
      return;
    }
    const wanted = shown;
    const next = await load("/api/ledger", wanted);
    if (wanted !== shown) return;
    entries = next;
    $("#time").max = String(Math.max(0, entries.length - 1));
    if (following) render(entries.length - 1);
  } catch (error) {
    $("#status").textContent = error.message;
  }
}

// ---- Giving orders ----
function note(text) {
  $("#order-note").textContent = text;
}

function renderMatches() {
  const query = $("#repo").value.trim().toLowerCase();
  const found = repos.filter((repo) => repo.name.toLowerCase().includes(query)).slice(0, 6);
  $("#matches").hidden = found.length === 0 || document.activeElement !== $("#repo");
  $("#matches").replaceChildren(...found.map((repo) => {
    const item = element("li");
    const button = element("button");
    button.type = "button";
    button.append(element("b", "", repo.name), element("span", "", repo.description));
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      $("#repo").value = repo.name;
      $("#matches").hidden = true;
    });
    item.append(button);
    return item;
  }));
}

async function order(event) {
  event.preventDefault();
  $("#matches").hidden = true;
  note("");
  try {
    if (running) {
      await send("/api/stop", {});
    } else {
      const scope = $("#scope").value;
      const work = scope === "night" ? { hours: 6 } : { commits: Number(scope) };
      const started = await send("/api/shifts", { repo: $("#repo").value, ...work });
      $("#repo").value = "";
      await show(started.name);
      return;
    }
    await refresh();
  } catch (error) {
    note(error.message);
  }
}

async function signIn() {
  try {
    const session = await load("/api/session");
    repos = session.repos;
    $("#account").textContent = `Signed in as ${session.login}`;
  } catch (error) {
    $("#account").textContent = error.message;
  }
}

// ---- The room ----
async function openOffice() {
  const view = await load("/view.json");
  $("#stage").style.aspectRatio = `${view.width} / ${view.height}`;
  try {
    const { Office } = await import("./office.js");
    office = new Office($("#stage"), view, { onPick: pick });
  } catch (error) {
    // No WebGL here: the drawn crew stands in for the live one.
    console.warn("Live crew unavailable, using drawings", error);
    const { FlatOffice } = await import("./flat.js");
    office = new FlatOffice($("#stage"), view, { onPick: pick });
  }
}

$("#strip").replaceChildren(...CREW.map((member) => {
  const item = element("li");
  const button = element("button");
  button.type = "button";
  item.dataset.strip = member.id;
  const text = element("span");
  text.append(element("b", "", member.name), element("small", "", "Ready"));
  button.append(portrait(member.id), text);
  button.addEventListener("click", () => (office ? office.pick(member.id) : pick(member.id)));
  item.append(button);
  return item;
}));
$("#play").addEventListener("click", () => (playing ? stopReplay() : startReplay()));
$("#time").addEventListener("input", (event) => {
  stopReplay();
  const index = Number(event.target.value);
  following = index === entries.length - 1;
  render(index);
});
$("#order").addEventListener("submit", order);
$("#repo").addEventListener("input", renderMatches);
$("#repo").addEventListener("focus", renderMatches);
$("#repo").addEventListener("blur", () => {
  $("#matches").hidden = true;
});
await Promise.all([openOffice(), refresh()]);
if (entries.length > 0) render(current());
if (hosted) {
  // The public site has no crew of its own. It shows what crews elsewhere publish.
  $("#order").hidden = true;
  $("#account").textContent = "View only. Shifts appear here as crews work on them";
  setInterval(refresh, 30_000);
} else {
  setInterval(refresh, 2_500);
  await signIn();
}
