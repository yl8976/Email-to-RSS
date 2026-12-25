import { describe, it, expect } from "vitest";
import { passkeyPage } from "./passkey-page";
import {
  createOptions,
  signOptions,
  randomCode,
  digest,
} from "../utils/passkeys";

describe("Admin passkeys", () => {
  it("offers passkey login and recovery without a password", () => {
    const login = String(passkeyPage("login"));
    expect(login).not.toContain('data-action="setup"');
    expect(login).not.toContain('id="password"');
    expect(login).toContain('id="recovery"');
    expect(login).not.toContain("<form");
  });

  it("escapes key names and offers no removal for the last key", () => {
    const page = String(passkeyPage("security", ["<b>Phone</b>"]));
    expect(page).toContain("&lt;b&gt;Phone&lt;/b&gt;");
    expect(page).not.toContain('data-action="remove"');
    const two = String(passkeyPage("security", ["Phone", "Backup"]));
    expect(two).toContain('data-action="remove"');
  });

  it("requires user verification and a discoverable passkey", async () => {
    const key = { id: "YQ", publicKey: "Yg", counter: 0, name: "Phone" };
    const options = await createOptions("example.org", [key]);
    expect(options.authenticatorSelection).toMatchObject({
      residentKey: "required",
      userVerification: "required",
    });
    expect(options.excludeCredentials?.[0].id).toBe(key.id);
    const sign = await signOptions("example.org", [key]);
    expect(sign.userVerification).toBe("required");
    expect(sign.allowCredentials?.[0].id).toBe(key.id);
    expect(options.challenge).not.toBe(sign.challenge);
  });

  it("uses fresh 32-byte recovery keys with a separate digest", async () => {
    const code = randomCode();
    expect(code).toMatch(/^[a-zA-Z0-9_-]{43}$/);
    expect(randomCode()).not.toBe(code);
    expect(await digest(code)).not.toBe(code);
  });
});
