// The time trial highscores: asks the Worker for a map's best times, and sends in each run you finish.
// Without a connection it stays empty, and the game carries on as if it weren't there.
export function createTimes({ pid, country, fetch = globalThis.fetch.bind(globalThis) }) {
  let map = null, // seed of the map the ranking is for
    data = null, // { top: [{ c, f, you, now }], rank, c, f }: country and frames, best first; the rest is your latest run
    asked = 0;
  // Only the latest answer counts: an earlier one may arrive late, for a map you've already left.
  async function ask(seed, options) {
    const id = ++asked;
    if (seed !== map) data = null;
    map = seed;
    try {
      const r = await fetch("/times?map=" + seed, { signal: AbortSignal.timeout(8000), ...options });
      if (!r.ok) return;
      const d = await r.json();
      if (id === asked) data = d;
    } catch {}
  }
  return {
    get data() {
      return data;
    },
    load: (seed) => ask(seed),
    submit: (seed, frames) => ask(seed, { method: "POST", body: JSON.stringify({ pid, c: country(), f: frames }) }),
  };
}

// The lines to show: the top times, and the run you've just flown below them if it isn't among them.
export function rankingRows(data) {
  if (!data) return [];
  const rows = data.top.map((t, i) => ({ rank: i + 1, c: t.c, f: t.f, you: !!t.you, now: !!t.now }));
  if (data.rank > rows.length) rows.push({ rank: data.rank, c: data.c, f: data.f, you: true, now: true });
  return rows;
}
