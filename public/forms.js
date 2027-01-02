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
// The stripes on the crossings, as polygons: chevrons that point straight at the two edges where tiles of the given kind begin.
// Each edge has the half of the tile between it and the short diagonal to itself. width is that of a stripe and of the space up
// to the next one.
export function arrows({ tiles }, kind, width) {
  const SLOPE = 0.8, // how far the arms lean back
    ARM = 150; // longer than any tile
  return exits({ tiles }).flatMap((list, k) => {
    const p = tiles[2][k],
      [x, y] = middle(p),
      corners = [0, 2, 4, 6].map((i) => [p[i], p[i + 1]]),
      far = ([X, Y]) => Math.hypot(X - x, Y - y),
      blunt = Math.min(...corners.map(far)) + 1;
    return list
      .filter(([, side]) => side === kind)
      .flatMap(([[a, b, c, d]]) => {
        const sharp = far([a, b]) > blunt ? [a, b] : [c, d],
          half = corners.filter((q) => far(q) < blunt || Math.hypot(q[0] - sharp[0], q[1] - sharp[1]) < 1),
          flat = far([a, b]) > blunt ? [c, d] : [a, b],
          long = Math.hypot(c - a, d - b),
          ex = (sharp[0] - flat[0]) / long, // along the edge, to the sharp corner
          ey = (sharp[1] - flat[1]) / long,
          sign = Math.sign((flat[0] - x) * -ey + (flat[1] - y) * ex),
          tipX = flat[0] + ex * 0.35 * long, // where on the edge they point to
          tipY = flat[1] + ey * 0.35 * long,
          at = (p, q) => [tipX + ex * q - ey * sign * p, tipY + ey * q + ex * sign * p],
          back = ARM * SLOPE,
          // A stripe's middle runs through the middle of the tile, so that the stripes of both halves meet.
          first = (tipX - x) * ey * sign - (tipY - y) * ex * sign + SLOPE * Math.abs((x - tipX) * ex + (y - tipY) * ey) + width / 2,
          shapes = [];
        for (let tip = first + 2 * width * Math.ceil(back / 2 / width); tip > -long; tip -= 2 * width) {
          const shape = [at(tip, 0), at(tip - back, ARM), at(tip - back - width, ARM), at(tip - width, 0), at(tip - back - width, -ARM), at(tip - back, -ARM)];
          const seen = clip(shape, half);
          if (seen.length > 2) shapes.push(seen.flat());
        }
        return shapes;
      });
  });
}
// The part of a polygon that is inside a convex one, both as lists of [x, y].
function clip(shape, area) {
  const [cx, cy] = [0, 1].map((i) => area.reduce((sum, p) => sum + p[i], 0) / area.length);
  area.forEach(([a, b], i) => {
    const [c, d] = area[(i + 1) % area.length],
      side = ([x, y]) => (c - a) * (y - b) - (d - b) * (x - a),
      sign = Math.sign(side([cx, cy]));
    shape = shape.flatMap((p, j) => {
      const q = shape[(j + 1) % shape.length],
        e = side(p) * sign,
        f = side(q) * sign,
        kept = e >= 0 ? [p] : [];
      if (e >= 0 !== f >= 0) kept.push([p[0] + ((q[0] - p[0]) * e) / (e - f), p[1] + ((q[1] - p[1]) * e) / (e - f)]);
      return kept;
    });
  });
  return shape;
}
