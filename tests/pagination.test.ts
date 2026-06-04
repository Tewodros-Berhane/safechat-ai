import { describe, expect, it } from "vitest";
import { parsePaginationParams } from "@/lib/pagination";

describe("parsePaginationParams", () => {
  it("uses default limit and ignores invalid cursor", () => {
    const params = new URLSearchParams({ cursor: "nope" });
    const result = parsePaginationParams(params, 25);
    expect(result).toEqual({ limit: 25, cursor: undefined });
  });

  it("caps limit to the maximum and accepts numeric cursor", () => {
    const params = new URLSearchParams({ limit: "500", cursor: "42" });
    const result = parsePaginationParams(params, 10);
    expect(result).toEqual({ limit: 100, cursor: 42 });
  });

  it.each([
    ["0"],
    ["-1"],
    ["2.5"],
    ["Infinity"],
    ["NaN"],
    ["not-a-number"],
    [""],
  ])("falls back to the default limit for invalid limit %s", (limit) => {
    const params = new URLSearchParams({ limit });
    const result = parsePaginationParams(params, 25);
    expect(result).toEqual({ limit: 25, cursor: undefined });
  });

  it("caps a valid default limit to the maximum", () => {
    const result = parsePaginationParams(new URLSearchParams(), 500);
    expect(result).toEqual({ limit: 100, cursor: undefined });
  });

  it.each([
    ["0"],
    ["-10"],
    ["42.5"],
    ["Infinity"],
    ["NaN"],
    ["abc"],
    [""],
  ])("drops invalid cursor %s", (cursor) => {
    const params = new URLSearchParams({ cursor });
    const result = parsePaginationParams(params, 10);
    expect(result).toEqual({ limit: 10, cursor: undefined });
  });

  it("falls back safely when the default limit is invalid", () => {
    const result = parsePaginationParams(new URLSearchParams(), 0);
    expect(result).toEqual({ limit: 100, cursor: undefined });
  });
});
