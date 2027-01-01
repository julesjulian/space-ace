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

// Against an opponent, whoever is on the side that doesn't count has this many frames to get to a crossing, or crashes. That's too
// short from some corners, so after a crash, a ship gets longer: the bot needs up to 11 seconds.
export const AWAY = 5 * 60;
export const AGAIN = 15 * 60;
