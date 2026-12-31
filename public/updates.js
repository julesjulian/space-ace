// Reloads a page that's been left open after a new version went live, but only when nothing gets lost.
// can: whether now is such a moment. reload: does it.
const EVERY_MS = 15 * 60000;
const IDLE_MS = 3000; // not under your finger
export function createUpdates({ can, reload }) {
  let mine = null, // the version this page was loaded from
    stale = false,
    checked = -Infinity,
    touched = 0;
  async function check() {
    checked = performance.now();
    try {
      const response = await fetch("/version", { cache: "no-store" });
      const live = response.ok ? await response.text() : "";
      if (!live) return;
      mine ??= live;
      stale = live !== mine;
      sync();
    } catch {
      // Offline. The next check will tell.
    }
  }
  function sync() {
    if (document.hidden) return;
    if (stale) {
      if (can() && performance.now() - touched > IDLE_MS) {
        stale = false;
        reload();
      }
    } else if (performance.now() - checked > EVERY_MS) check();
  }
  for (const type of ["pointerdown", "keydown"])
    window.addEventListener(type, () => (touched = performance.now()), { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) check();
  });
  setInterval(sync, 1000);
  check();
  return { check };
}
