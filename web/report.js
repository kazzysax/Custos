import { clock, element, load, portrait } from "./crew.js";

const ORDER = ["broken", "fix ready", "still failing", "flaky", "healed", "safe"];

function diffView(diff) {
  const pre = element("pre", "diff");
  for (const line of diff.split("\n")) {
    if (/^(diff|index|---|\+\+\+)/.test(line)) continue;
    let kind = "";
    if (line.startsWith("+")) kind = "add";
    else if (line.startsWith("-")) kind = "remove";
    else if (line.startsWith("@@")) kind = "hunk";
    pre.append(element("span", kind, `${line}\n`));
  }
  return pre;
}

function stampRow(stamps) {
  const row = element("ul", "stamps");
  for (const stamp of stamps) {
    const card = element("li", `stamp ${stamp.verdict.replace(" ", "-")}`);
    card.append(element("b", "", stamp.by), element("mark", stamp.verdict.replace(" ", "-"), stamp.verdict), element("p", "", stamp.note));
    row.append(card);
  }
  return row;
}

function fixView(fix, finding) {
  const section = element("section", `fix ${fix.verdict}`);
  const verified = fix.verdict === "verified";
  section.append(
    element("h2", "", verified ? "A fix is ready to merge" : "The Reviewer sent this patch back"),
    element("p", "", verified
      ? `${fix.author} wrote it, and the Reviewer reran every check. The tests ran ${fix.reruns} times.`
      : fix.reasons.join(" ")),
  );
  if (finding?.detail) {
    const details = element("details");
    details.append(element("summary", "", `What ${finding.check} said`), element("pre", "", finding.detail));
    section.append(details);
  }
  if (fix.stamps?.length) section.append(element("h3", "", "Who approved it"), stampRow(fix.stamps));
  if (fix.explanation) {
    const order = element("details");
    order.append(element("summary", "", "The work order Tirion received"), element("pre", "", fix.explanation));
    section.append(order);
  }
  section.append(element("code", "branch", fix.branch), diffView(fix.diff));
  return section;
}

function commitTable(rows) {
  const table = element("table");
  const head = element("tr");
  head.append(...["Commit", "Status", "What we found"].map((title) => element("th", "", title)));
  table.append(head);
  const sorted = [...rows].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  for (const row of sorted) {
    const line = element("tr");
    const commit = element("td");
    commit.append(element("code", "", row.short), element("span", "", row.subject));
    const status = element("td");
    status.append(element("mark", row.status.replace(" ", "-"), row.status));
    line.append(commit, status, element("td", "", row.note));
    table.append(line);
  }
  return table;
}

function dutyLine(report, length) {
  if (report.finished) return length;
  return `${length}, ${report.running ? "still running" : "stopped early"}`;
}

function facts(report) {
  const minutes = Math.round((Date.parse(report.lastEventAt) - Date.parse(report.startedAt)) / 60_000);
  const length = minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
  const list = element("dl");
  for (const [term, value] of [
    ["Shift", `${clock(report.startedAt)} to ${clock(report.lastEventAt)}`],
    ["On duty", dutyLine(report, length)],
    ["Passes filed", report.results.length],
    ["Passes failed", report.failedPasses.length],
    ["Restarts", report.resumes],
  ]) {
    const pair = element("div");
    pair.append(element("dt", "", term), element("dd", "", String(value)));
    list.append(pair);
  }
  return list;
}

const main = document.querySelector("#report");
try {
  // The studio links here with the shift's name; it is matched against the list, not used as is.
  const { shifts } = await load("/api/shifts");
  const wanted = shifts.findIndex((shift) => `#${encodeURIComponent(shift.name)}` === location.hash);
  const report = await load("/api/report", shifts[wanted]?.name);
  const top = element("header");
  const text = element("div");
  const date = new Date(report.lastEventAt).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
  text.append(element("p", "date", `${date}, ${report.source.split(/[\\/]/).at(-1)}`), element("h1", "", report.verdict));
  if (report.summary) text.append(element("p", "summary", report.summary));
  top.append(text, portrait("scribe"));
  const fixes = report.results.flatMap((result) => result.fixes.map((fix) =>
    fixView(fix, result.findings.find((finding) => finding.id === fix.findingId))));
  main.replaceChildren(top, facts(report), ...fixes, element("h2", "", "Every commit"), commitTable(report.commits));
  if (report.failedPasses.length > 0) {
    main.append(element("h2", "", "Passes that failed"), ...report.failedPasses.map((item) => element("p", "", `${item.pass}: ${item.message}`)));
  }
  if (report.replayed) {
    main.append(element("p", "note", "These commits are real history, replayed one day at a time as if each day had just ended."));
  }
} catch (error) {
  main.replaceChildren(element("h1", "", "No report yet"), element("p", "", error.message));
}
