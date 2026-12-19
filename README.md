# Space Ace Online

Two-player Space Ace on Cloudflare (free plan). One Worker serves the game and relays the match.

## Deploy

Cloudflare Workers Builds is connected to this repo: every push to `main` builds and deploys automatically with `npx wrangler deploy`. The Worker name in Cloudflare must stay `space-ace`, matching `name` in `wrangler.toml`.

Open the game's URL on your phone, tap "Play a friend online", then share the invite link.

## Test locally

Needs Node.js 18+.

    npm install
    npx wrangler dev        # http://127.0.0.1:8787, open it in two browser tabs

## How it works

- `public/index.html`: the whole game. Maps are generated from a map number, so both phones build the same cave.
- `src/worker.js`: one Durable Object per invite code. It relays ship positions and decides who touched each circle first.
