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
});
