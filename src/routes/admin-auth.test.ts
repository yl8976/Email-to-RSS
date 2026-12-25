import { describe, expect, it } from "vitest";
import app from "../index";
import { createMockEnv, testCookie } from "../test/setup";
import { digest } from "../utils/passkeys";

const origin = "https://test.example.org";
async function fixture(epoch = 1) {
  const env = createMockEnv();
  const db = env.ADMIN_DB;
  await db
    .prepare("UPDATE admin_account SET epoch=?, recovery_hash=?, credentials=?")
    .bind(
      epoch,
      await digest("sample"),
      JSON.stringify(
        epoch ? [{ id: "YQ", publicKey: "Yg", counter: 0, name: "Phone" }] : [],
      ),
    )
    .run();
  const post = (body: unknown, cookie = "", site = origin) =>
    app.request(
      origin + "/admin/passkey",
      {
        method: "POST",
        headers: {
          Origin: site,
          "Content-Type": "application/json",
          Cookie: cookie,
        },
        body: JSON.stringify(body),
      },
      env,
    );
  return { db, post, env };
}
const setup = { action: "setup", secret: "test-password" };
describe("Admin passkey state", () => {
  it("only accepts a current, explicitly issued first enrollment code", async () => {
    const { db, post } = await fixture(0);
    const start = () => post({ action: "recover", secret: "sample" });
    expect((await start()).status).toBe(403);
    const arm = async (seconds: number) =>
      db
        .prepare(
          "UPDATE admin_account SET revision=revision+1, recovery_hash=?",
        )
        .bind(
          "enroll:" +
            (Math.floor(Date.now() / 1000) + seconds) +
            ":" +
            (await digest("sample")),
        )
        .run();
    await arm(-10);
    expect((await start()).status).toBe(403);
    await arm(900);
    expect((await post({ action: "recover", secret: "wrong" })).status).toBe(
      403,
    );
    expect((await start()).status).toBe(200);
    await db.prepare("UPDATE admin_account SET epoch=1").run();
    expect((await start()).status).toBe(403);
  });
  it("requires an exact origin and revokes all previous sessions on POST logout", async () => {
    const { env, db } = await fixture();
    const cookie = await testCookie(env.SESSION_SECRET);
    const read = () =>
      db.prepare("SELECT credentials,recovery_hash FROM admin_account").first();
    const before = await read();
    const get = () =>
      app.request(origin + "/admin", { headers: { cookie } }, env);
    const logout = (site?: string) =>
      app.request(
        origin + "/admin/logout",
        {
          method: "POST",
          headers: site ? { cookie, Origin: site } : { cookie },
        },
        env,
      );
    expect((await logout()).status).toBe(403);
    expect((await logout("https://other.example.org")).status).toBe(403);
    expect(
      (
        await app.request(
          origin + "/admin/logout",
          { headers: { cookie } },
          env,
        )
      ).status,
    ).toBe(404);
    expect((await get()).status).toBe(200);
    expect((await logout(origin)).status).toBe(303);
    expect((await get()).status).toBe(302);
    expect(await read()).toEqual(before);
  });
  it("uses a fresh script nonce on each page and HTTPS transport headers", async () => {
    const { env } = await fixture();
    const check = async () => {
      const response = await app.request(origin + "/admin/login", {}, env);
      expect(response.headers.get("Strict-Transport-Security")).toContain(
        "max-age=",
      );
      expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
      const nonce = (await response.text()).match(
        /<script nonce="([^"]+)"/,
      )?.[1];
      expect(nonce).toBeTruthy();
      expect(response.headers.get("Content-Security-Policy")).toContain(
        "script-src 'nonce-" + nonce + "'",
      );
      return nonce;
    };
    expect(await check()).not.toBe(await check());
  });
  it("rejects wrong origins, bad recovery keys and unauthenticated changes", async () => {
    const { post } = await fixture();
    expect(
      (await post({ action: "login" }, "", "https://other.example.org")).status,
    ).toBe(403);
    expect((await post({ action: "recover", secret: "bad" })).status).toBe(403);
    for (const action of ["rotate", "add", "remove", "recover", "setup"])
      expect((await post({ action })).status).toBe(403);
  });
  it("fails closed without enrolled credentials", async () => {
    const { post, env } = await fixture(0);
    expect((await post(setup)).status).toBe(403);
    expect((await app.request(origin + "/admin/login", {}, env)).status).toBe(
      503,
    );
  });
  it("allows recovery to start without changing the current credential", async () => {
    const { post, db } = await fixture();
    const read = () => db.prepare("SELECT * FROM admin_account").first();
    const before = await read();
    const res = await post({ action: "recover", secret: "sample" });
    expect(res.status).toBe(200);
    expect(await read()).toEqual(before);
  });
  it("binds passkey login to the initiating browser and consumes a challenge once without issuing a session", async () => {
    const { post, db } = await fixture();
    const start = await post({ action: "login" });
    expect(start.status).toBe(200);
    const cookie = start.headers.get("set-cookie")!;
    expect(cookie).toContain("__Host-rss-flow=");
    expect(cookie).not.toContain("__Host-rss-admin");
    const { ticket } = (await start.json()) as { ticket: string };
    const finish = { ticket, response: { id: "malformed" } };
    const challenge = () =>
      db.prepare("SELECT state FROM admin_challenge").first();
    expect((await post(finish)).status).toBe(403);
    expect(await challenge()).toBeTruthy();
    expect((await post(finish, cookie.split(";")[0])).status).toBe(403);
    expect(await challenge()).toBeNull();
    expect((await post(finish, cookie.split(";")[0])).status).toBe(403);
  });
  it("disables setup after enrollment and rejects revoked sessions", async () => {
    const { env, db, post } = await fixture(1);
    expect((await post(setup)).status).toBe(403);
    const cookie = await testCookie(env.SESSION_SECRET);
    const dashboard = () =>
      app.request(origin + "/admin", { headers: { cookie } }, env);
    expect((await dashboard()).status).toBe(200);
    await db.prepare("UPDATE admin_account SET epoch=2").run();
    expect((await dashboard()).status).toBe(302);
  });
  it("limits repeated recovery guesses", async () => {
    const { post } = await fixture();
    for (let i = 0; i < 40; i++)
      await post({ action: "recover", secret: "bad" });
    expect((await post({ action: "recover", secret: "sample" })).status).toBe(
      429,
    );
  });
});
