// Training wheels: 0 is the real game, and each step up makes the ship gentler, the circles bigger and the bot slower.
// The pull and the thrust go down together: with less pull alone, people crash as much as ever.
// ease: what's left of the pull and the thrust. reach: how close to a circle's middle you have to get. bot: how fast its
// clock runs. It flies the real game in slow motion, so it gets as far as ever on every map. bump: how hard the wheels push
// the ship away from rock. It stops a slow drift into a wall, not a fast one, and it never helps the nose.
export const WHEELS = [
  { name: "Off", ease: [1, 1], reach: 26, bot: 1, bump: 0 },
  { name: "Small", ease: [0.75, 0.75], reach: 34, bot: 0.8, bump: 0.1 },
  { name: "Medium", ease: [0.5, 0.5], reach: 42, bot: 0.6, bump: 0.14 },
  { name: "Large", ease: [0.35, 0.35], reach: 52, bot: 0.4, bump: 0.18 },
];

// Where the two wheels are on a ship that points right, and their radius. They touch and collect just as they're drawn.
export function wheelSpots(level) {
  const r = 4 + 1.5 * level;
  return level ? [-1, 1].map((side) => ({ x: -16 + r, y: side * (17 + r), r })) : [];
}

const CRASHES = 8, // in a row without a circle: too hard
  ROUGH = 4, // crashes that make a lost race a rough one
  RACES = 2, // that many rough races, or wins, in a row
  MORE = 3; // wins until it asks again, after a no

// Watches how you do when you fly alone or against the bot, and suggests a step up or down. It never changes anything by
// itself: a ship that handles differently each time is hard to learn.
export function createCoach() {
  let level = 0,
    crashes = 0, // since the last circle
    inRace = 0,
    rough = 0,
    won = 0,
    offer = null, // the setting it suggests
    first = 1, // which ones it suggests to someone without any
    enough = false; // you've said no to larger wheels, so it doesn't ask again until the page reloads
  const suggest = (to) => {
    if (WHEELS[to] && !(to > level && enough)) offer = to;
  };
  return {
    get offer() {
      return offer;
    },
    // A race starts, with these wheels. What you didn't answer is off the table. A beginner without any, who has skipped the
    // tutorial, is offered the largest ones.
    start(wheels, beginner = false) {
      first = beginner ? WHEELS.length - 1 : 1;
      if (wheels !== level) crashes = rough = won = 0;
      level = wheels;
      inRace = 0;
      offer = null;
    },
    circle() {
      crashes = 0;
    },
    crash() {
      inRace++;
      if (++crashes < CRASHES) return;
      crashes = 0;
      suggest(level ? level + 1 : first);
    },
    finish(win) {
      offer = null;
      won = win ? won + 1 : 0;
      rough = !win && inRace >= ROUGH ? rough + 1 : 0;
      if (won >= RACES) suggest(level - 1);
      else if (rough >= RACES) suggest(level ? level + 1 : first);
    },
    decline() {
      if (offer > level) enough = true;
      else won = RACES - MORE;
      offer = null;
      crashes = rough = 0;
    },
  };
}
// The suggestion as a line, or null.
export function wheelsLine(level, offer) {
  if (offer == null) return null;
  const { name } = WHEELS[offer],
    text = offer > level ? `Try ${name}? The ship gets gentler.` : offer ? `You're doing well. Ready for ${name}?` : "You're doing well. Ready to take them off?";
  return { kind: "ask", who: "Training wheels", text, go: "Yes", x: "No" };
}
