// The office without WebGL: the drawn crew standing at the same stations.
import { CREW, blob, byId } from "./crew.js";

const SPOTS = {
  foreman: [57, 41], scout: [44, 48], qa: [22, 57], detective: [79, 62], engineer: [48, 58], reviewer: [62, 74], scribe: [26, 72],
};

export class FlatOffice {
  constructor(stage, _view, { onPick }) {
    this.onPick = onPick;
    this.stage = stage;
    this.people = new Map(CREW.map(({ id }) => {
      const [x, y] = SPOTS[id];
      const person = document.createElement("button");
      person.type = "button";
      person.className = "flat-worker";
      person.style.cssText = `left:${x}%;top:${y}%;z-index:${y};--color:${byId[id].color}`;
      const name = document.createElement("span");
      name.textContent = byId[id].name;
      person.append(name, blob(id));
      person.addEventListener("click", () => this.pick(id));
      stage.append(person);
      return [id, person];
    }));
  }

  pick(id) {
    this.onPick(id);
  }

  setActive(active) {
    for (const [id, person] of this.people) person.classList.toggle("busy", id === active);
  }

  say(id, text) {
    const bubble = this.stage.querySelector(".bubble");
    bubble.hidden = !id;
    bubble.textContent = text;
    if (id) bubble.style.cssText = `left:${SPOTS[id][0]}%;top:${SPOTS[id][1] - 24}%`;
  }

  setPlan() {}

  celebrate() {}
}
