import { describe, expect, it } from "vitest";

import { open, seal, SecretBoxError, sign, verifySigned } from "./secret-box";

const secret = "s".repeat(40);

describe("secret box", () => {
  it("seals and opens, with a fresh IV each time", () => {
    const a = seal(secret, "youtube-token", "ya29.token");
    const b = seal(secret, "youtube-token", "ya29.token");
    expect(a).not.toBe(b);
    expect(a).not.toContain("ya29");
    expect(open(secret, "youtube-token", a)).toBe("ya29.token");
  });

  it("refuses another purpose, another secret or a modified value", () => {
    const sealed = seal(secret, "youtube-token", "refresh");
    expect(() => open(secret, "youtube-upload-session", sealed)).toThrow(SecretBoxError);
    expect(() => open("t".repeat(40), "youtube-token", sealed)).toThrow(/AUTH_SECRET/);
    const parts = sealed.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => open(secret, "youtube-token", parts.join("."))).toThrow(SecretBoxError);
    expect(() => open(secret, "youtube-token", "garbage")).toThrow(SecretBoxError);
  });

  it("needs AUTH_SECRET", () => {
    expect(() => seal(undefined, "youtube-token", "x")).toThrow(/not configured/);
  });

  it("signs values and detects tampering", () => {
    const signed = sign(secret, "state.user1");
    expect(verifySigned(secret, signed)).toBe("state.user1");
    expect(verifySigned(secret, signed.replace("user1", "user2"))).toBeNull();
    expect(verifySigned("t".repeat(40), signed)).toBeNull();
    expect(verifySigned(secret, "nodot")).toBeNull();
  });
});
