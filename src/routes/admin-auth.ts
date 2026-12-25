import { Hono, type Context } from "hono";
import {
  deleteCookie,
  getCookie,
  getSignedCookie,
  setCookie,
  setSignedCookie,
} from "hono/cookie";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Env } from "../types";
import {
  createOptions,
  signOptions,
  registerKey,
  verifyKey,
  digest,
  randomCode,
  type AdminKey,
} from "../utils/passkeys";
import { passkeyPage } from "./passkey-page";

const session = "__Host-rss-admin";
const flow = "__Host-rss-flow";
const flags = {
  secure: true,
  httpOnly: true,
  sameSite: "Strict" as const,
  path: "/",
};
const lifetime = 7 * 86400;
const actions = z.enum(["recover", "login", "rotate", "add", "remove"]);
const begin = z.object({
  action: actions,
  secret: z.string().max(1024).optional(),
  name: z.string().trim().max(48).optional(),
  index: z.string().regex(/^\d$/).optional(),
});
type Account = {
  epoch: number;
  revision: number;
  credentials: string;
  recovery_hash: string | null;
};
type Pending = {
  action: z.infer<typeof actions>;
  step: "authorize" | "create" | "prove";
  name?: string;
  removeId?: string;
  candidate?: AdminKey;
  enrollmentRevision?: number;
  recoveryHash?: string;
};
const settings = (action: string) =>
  ["rotate", "add", "remove"].includes(action);

function origin(env: Env) {
  return env.DOMAIN === "localhost"
    ? "http://localhost:8796"
    : "https://" + env.DOMAIN;
}
async function account(db: D1Database) {
  const row = await db
    .prepare("SELECT * FROM admin_account WHERE id=1")
    .first<Account>();
  if (!row) throw new Error("Admin state unavailable");
  return row;
}
// Empty installations are locked until an operator explicitly issues a
// short-lived bootstrap code through Wrangler. Enrolled accounts never qualify.
function enrollmentHash(row: Account) {
  if (row.epoch !== 0 || row.credentials !== "[]") return;
  const match = /^enroll:(\d+):([a-zA-Z0-9_-]{43})$/.exec(
    row.recovery_hash ?? "",
  );
  if (match && Number(match[1]) > Math.floor(Date.now() / 1000))
    return match[2];
}

async function authenticated(c: Context, epoch: number) {
  const env = c.env as Env;
  if (!epoch || !env.SESSION_SECRET) return false;
  const value = await getSignedCookie(c, env.SESSION_SECRET, session);
  if (!value) return false;
  const [version, time] = value.split(":");
  const expires = Number(time);
  return (
    version === String(epoch) &&
    Number.isSafeInteger(expires) &&
    expires > Date.now() &&
    expires <= Date.now() + lifetime * 1000
  );
}

async function challenge(
  c: Context,
  row: Account,
  pending: Pending,
  keys: AdminKey[],
) {
  const env = c.env as Env;
  const create = pending.step === "create";
  const options = create
    ? await createOptions(env.DOMAIN, keys)
    : await signOptions(
        env.DOMAIN,
        pending.candidate ? [pending.candidate] : keys,
      );
  const recoveryKey =
    pending.action === "rotate" ||
    (pending.step === "prove" && pending.action !== "add")
      ? randomCode()
      : undefined;
  if (recoveryKey) pending.recoveryHash = await digest(recoveryKey);
  const ticket = randomCode(),
    browser = randomCode();
  await env.ADMIN_DB.prepare(
    "INSERT INTO admin_challenge VALUES(?,?,unixepoch()+300,?)",
  )
    .bind(
      await digest(ticket + browser),
      row.epoch,
      JSON.stringify({ ...pending, challenge: options.challenge }),
    )
    .run();
  setCookie(c, flow, browser, { ...flags, maxAge: 300 });
  return c.json({ ticket, options, create, recoveryKey });
}

async function passkey(c: Context) {
  const env = c.env as Env;
  const db = env.ADMIN_DB;
  const expected = origin(env);
  const denied = () => c.json({ error: "Verification failed" }, 403);
  if (
    new URL(c.req.url).origin !== expected ||
    c.req.header("Origin") !== expected ||
    c.req.header("Content-Type")?.split(";")[0] !== "application/json" ||
    !env.SESSION_SECRET
  )
    return denied();
  const now = Math.floor(Date.now() / 1000);
  const bucket = await digest(
    (c.req.header("CF-Connecting-IP") || "local") + ":" + Math.floor(now / 300),
  );
  const attempts = await db
    .prepare(
      `INSERT INTO admin_attempt VALUES(?,?,1)
 ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 WHERE attempts<40 RETURNING attempts`,
    )
    .bind(bucket, now + 300)
    .first();
  if (!attempts) return c.json({ error: "Try later" }, 429);
  const body = await c.req.json().catch(() => null);
  const row = await account(db);
  const keys = JSON.parse(row.credentials) as AdminKey[];
  const first = begin.safeParse(body);
  if (first.success) {
    const { action, secret, name, index } = first.data;
    if (settings(action) && !(await authenticated(c, row.epoch)))
      return denied();
    const enrollment = enrollmentHash(row);
    if ((!keys.length || !row.epoch) && !(enrollment && action === "recover"))
      return denied();
    const expectedHash = enrollment ?? row.recovery_hash;
    if (
      action === "recover" &&
      (!secret ||
        !expectedHash ||
        !/^[a-zA-Z0-9_-]{43}$/.test(expectedHash) ||
        !timingSafeEqual(
          Buffer.from(await digest(secret.trim())),
          Buffer.from(expectedHash),
        ))
    )
      return denied();
    if (
      action === "add" &&
      (!name || keys.length >= 8 || keys.some((k) => k.name === name))
    )
      return denied();
    const removeId = keys[Number(index)]?.id;
    if (action === "remove" && (!removeId || keys.length <= 1)) return denied();
    await db.batch([
      db.prepare("DELETE FROM admin_challenge WHERE expires<=unixepoch()"),
      db.prepare("DELETE FROM admin_attempt WHERE expires<=unixepoch()"),
    ]);
    return challenge(
      c,
      row,
      {
        action,
        step: action === "recover" ? "create" : "authorize",
        name: action === "add" ? name : "Primary passkey",
        removeId,
        enrollmentRevision: enrollment ? row.revision : undefined,
      },
      keys,
    );
  }
  const browser = getCookie(c, flow);
  if (
    !browser ||
    typeof body?.ticket !== "string" ||
    body.ticket.length !== 43 ||
    typeof body.response?.id !== "string"
  )
    return denied();
  // Deletion and validation happen in one statement, before any verification.
  const entry = await db
    .prepare(
      "DELETE FROM admin_challenge WHERE token_hash=? AND epoch=? AND expires>unixepoch() RETURNING state",
    )
    .bind(await digest(body.ticket + browser), row.epoch)
    .first<{ state: string }>();
  if (!entry) return denied();
  const state = JSON.parse(entry.state) as Pending & { challenge: string };
  const { action, step } = state;
  // Reject pending challenges issued for retired actions, including before a rollout.
  if (!actions.safeParse(action).success) return denied();
  if (!keys.length || !row.epoch) {
    if (
      !enrollmentHash(row) ||
      action !== "recover" ||
      state.enrollmentRevision !== row.revision ||
      !(
        step === "create" ||
        (step === "prove" && state.candidate && state.recoveryHash)
      )
    )
      return denied();
  }
  if (settings(action) && !(await authenticated(c, row.epoch))) return denied();
  if (step === "create") {
    const candidate = await registerKey(
      expected,
      state.challenge,
      body.response,
      state.name!,
    );
    if (!candidate || keys.some((k) => k.id === candidate.id)) return denied();
    return challenge(
      c,
      row,
      {
        action,
        step: "prove",
        candidate,
        enrollmentRevision: state.enrollmentRevision,
      },
      keys,
    );
  }
  const verified = await verifyKey(
    expected,
    state.challenge,
    body.response,
    state.candidate ? [state.candidate] : keys,
  );
  if (!verified) return denied();
  let nextKeys = keys.map((k) => (k.id === verified.id ? verified : k));
  if (step === "prove")
    nextKeys = action === "add" ? [...keys, verified] : [verified];
  if (action === "remove")
    nextKeys = nextKeys.filter((k) => k.id !== state.removeId);
  const adding = action === "add" && step === "authorize";
  const epoch = row.epoch + (action === "login" || adding ? 0 : 1);
  // Only a fresh assertion from the new credential can retire the old sign-in method.
  const updated = await db
    .prepare(
      `UPDATE admin_account SET credentials=?, recovery_hash=?, epoch=?, revision=revision+1
 WHERE id=1 AND revision=? AND epoch=? RETURNING epoch`,
    )
    .bind(
      JSON.stringify(nextKeys),
      state.recoveryHash ?? row.recovery_hash,
      epoch,
      row.revision,
      row.epoch,
    )
    .first();
  if (!updated) return denied();
  if (adding)
    return challenge(
      c,
      row,
      { action, step: "create", name: state.name },
      nextKeys,
    );
  await setSignedCookie(
    c,
    session,
    epoch + ":" + (Date.now() + lifetime * 1000),
    env.SESSION_SECRET,
    { ...flags, maxAge: lifetime },
  );
  return c.json({ done: true, settings: settings(action) });
}

export type AdminContext = { Variables: { nonce: string } };
export const auth = new Hono<AdminContext>();
auth.post("/passkey", passkey);
auth.get("/login", async (c) => {
  const env = c.env as Env;
  if (new URL(c.req.url).origin !== origin(env))
    return c.redirect(origin(env) + "/admin/login");
  const row = await account(env.ADMIN_DB);
  if (enrollmentHash(row))
    return c.html(passkeyPage("enroll", [], c.get("nonce")));
  if (!row.epoch || !JSON.parse(row.credentials).length)
    return c.text("Admin sign-in is not configured.", 503);
  return c.html(passkeyPage("login", [], c.get("nonce")));
});
auth.post("/login", (c) => c.text("Use a passkey", 403));
auth.use("*", async (c, next) => {
  const env = c.env as Env;
  const guid =
    c.req.path === "/admin/article" ? c.req.query("guid") : undefined;
  const login = guid
    ? "/admin/login?article=" + encodeURIComponent(guid)
    : "/admin/login";
  if (!getCookie(c, session)) return c.redirect(login);
  const row = await account(env.ADMIN_DB);
  if (!(await authenticated(c, row.epoch))) return c.redirect(login);
  if (
    !["GET", "HEAD"].includes(c.req.method) &&
    (new URL(c.req.url).origin !== origin(env) ||
      c.req.header("Origin") !== origin(env))
  ) {
    return c.text("Invalid request origin", 403);
  }
  if (c.req.path === "/admin/security")
    return c.html(
      passkeyPage(
        "security",
        JSON.parse(row.credentials).map((k: AdminKey) => k.name),
        c.get("nonce"),
      ),
    );
  await next();
});

// A single admin owns all sessions. Advancing the epoch revokes them together,
// including any pending challenges, without changing passkeys or recovery.
auth.post("/logout", async (c) => {
  const db = (c.env as Env).ADMIN_DB;
  await db
    .prepare(
      "UPDATE admin_account SET epoch=epoch+1, revision=revision+1 WHERE id=1",
    )
    .run();
  deleteCookie(c, session, flags);
  return c.redirect("/admin/login", 303);
});
