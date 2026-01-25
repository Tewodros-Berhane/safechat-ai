import { describe, expect, it } from "vitest";
import { parseProfileInput, parseSignupInput } from "@/lib/validation/auth";

describe("auth validation", () => {
  it("normalizes signup input", () => {
    const result = parseSignupInput({
      username: "  Alice  ",
      email: "Alice@Example.com ",
      password: "password123",
    });

    expect(result).toEqual({
      username: "Alice",
      email: "alice@example.com",
      password: "password123",
    });
  });

  it("requires at least one profile field", () => {
    expect(() => parseProfileInput({})).toThrow();
  });
});
