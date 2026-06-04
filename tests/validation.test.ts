import { describe, expect, it } from "vitest";
import {
  parseLoginInput,
  parseProfileInput,
  parseResetInput,
  parseSignupInput,
} from "@/lib/validation/auth";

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

  it("rejects invalid signup email, username, and password", () => {
    expect(() =>
      parseSignupInput({
        username: "a",
        email: "not-an-email",
        password: "short",
      })
    ).toThrow();
  });

  it("normalizes login email and requires a password", () => {
    expect(
      parseLoginInput({
        email: " Alice@Example.com ",
        password: "password123",
      })
    ).toEqual({
      email: "alice@example.com",
      password: "password123",
    });

    expect(() =>
      parseLoginInput({
        email: "alice@example.com",
        password: "",
      })
    ).toThrow();
  });

  it("requires reset token and an eight character password", () => {
    expect(
      parseResetInput({
        token: "token-123",
        password: "password123",
      })
    ).toEqual({
      token: "token-123",
      password: "password123",
    });

    expect(() => parseResetInput({ token: "", password: "password123" })).toThrow();
    expect(() => parseResetInput({ token: "token", password: "short" })).toThrow();
  });

  it("normalizes profile fields and rejects null values", () => {
    expect(
      parseProfileInput({
        username: " Alice ",
        email: " Alice@Example.com ",
      })
    ).toEqual({
      username: "Alice",
      email: "alice@example.com",
    });

    expect(() => parseProfileInput({ username: null })).toThrow();
    expect(() => parseProfileInput({ email: undefined })).toThrow();
  });
});
