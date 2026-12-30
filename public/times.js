// The time trial high scores: asks the Worker for a map's best times, or every map's record and the medal table, and sends in each run you finish.
// Without a connection it stays empty, and the game carries on as if it weren't there.
export function createTimes({ pid, country, fetch = globalThis.fetch.bind(globalThis) }) {
  let map = null, // seed of the map the ranking is for
    data = null, // { top: [{ c, f, you, now }] }: country and frames, best first; you marks your own runs, now the latest
    asked = 0,
    records = null, // the record on every map that has one, by seed: { c, f, you }
    medals = null, // [{ c, g, s, b }]: each country's gold, silver and bronze, best first
    failed = false;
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
    get records() {
      return records;
    },
    get medals() {
      return medals;
    },
    get failed() {
      return failed;
    },
    // Until the answer is here, and if none comes, the last one stays.
    async loadFame() {
      failed = false;
      try {
        const r = await fetch("/times?pid=" + pid, { signal: AbortSignal.timeout(8000) });
        if (!r.ok) throw new Error(r.status);
        ({ records, medals } = await r.json());
      } catch {
        failed = true;
      }
    },
    submit: (seed, frames) => ask(seed, { method: "POST", body: JSON.stringify({ pid, c: country(), f: frames }) }),
  };
}
