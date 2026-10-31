import { describe, expect, it } from "vitest";
import type { ApiEndpoint } from "./api.js";
import { failed, sortEndpoints } from "./api-sort.js";

const ep = (path: string, o: Partial<ApiEndpoint> = {}): ApiEndpoint => ({
  key: path,
  method: "GET",
  host: "a.test",
  path,
  query: [],
  calls: 1,
  statuses: { "200": 1 },
  p50: 100,
  p95: 200,
  pages: [],
  roles: [],
  contentType: "application/json",
  shape: {},
  sample: path,
  withCookies: false,
  ...o,
});

describe("sorting the API table", () => {
  const list = [
    ep("/b", { calls: 5, p95: 1900 }),
    ep("/a", { calls: 9, p95: 300, statuses: { "200": 2, "500": 3 } }),
    ep("/c", { calls: 1, p95: null, p50: null }),
  ];
  const paths = (k: Parameters<typeof sortEndpoints>[1], desc: boolean) =>
    sortEndpoints(list, k, desc).map((e) => e.path);

  it("by slowest first, and fastest first; no time is always last", () => {
    expect(paths("p95", true)).toEqual(["/b", "/a", "/c"]);
    expect(paths("p95", false)).toEqual(["/a", "/b", "/c"]);
  });

  it("by calls, errors and name", () => {
    expect(paths("calls", true)).toEqual(["/a", "/b", "/c"]);
    expect(paths("errors", true)[0]).toBe("/a");
    expect(paths("path", false)).toEqual(["/a", "/b", "/c"]);
    expect(failed(list[1]!)).toBe(3);
  });

  it("leaves the given list as it was", () => {
    sortEndpoints(list, "path", false);
    expect(list.map((e) => e.path)).toEqual(["/b", "/a", "/c"]);
  });
});
