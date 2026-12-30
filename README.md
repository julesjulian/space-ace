# Space Ace Online

Two-player Space Ace on Cloudflare (free plan). One Worker serves the game and relays the match.

Working on the code, by hand or with an AI agent? Start with [AGENTS.md](AGENTS.md). To build a map, see [docs/maps.md](docs/maps.md).

## Deploy

Cloudflare Workers Builds is connected to this repo: every push to `main` builds and deploys automatically with `npx wrangler deploy`. The Worker name in Cloudflare must stay `space-ace`, matching `name` in `wrangler.toml`.

Open the game's URL on your phone, tap "Play a friend online", then share the invite link.

## Your country

The first time someone opens the game in a browser, it asks which country they race for before showing the menu. Nothing is preselected. Someone who follows an invite link is asked before the join screen, and the race waits for them. Players from before this question who never picked a country are asked once too. Change it later under **Settings**.

## Learning to fly

After the country question, a new player is offered a short tutorial: catch three circles, one at a time, land, then race a slow bot to three circles. It has its own small cave and explains the controls the player has. On a touch screen it first shows the three ways to steer, and lets you switch between them in the cave. A crash starts again from the last pad and keeps what's done, and a line says what went wrong or cheers you up. The lines are in `public/tutorial.js`. Someone who skips it finds it as the first line of the menu. Once it's finished, and for people who played before it existed, it's further down, above Settings. Whoever follows an invite link or a link to a race goes straight there and finds the tutorial in the menu later.

The browser remembers this as `sa_tutorial`, which is `new` or `done`.

## Touch controls

The default is **Multi-touch**: the left half of the screen thrusts, the right half turns. **Aim stick** and **Slider** are under **Settings**, which explains the one you've chosen, and under **Change Controls** in the in-game menu. Whoever picked one keeps it.

## Training wheels

A new player starts with training wheels on, the largest ones, from the tutorial on. Skipping the tutorial skips them too, until the player opens it after all. Someone who arrives by a link, and so isn't offered the tutorial, has them on. Whoever played before keeps the real game. **Settings** and **Training Wheels** in the in-game menu have four settings: Off, Small, Medium and Large. Each step up weakens gravity and thrust together, makes the circles bigger and slows the bot down. The ship gets wheels beside its wing tips. They collect circles too, and they're bumpers: they push the ship away from a wall it drifts into slowly, the more so the bigger they are. They don't stop a fast crash or one with the nose first. The results don't count for high scores or wins and losses. The numbers are in `public/wheels.js`. On Hadrons the ship flies as usual, since its magnets have to match its push.

The game suggests a step up after eight crashes in a row without a circle, or after two rough losses in a row, and a step down after two wins in a row. Someone who skipped the tutorial is offered the largest ones right away. It only ever asks. After a no, it doesn't bring up larger wheels again until the page reloads.

Against a person, both ships fly as gently as the larger of the two settings says, and each player has their own size of circles. The Room tells both at the start, so a change during a race is for the next one. Such a race counts for neither player's statistics.

The browser remembers the setting as `sa_wheels`. `?wheels=2` in a link tries one out without keeping it.

## The in-game menu

During a race and after it, the square button at the right below the minimap opens the menu, on phones and computers. So does a tap on the minimap itself. The square at the left switches fullscreen, where the browser allows it. On other screens that button is in the bottom right corner. `P` and `M` work too, and so does the browser's Back, which is the Back gesture on Android. Back again closes the menu, and on other screens it leads one step back towards the main menu, where it leaves the page as usual. Inside Telegram, Telegram's own back button does all this, so there's only the fullscreen button below the minimap and tapping the minimap does nothing.

## Racing whoever is around

When someone else has the game open too, a line at the top names their country with a **Race** button. They get **Accept**, and the race starts for both. Challenges expire after 30 seconds. When nobody else is around, nothing shows.

You're visible while you're in the menu or flying alone, not in an online room, on an invite screen or in a hidden tab. Others see only your country and, in Telegram, your first name. Dismissing someone hides them until you reload the page. **Settings → Online** turns the line off and hides you.

## Challenging a friend on a map

After **Play a friend online**, tap **Map: any** in the waiting room to pick the map for your first race. The invite link then names it, as in `?r=ROOM&map=seven-seas`, and your friend sees it before joining. You can also add `&map=` to an invite link by hand, with the map's name in lower case and hyphens for spaces. Without it, or with a name the game doesn't know, the room picks a random map. After the first race, the room carries on as usual.

If you change your mind after sharing the link, what you picked last counts. In Telegram the link is `?startapp=ROOM_seven-seas`.

## Linking straight to a race

`?mode=bot` starts a race against the bot and `?mode=time` a time trial, without going through the menu. Add `&map=` to pick the map, as in `?mode=time&map=seven-seas`. The name is written as in an invite link, and without it, or with one the game doesn't know, you get a random map. This works on preview builds too, so you can link to a new map there.

Someone who hasn't picked a country yet is asked first, then the race starts. Reloading the page starts the linked race again, until you leave for the menu. An invite (`?r=`) wins over `mode`.

## Changing the map during a race

Against a person, **Change Map** in the in-game menu asks the other player first. A line under their score says which map you'd like, and the race goes on until they answer. If they accept, you both start on the new map and the race you left counts for nobody. If they decline, you're told that they'd like to finish the race on this map. You can take the question back, and it expires after 30 seconds. Once a race is over, either player can pick the next map without asking.

## High scores

Every time trial you finish goes into the high scores, so one player can hold all five places, and the map's five best times appear above your result a moment after you finish. While you fly, the map's high score is shown under the score as the time to beat, if it has one. Everyone sees only the country and the time. There are no accounts: each browser has a random ID, which marks your own runs for you and is never shown to anyone else.

**Hall of Fame** in the main menu lists every map with its current record and the country that holds it. Yours are green.

Times come from the player's device, so they can be faked. The Worker refuses anything under 6 seconds and more than 10 submissions a minute from one address. To remove a fake, open [Data Studio](https://developers.cloudflare.com/durable-objects/observability/data-studio/) in the Cloudflare dashboard for the `Ranking` object named `global` and delete its row from `runs` (`map` is the map's seed, `frames` is the time in 1/60 s).

If you change a map's layout, give it a new unique seed, in its file and in `MAPS` in `src/worker.js`. Its high scores and each player's wins and losses on it then start afresh, and tabs still showing the old layout have to reload before they can race online. The old times stay in `runs` under the old seed, where nobody sees them.

## Wins and losses

A moment after a race, a box above the result shows how many you've won and lost on that map, against the bot and against humans. The counts live in the browser, next to the player ID, so they don't follow you to another device and clearing the site's data resets them. In a race against a human, the in-game menu offers **Withdraw** until either player has collected a circle, which calls the race off without counting it. After that it offers **Resign**, a loss for you and a win for your opponent, and leaving through the menu counts as resigning too. When a connection drops, the race counts for neither. Restarting or leaving a race against the bot never counts.

## Browser notifications

While waiting alone in an online room, choose **Notify me when my friend joins** and allow notifications. Switch tabs or apps and keep the lobby open. When your friend joins, click the alert to return to the game. Choose **Turn off** in a waiting lobby to disable alerts for that browser profile.

The existing WebSocket supplies the join event. The tab must stay connected, so closing it or letting the device suspend the game can prevent delivery. Alerts are limited to one per minute in a browser profile. Telegram launches continue to use the bot.

Use HTTPS or localhost. On supported iPhones and iPads, [add the game to the Home Screen](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) and launch it there. If the browser blocks notifications, the lobby and tab title still show when a friend joins.

## Telegram

The game also runs as a Telegram Mini App ([@SpaceAceGameBot](https://t.me/SpaceAceGameBot)). Telegram opens the same URL, and the page loads Telegram's script only when Telegram opened it. Inside Telegram it goes fullscreen on phones, stops a swipe from closing it, uses Telegram's back button, and shows your first name to your opponent.

Online races start when both players are in: whoever joins is ready at once, and whoever was waiting taps "Tap to start the race". With the bot's token set (step 6), a player in Telegram who is waiting gets a message from the bot when their friend joins, with a "▶ Start the race" button that brings them straight back into the room.

Setup, in a chat with [@BotFather](https://t.me/BotFather):

1. `/newbot`: pick a display name and a username ending in `bot`.
2. `/mybots` → your bot → Bot Settings → Configure Mini App → Enable Mini App → send the game's URL.
3. Optional: `/mybots` → your bot → Bot Settings → Menu Button → the same URL, titled `Play`. This puts a Play button next to the message box in the bot's chat.
4. Optional: `/setuserpic` → send `public/telegram-bot-picture.png`.
5. Set `TG_BOT` in `public/game.js` to the bot's username, without the `@`. Invites sent from inside Telegram then look like `https://t.me/<bot>?startapp=ROOM` and open the game in Telegram. Until it's set, they carry the web link.
6. For "your friend joined" messages: in BotFather, `/mybots` → your bot → API Token, and copy it. In the Cloudflare dashboard: Workers & Pages → `space-ace` → Settings → Variables and Secrets → Add → type **Secret**, name `TG_BOT_TOKEN`, paste the token → Deploy. Secrets stay set across deploys. Never commit the token; this repo is public.

The worker only messages a player after checking Telegram's signature on their launch data with the token, and at most once a minute per player. To test locally, put `TG_BOT_TOKEN=…` in `.dev.vars` (ignored by git).

## Test locally

Use Node.js 22.19.0 or newer for the pinned Wrangler release.

    npm ci
    npm run dev

Open [the local game](http://127.0.0.1:8787), choose **Play a friend online**, and open the invite in a private window or another browser profile. Two tabs in the same profile share a player ID, so the second tab takes over the first player's seat. Join in the second window and start the race in the first.

Run the unit tests with `npm test`. They use Node's built-in test runner and need no browser or extra packages.

For the gameplay checks, install Chromium once after `npm ci`, then run the browser suite.

    npx playwright-core install chromium
    npm run test:game

The suite loads the local game files, advances the simulation without waiting for real time, and checks that the bot can finish every map against an idle player.

With `npm run dev` running, use `npm run test:online` in another terminal to exercise joining, scoring, rematching, disconnecting, challenges between strangers, the high scores, and browser notifications with isolated Chromium profiles. The tests mock notification permission and display. Set `WRANGLER_PORT` if you use a port other than 8787.

## How it works

- `public/index.html` registers the maps in order. `public/game.js` handles input, rendering, and the game loop.
- `public/back.js` keeps spare history entries so that the browser's Back stays inside the game.
- `public/country.js` is the list new players pick their country from.
- `public/tutorial.js` holds the tutorial's cave and the text of its steps. The cave isn't in the list of maps, so it has no high scores and never comes up in a race.
- `public/physics.js` simulates flight, gravity, collisions, and respawns. `public/navigation.js` places circles and plans the bot's route. `public/ring-pilot.js` is the bot for accelerator maps (`rings` in the map's options).
- `public/multiplayer.js` manages the WebSocket protocol, round IDs, and opponent movement between updates.
- `public/maps/` holds one file per map. To add a map, give it a unique seed, append its script tag to `index.html`, and append its seed and circle count to `MAPS` in `src/worker.js`. Generated layouts use 13 circles. A map that changes every round has a `vary` option, which builds it from a layout number (see `knossos.js`); online, the room picks the number so that both players fly the same one. Run the unit and browser checks after a change.
- `src/worker.js` runs one Durable Object per invite code. It checks the ordered map seeds before admitting a player, relays ship positions, awards circles, and tracks wins for the current pair. Each round has its own ID so delayed messages cannot affect the next race.
- `public/forms.js` works out which side of the Penrose map a ship is on. That decides the colours and, against an opponent, which circles count.
- `public/map-ask.js` shows the question about a new map during an online race. The Room decides whether an answer still counts.
- `public/wheels.js` holds the training wheels' settings and decides when to suggest a step up or down.
- One `Lobby` Durable Object, also in `src/worker.js`, knows who is free to race and passes challenges between them. An accepted challenge sends both players to a `Room` with a new code. It never shares player IDs, since those reclaim seats in a room. It keeps everything on the sockets and uses no timers, so it can hibernate and stay within the free plan. `public/lobby.js` is the page's side of it.
- One `Ranking` Durable Object keeps the time trial times in its own SQLite table, so there is no separate database to set up. `public/times.js` is the page's side of it.
- Telegram notifications use the same Durable Object binding with a separate object per verified Telegram user to enforce the one-minute cooldown across rooms.

## Credits

The streets, railway tracks and station building in the Nordstadt map come from [OpenStreetMap](https://www.openstreetmap.org/copyright), © OpenStreetMap contributors, under the Open Database License. They were extracted from the [Overture Maps](https://overturemaps.org/) release of December 2026. Settings carries the credit in the game, with a link to the licence.

The lengths of the straights in the Alpe d'Huez map come from OpenStreetMap too, also by way of Overture Maps.
