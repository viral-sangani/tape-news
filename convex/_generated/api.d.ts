/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as ai from "../ai.js";
import type * as alertDelivery from "../alertDelivery.js";
import type * as alerts from "../alerts.js";
import type * as app from "../app.js";
import type * as crons from "../crons.js";
import type * as data from "../data.js";
import type * as jobs from "../jobs.js";
import type * as lib_alpacaOvernight from "../lib/alpacaOvernight.js";
import type * as lib_deadline from "../lib/deadline.js";
import type * as lib_events from "../lib/events.js";
import type * as lib_jev from "../lib/jev.js";
import type * as lib_marketSessions from "../lib/marketSessions.js";
import type * as lib_newsClassification from "../lib/newsClassification.js";
import type * as lib_nodeEnv from "../lib/nodeEnv.js";
import type * as lib_page from "../lib/page.js";
import type * as lib_returns from "../lib/returns.js";
import type * as lib_sec from "../lib/sec.js";
import type * as lib_splits from "../lib/splits.js";
import type * as lib_text from "../lib/text.js";
import type * as lib_yahoo from "../lib/yahoo.js";
import type * as market from "../market.js";
import type * as news from "../news.js";
import type * as newsData from "../newsData.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  ai: typeof ai;
  alertDelivery: typeof alertDelivery;
  alerts: typeof alerts;
  app: typeof app;
  crons: typeof crons;
  data: typeof data;
  jobs: typeof jobs;
  "lib/alpacaOvernight": typeof lib_alpacaOvernight;
  "lib/deadline": typeof lib_deadline;
  "lib/events": typeof lib_events;
  "lib/jev": typeof lib_jev;
  "lib/marketSessions": typeof lib_marketSessions;
  "lib/newsClassification": typeof lib_newsClassification;
  "lib/nodeEnv": typeof lib_nodeEnv;
  "lib/page": typeof lib_page;
  "lib/returns": typeof lib_returns;
  "lib/sec": typeof lib_sec;
  "lib/splits": typeof lib_splits;
  "lib/text": typeof lib_text;
  "lib/yahoo": typeof lib_yahoo;
  market: typeof market;
  news: typeof news;
  newsData: typeof newsData;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
