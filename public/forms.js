// On a map with fx.forms (see game.js), the tiles on the player's side are black: 0 for the open tiles, 1 for the wall tiles.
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
