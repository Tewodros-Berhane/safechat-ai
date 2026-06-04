import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPresenceInfo } from "@/lib/presence";

describe("getPresenceInfo", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-04T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("hides exact presence for private profiles", () => {
    expect(
      getPresenceInfo({
        isPrivate: true,
        isOnline: true,
        lastSeen: new Date("2026-06-04T11:55:00.000Z"),
      })
    ).toEqual({
      text: "Last seen recently",
      showDot: false,
    });
  });

  it("shows active now for public online profiles", () => {
    expect(getPresenceInfo({ isOnline: true })).toEqual({
      text: "Active now",
      showDot: true,
    });
  });

  it("formats last seen for public offline profiles", () => {
    expect(
      getPresenceInfo({
        isOnline: false,
        lastSeen: "2026-06-04T11:55:00.000Z",
      })
    ).toEqual({
      text: "Active 5 minutes ago",
      showDot: false,
    });
  });

  it("falls back when lastSeen is null", () => {
    expect(getPresenceInfo({ isOnline: false, lastSeen: null })).toEqual({
      text: "Last seen recently",
      showDot: false,
    });
  });

  it("falls back when lastSeen is undefined", () => {
    expect(getPresenceInfo({ isOnline: false })).toEqual({
      text: "Last seen recently",
      showDot: false,
    });
  });
});
