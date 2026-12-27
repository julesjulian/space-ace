// Your wins and losses against the bot and against other people. They're counted in this browser only: without accounts, a
// player is just a random ID kept in the same place, so a copy on the server would be lost along with it.
const KEY = "sa_record";
const count = (n) => (Number.isInteger(n) && n > 0 ? n : 0);
export function createRecord(store) {
  // Read afresh each time, so that two open tabs add up instead of overwriting each other.
  function read() {
    let r;
    try {
      r = JSON.parse(store.get(KEY));
    } catch {}
    const pair = (p) => [count(p?.[0]), count(p?.[1])];
    return { bot: pair(r?.bot), humans: pair(r?.humans) }; // each [won, lost]
  }
  let data = read();
  return {
    get data() {
      return data;
    },
    add(foe, won) {
      data = read();
      data[foe][won ? 0 : 1]++;
      store.set(KEY, JSON.stringify(data));
    },
  };
}
