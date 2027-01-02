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
// Where a ship goes that is in the wall after a turn: to the middle of the nearest tile of the other kind. Between equally near
// ones, it's the one whose middle is closer. In world coordinates, like the ship.
export function refuge({ tiles }, kind, { x, y }) {
  x /= 2;
  y /= 2;
  const toEdge = ([a, b, c, d]) => {
    const t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2)));
    return Math.hypot(a + t * (c - a) - x, b + t * (d - b) - y);
  };
  let best;
  for (const p of tiles[kind]) {
    const [mx, my] = middle(p),
      near = Math.min(...edges(p).map(toEdge)),
      far = Math.hypot(mx - x, my - y);
    if (!best || near < best.near - 0.5 || (near < best.near + 0.5 && far < best.far)) best = { near, far, x: mx * 2, y: my * 2 };
  }
  return { x: best.x, y: best.y };
}
