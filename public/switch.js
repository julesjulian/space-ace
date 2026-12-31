// fx.switch [x, y, half its width] in mask pixels: a gap that ships fly through, up or down, to reverse the map's field.
// Says whether the ship s has just come out on the other side.
const NEAR = 10, // it has to get this far past the middle, so that hovering there doesn't flick the switch to and fro
  FAR = 200; // further away, it's no longer on its way through
export function throughSwitch([x, y, half], s) {
  const dy = s.y - y * 2,
    was = s.gate;
  if (s.dead || Math.abs(dy) > FAR) s.gate = 0;
  else if (Math.abs(dy) > NEAR) s.gate = Math.sign(dy);
  return !!was && !!s.gate && was !== s.gate && Math.abs(s.x - x * 2) < half * 2;
}
