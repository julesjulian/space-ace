# Space Ace Online

Two-player Space Ace on Cloudflare (free plan). One Worker serves the game and relays the match.

## Deploy

Cloudflare Workers Builds is connected to this repo: every push to `main` builds and deploys automatically with `npx wrangler deploy`. The Worker name in Cloudflare must stay `space-ace`, matching `name` in `wrangler.toml`.

Open the game's URL on your phone, tap "Play a friend online", then share the invite link.

## Telegram

The game also runs as a Telegram Mini App. There's no bot server: Telegram opens the same URL, and the page loads Telegram's script only when Telegram opened it. Inside Telegram it goes fullscreen on phones, stops a swipe from closing it, uses Telegram's back button and haptics, and shows your first name to your opponent.

Setup, in a chat with [@BotFather](https://t.me/BotFather):

1. `/newbot`: pick a display name and a username ending in `bot`.
2. `/mybots` → your bot → Bot Settings → Configure Mini App → Enable Mini App → send the game's URL.
3. Optional: `/mybots` → your bot → Bot Settings → Menu Button → the same URL, titled `Play`. This puts a Play button next to the message box in the bot's chat.
4. Optional: `/setuserpic` → send `public/telegram-bot-picture.png`.
5. Set `TG_BOT` in `public/index.html` to the bot's username, without the `@`. Invites sent from inside Telegram then look like `https://t.me/<bot>?startapp=ROOM` and open the game in Telegram. Until it's set, they carry the web link.

## Test locally

Needs Node.js 18+.

    npm install
    npx wrangler dev        # http://127.0.0.1:8787, open it in two browser tabs

## How it works

- `public/index.html`: the whole game. Maps are generated from a map number, so both phones build the same cave.
- `src/worker.js`: one Durable Object per invite code. It relays ship positions and decides who touched each circle first.
