// Lets the browser's Back (on Android, the system gesture) act inside the game instead of closing it. While there's
// something to go back from, the page keeps two spare history entries. Back uses one up, and the next touch or key
// replaces it. There are two so that Back twice in a row works too: Chrome skips entries added without a touch or key.
export function createBack({ wanted, back, history = window.history, target = window }) {
  const SPARE = 2,
    here = () => history.state?.spare || 0;
  let at = here(), // after a reload, the entries are still there
    leaving = false,
    link = null; // the address to show from now on
  function arm() {
    if (leaving || !wanted()) return;
    while (at < SPARE) history.pushState({ spare: ++at }, "");
  }
  for (const type of ["pointerup", "keydown"]) target.addEventListener(type, arm);
  target.addEventListener("popstate", () => {
    const before = at;
    at = here();
    if (link != null) history.replaceState(history.state, "", link);
    if (leaving) leaving = false;
    else if (at < before && wanted()) back();
  });
  return {
    // Runs every frame: in the main menu, drop the spare entries, so that Back leaves the game at once.
    sync() {
      if (!at || leaving || wanted()) return;
      leaving = true;
      history.go(-at);
    },
    // Forgets what a link opened, in the spare entries and the first one, so that a reload stays in the menu.
    forgetLink(url) {
      link = url;
      history.replaceState(history.state, "", url);
    },
  };
}
