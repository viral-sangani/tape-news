import type { env as GeneratedEnv } from "../_generated/server";

/**
 * Deployment settings for "use node" files. The generated `env` holds the `process.env` object
 * from when the module loaded. The self-hosted Node runtime gives each call a new one, so a
 * setting changed with `npx convex env set` would only reach Node actions after the next deploy.
 * This reads the current object on every access.
 */
export const env = new Proxy({} as typeof GeneratedEnv, {
  get: (_target, name) => (typeof name === "string" ? process.env[name] : undefined),
});
