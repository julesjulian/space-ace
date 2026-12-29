// During a race against a person, a new map takes both of you. The Room passes the question on and has the last word;
// this keeps track of where it stands and shows it in the same kind of line as a challenge from the lobby.
import { createLine } from "./lobby.js";

const ASK_MS = 30000; // the Room forgets the question after the same time
const NOTE_MS = 6000;

// asker and asking: the name of the map one of you would like. note: what became of your question.
export function mapLine({ who, asker, asking, note, current }) {
  if (asker) return { kind: "ask", who, text: asker === current ? "wants to restart this map" : `wants to switch to ${asker}`, go: "Accept", x: "Decline" };
  if (asking) return { kind: "wait", who, text: asking === current ? "has been asked to restart this map…" : `has been asked to switch to ${asking}…`, go: "", x: "Cancel" };
  if (note) return { kind: "note", who, text: note, go: "", x: "" };
  return null;
}

export function createMapAsk(el, { names, send, who, current, place }) {
  const [go, x] = el.querySelectorAll("button"),
    show = createLine(el);
  let ask = null, // { i: the map, mine: whether you asked }
    note = "",
    timer = 0;

  function set(next, text = "") {
    clearTimeout(timer);
    ask = next;
    note = text;
    if (ask) timer = setTimeout(() => set(null, ask.mine ? "didn\u2019t answer" : ""), ASK_MS);
    else if (note) timer = setTimeout(() => set(null), NOTE_MS);
    render();
  }
  function render() {
    const name = ask && names[ask.i];
    const line = mapLine({ who: who(), asker: !ask?.mine && name, asking: ask?.mine && name, note, current: current() });
    show(line, line && place());
  }

  go.addEventListener("click", () => {
    go.blur(); // Space is thrust, so it mustn't press this button again
    if (ask && !ask.mine) send({ t: "mapyes", i: ask.i });
  });
  x.addEventListener("click", () => {
    x.blur();
    if (!ask) return;
    send(ask.mine ? { t: "mapoff" } : { t: "mapno", i: ask.i });
    set(null);
  });
  // Keep the keyboard on the game when the line is clicked.
  el.addEventListener("pointerdown", (e) => e.preventDefault());

  return {
    asked: (i, mine) => set({ i, mine }),
    declined: () => ask?.mine && set(null, "would like to finish the race on this map"),
    // A new race, a result, a withdrawn question or a lost opponent: nothing left to answer.
    clear: () => (ask || note) && set(null),
    render,
  };
}
