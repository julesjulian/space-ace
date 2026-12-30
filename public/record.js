// Your wins and losses against the bot and against other people, per map. They're counted in this browser only: without
// accounts, a player is just a random ID kept in the same place, so a copy on the server would be lost along with it.
// The totals came first, and races from then can't be assigned to a map. They're still counted, but not shown. The maps
// have an entry of their own, because a tab still running the older version rewrites the totals' one.
const TOTALS = "sa_record",
  PER_MAP = "sa_record_maps"; // under each map's seed, like the high scores
const count = (n) => (Number.isInteger(n) && n > 0 ? n : 0);
const pair = (p) => [count(p?.[0]), count(p?.[1])];
const both = (r) => ({ bot: pair(r?.bot), humans: pair(r?.humans) }); // each [won, lost]
export function createRecord(store) {
  // Read afresh each time, so that two open tabs add up instead of overwriting each other.
  function read(key) {
    try {
      const r = JSON.parse(store.get(key));
      if (r && typeof r == "object") return r;
    } catch {}
    return {};
  }
  return {
    on: (seed) => both(read(PER_MAP)[seed]),
    add(seed, foe, won) {
      const totals = both(read(TOTALS)),
        maps = read(PER_MAP),
        here = both(maps[seed]);
      for (const r of [totals, here]) r[foe][won ? 0 : 1]++;
      store.set(TOTALS, JSON.stringify(totals));
      store.set(PER_MAP, JSON.stringify({ ...maps, [seed]: here }));
    },
  };
}
