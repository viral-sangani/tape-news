import type { FunctionReturnType } from "convex/server";
import type { api } from "@convex/_generated/api";

export type Story = FunctionReturnType<typeof api.app.feed>[number];
export type DipGroup = FunctionReturnType<typeof api.app.dips>[number];
export type Detail = NonNullable<FunctionReturnType<typeof api.app.detail>>;

export const PERIODS = ["24H", "3D", "7D", "1M"] as const;
export type Period = (typeof PERIODS)[number];

export const CHART_RANGES = ["24H", "3D", "7D", "1M", "6M", "1Y", "3Y", "All"] as const;
export type ChartRange = (typeof CHART_RANGES)[number];
