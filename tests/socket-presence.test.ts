import { describe, expect, it } from "vitest";
import {
  getVisiblePresenceUpdate,
  parseSocketUserId,
  UserConnectionTracker,
} from "@/lib/socket-presence";

describe("socket presence invariants", () => {
  it.each([undefined, null, "", "abc", "1.5", -1, 0, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid registration payload %s",
    (value) => {
      expect(parseSocketUserId(value)).toBeNull();
    }
  );

  it("accepts positive integer registration payloads", () => {
    expect(parseSocketUserId(12)).toBe(12);
    expect(parseSocketUserId("12")).toBe(12);
  });

  it("does not mark a user offline while another connection remains", () => {
    const tracker = new UserConnectionTracker();

    expect(tracker.connect(12, "socket-a")).toBe(true);
    expect(tracker.connect(12, "socket-b")).toBe(false);
    expect(tracker.count(12)).toBe(2);

    expect(tracker.disconnect(12, "socket-a")).toBe(false);
    expect(tracker.count(12)).toBe(1);

    expect(tracker.disconnect(12, "socket-b")).toBe(true);
    expect(tracker.count(12)).toBe(0);
  });

  it("keeps private presence payloads hidden", () => {
    expect(
      getVisiblePresenceUpdate({
        userId: 12,
        isOnline: true,
        lastSeen: "2026-06-04T12:00:00.000Z",
        visible: false,
      })
    ).toBeNull();
  });

  it("returns visible presence payloads for store updates", () => {
    expect(
      getVisiblePresenceUpdate({
        userId: 12,
        isOnline: true,
        lastSeen: "2026-06-04T12:00:00.000Z",
        visible: true,
      })
    ).toEqual({
      userId: 12,
      isOnline: true,
      lastSeen: "2026-06-04T12:00:00.000Z",
    });
  });
});
