import { describe, expect, it } from "vitest";
import { isSafeModerationLabel } from "@/lib/moderation";

describe("isSafeModerationLabel", () => {
  it.each(["neutral", "safe", "clean", "ok", "acceptable", "not toxic", "not_toxic", "label_0", "none", "normal"])(
    "treats known safe label %s as safe",
    (label) => {
      expect(isSafeModerationLabel(label)).toBe(true);
    }
  );

  it.each(["toxic", "toxicity", "hate", "harassment", "spam", "unsafe_toxic"])(
    "does not treat unsafe label %s as safe",
    (label) => {
      expect(isSafeModerationLabel(label)).toBe(false);
    }
  );

  it.each(["unsafe", "not_safe", "possibly safe", "safe_toxic", "unsafe safe"])(
    "does not use substring matching for %s",
    (label) => {
      expect(isSafeModerationLabel(label)).toBe(false);
    }
  );

  it("normalizes casing and whitespace before exact matching", () => {
    expect(isSafeModerationLabel("  NOT_TOXIC  ")).toBe(true);
    expect(isSafeModerationLabel(" Label 0 ")).toBe(true);
  });

  it("treats unknown labels as unsafe", () => {
    expect(isSafeModerationLabel("LABEL_1")).toBe(false);
    expect(isSafeModerationLabel("unknown")).toBe(false);
  });
});
