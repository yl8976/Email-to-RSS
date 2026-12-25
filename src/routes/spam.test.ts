import { testAdminDB, testCookie } from "../test/setup";
import { expect, it, vi } from "vitest";
import app from "../index";

it("filters flagged mail without deleting it and supports authenticated restoration", async () => {
  const key = "feed:test:1";
  const data = new Map<string, any>([
    [
      "feed:test:config",
      {
        title: "Test",
        rss_token: "private",
        site_url: "https://example.org",
        feed_url: "https://example.org/rss/test",
        language: "en",
      },
    ],
    ["feed:test:metadata", { emails: [{ key }, { key: "feed:test:2" }] }],
    [
      key,
      {
        headers: { "x-spam-status": "Yes, score=10" },
        subject: "Flagged",
        content: "saved",
        from: "a@example.org",
        receivedAt: 1,
      },
    ],
    [
      "feed:test:2",
      {
        headers: {},
        subject: "Newsletter",
        content: "example",
        from: "a@example.org",
        receivedAt: 2,
      },
    ],
  ]);
  const env = {
    ADMIN_DB:testAdminDB(),
    SESSION_SECRET: "test-only-independent-signing-secret",
    DOMAIN: "example.org",
    EMAIL_STORAGE: {
      get: async (k: string) => data.get(k),
      put: async (k: string, v: string) => data.set(k, JSON.parse(v)),
      delete: vi.fn(),
    },
  };
  const rss = async () => (await app.request("/rss/test?token=private", {}, env)).text();
  expect(await rss()).toContain("Newsletter");
  expect(await rss()).not.toContain("Flagged");
  const cookie=await testCookie(env.SESSION_SECRET);
  const change = (visibility: string) =>
    app.request(
      "https://example.org/admin/emails/feed%3Atest%3A1/visibility",
      {
        method: "POST",
        headers: { cookie, Origin: "https://example.org" },
        body: new URLSearchParams({ visibility }),
      },
      env,
    );
  expect((await change("visible")).status).toBe(303);
  expect(await rss()).toContain("Flagged");
  await change("hidden");
  expect(await rss()).not.toContain("Flagged");
  expect(data.get(key).content).toBe("saved");
  expect(env.EMAIL_STORAGE.delete).not.toHaveBeenCalled();
  vi.useFakeTimers();
  try {
    vi.advanceTimersByTime(8 * 86400000);
    expect((await change("visible")).headers.get("location")).toBe(
      "/admin/login",
    );
  } finally {
    vi.useRealTimers();
  }
});
