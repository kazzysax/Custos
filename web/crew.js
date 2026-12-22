// The seven crew members, drawn by hand as SVG. One silhouette and one colour each.
const SVG = "http://www.w3.org/2000/svg";

export const CREW = [
  { id: "foreman", name: "Foreman", verb: "Plan", color: "#e2744a", dark: "#a8452a", job: "Runs the shift and hands out the work", hands: "Gives every pass to Scout", checked: "The ledger records each decision" },
  { id: "scout", name: "Scout", verb: "Read", color: "#43b5a0", dark: "#1f7a6b", job: "Reads the day's commits and flags the risky ones", hands: "Gives the commit list to QA", checked: "QA tests every commit, risky or not" },
  { id: "qa", name: "QA", verb: "Test", color: "#6fa8ee", dark: "#3567b0", job: "Type-checks and tests every commit, several times", hands: "Gives the results to Detective", checked: "Reruns separate broken from flaky" },
  { id: "detective", name: "Detective", verb: "Trace", color: "#a98be8", dark: "#6a4db3", job: "Names the exact commit that broke something", hands: "Gives a ticket to Engineer", checked: "Every ticket carries its evidence" },
  { id: "engineer", name: "Engineer", verb: "Fix", color: "#f0c24b", dark: "#b0801a", job: "Writes the work order, and Tirion makes the change", hands: "Gives the patch to Reviewer", checked: "Reviewer can send it back" },
  { id: "reviewer", name: "Reviewer", verb: "Review", color: "#ea7f9f", dark: "#b0466a", job: "Retests each patch and rejects anything that hides the problem", hands: "Gives verified fixes to Scribe", checked: "You decide what gets merged" },
  { id: "scribe", name: "Scribe", verb: "Report", color: "#f1e7d4", dark: "#b9a583", job: "Writes the morning report", hands: "Leaves the report on your desk", checked: "Every number comes from the ledger" },
];

export const byId = Object.fromEntries(CREW.map((member) => [member.id, member]));

// Each body stands on y=150 in a 120 by 156 box. `face` is where the eyes sit.
const SHAPES = {
  foreman: { body: "M60 22C92 22 104 40 101 58C99 70 92 75 88 80C98 92 100 112 94 130C90 146 78 150 60 150C42 150 30 146 26 130C20 112 22 92 32 80C28 75 21 70 19 58C16 40 28 22 60 22Z", face: 52 },
  scout: { body: "M60 150C34 150 24 136 25 112C26 84 36 62 46 44C50 36 47 22 58 12C64 7 70 10 69 17C68 25 73 36 78 46C90 66 95 86 95 112C96 136 86 150 60 150Z", face: 82 },
  qa: { body: "M34 34C44 24 76 24 86 34C98 46 99 74 99 98C99 132 94 150 60 150C26 150 21 132 21 98C21 74 22 46 34 34Z", face: 66 },
  detective: { body: "M60 28C84 28 91 46 91 62C91 74 97 84 101 104C106 134 92 150 60 150C28 150 14 134 19 104C23 84 29 74 29 62C29 46 36 28 60 28Z", face: 62 },
  engineer: { body: "M60 48C94 48 106 78 106 104C106 134 90 150 60 150C30 150 14 134 14 104C14 78 26 48 60 48Z", face: 88 },
  reviewer: { body: "M44 40C36 30 36 12 45 11C54 10 55 26 56 35L64 35C65 26 66 10 75 11C84 12 84 30 76 40C94 48 101 72 101 100C101 134 88 150 60 150C32 150 19 134 19 100C19 72 26 48 44 40Z", face: 74 },
  scribe: { body: "M60 18C80 18 87 34 87 54C87 72 94 88 96 110C98 138 84 150 60 150C36 150 22 138 24 110C26 88 33 72 33 54C33 34 40 18 60 18Z", face: 54 },
};

const PROPS = {
  foreman: '<path d="M30 33C32 10 88 10 90 33Z" fill="#f7d774"/><path d="M24 33H96" stroke="#e2b94a" stroke-width="6" stroke-linecap="round"/><path d="M60 14V30" stroke="#e2b94a" stroke-width="5" stroke-linecap="round"/>',
  scout: '<g transform="translate(60 112)"><rect x="-21" y="-10" width="18" height="20" rx="7" fill="#23464a"/><rect x="3" y="-10" width="18" height="20" rx="7" fill="#23464a"/><rect x="-5" y="-5" width="10" height="7" fill="#23464a"/><circle cx="-12" cy="8" r="6" fill="#bfeee4"/><circle cx="12" cy="8" r="6" fill="#bfeee4"/></g>',
  qa: '<g transform="translate(90 104) rotate(14)"><path d="M-6 -20H6M-4 -20V-6L-12 14Q-13 20 -6 20H6Q13 20 12 14L4 -6V-20" fill="#eef6ff" stroke="#fff" stroke-width="3" stroke-linejoin="round"/><path d="M-8 6L-11 14Q-12 18 -6 18H6Q12 18 11 14L8 6Z" fill="#57d08d"/></g>',
  detective: '<g transform="translate(92 100) rotate(-24)"><path d="M0 12V32" stroke="#5b3b22" stroke-width="7" stroke-linecap="round"/><circle r="14" fill="#eaf4ff" fill-opacity=".75" stroke="#f3d37a" stroke-width="5"/><path d="M-7 -4Q-4 -9 2 -9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/></g>',
  engineer: '<g transform="translate(98 104) rotate(28)"><path d="M0 -6V28" stroke="#6b7690" stroke-width="8" stroke-linecap="round"/><path d="M-10 -22A12 12 0 1 0 10 -22L5 -14H-5Z" fill="#8f9ab5"/></g>',
  reviewer: '<g fill="none" stroke="#5e2740" stroke-width="3.5"><circle cx="47" cy="74" r="11" fill="#fff" fill-opacity=".28"/><circle cx="73" cy="74" r="11" fill="#fff" fill-opacity=".28"/><path d="M58 73H62"/></g>',
  scribe: '<g transform="translate(60 112)"><rect x="-22" y="-14" width="44" height="30" rx="4" fill="#5a6fc4"/><path d="M0 -14V16" stroke="#fff" stroke-opacity=".5" stroke-width="2"/><path d="M-16 -5H-6M-16 2H-6M6 -5H16M6 2H16" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/></g>',
};

let serial = 0;

/** Returns an SVG string for one crew member, sized by its container. */
export function blobMarkup(id) {
  const { color, dark } = byId[id];
  const { body, face } = SHAPES[id];
  serial += 1;
  const fill = `clay-${id}-${serial}`;
  return `<defs>
      <radialGradient id="${fill}" cx=".36" cy=".24" r=".9"><stop offset="0" stop-color="#fff" stop-opacity=".62"/><stop offset=".3" stop-color="#fff" stop-opacity=".1"/><stop offset=".62" stop-color="${dark}" stop-opacity=".06"/><stop offset="1" stop-color="${dark}" stop-opacity=".82"/></radialGradient>
    </defs>
    <ellipse class="shadow" cx="60" cy="150" rx="42" ry="6" fill="#0b0a20" opacity=".3"/>
    <g class="figure">
      <ellipse cx="44" cy="148" rx="13" ry="7" fill="${dark}"/><ellipse cx="76" cy="148" rx="13" ry="7" fill="${dark}"/>
      <path d="${body}" fill="${color}"/><path d="${body}" fill="url(#${fill})"/>
      <g class="eyes" fill="#1c1730"><ellipse cx="47" cy="${face}" rx="4" ry="5.4"/><ellipse cx="73" cy="${face}" rx="4" ry="5.4"/><circle cx="48.4" cy="${face - 2}" r="1.4" fill="#fff"/><circle cx="74.4" cy="${face - 2}" r="1.4" fill="#fff"/></g>
      <path d="M55 ${face + 10}Q60 ${face + 14} 65 ${face + 10}" stroke="#1c1730" stroke-width="2.4" fill="none" stroke-linecap="round"/>
      <g fill="#ff6f6f" opacity=".24"><ellipse cx="37" cy="${face + 9}" rx="6" ry="3.6"/><ellipse cx="83" cy="${face + 9}" rx="6" ry="3.6"/></g>
      ${PROPS[id]}
    </g>`;
}

export function blob(id) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 120 158");
  svg.setAttribute("class", `blob blob-${id}`);
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = blobMarkup(id);
  return svg;
}

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The rendered picture of one crew member. */
export function portrait(id) {
  const picture = element("img", "portrait");
  Object.assign(picture, { src: `/crew-${id}.webp`, alt: "", width: 520, height: 640 });
  return picture;
}

/** Reads from the office. The shift goes in a header, so its name never becomes part of the address. */
export async function load(path, shift) {
  const response = await fetch(path, shift ? { headers: { "x-shift": shift } } : {});
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "Could not reach the office");
  return body;
}

/** Gives the office an order. The header proves it comes from this page and not from another site. */
export async function send(path, order) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", "x-custos": "office" },
    body: JSON.stringify(order),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "The office did not answer");
  return body;
}

export function clock(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}
