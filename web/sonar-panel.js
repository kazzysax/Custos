const STEPS = ["Tirion patches", "Reviewer retests", "SonarQube checks", "You merge"];
const STATUS_TEXT = { done: "Done", failed: "Failed", waiting: "No answer", off: "Not reached" };

const FAILED_CONDITIONS = [
  { metric: "new_bugs", status: "ERROR", actualValue: "2", threshold: "0" },
  { metric: "new_coverage", status: "ERROR", actualValue: "41.2%", threshold: "80%" },
];

const OPEN_ISSUES = [
  { rule: "typescript:S1854", severity: "MAJOR", file: "src/app.ts", line: 17, message: "Remove this useless assignment to variable draft." },
  { rule: "typescript:S1128", severity: "MINOR", file: "src/report.ts", line: 84, message: "Remove this unused import of clock." },
  { rule: "typescript:S7785", severity: "MAJOR", file: "src/verdict.ts", line: 9, message: "Prefer using an optional chain expression here." },
];

const STATES = {
  passed: {
    tone: "passed",
    chip: "Passed",
    heading: "Quality gate passed",
    lead: "Ready for you to merge.",
    note: "In this example the gate has 0 failed conditions and 0 open issues.",
    steps: ["done", "done", "done", "done"],
  },
  "sent-back": {
    tone: "sent-back",
    chip: "Sent back",
    heading: "Quality gate failed",
    lead: "The Reviewer sent this patch back. Fix the findings below, then send it through the checks again.",
    steps: ["done", "done", "failed", "off"],
  },
  unconfirmed: {
    tone: "unconfirmed",
    chip: "Could not confirm",
    heading: "No answer from SonarQube, so nothing is approved",
    lead: "The gate did not answer, so the patch waits and You merge stays closed.",
    note: "What happens next: the Reviewer retries the SonarQube check. Until SonarQube answers, the patch stays unapproved.",
    steps: ["done", "done", "waiting", "off"],
  },
};

const SVG_NS = "http://www.w3.org/2000/svg";
const ICON_PATHS = {
  passed: ["M4 12.5l5.5 5.5L20 7"],
  "sent-back": ["M9 14L4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H10"],
  unconfirmed: ["M8 8.5a4 4 0 1 1 5.6 3.7c-1 .5-1.6 1.2-1.6 2.3v.5", "M12 20h.01"],
};

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const verdict = document.querySelector("#verdict");
const flow = document.querySelector("#flow");
const buttons = [...document.querySelectorAll(".state")];
const stepItems = [];
let currentKey;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(key) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of ICON_PATHS[key]) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function easeIn(node) {
  if (reducedMotion.matches) return;
  node.animate(
    [{ opacity: 0.3, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
    { duration: 220, easing: "ease-out" },
  );
}

function buildFlow() {
  STEPS.forEach((label, index) => {
    const item = element("li", "step is-off");
    const number = element("span", "step-num", String(index + 1));
    const name = element("span", "step-label", label);
    const status = element("span", "step-status", STATUS_TEXT.off);
    const card = element("div", "step-card");
    card.append(name, status);
    item.append(number, card);
    stepItems.push({ item, card, status });
    flow.append(item);
  });
}

function updateFlow(statuses, animate) {
  stepItems.forEach(({ item, card, status }, index) => {
    const key = statuses[index] ?? "off";
    const className = `step is-${key}`;
    if (item.className === className) return;
    item.className = className;
    status.textContent = STATUS_TEXT[key];
    if (animate) easeIn(card);
  });
}

function failedConditionsView() {
  const card = element("div", "detail-card");
  card.append(element("h3", "", "Failed conditions"));
  const list = element("ul", "finding-list");
  for (const condition of FAILED_CONDITIONS) {
    const line = element("li");
    line.append(
      element("code", "", condition.metric),
      element("span", "", ` is ${condition.actualValue} (threshold ${condition.threshold}; ${condition.status})`),
    );
    list.append(line);
  }
  card.append(list);
  return card;
}

function openIssuesView() {
  const card = element("div", "detail-card");
  card.append(element("h3", "", "Open issues"));
  const list = element("ul", "finding-list");
  for (const issue of OPEN_ISSUES) {
    const where = issue.line === undefined ? issue.file : `${issue.file}:${issue.line}`;
    const line = element("li");
    const head = element("div", "issue-head");
    head.append(
      element("code", "", where),
      element("span", "severity", `${issue.severity} · ${issue.rule}`),
    );
    line.append(head, element("p", "", issue.message));
    list.append(line);
  }
  card.append(list);
  return card;
}

function engineerNextView() {
  const card = element("div", "detail-card next");
  card.append(
    element("h3", "", "What the Engineer does next"),
    element("p", "", "The Engineer fixes every failed condition and open issue, commits the changes, and sends the patch back to Tirion. Tirion then reruns the Reviewer retests and SonarQube checks before You merge opens."),
  );
  return card;
}

function sentBackDetails() {
  const grid = element("div", "verdict-grid");
  grid.append(failedConditionsView(), openIssuesView(), engineerNextView());
  return grid;
}

function renderState(key) {
  const state = STATES[key];
  if (!state || key === currentKey) return;
  const animate = currentKey !== undefined;
  currentKey = key;
  for (const button of buttons) {
    button.setAttribute("aria-pressed", String(button.dataset.state === key));
  }
  const chip = element("mark", "", state.chip);
  chip.prepend(icon(key));
  const head = element("div", "verdict-head");
  head.append(
    chip,
    element("h2", "", state.heading),
    element("p", "verdict-lead", state.lead),
  );
  const parts = [head];
  if (state.note) parts.push(element("p", "verdict-note", state.note));
  if (key === "sent-back") parts.push(sentBackDetails());
  verdict.className = `verdict ${state.tone}`;
  verdict.replaceChildren(...parts);
  updateFlow(state.steps, animate);
  if (animate) easeIn(verdict);
}

buildFlow();
for (const button of buttons) {
  button.prepend(icon(button.dataset.state));
  button.addEventListener("click", () => renderState(button.dataset.state));
}
renderState("passed");
