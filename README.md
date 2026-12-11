<img src="assets/icon.svg" width="64" height="64" alt="">

# tape

A mobile-first PWA for US stock news. Each card is an AI-written summary of one event affecting one stock. A Dips list shows the Solana stock tokens from xStocks and Backpack, and a detail screen shows each stock.

```
Dips  ←  Feed  →  Detail
```

- **Feed.** Drag up or down for the next story. Swipe right for Dips and left for the stock's detail screen. The feed remembers which stories you have read.
- **News alerts.** Tap the bell to enable alerts and choose the minimum severity. Tape sends qualifying stories as soon as they are ready.
- **Dips.** One row per company, sorted by the biggest drop over 24H, 3D, 7D or 1M. Tap a row to see each token, then tap through to that company's news.
- **Detail.** Price, a chart with ranges from 24H to All, returns, why it's moving, Yahoo key stats, the stock's Solana tokens, and a coverage list with links to the original articles and filings.

## Stack

- Next.js 16 with the App Router, Tailwind v4, shadcn/ui on Base UI, and motion
- Convex for the database, live queries, crons and actions
- Data sources:
  - News: Alpaca and Yahoo in rotation, with SEC EDGAR filings when a contact email is set
  - Quotes, daily closes and key stats: Yahoo Finance via `yahoo-finance2`
  - Token prices: Jupiter Price and Tokens APIs
  - Token list: xStocks public API
  - Fallbacks: Finnhub for key stats and logos, Massive (formerly Polygon) for daily closes
- AI: any model on the gateway set by `LLM_MODEL`. Claude models use the Anthropic SDK and other models use the OpenAI-compatible API.

## Run it

```sh
npm install
npx convex dev          # pushes functions and watches convex/
npm run dev             # http://localhost:3000
```

Convex is self-hosted on the team's experiments-server: `tape` is production
(`https://tape.convex.trytitan.xyz`) and `tape-dev` is development. `.env.local`
points `npx convex dev` at `tape-dev`; release to production with
`npx convex deploy --env-file .env.convex-prod`. Each file holds
`CONVEX_SELF_HOSTED_URL` and `CONVEX_SELF_HOSTED_ADMIN_KEY`; run
`convex-project info <name>` on the server to get them.

Set Convex environment variables with `npx convex env set NAME value`:

| Name | Purpose |
|---|---|
| `LLM_BASE_URL` | Model gateway base URL |
| `LLM_API_KEY` | Gateway key |
| `LLM_MODEL` | For example `claude-sonnet-5-5` or `gpt-6.1-terra` |
| `LLM_FALLBACK_MODEL` | Optional. Comma-separated models tried in order when the primary is unavailable, for example `gpt-6.2-sol,gpt-6.1-terra` |
| `JUPITER_API_KEY` | Optional. Without it, the keyless lite API is used |
| `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY` | Optional. Adds Alpaca to the Yahoo news rotation |
| `FINNHUB_API_KEY` | Optional. Logos and the key stats fallback |
| `MASSIVE_API_KEY` | Optional. Daily closes fallback |
| `SEC_CONTACT_EMAIL` | Optional. Contact address for the EDGAR request header |
| `TAPE_CRONS_ENABLED` | Set to `false` to suspend scheduled work on a deployment |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Deployment-specific Web Push keys generated with `npx web-push generate-vapid-keys` |
| `VAPID_SUBJECT` | HTTPS URL for the site or a `mailto:` contact |

On first run, `npx convex run market:syncUniverse` loads the token list. A daily cron keeps it current.

The alert bell appears when all three VAPID settings are present. On iOS, add Tape to your Home Screen and launch it from there before enabling alerts. Tape starts delivery as soon as a story meets the device's selected severity.

## Background jobs (`convex/crons.ts`)

| Every | Job |
|---|---|
| 1 min | Token prices from Jupiter |
| 2 min | Stock quotes from Yahoo |
| 5 min | Daily closes for the next 15 stocks in rotation |
| 30 s | Check the next six stocks for news and filings |
| 1 min | Recover pending Web Push deliveries |
| 24 h | Token list: xStocks and Backpack tokens with at least $10k liquidity |
