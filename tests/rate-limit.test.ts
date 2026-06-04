import { describe, expect, it } from "vitest";
import { getClientIp } from "@/lib/rate-limit";

describe("getClientIp", () => {
  it("uses the first x-forwarded-for value when multiple IPs are present", () => {
    const headers = new Headers({
      "x-forwarded-for": "203.0.113.10, 198.51.100.20, 192.0.2.30",
    });

    expect(getClientIp(headers)).toBe("203.0.113.10");
  });

  it("uses x-real-ip when x-forwarded-for is missing", () => {
    const headers = new Headers({
      "x-real-ip": "198.51.100.7",
    });

    expect(getClientIp(headers)).toBe("198.51.100.7");
  });

  it("supports plain header objects", () => {
    expect(
      getClientIp({
        "x-forwarded-for": ["192.0.2.44, 192.0.2.45"],
      })
    ).toBe("192.0.2.44");
  });

  it("returns unknown when headers are missing", () => {
    expect(getClientIp()).toBe("unknown");
    expect(getClientIp(null)).toBe("unknown");
  });

  it("returns unknown for blank header values", () => {
    expect(getClientIp(new Headers({ "x-forwarded-for": "   " }))).toBe("unknown");
    expect(getClientIp({ "x-real-ip": "   " })).toBe("unknown");
  });

  it("returns unknown for malformed comma-separated values with no first IP", () => {
    expect(getClientIp(new Headers({ "x-forwarded-for": " , 203.0.113.10" }))).toBe(
      "unknown"
    );
  });
});
