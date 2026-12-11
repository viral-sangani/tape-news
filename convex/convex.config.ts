import { defineApp } from "convex/server";
import { v } from "convex/values";

const app = defineApp({
  env: {
    // Model gateway (OpenAI- and Anthropic-compatible). See README.
    LLM_BASE_URL: v.optional(v.string()),
    LLM_API_KEY: v.optional(v.string()),
    // e.g. "claude-sonnet-5-5" or "gpt-6.1-terra"
    LLM_MODEL: v.optional(v.string()),
    // Models tried in order when LLM_MODEL is unavailable, e.g. "gpt-6.2-sol,gpt-6.1-terra"
    LLM_FALLBACK_MODEL: v.optional(v.string()),
    OPENROUTER_API_KEY: v.optional(v.string()),
    JEV_MODE: v.optional(v.union(v.literal("shadow"), v.literal("active"))),
    // Optional Jupiter developer-portal key. Without it, the keyless lite API is used.
    JUPITER_API_KEY: v.optional(v.string()),
    // Alpaca news. Yahoo is checked independently.
    ALPACA_KEY_ID: v.optional(v.string()),
    ALPACA_SECRET_KEY: v.optional(v.string()),
    // Fallbacks: key stats (Finnhub) and daily closes (Massive, ex-Polygon).
    FINNHUB_API_KEY: v.optional(v.string()),
    MASSIVE_API_KEY: v.optional(v.string()),
    SEC_CONTACT_EMAIL: v.optional(v.string()),
    TAPE_CRONS_ENABLED: v.optional(v.string()),
    VAPID_SUBJECT: v.optional(v.string()),
    VAPID_PUBLIC_KEY: v.optional(v.string()),
    VAPID_PRIVATE_KEY: v.optional(v.string()),
  },
});

export default app;
