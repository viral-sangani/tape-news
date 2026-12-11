<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read
`convex/_generated/ai/guidelines.md` first** for important guidelines on
how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running
`npx convex ai-files install`.

<!-- convex-ai-end -->

## Tape releases

Deploy verified app changes to Tape production by default. The user has
authorized routine releases to Convex `tape` and Vercel `tape-news`
(`news.thefriday.xyz`). Hold the release if the user asks to wait.

Convex is self-hosted on the team's experiments-server (`convex-project` there
manages it). `npx convex dev` targets `tape-dev` through `.env.local`, which
keeps scheduled jobs off (`TAPE_CRONS_ENABLED=false`). Release functions to
prod with `npx convex deploy --env-file .env.convex-prod`. Both files are
gitignored and hold admin keys; get a key on the server with
`convex-project key tape`.

In `"use node"` files, import `env` from `./lib/nodeEnv`, not
`./_generated/server`. The self-hosted Node runtime gives each call a new
`process.env`, so the generated `env` would keep the values from the last
deploy and ignore `npx convex env set` until the next one.
