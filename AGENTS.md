# Working on Space Ace

Space Ace is a browser game: fly a small ship through a cave and collect circles before your opponent does. You race a bot, a person online, or the clock. It's plain JavaScript on a canvas, served by one Cloudflare Worker, with no framework and no build step.

- [README.md](README.md) describes what each feature does, how to run and test the game, and what each file is for. Read the section on the feature you're changing.
- [docs/maps.md](docs/maps.md) explains how to build a map. Read it before adding or changing one.

## Before you push

- **Every push to `main` goes live.** Work on a branch, and merge only when the owner says so.
- The repository is public. Never commit secrets or anything personal.
- Cloudflare builds a preview of every other branch, with its own rooms, lobby and high scores. On a pull request, its comment has the link.
- Each preview takes three of the 100 Durable Object classes on Cloudflare's free plan. If a branch build fails although `npx wrangler deploy --dry-run` works, there may be too many old previews. Cloudflare removes a preview, with its high scores, when its branch is deleted on GitHub. If one is left over, the owner can run `npx wrangler preview delete --name <branch>`.
- Once the owner has said yes, merge through a pull request, not by pushing to `main`. GitHub can then delete the branch by itself, which it does only for merged pull requests. If the branch is still there afterwards, delete it or ask the owner to.
- A new Durable Object class needs a binding and a migration in `wrangler.toml`, and the same binding under `[previews]`, or branch builds fail. Cloudflare can't roll back past a migration, so undo such a release with a new commit.

## Tests

| Command | Covers | Needs |
| --- | --- | --- |
| `npm test` | Map files, game logic, Worker | Nothing beyond Node |
| `npm run test:game` | Every map in a real browser: pads, camera, and whether the bot can win. Clicks in the in-game menu | Chromium |
| `npm run test:online` | Country question, tutorial, rooms, lobby, high scores, notifications | Chromium, and `npm run dev` running |

Run the first two after any change to the game or a map, and the third after a change to the Worker or anything online.

- If Playwright can't download Chromium but Chrome is installed, copy the check to a temporary file inside `checks/`, pass `executablePath` to `chromium.launch()` there, and delete the copy afterwards.
- A new browser profile gets the country question before the menu. Set `sa_country` in `localStorage` first if your check goes through the menu.
- The checks stop `requestAnimationFrame` and call `update()` and `draw()`, exported by `game.js`, so races run faster than real time. Do the same in new ones.

## How the code fits together

- The simulation runs at a fixed 60 steps a second, and times are counted in those frames. Keep game logic in `update()`, not `draw()`.
- World coordinates are twice the map's: maps are drawn on a 2016 x 2016 grid, and ships fly in 4032 x 4032. `physics.js` and `navigation.js` convert map options to world coordinates.
- `state` in `game.js` says which screen you're on (`welcome`, `steer`, `menu`, `fame`, `settings`, `join`, `lobby`, `play`, `over`), and `mode` is `bot`, `time`, `online` or `learn` (the tutorial). Check a change in all of them. They share most code, but the rules differ.
- Online, each phone simulates its own ship. The Room decides who got a circle, who won and which map is next. Wait for its answer instead of deciding on the page.
- Messages about a race carry its round ID (`rid`), and the Room ignores those from an earlier round.
- Maps are known by position in online messages, by seed in high scores and win counts, and by name in links (`mapSlug()`), so renaming a map breaks links to it. The order in `index.html` and in `MAPS` in `src/worker.js` must match.
- `?mode=bot&map=seven-seas` or `?mode=time&map=seven-seas` opens a map directly. Use it to try a map, and give the owner such a link to the preview when you've built one.
- `sa_pid` in `localStorage` is the player's random ID. It reclaims a seat in a room, so never send it to another player.
- Never list a private room's invite code anywhere.
- The Lobby has no timers, so that it can sleep and stay within Cloudflare's free plan. Keep it that way.

## What fits the game

These are the owner's decisions so far. Follow them unless asked to change one.

**Look**

- Titles, results and buttons use the arcade font, Audiowide. Small text on the canvas is Georgia. `txt()` picks by size.
- Boxes are dark, slightly rounded and thinly outlined, as in `resultBox()`. Touch buttons are round and glow. Reuse these styles.
- On a map with `forms` (Penrose), black is the area that counts and the other one is purple, on the minimap too. Crossings are whole tiles striped in both, without a third colour and without walls, so you fly straight through. Flying alone, the side that the ship's nose points at in a crossing is black. Against an opponent, there's one world for both: flying out of a crossing turns the side you get to black. The other side turns to wall one tile after the other, from the farthest to the ones at the crossings, within 13 seconds. Whoever is there sees yellow arrows to the way out. If they don't get out in time, they crash and start again on the nearest pad on the black side. In a crossing, you're safe. Circles count until their tile is wall, and are faint after that. While a crossing is open, yellow arrows lead from it into the purple. Until the last tile has turned, crossings are plain black and nobody can turn the world again, or flying back and forth could crash the opponent forever. A turn sends out a wave in the colour of the player who caused it. Black and purple meet in the same thin edge as on other maps. Faint grey lines show the tiles in the purple areas only, and the pattern goes on outside the map in much darker tiles.
- Arrow keys move the way things are laid out on the screen: left and right change columns, and tabs switch only once you've reached them.
- Keyboard keys are drawn as outlined keycaps wherever a text names one. Write `[Ctrl]` or `[←]` and draw the line with `keyTxt()`.
- Yellow (`#ffdc3c`) marks pads and what matters right now. Green (`#7dff9a`) is you, purple (`#b79bff`) is the opponent.
- On a map with `climb` (Alpe d'Huez), only the pad you'd start again from after a crash shows, in the usual yellow. The others are invisible.
- During a race, the menu and fullscreen buttons are squares below the minimap, in the map's colours and with its outline, one at each end. Without fullscreen (iPhones), the menu button is alone. One tap on it or on the minimap opens the menu. The browser's Back opens and closes the menu too.
- On phones, nothing may cover the middle of the screen during a race.
- The ship is always at the centre of the screen, at the map's edges too. The view never stops at an edge; you see what lies beyond.

**Behaviour**

- Don't explain what players can find out by flying. No new hints or markings for a map's physics unless the owner agrees.
- The tutorial teaches the controls, braking, landing and how to win, and nothing about particular maps. It comes first in the menu until a new player has finished it, then above Settings. The main menu has no instructions, and the settings explain only the controls you've chosen.
- Show something only when it's useful. With nobody else online there's no lobby, and a run outside the top five gets no line.
- No accounts, names or sign-ups. Others see only your country. High scores show only country and time.
- The time trial has one time to beat, the map's high score. There's no personal best next to it.
- The Hall of Fame opens on the records, where picking a map starts a time trial on it. The medal table is its second tab, by country only, since the same people play on several devices but pick the same country on each. Every one of a map's three fastest runs counts, even if they're all from one country.
- Words match the mode: a time trial has Restart, since a rematch takes an opponent.
- After a race in any mode, the result shows at once, the table after 1.5 seconds and the buttons after 3.
- Only finished races count. Restarting or leaving a bot race is never a loss. Against a person, leaving is free until the first circle and a resignation after that. A lost connection counts for nobody.
- Against a person, changing the map during a race needs their yes, and the race they leave counts for nobody. A no is worded kindly and the race goes on.
- New defaults don't override what a player has picked.

## Style

- Avoid new dependencies. The game itself has none.
- Comments say why, in plain sentences. The text in the game is just as plain and short.
- Match the file you're in. Map files are compact, the rest is formatted normally.
- When a change alters what players see or how the code fits together, update the README, this file or the map guide in the same branch.
