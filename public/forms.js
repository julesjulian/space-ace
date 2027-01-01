// On a map with fx.forms (see game.js), a ship's side is 0 in the open tiles and 1 in the wall tiles.
// polygons are [x, y, x, y, ...] in mask pixels, half of the world's.
const inside = (polygon, x, y) => {
  let odd = false;
  for (let i = 0, j = polygon.length - 2; i < polygon.length; j = i, i += 2)
    if (
      polygon[i + 1] > y !== polygon[j + 1] > y &&
      x < ((polygon[j] - polygon[i]) * (y - polygon[i + 1])) / (polygon[j + 1] - polygon[i + 1]) + polygon[i]
    )
      odd = !odd;
  return odd;
};
export const inCrossing = ({ tiles }, { x, y }) => tiles[2].some((p) => inside(p, x / 2, y / 2));
// In a crossing, it's the side that the ship's nose points at, so the colours are right before it gets there.
export function sideOf({ tiles }, ship) {
  let x = ship.x / 2,
    y = ship.y / 2;
  const crossing = tiles[2].find((p) => inside(p, x, y));
  while (crossing && inside(crossing, x, y)) {
    x += Math.cos(ship.a) * 2;
    y += Math.sin(ship.a) * 2;
  }
  return tiles[1].some((p) => inside(p, x, y)) ? 1 : 0;
}

// Against an opponent, the side that doesn't count is wall. After a turn, the crossings lead only to the black side for LOCK
// frames. Otherwise, flying back and forth there could crash the opponent again and again.
export const LOCK = 10 * 60;
// Which tile a ship is in: { kind, i }, or undefined on the line between two.
export function tileAt({ tiles }, { x, y }) {
  for (const kind of [0, 1, 2]) {
    const i = tiles[kind].findIndex((p) => inside(p, x / 2, y / 2));
    if (i >= 0) return { kind, i };
  }
}
const middle = (p) => [(p[0] + p[4]) / 2, (p[1] + p[5]) / 2];
const edges = (p) => [0, 2, 4, 6].map((i) => [p[i], p[i + 1], p[(i + 2) % 8], p[(i + 3) % 8]]);
const shared = (p, q) =>
  edges(p).find(([a, b, c, d]) => edges(q).some(([A, B, C, D]) => Math.hypot(a + c - A - C, b + d - B - D) < 4));
// Which tiles of a side border on each crossing, as [edge, kind, i].
export const exits = ({ tiles }) =>
  tiles[2].map((p) => [0, 1].flatMap((kind) => tiles[kind].map((q, i) => [shared(p, q), kind, i]).filter(([edge]) => edge)));
// For the trial where a side turns to wall one tile after the other: when each tile does, in frames after the turn. It begins
// with the ones farthest from a crossing and ends next to them, slowly enough to fly ahead of it. way has the next point to fly to
// from each tile on the way out.
export function closing({ tiles }, first, last) {
  const way = [[], []];
  const far = [0, 1].map((kind) => {
    const far = tiles[kind].map(() => Infinity);
    const queue = tiles[2].map((p) => [p, 0]);
    while (queue.length) {
      const [p, d] = queue.shift();
      tiles[kind].forEach((q, i) => {
        const edge = shared(p, q);
        if (!edge) return;
        const [x, y] = middle(p),
          [X, Y] = middle(q),
          [mx, my] = middle([edge[0], edge[1], 0, 0, edge[2], edge[3]]),
          there = d + Math.hypot(mx - x, my - y) + Math.hypot(X - mx, Y - my);
        if (there < far[i] - 1e-6) {
          far[i] = there;
          // Just beyond the edge, so that it still points ahead when the ship gets there.
          way[kind][i] = { x: 2 * (mx + (mx - X) * 0.3), y: 2 * (my + (my - Y) * 0.3) };
          queue.push([q, there]);
        }
      });
    }
    return far;
  });
  const most = Math.max(...far.flat());
  return { at: far.map((list) => list.map((d) => Math.round(last - ((last - first) * d) / most))), way };
}
