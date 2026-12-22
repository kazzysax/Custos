import { CREW, clock, element, load, portrait } from "./crew.js";

// Where each head is in the picture, in percent: the middle, the top and the width.
const HEADS = {
  foreman: [13.9, 56, 12.5], scribe: [24.1, 52.5, 6], scout: [39.7, 49.5, 7.5], engineer: [52.7, 61, 18],
  detective: [62, 50.2, 7.5], qa: [77.9, 54.5, 9.5], reviewer: [88, 57, 13.5],
};

function labelHeads() {
  document.querySelector("#scene").append(...CREW.map((member) => {
    const [x, y, width] = HEADS[member.id];
    const head = element("a", "head");
    head.href = "#crew";
    head.style.cssText = `--x:${x}%;--y:${y}%;--w:${width}%;--color:${member.color}`;
    const tag = element("span", "tag");
    tag.append(element("i"), element("b", "", member.name), element("small", "", member.job));
    head.append(tag);
    head.addEventListener("click", () => choose(member.id));
    return head;
  }));
}

function choose(id) {
  const index = CREW.findIndex((member) => member.id === id);
  const member = CREW[index];
  for (const button of document.querySelectorAll("#relay button")) button.setAttribute("aria-pressed", String(button.dataset.id === id));
  const facts = element("dl");
  for (const [term, text] of [["Hands over", member.hands], ["Kept honest by", member.checked]]) {
    const pair = element("div");
    pair.append(element("dt", "", term), element("dd", "", text));
    facts.append(pair);
  }
  const text = element("div");
  text.append(element("h3", "", member.name), element("p", "", member.job), facts);
  const card = document.querySelector("#member");
  card.style.setProperty("--color", member.color);
  card.replaceChildren(portrait(id), text);
}

function drawRelay() {
  document.querySelector("#relay").append(...CREW.map((member) => {
    const item = element("li");
    const button = element("button");
    button.type = "button";
    button.dataset.id = member.id;
    button.append(portrait(member.id), element("b", "", member.name), element("span", "", member.verb));
    button.addEventListener("click", () => choose(member.id));
    item.append(button);
    return item;
  }));
  choose("foreman");
}

const MOST_JOBS = 6;

function outcomeOf(report) {
  if (report.running) return ["healed", "On shift now"];
  const fixes = report.results.flatMap((result) => result.fixes).filter((fix) => fix.verdict === "verified").length;
  if (fixes > 0) return ["fix-ready", fixes === 1 ? "Fix ready" : `${fixes} fixes ready`];
  if (report.commits.some(({ status }) => status === "broken" || status === "still failing")) return ["broken", "Needs a look"];
  if (report.commits.some(({ status }) => status !== "safe")) return ["unchecked", "See report"];
  return ["safe", "All safe"];
}

function jobRow(report) {
  const link = element("a");
  link.href = `/report#${encodeURIComponent(report.shift)}`;
  const day = new Date(report.startedAt).toLocaleDateString([], { day: "numeric", month: "short" });
  const [owner, name] = report.source.split(/[\\/]/).slice(-2);
  const when = `${day}, ${clock(report.startedAt)}`;
  const repo = element("div");
  repo.append(element("b", "", name ?? owner), element("span", "", report.source.startsWith("https://github.com/") ? `${owner}, ${when}` : when));
  const outcome = element("div");
  outcome.append(element("p", "", report.verdict));
  if (report.replayed) outcome.append(element("span", "", "Replay of past commits"));
  const [kind, label] = outcomeOf(report);
  link.append(repo, outcome, element("mark", kind, label), element("span", "open", "Read report"));
  const item = element("li");
  item.append(link);
  return item;
}

/** Lists saved shifts that checked at least one commit, newest first. */
async function showWork() {
  const work = document.querySelector("#work");
  try {
    const { shifts } = await load("/api/shifts");
    const found = await Promise.allSettled(shifts.slice(0, MOST_JOBS * 2).map((shift) => load("/api/report", shift.name)));
    const reports = found.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []))
      .filter((report) => report.commits.length > 0);
    document.querySelector("#jobs").append(...reports.slice(0, MOST_JOBS).map(jobRow));
    work.hidden = reports.length === 0;
  } catch {
    work.hidden = true;
  }
}

labelHeads();
drawRelay();
await showWork();
