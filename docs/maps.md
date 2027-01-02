# Building a map

A map is one file in `public/maps/` that draws a cave and sets a few options. The game makes the walls, landing pads, minimap and bot route from it.

## Steps

1. Create `public/maps/<name>.js` with one `addMap` call.
2. Add its script tag to `public/index.html`, after the last map.
3. Add `[seed, number of circles]` to the end of `MAPS` in `src/worker.js`. With no `circ` option, the number is 13.
4. Run `npm test` and `npm run test:game`. The second lets the bot fly every map and fails if it can't win within six minutes.
5. Look at it in the browser, and fly it. `?mode=time&map=<name>` opens it directly, with the name in lower case and hyphens for spaces. Take a screenshot of the whole map and of the view in flight.

Always add at the end, because online rooms pick maps by position. The game's own list is alphabetical anyway. Once a new map is live, tabs that were already open have to reload before they can race online.

## The file

```js
// Example: two caves joined by a tunnel.
addMap("Example", [200, 1, [500, 1300], (P, C, K, S, Z, R, Q, O, D) => {
  R(200, 700, 600, 700);          // left cave, with a flat floor for the start pad
  R(1200, 700, 600, 700);         // right cave
  P(140, 700, 1000, 1300, 1000);  // tunnel between them
  K(60, 1500, 1050);              // a boulder in the right cave
}, { seed: 700001, pads: 1, circ: [[300, 850], [1000, 1000], [1650, 850]] }]);
```

The five entries are:

1. **Hue**, 0 to 360, for the walls.
2. **Coloured?** 1, or 0 for grey.
3. **Start**, `[x, y]` in open space. The start pad goes on the first rock below it, at most 400 away.
4. **Draw**, which gets the drawing functions below.
5. **Options**, which must include `seed`.

## Drawing

The grid is 2016 x 2016, with y pointing down. It starts as solid rock, and later shapes cover earlier ones. Everything outside the grid is rock, unless the map wraps around.

| Function | Draws |
| --- | --- |
| `P(width, x, y, x, y, …)` | A tunnel along these points |
| `C(r, x, y)` | An open, rough-edged disc |
| `K(r, x, y)` | A solid, rough-edged disc |
| `S(width, x, y, r0, r1, turns)` | A spiral tunnel from radius `r0` to `r1` |
| `R(x, y, w, h)` | An open rectangle |
| `Z(x, y, w, h)` | A solid rectangle |
| `Q(open, x, y, x, y, …)` | A polygon, open if the first argument is 1 and solid if 0 |
| `O(open, r, x, y)` | An octagon |
| `D(x, y)` | Nothing. Marks a spot above which a landing pad may go |

The points of `P` and `S` and the centres of `C` count as `D` spots too.

For scale: the ship is about 20 long on this grid, and a phone shows about 300 across its short side. Tunnels are usually about 120 wide, and tight ones 50 to 70.

The drawing has to come out the same on every device, or online players would fly different maps. Never use `Math.random()`. For random detail, write a small generator with a fixed seed inside the file, as `antigravity.js` does. A map that should differ from round to round uses `vary`.

## Options

| Option | Effect | Example |
| --- | --- | --- |
| `seed` | Required and unique. Fixes the rough edges, random pads and generated circles, and identifies the map in high scores and win counts | all |
| `circ` | Circle positions, `[[x, y], …]`. An odd number, at least 3. Without it, 13 are placed at random | `fjords.js` |
| `alone` | Other circle positions for a time trial, any number of them. Against an opponent, `circ` counts | `42.js` |
| `pads` | How many landing pads to aim for, 4 by default | `breath.js` |
| `stops` | Spots for extra pads | `alhambra.js` |
| `padgap` | How far apart pads have to be, 350 by default | `alpe-dhuez.js` |
| `climb` | The way from the start to the finish, `[x, y, x, y, …]`. After a crash, a ship starts again from the last pad it came past on the way, without having landed there. Only that pad shows | `alpe-dhuez.js` |
| `padw` | Half the width of a pad, 35 by default | `alhambra.js` |
| `sides` | Pads on straight, vertical walls, where ships stand sideways: `[[x, y, half, side], …]` with the wall's `x`, the middle and half the length of the pad, and `side` 1 if the ship stands to the right of the wall, or -1 | `monopoles.js` |
| `grip` | Pads that catch a ship at any speed, as long as it leans no more than this, in radians. Elsewhere it's 0.35, and the ship has to be slow | `monopoles.js` |
| `wide` | The first pad covers the whole flat floor it's on | `swirl.js` |
| `extendPads: false` | Leaves the ground beside a pad as drawn | `all-hallows.js` |
| `mirror` | Copies the left half to the right, about x = 1000. List the circles on both sides yourself | `castle.js` |
| `duo` | On a mirrored map, the players start on opposite pads | `alhambra.js` |
| `rag` | Roughens all walls, or those in a box `[x0, y0, x1, y1]` | `throne-room.js` |
| `air` | Start floating at the start point. The only pads are those in `stops` and `sides` | `galaxy.js` |
| `heading` | With `air`, the direction the ship points at the start, in radians | `hadrons.js` |
| `thrust` | Engine strength, 0.13 by default. Gravity is 0.03 | `hadrons.js` |
| `inv` | Gravity points up, and pads hang from the rock above | `antigravity.js` |
| `radial` | Gravity towards a point, `[x, y, strength, radius]`. Crash debris vanishes within the radius | `galaxy.js` |
| `spin` | Gravity away from a point, as in a spinning wheel, `[x, y, w2]`. The pull is `w2` times the distance in world coordinates: zero at the centre, strongest at the edge | `broken-spoke.js` |
| `field` | Any other force, as a function of `x` and `y` on this grid that returns the pull `[x, y]`. The bot stays away from where it's nearly as strong as the engine | `monopoles.js` |
| `rings` | A particle accelerator, with its own bot. See `physics.js` | `hadrons.js` |
| `wrap` | East and west edges meet, and the top edge is the North Pole | `seven-seas.js` |
| `torus` | All opposite edges meet | `galaxy.js` |
| `tile` | The pattern is drawn on beyond the edge, which is still a wall. Shapes drawn with `P`, `Q` and `O` may reach past the edge, so a map can also draw its own surroundings there | `alhambra.js`, `nordstadt.js` |
| `dim` | Quieter walls, and a minimap with bigger dots and no outlines. For a busy map. Avoid hues near 50 all the same: pads get lost, and dark yellow looks green | `nordstadt.js` |
| `vary` | A function that builds the map from a layout number, for a map that's different every round. See below | `knossos.js` |
| `forms` | Open tiles and wall tiles that ships can both ride through, with thin walls between them and striped crossings. See below | `penrose.js` |
| `fission` | Ships split, and what splits off is grey and belongs to nobody. See below | `fission.js` |
| `thin` | For walls only a few pixels thick. The bot sees them thicker, since it looks for walls only every few pixels | `monopoles.js` |
| `fineGrid` | With `circ`, a finer grid for the bot in narrow bends | `virtual-photon.js` |

A new option also goes into `allowedOptions` in `test/maps.test.mjs`, with a test of what it does. New physics belongs in `physics.js`, behind an option, so that the other maps stay as they are. `gravAt()` is the place for a new kind of gravity: ships, debris and the bot all use it.

Small changes in the pull matter a lot. On Broken Spoke, with the normal thrust of 0.13, a pull of 0.05 at the rim was too easy to escape and 0.09 was too strong. It has 0.07.

### Riding through walls

On a map with `forms`, ships fly through open tiles and wall tiles alike. What stops them is the edge between the two, and the crossings are tiles that are open on all sides.

The colours depend on where the player is, in flight and on the minimap: the kind of tile you're in is black, and the other one has the wall colour. In a crossing, the side that the ship's nose points at is black (`forms.js`). Against an opponent, the world is the same for both: whoever flies out of a crossing turns the side they get to black, and only the circles there are shown and count. The other player can fly on through the purple, and turns it back at any crossing. Online, the Room keeps track of the side. The bot weighs the way to a circle that counts now against the detour through a crossing to a closer one. The pattern goes on outside in much darker tiles that nobody can reach. The minimap shows only the part of the grid that the map fills, with plain dark grey around it. So you can always see which circles are on your side. A crossing is striped in black and the wall colour. The end of the map has the same line as the walls. Faint grey lines show the edges between tiles in the wall colour. What's black is plain.

`forms` is `{ tiles, walls, rim, around }`. `tiles` holds three lists of polygons: the open tiles, the wall tiles and the crossings. The others are lists of lines `[x, y, x, y]`: `walls` along the edges that stop you, and `rim` along the end of the map. `around` holds two lists of polygons outside the map, which are only for show: the second is a little lighter.

- Draw the tiles as open, then `walls` and `rim` as solid, 4 wide. They're the only thing a ship can hit, so physics needs nothing special. The bot gets thicker ones, since it looks for walls only every few pixels.
- On Penrose, a tile's colour has nothing to do with its shape, so change the lists of middles in `penrose.js` to recolour it. The crossing on the right of the star is the only way out of it, and every crossing touches both colours.
- Pads leave the tile below them as it is, and can't stand on the edge of a crossing.

### Grey ships

With `fission`, ships split when they touch each other, when they collect a circle, and now and then by themselves. A player keeps one ship and respawns as usual: what splits off is a grey ship, which belongs to nobody, flies about more or less at random and splits in the same way. A circle that a grey ship collects counts for nobody and turns up somewhere else. When a player crashes, two grey ships bounce off the wall there. Grey ships that crash are gone. Touching knocks nobody off course: ships fly through each other, as on every map.

`fission` is `{ gap, rush, rods }`. It needs `air` and a pad in `stops`. Against an opponent, the players start `gap` to each side of the start point and fly at each other with speed `rush`, so they'll probably touch. After a crash, and in a time trial, they launch from the first pad. `rods` are control rods, as `[x, y, width, height]`: draw them as solid too. They have their own colour, and a player who crashes there makes no grey ships. Otherwise they're walls like any other.

- `fission.js` has the numbers: how often ships split, how many grey ones there can be, and how they fly. Without a goal they hardly ever hit a circle, so some of them head for one nearby, always about as many.
- There can be 1024 of them. Then only players still make new ones, and for each, one that nobody sees disappears. With so many, the work and the messages are kept small. Each one steers only every few frames, looks along its outline only near a wall (`open` in `physics.js`), and isn't drawn off the screen. Each message has only some of them, packed into a few characters.
- On the minimap, each one blinks every two seconds on average, under the circles. If they all showed at once, they'd hide the circles.
- Chance plays a part, in high scores too.

### A map that's different every round

`vary(layout)` gets a whole number and returns the complete five-entry map. Every new round, restarts included, gets a new number. Online, the Room picks it and sends it to both players.

- The same number must always give the same map. Use it to seed your generator, and base the layout on whole numbers, since browsers can round functions like `Math.sin()` differently.
- Keep the seed and the number of circles the same in every layout. The whole map shares one list of high scores.
- Every circle must be reachable in every layout, and all layouts should take about as much flying, or a lucky one wins the high score. `knossos.js` works out the effort for each maze and rejects those that are off.
- `addMap` still needs one fixed version, such as `vary(314159)`, for code that only looks at the list of maps.
- Test many layouts, as the Knossos test in `test/maps.test.mjs` does. `npm run test:game` also lets the bot fly eight of them.

## What makes a good map

These are rules of thumb. Break one now and then if the map is better for it.

- **One clear idea.** Each map is a place or a thing you recognise on the minimap: an ocean, a pumpkin, a molecule. Name it after that.
- **The same look as the others.** One wall colour, black space, yellow pads. A new idea should show in the shape and the physics, not in new graphics.
- **Tight spots a person can really fly.** Squeezing through a gap can make a map, as three of the circles in Seven Seas show. But a gap that's wide enough for the ship isn't always possible to fly, because gravity limits which way the ship can point. To hold its height it has to thrust upwards, so it can't fly a straight line sideways: it sinks, or it bobs up and down with its nose up. A narrow level passage is therefore much harder than a narrow vertical one, and needs more height than the ship's own size suggests. Think through how a player would fly each tight spot, with that map's gravity, and try it.
- **Circles that pull players through the whole map,** with a real choice of order. Whoever gets more than half wins a race, and a time trial takes all of them (or all of `alone`). Maps with a long way round do well with 5 to 9.
- **Dangers have a reason.** If the walls are already hard enough, leave out rocks.

The bot finishing shows that a map can be flown, not that it's fun or fair. For unusual physics, also try a simulated pilot that reacts slowly and makes mistakes, and compare its crashes with those on existing maps. A planner that looks ahead makes everything seem easy.

If the usual bot can't handle a map's physics, the map needs its own, as `ring-pilot.js` is for `rings`.

## Changing a map that's live

Moving walls or circles, or changing the physics, makes the old high scores unfair. Give the map a new unique seed, in its file and in `MAPS`. Its high scores and win counts then start from zero, so ask the owner first. A change of colour or of the pattern beyond the edge doesn't need one.
