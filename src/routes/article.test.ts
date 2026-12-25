import { describe, expect, it } from "vitest";
import app from "../index";
import { createMockEnv, testCookie } from "../test/setup";

const id = "test.feed.42";
const key = "feed:" + id + ":123";
const configKey = "feed:" + id + ":config";
const metadata = "feed:" + id + ":metadata";
const feedUrl = "https://test.example.org/rss/" + id;
const config = {
  title: "Weekly",
  site_url: feedUrl,
  feed_url: feedUrl,
  rss_token: "only-for-rss",
};
const mail = {
  receivedAt: 123,
  subject: "A <story>",
  from: "Editor <news@example.org>",
  content:
    '<p>Hello</p><img src="https://example.org/photo.jpg"><script>bad()</script>',
};
async function fixture() {
  const env = createMockEnv();
  await env.EMAIL_STORAGE.put("feeds:list", { feeds: [{ id }] });
  await env.EMAIL_STORAGE.put(configKey, config);
  await env.EMAIL_STORAGE.put(metadata, {
    emails: [{ key, subject: mail.subject, receivedAt: 123 }],
  });
  await env.EMAIL_STORAGE.put(key, mail);
  const response = await app.request(
    feedUrl + "?token=" + config.rss_token,
    {},
    env,
  );
  const xml = await response.text();
  const link = xml.match(/<item>[\s\S]*?<link>([^<]+)<\/link>/)?.[1]!;
  const guid = xml.match(/<guid[^>]*>([^<]+)<\/guid>/)?.[1]!;
  return { env, link, guid };
}

describe("Newsletter web reader", () => {
  it("opens just one sanitized item without exposing the feed token", async () => {
    const { env, link } = await fixture();
    expect(link).not.toContain(config.rss_token);
    const res = await app.request(link, {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    const html = await res.text();
    expect(html).toContain("A &lt;story&gt;");
    expect(html).toContain("<p>Hello</p>");
    expect(html).toContain("photo.jpg");
    expect(html).not.toMatch(/bad\(\)|only-for-rss/);
    for (const invalid of [
      link.split("?")[0],
      link.replace("123?", "124?"),
      link + "a",
    ]) {
      expect((await app.request(invalid, {}, env)).status).toBe(404);
    }
  });

  it("revokes access when hidden, unlisted, deleted or rotated", async () => {
    const { env, link } = await fixture();
    const read = () => app.request(link, {}, env);
    await env.EMAIL_STORAGE.put(key, { ...mail, rssVisibility: "hidden" });
    expect((await read()).status).toBe(404);
    await env.EMAIL_STORAGE.put(key, mail);
    await env.EMAIL_STORAGE.put(configKey, { ...config, rss_token: "new" });
    expect((await read()).status).toBe(404);
    await env.EMAIL_STORAGE.put(configKey, config);
    await env.EMAIL_STORAGE.put(metadata, { emails: [] });
    expect((await read()).status).toBe(404);
    await env.EMAIL_STORAGE.delete(key);
    expect((await read()).status).toBe(404);
  });

  it("resolves older unsigned links only through an authenticated admin session", async () => {
    const { env, link, guid } = await fixture();
    const redirect = await app.request("/emails/" + guid, {}, env);
    const path = redirect.headers.get("location")!;
    expect(path).toMatch(/^\/admin\/article\?/);
    expect((await app.request(path, {}, env)).headers.get("location")).toMatch(
      /^\/admin\/login\?article=/,
    );
    const admin = await app.request(
      path,
      { headers: { Cookie: await testCookie(env.SESSION_SECRET) } },
      env,
    );
    expect(admin.headers.get("location")).toBe(
      new URL(link).pathname + new URL(link).search,
    );
  });
});
