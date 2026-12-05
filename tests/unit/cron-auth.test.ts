import { describe, expect, it } from "vitest";
import { cronSecretMatches } from "@shared/cron-auth";

describe("cronSecretMatches", () => {
  const secret = "0123456789abcdef0123456789abcdef";

  it("accepts the secret", () => {
    expect(cronSecretMatches(secret, secret)).toBe(true);
  });

  it("refuses a missing, shorter, longer or different value", () => {
    expect(cronSecretMatches(null, secret)).toBe(false);
    expect(cronSecretMatches("", secret)).toBe(false);
    expect(cronSecretMatches(secret.slice(1), secret)).toBe(false);
    expect(cronSecretMatches(secret + "0", secret)).toBe(false);
    expect(cronSecretMatches(secret.slice(0, -1) + "0", secret)).toBe(false);
  });

  it("lets nothing through when the function has no secret or a short one", () => {
    expect(cronSecretMatches("", "")).toBe(false);
    expect(cronSecretMatches(undefined, undefined)).toBe(false);
    expect(cronSecretMatches("short", "short")).toBe(false);
  });
});
