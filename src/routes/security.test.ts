import { describe, expect, it, beforeEach } from "vitest";
import { Hono } from "hono";
import app from "../index";
import { handle } from "./inbound";
import { createMockEnv, forwardedMail, privateFeedToken, testCookie } from "../test/setup";

const inbound = new Hono().post("/", handle);
const id = "apple.tree.12";
const key = `feed:${id}:config`;
const url = `/rss/${id}`;
const privateUrl = url + "?token=" + privateFeedToken;
const config = {
  rss_token: privateFeedToken,
  title: "Test newsletter",
  created_at: Date.UTC(2026, 0, 1),
  feed_url: "https://test.example.org" + url,
  site_url: "https://test.example.org" + url,
  allowed_senders: ["mail.example.org"],
  language: "en",
};
let env: ReturnType<typeof createMockEnv>;
const deliver = (mail = forwardedMail()) =>
  inbound.request("/", { method: "POST", body: JSON.stringify(mail) }, env);

beforeEach(async () => {
  env = createMockEnv();
  await env.EMAIL_STORAGE.put(key, JSON.stringify(config));
});

async function expectOnlyWelcome() {
  const xml = await (await app.request(privateUrl, {}, env)).text();
  expect(xml.match(/<item>/g)).toHaveLength(1);
  expect(xml).toContain("Welcome to Test newsletter");
  expect(xml).not.toContain("Held subject");
  expect(xml).not.toContain("editor@mail.example.org");
  expect(xml).not.toContain("https://example.org");
}

describe("Mail and subscription security", () => {
  it("serves one stable welcome item until the first visible delivery", async () => {
    const metaKey = `feed:${id}:metadata`;
    await env.EMAIL_STORAGE.put(metaKey, { emails: [] });
    await expectOnlyWelcome();
    const read = async () => (await app.request(privateUrl, {}, env)).text();
    const first = await read();
    const guid = (xml: string) => xml.match(/<guid[^>]*>([^<]+)<\/guid>/)?.[1];
    expect(guid(first)).toBe(
      "https://test.example.org/welcome#" + config.created_at,
    );
    expect(first).toContain(new Date(config.created_at).toUTCString());
    expect(guid(await read())).toBe(guid(first));
    expect((await app.request("/welcome", {}, env)).status).toBe(200);
    expect(await env.EMAIL_STORAGE.get(metaKey, "json")).toEqual({
      emails: [],
    });
    expect((await deliver()).status).toBe(200);
    const published = await read();
    expect(published.match(/<item>/g)).toHaveLength(1);
    expect(published).not.toContain("/welcome");
    expect(published).toContain("Newsletter");
  });

  it("makes a newly created private feed immediately importable with its full URL", async () => {
    const origin = "https://" + env.DOMAIN;
    const res = await app.request(
      origin + "/admin/feeds/create",
      {
        method: "POST",
        headers: {
          Origin: origin,
          Cookie: await testCookie(env.SESSION_SECRET),
        },
        body: new URLSearchParams({ title: "Weekly" }),
      },
      env,
    );
    expect(res.status).toBe(302);
    const { feeds } = await env.EMAIL_STORAGE.get("feeds:list", "json");
    const path = "/rss/" + feeds[0].id;
    expect((await app.request(path, {}, env)).status).toBe(404);
    const token = feeds[0].rss_token;
    const feed = await app.request(path + "?token=" + token, {}, env);
    expect(feed.status).toBe(200);
    const xml = await feed.text();
    const item = xml.match(/<item>[\s\S]*?<\/item>/)?.[0];
    expect(item).toContain("Welcome to Weekly");
    expect(item).not.toContain(token);
    expect(item).not.toContain(feeds[0].id);
  });

  it("rejects tokenless requests even for old configurations", async () => {
    await deliver();
    for (const rss_token of [undefined, "", "private"]) {
      await env.EMAIL_STORAGE.put(key, { ...config, rss_token, accept_legacy_rss: true });
      for (const suffix of ["", "?token=", "?token=wrong"]) {
        expect((await app.request(url + suffix, {}, env)).status).toBe(404);
      }
    }
  });

  it.each(["", "other.org"])(
    "holds unlisted senders for review when enabled (%j)",
    async (domain) => {
      await env.EMAIL_STORAGE.put(key, {
        ...config,
        allowed_senders: domain ? [domain] : [],
        review_unmatched: true,
      });
      expect((await deliver()).status).toBe(200);
      const meta = await env.EMAIL_STORAGE.get(`feed:${id}:metadata`, "json");
      expect(
        (await env.EMAIL_STORAGE.get(meta.emails[0].key, "json")).rssVisibility,
      ).toBe("hidden");
      await expectOnlyWelcome();
    },
  );

  it("requires a verified forwarding IP", async () => {
    const res = await app.request(
      "/api/inbound",
      {
        method: "POST",
        headers: { "X-Forwarded-For": "138.197.213.185" },
      },
      env,
    );
    expect(res.status).toBe(401);
  });
  it("preserves private URLs and item IDs while removing active content", async () => {
    const mail = forwardedMail();
    mail.html += "\u0002";
    expect((await deliver(mail)).status).toBe(200);
    const res = await app.request(privateUrl, {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const xml = await res.text();
    expect(xml).toContain("https://example.org");
    expect(xml).toContain("Newsletter");
    expect(xml).toContain('src="https://images.example.org/cover.jpg"');
    expect(xml).toContain('style="font-weight:bold"');
    expect(xml).not.toMatch(/bad\(\)|pixel|\u0002/);
    expect(xml).toMatch(/<guid[^>]*>\d+-TmV3c2xldH/);
    expect(xml).toContain(config.feed_url);
  });
  it("prepares safe RSS once at delivery and never publishes a hidden cached message", async () => {
    expect((await deliver()).status).toBe(200);
    const meta = await env.EMAIL_STORAGE.get("feed:" + id + ":metadata", "json");
    const messageKey = meta.emails[0].key;
    const record = await env.EMAIL_STORAGE.get(messageKey, "json");
    expect(record.content).toContain("bad()");
    expect(record.rssHtmlV1).toContain("cover.jpg");
    expect(record.rssHtmlV1).not.toMatch(/bad|untrustedCache|pixel/);
    await env.EMAIL_STORAGE.put(messageKey, { ...record, content: "uncached" });
    const xml = await (await app.request(privateUrl, {}, env)).text();
    expect(xml).toContain("cover.jpg");
    expect(xml).not.toContain("uncached");
    await env.EMAIL_STORAGE.put(messageKey, { ...record, rssVisibility: "hidden" });
    await expectOnlyWelcome();
  });

  it("renders stored HTML safely on a private subscription without rewriting mail", async () => {
    const messageKey = "feed:" + id + ":123";
    const message = {
      subject: "Newsletter", receivedAt: 123, from: "news@example.org",
      content: `<table><tr><td style="text-align:center;color:#124abc;background:url(unsafe)">
        <strong>Story</strong><img src="https://cdn.example.org/news.jpg?w=500&amp;q=80" width="500" onerror="unsafe()">
        <img src="https://example.org/unsafe.gif" height="1">
        <img src="https://example.org/unsafe.jpg" style="display:none">
        <img src="https://example.org/unsafe.jpg" style="width: 1px">
        <img src="https://example.org/open/unsafe">
        <img src="https://127.0.0.1/unsafe"><img src="http://example.org/unsafe">
        <img src="data:image/svg+xml,unsafe"><iframe src="unsafe"></iframe>
        <a href="javascript:unsafe()">Link</a>
      </td></tr></table>`,
    };
    await env.EMAIL_STORAGE.put(messageKey, message);
    await env.EMAIL_STORAGE.put("feed:" + id + ":metadata", { emails: [{ key: messageKey }] });
    const response = await app.request(privateUrl, {}, env);
    expect(response.status).toBe(200);
    const xml = await response.text();
    expect(xml).toContain("https://cdn.example.org/news.jpg?w=500&amp;q=80");
    expect(xml).toContain('referrerpolicy="no-referrer"');
    expect(xml).toContain("text-align:center;color:#124abc");
    expect(xml).toContain("<strong>Story</strong>");
    expect(xml).not.toMatch(/unsafe|iframe|onerror/i);
    expect(xml).toMatch(/<guid[^>]*>123-TmV3c2xldH/);
    expect(await env.EMAIL_STORAGE.get(messageKey, "json")).toEqual(message);
  });

  it("requires the correct token and fails closed on missing config", async () => {
    await deliver();
    await env.EMAIL_STORAGE.put(
      key,
      JSON.stringify({ ...config, rss_token: "abc" }),
    );
    for (const path of [url, url + "?token=wrong"]) {
      expect((await app.request(path, {}, env)).status).toBe(404);
    }
    const res = await app.request(url + "?token=abc", {}, env);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("?token=abc");
    await env.EMAIL_STORAGE.delete(key);
    expect((await app.request(privateUrl, {}, env)).status).toBe(404);
  });
  it.each(["fail", "none", "temperror"])(
    "quarantines %s even with an older pass",
    async (result) => {
      const mail = forwardedMail(result, "Held subject");
      mail.headerLines.push(...forwardedMail().headerLines);
      expect((await deliver(mail)).status).toBe(200);
      const meta = await env.EMAIL_STORAGE.get(`feed:${id}:metadata`, "json");
      const saved = await env.EMAIL_STORAGE.get(meta.emails[0].key, "json");
      expect(saved.rssVisibility).toBe("hidden");
      await expectOnlyWelcome();
    },
  );
  it("checks recipient, sender, allowed domain and topmost authentication result", async () => {
    const mail = forwardedMail();
    expect(
      (await deliver({ ...mail, recipients: [id + "@other.org"] })).status,
    ).toBe(400);
    expect((await deliver({ ...mail, headerLines: [] })).status).toBe(200);
    expect(
      (
        await deliver({
          ...mail,
          from: { value: [...mail.from.value, ...mail.from.value] },
        })
      ).status,
    ).toBe(403);
    await env.EMAIL_STORAGE.put(
      key,
      JSON.stringify({ ...config, allowed_senders: ["other.org"] }),
    );
    expect((await deliver(mail)).status).toBe(403);
    await env.EMAIL_STORAGE.put(
      key,
      JSON.stringify({ ...config, allowed_senders: [] }),
    );
    mail.from.value[0].address = "editor@other.org";
    expect((await deliver(mail)).status).toBe(200);
    await expectOnlyWelcome();
  });
});
