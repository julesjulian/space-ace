# Space Ace Online

Two-player Space Ace on Cloudflare (free plan). One Worker serves the game and relays the match.

## Deploy (needs a computer with Node.js 18+ from nodejs.org)

    cd space-ace-online
    npm install
    npx wrangler login      # opens a browser; log in to the Cloudflare account
    npx wrangler deploy     # prints https://space-ace.<your-name>.workers.dev

Open that URL on your phone, tap "Play a friend online", then share the invite link.

## Test locally

    npx wrangler dev        # http://127.0.0.1:8787, open it in two browser tabs

## How it works
- public/index.html  the whole game (maps are generated from a map number, so both phones build the same cave)
- src/worker.js      one Durable Object per invite code: relays ship positions, decides who touched each circle first
# space-ace
