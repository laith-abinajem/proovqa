// The API tab's table order: by any column, either way.

import type { ApiEndpoint } from "./api.js";

/** Answers that were errors (4xx or 5xx). */
export const failed = (e: ApiEndpoint) =>
  Object.entries(e.statuses)
    .filter(([s]) => Number(s) >= 400)
    .reduce((n, [, c]) => n + c, 0);

export type SortKey = "path" | "calls" | "errors" | "p50" | "p95" | "fields";

const VALUE: Record<SortKey, (e: ApiEndpoint) => number | string | null> = {
  path: (e) => `${e.path} ${e.method}`,
  calls: (e) => e.calls,
  errors: failed,
  p50: (e) => e.p50,
  p95: (e) => e.p95,
  fields: (e) => Object.keys(e.shape).length,
};

/** A sorted copy. An endpoint with no time (nothing answered) goes last in either direction. */
export function sortEndpoints(
  list: ApiEndpoint[],
  key: SortKey,
  desc: boolean,
): ApiEndpoint[] {
  const value = VALUE[key];
  return [...list].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    const c =
      typeof x === "string" ? x.localeCompare(y as string) : x - (y as number);
    return desc ? -c : c;
  });
}
