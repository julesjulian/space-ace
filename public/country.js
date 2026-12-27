// The question a new player gets before the menu: which country do you race for? Nothing is preselected, because a
// guess from the browser's language is mostly the US or Germany, and most people would just confirm it.

// "Åland Islands" is found by "aland".
export const plain = (s) =>
  String(s)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();

// list: [{ code, name, also }], also being other names to find it by. Those where a word starts with the query,
// names that start with it first. Otherwise the order stays.
export function findCountries(list, query) {
  const q = plain(query);
  if (!q) return list;
  const score = ({ name, also = [] }) => {
    const names = [name, ...also].map(plain);
    if (names.includes(q)) return 0;
    if (names.some((n) => n.startsWith(q))) return 1;
    return names.some((n) => (" " + n).includes(" " + q)) ? 2 : 3;
  };
  return list
    .map((c) => [score(c), c])
    .filter(([s]) => s < 3)
    .sort((a, b) => a[0] - b[0])
    .map(([, c]) => c);
}

export function createCountryPicker(el, { countries, touch, onPick }) {
  const input = el.querySelector("input"),
    box = el.querySelector("ul"),
    note = el.querySelector("p"),
    none = el.querySelector("output");
  const rows = new Map(
    countries.map((c) => {
      const li = document.createElement("li");
      li.id = "country-" + c.code;
      li.setAttribute("role", "option");
      li.textContent = c.name;
      li.addEventListener("click", () => onPick(c.code));
      return [c.code, li];
    }),
  );
  let shown = [],
    active = -1,
    open = false;

  function mark(i) {
    rows.get(shown[active]?.code)?.setAttribute("aria-selected", "false");
    active = i;
    const li = rows.get(shown[active]?.code);
    if (li) {
      li.setAttribute("aria-selected", "true");
      li.scrollIntoView({ block: "nearest" });
      input.setAttribute("aria-activedescendant", li.id);
    } else input.removeAttribute("aria-activedescendant");
  }
  function filter() {
    mark(-1);
    shown = findCountries(countries, input.value);
    box.replaceChildren(...shown.map((c) => rows.get(c.code)));
    box.scrollTop = 0;
    none.textContent = shown.length ? "" : "No country found";
    // Enter takes the best match, but only once you've typed something.
    if (plain(input.value) && shown.length) mark(0);
  }
  input.addEventListener("input", filter);
  el.addEventListener("keydown", (e) => {
    e.stopPropagation(); // the game listens on the window, and the Enter that picks a country mustn't start a race
    if (e.isComposing) return;
    if (e.code == "ArrowDown" || e.code == "ArrowUp") {
      e.preventDefault();
      const n = shown.length;
      if (n) mark(e.code == "ArrowDown" ? (active + 1) % n : (Math.max(active, 0) + n - 1) % n);
    } else if (e.key == "Enter") {
      e.preventDefault();
      if (!e.repeat && shown[active]) onPick(shown[active].code);
    } else if (e.code == "Escape") {
      input.value = "";
      filter();
    }
  });

  // Stay above a phone's on-screen keyboard.
  function place() {
    const v = window.visualViewport;
    if (!open || !v) return;
    el.style.top = v.offsetTop + "px";
    el.style.height = v.height + "px";
  }
  window.visualViewport?.addEventListener("resize", place);
  window.visualViewport?.addEventListener("scroll", place);

  return {
    focus: () => input.focus(),
    // Runs every frame.
    sync(on, text) {
      if (note.textContent !== text) note.textContent = text;
      if (on === open) return;
      open = on;
      el.hidden = !on;
      if (!on) return input.blur();
      place();
      input.value = "";
      filter();
      if (!touch) input.focus(); // on a phone the keyboard would cover half the list
    },
  };
}
