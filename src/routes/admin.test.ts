import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import app from "./admin";
import { testCookie, createMockEnv } from "../test/setup";

describe("Admin Routes", () => {
  let testApp: Hono;
  let mockEnv: ReturnType<typeof createMockEnv>;
  let request: (path: string, init?: RequestInit) => Promise<Response>;
  let loginAndGetCookie: () => Promise<string>;

  beforeEach(() => {
    mockEnv = createMockEnv();
    testApp = new Hono();
    testApp.route("/admin", app);
    request = async (path, init = {}) => {
      const origin = "https://" + mockEnv.DOMAIN;
      const headers = new Headers(init.headers);
      if (init.method === "POST" && !headers.has("Origin")) headers.set("Origin", origin);
      return testApp.request(new URL(path, origin).href, { ...init, headers }, mockEnv);
    };
    loginAndGetCookie = () => testCookie(mockEnv.SESSION_SECRET);
  });

  it.each(["list", "table"])("links each %s feed directly to Reeder with its current RSS credentials", async (view) => {
    await mockEnv.EMAIL_STORAGE.put("feeds:list", { feeds: [
      { id: "apple.tree.12", title: "Weekly", rss_token: "weekly" },
      { id: "river.bank.34", title: "Daily", rss_token: "private-token" },
    ] });
    const res = await request(`/admin?view=${view}`, {
      headers: { Cookie: await loginAndGetCookie() },
    });
    const page = await res.text();
    expect(page.match(/id="feed-search"/g)).toHaveLength(1);
    expect(page).toContain('aria-controls="create-feed"');
    expect(page).toContain('<dialog id="create-feed"');
    expect(page).toContain('popovertarget="account"');
    expect(page.match(/<button type="button" class="copyable-content"/g)).toHaveLength(4);
    expect(page.match(/href="reed:[^"]+"/g)).toEqual([
      'href="reed://test.example.org/rss/apple.tree.12?token=weekly"',
      'href="reed://test.example.org/rss/river.bank.34?token=private-token"',
    ]);
    expect(page).toContain('aria-label="Subscribe in Reeder: Daily"');
    expect(page).toContain('data-copy="https://test.example.org/rss/river.bank.34?token=private-token"');
  });

  it("leaves the index, metadata and messages intact on failed deactivation", async () => {
    const id = "apple.tree.12";
    const store = mockEnv.EMAIL_STORAGE;
    await store.put("feeds:list", { feeds: [{ id }] });
    await store.put(`feed:${id}:config`, {title:"Example"});
    await store.put(`feed:${id}:metadata`, {emails:[]});
    const remove = vi.spyOn(store, "delete").mockRejectedValueOnce(new Error("storage"));
    const options = {method:"POST", headers:{Cookie:await loginAndGetCookie()}};
    expect((await request(`/admin/feeds/${id}/delete`,options)).status).toBe(503);
    expect(remove).toHaveBeenCalledTimes(1);
    expect((await store.get("feeds:list","json")).feeds).toHaveLength(1);
    expect((await request(`/admin/feeds/${id}/purge`,options)).status).toBe(409);
    expect((await request(`/admin/feeds/${id}/delete`,options)).status).toBe(302);
  });

  it("removes feed check and public switching while preserving existing tokens", async () => {
    const id = "apple.tree.12";
    const headers = { Cookie: await loginAndGetCookie() };
    await mockEnv.EMAIL_STORAGE.put("feed:" + id + ":config", { title: "Weekly", rss_token: "private" });
    const dashboard = await (await request("/admin", { headers })).text();
    expect(dashboard).not.toContain("/admin/feed-check");
    expect((await request("/admin/feed-check", { headers })).status).toBe(404);
    const page = await (await request("/admin/feeds/" + id + "/edit", { headers })).text();
    expect(page).not.toMatch(/Make private|migration|make_private|Original URL/);
    expect(page).toContain("?token=private");
  });

  it("only replaces a subscription URL when explicitly selected", async () => {
    const headers = { Cookie: await loginAndGetCookie() };
    const id = "apple.tree.12";
    const key = `feed:${id}:config`;
    await mockEnv.EMAIL_STORAGE.put(key, JSON.stringify({ title: "Private feed", rss_token: "initial" }));
    await mockEnv.EMAIL_STORAGE.put("feeds:list", JSON.stringify({ feeds: [{ id }] }));
    const body = new FormData();
    body.set("title", "Edited feed");
    for (const rotate of [false, true, false, true]) {
      const before = await mockEnv.EMAIL_STORAGE.get(key, "json");
      if (rotate) body.set("replace_rss_url", "yes");
      else body.delete("replace_rss_url");
      const res = await request(`/admin/feeds/${id}/edit`, { method: "POST", headers, body });
      expect(res.status).toBe(302);
      const after = await mockEnv.EMAIL_STORAGE.get(key, "json");
      if (rotate) expect(after.rss_token).not.toBe(before.rss_token);
      else expect(after.rss_token).toBe(before.rss_token);
      const list = await mockEnv.EMAIL_STORAGE.get("feeds:list", "json");
      expect(list.feeds[0].rss_token).toBe(after.rss_token);
    }
  });

  it("links to adjacent messages in time order within the current feed", async () => {
    const prefix = "feed:apple.tree.12:";
    const key = prefix + "2";
    await mockEnv.EMAIL_STORAGE.put(key, {
      subject: "Today", content: "Hello", receivedAt: 2, from: "news@example.org",
    });
    await mockEnv.EMAIL_STORAGE.put(prefix + "metadata", {
      emails: [2, 1, 3].map(receivedAt => ({ key: prefix + receivedAt, receivedAt, subject: "News" }))
        .concat({ key: "feed:other:4", receivedAt: 2, subject: "Unrelated" }),
    });
    const page = await (await request("/admin/emails/" + key, {
      headers: { Cookie: await loginAndGetCookie() },
    })).text();
    expect(page).toContain(`href="/admin/emails/${encodeURIComponent(prefix + "3")}"`);
    expect(page).toContain(`href="/admin/emails/${encodeURIComponent(prefix + "1")}"`);
    expect(page).not.toContain("Unrelated");
  });

  it("sandboxes the preview and strips active resources", async () => {
    const key = "feed:apple.tree.12:123";
    await mockEnv.EMAIL_STORAGE.put(key, JSON.stringify({
      content: '<img src="https://example.org/cover.jpg"><img src="https://example.org/pixel"><script>bad()</script><p>news</p>',
      from: "editor@example.org", subject: "Daily", receivedAt: Date.now(), headers: {},
    }));
    const res = await request(`/admin/emails/${key}`, { headers: { Cookie: await loginAndGetCookie() } });
    const page = await res.text();
    expect(page).toContain('sandbox=""');
    const encoded = page.match(/data:text\/html;base64,([^"]+)/)?.[1];
    const preview = atob(encoded!);
    expect(preview).toContain("<p>news</p>");
    expect(preview).not.toMatch(/bad\(\)|pixel|cover.jpg/);
  });

  describe("Authentication", () => {
    it("should redirect to login page when not authenticated", async () => {
      const res = await request("/admin");
      expect(res.status).toBe(302);
      expect(res.headers.get("Location")).toBe("/admin/login");
    });

    it("should allow access to login page without authentication", async () => {
      const res = await request("https://test.example.org/admin/login");
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("text/html");
    });

    it("never issues a session from a password", async () => {
      const res = await request("/admin/login",{method:"POST",body:new URLSearchParams({password:"test-password"})});
      expect(res.status).toBe(403);
      expect(res.headers.get("set-cookie")).toBeNull();
    });

    it("should reject login with incorrect password", async () => {
      const formData = new FormData();
      formData.append("password", "wrong-password");

      const res = await request("/admin/login", {
        method: "POST",
        body: formData,
      });

      expect(res.status).toBe(403);
    });

    it("should reject login with missing password", async () => {
      const formData = new FormData();

      const res = await request("/admin/login", {
        method: "POST",
        body: formData,
      });

      expect(res.status).toBe(403);
    });
  });

  describe("Protected Routes", () => {
    it("should allow access to dashboard with valid auth cookie", async () => {
      const authCookie = await loginAndGetCookie();
      const res = await request("/admin", {
        headers: {
          Cookie: authCookie,
        },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("text/html");
    });

    it("should reject access with forged auth cookie", async () => {
      const res = await request("/admin", {
        headers: {
          Cookie: "__Host-rss-admin=true",
        },
      });
      expect(res.status).toBe(302);
      expect(res.headers.get("Location")).toBe("/admin/login");
    });

    describe("Feed Creation", () => {
      it("should prevent feed creation without authentication", async () => {
        const formData = new FormData();
        formData.append("title", "Test Feed");
        formData.append("description", "Test Description");

        const res = await request("/admin/feeds/create", {
          method: "POST",
          body: formData,
        });

        expect(res.status).toBe(302);
        expect(res.headers.get("Location")).toBe("/admin/login");

        // Verify no feed was created
        const feedList = await mockEnv.EMAIL_STORAGE.get("feeds:list", "json");
        expect(feedList).toBeNull();
      });

      it("should allow feed creation with valid authentication", async () => {
        const authCookie = await loginAndGetCookie();
        const formData = new FormData();
        formData.append("title", "Test Feed");
        formData.append("description", "Test Description");

        const res = await request("/admin/feeds/create", {
          method: "POST",
          headers: {
            Cookie: authCookie,
          },
          body: formData,
        });

        expect(res.status).toBe(302); // Redirects back to dashboard
        // Verify feed was created in KV
        const feedList = (await mockEnv.EMAIL_STORAGE.get(
          "feeds:list",
          "json",
        )) as { feeds: Array<{ id: string; title: string }> } | null;
        expect(feedList).toBeTruthy();
        expect(feedList?.feeds.length).toBe(1);
        expect(feedList?.feeds[0].title).toBe("Test Feed");

        // Verify feed config was created
        const feedId = feedList?.feeds[0].id as string;
        expect(res.headers.get("Location")).toBe(`/admin?view=list#feed-${feedId}`);
        const feedConfig = await mockEnv.EMAIL_STORAGE.get(
          `feed:${feedId}:config`,
          "json",
        );
        expect(feedConfig).toBeTruthy();
        expect(feedConfig.title).toBe("Test Feed");
        expect(feedConfig.description).toBe("Test Description");
        expect(feedConfig.rss_token).toMatch(/^[a-f0-9-]{36}$/);
        const dashboard = await request("/admin", { headers: { Cookie: authCookie } });
        expect(await dashboard.text()).toContain(`/rss/${feedId}?token=${feedConfig.rss_token}`);
      });

      it("should reject feed creation with missing title", async () => {
        const authCookie = await loginAndGetCookie();
        const formData = new FormData();
        formData.append("description", "Test Description");

        const res = await request("/admin/feeds/create", {
          method: "POST",
          headers: {
            Cookie: authCookie,
          },
          body: formData,
        });

        expect(res.status).toBe(400);

        // Verify no feed was created
        const feedList = await mockEnv.EMAIL_STORAGE.get("feeds:list", "json");
        expect(feedList).toBeNull();
      });
    });

    describe("Feed Management", () => {
      it("should prevent feed deletion without authentication", async () => {
        const res = await request("/admin/feeds/test-feed/delete", {
          method: "POST",
        });

        expect(res.status).toBe(302);
        expect(res.headers.get("Location")).toBe("/admin/login");
      });

      it("should prevent API feed updates without authentication", async () => {
        const res = await request("/admin/api/feeds/test-feed/update", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            title: "Updated Title",
            description: "Updated Description",
          }),
        });

        expect(res.status).toBe(302);
        expect(res.headers.get("Location")).toBe("/admin/login");
      });

      it("should allow feed deletion with valid authentication", async () => {
        const authCookie = await loginAndGetCookie();
        // First create a feed
        const formData = new FormData();
        formData.append("title", "Test Feed");
        formData.append("description", "Test Description");

        const createRes = await request("/admin/feeds/create", {
          method: "POST",
          headers: {
            Cookie: authCookie,
          },
          body: formData,
        });

        expect(createRes.status).toBe(302);

        // Get the feed ID
        const feedList = (await mockEnv.EMAIL_STORAGE.get(
          "feeds:list",
          "json",
        )) as { feeds: Array<{ id: string; title: string }> } | null;
        const feedId = feedList?.feeds[0].id as string;

        // Now delete it
        const deleteRes = await request(`/admin/feeds/${feedId}/delete`, {
          method: "POST",
          headers: {
            Cookie: authCookie,
          },
        });

        expect(deleteRes.status).toBe(302);
        expect(deleteRes.headers.get("Location")).toBe("/admin?view=list");

        // Verify feed was deleted
        const updatedFeedList = (await mockEnv.EMAIL_STORAGE.get(
          "feeds:list",
          "json",
        )) as { feeds: Array<{ id: string; title: string }> } | null;
        expect(updatedFeedList).toBeTruthy();
        expect(updatedFeedList?.feeds.length).toBe(0);

        // Verify feed config was deleted
        const feedConfig = await mockEnv.EMAIL_STORAGE.get(
          `feed:${feedId}:config`,
          "json",
        );
        expect(feedConfig).toBeNull();
      });

      it("should return JSON for feed deletion when requested", async () => {
        const authCookie = await loginAndGetCookie();
        const formData = new FormData();
        formData.append("title", "JSON Feed");
        formData.append("description", "Test Description");

        const createRes = await request("/admin/feeds/create", {
          method: "POST",
          headers: {
            Cookie: authCookie,
          },
          body: formData,
        });

        expect(createRes.status).toBe(302);

        const feedList = (await mockEnv.EMAIL_STORAGE.get(
          "feeds:list",
          "json",
        )) as { feeds: Array<{ id: string; title: string }> } | null;
        const feedId = feedList?.feeds[0].id as string;

        const deleteRes = await request(`/admin/feeds/${feedId}/delete?view=list`, {
          method: "POST",
          headers: {
            Cookie: authCookie,
            Accept: "application/json",
          },
        });

        expect(deleteRes.status).toBe(200);
        const payload = await deleteRes.json<{ok:boolean;feedId?:string;emailKey?:string}>();
        expect(payload.ok).toBe(true);
        expect(payload.feedId).toBe(feedId);
      });

      it("should allow bulk feed deletion with valid authentication", async () => {
        const authCookie = await loginAndGetCookie();

        for (const title of ["Feed A", "Feed B"]) {
          const formData = new FormData();
          formData.append("title", title);
          formData.append("description", "Test");
          const createRes = await request("/admin/feeds/create", {
            method: "POST",
            headers: { Cookie: authCookie },
            body: formData,
          });
          expect(createRes.status).toBe(302);
        }

        const feedListBefore = (await mockEnv.EMAIL_STORAGE.get(
          "feeds:list",
          "json",
        )) as {
          feeds: Array<{ id: string; title: string }>;
        } | null;
        expect(feedListBefore?.feeds.length).toBe(2);

        const bulkForm = new FormData();
        for (const feed of feedListBefore?.feeds || []) {
          bulkForm.append("feedIds", feed.id);
        }

        const bulkDeleteRes = await request("/admin/feeds/bulk-delete", {
          method: "POST",
          headers: { Cookie: authCookie },
          body: bulkForm,
        });

        expect(bulkDeleteRes.status).toBe(302);
        expect(bulkDeleteRes.headers.get("Location")).toContain("/admin?view=list");
        expect(bulkDeleteRes.headers.get("Location")).toContain("message=bulkDeleted");

        const feedListAfter = (await mockEnv.EMAIL_STORAGE.get(
          "feeds:list",
          "json",
        )) as {
          feeds: Array<{ id: string; title: string }>;
        } | null;
        expect(feedListAfter?.feeds.length).toBe(0);
      });
    });

    describe("Email Management", () => {
      it("should return JSON for email deletion when requested", async () => {
        const authCookie = await loginAndGetCookie();
        const formData = new FormData();
        formData.append("title", "Email Feed");
        formData.append("description", "Test Description");

        const createRes = await request("/admin/feeds/create", {
          method: "POST",
          headers: {
            Cookie: authCookie,
          },
          body: formData,
        });

        expect(createRes.status).toBe(302);

        const feedList = (await mockEnv.EMAIL_STORAGE.get(
          "feeds:list",
          "json",
        )) as { feeds: Array<{ id: string; title: string }> } | null;
        const feedId = feedList?.feeds[0].id as string;
        const emailKey = `feed:${feedId}:emails:123456`;

        await mockEnv.EMAIL_STORAGE.put(
          emailKey,
          JSON.stringify({
            subject: "Hello",
            from: "sender@example.com",
            content: "<p>Hi</p>",
            receivedAt: 123456,
            headers: {},
          }),
        );

        const feedMetadataKey = `feed:${feedId}:metadata`;
        const feedMetadata = (await mockEnv.EMAIL_STORAGE.get(
          feedMetadataKey,
          "json",
        )) as { emails: Array<{ key: string; subject: string; receivedAt: number }> } | null;
        const updatedMetadata = {
          emails: [
            ...(feedMetadata?.emails || []),
            { key: emailKey, subject: "Hello", receivedAt: 123456 },
          ],
        };
        await mockEnv.EMAIL_STORAGE.put(
          feedMetadataKey,
          JSON.stringify(updatedMetadata),
        );

        const deleteRes = await request(`/admin/emails/${emailKey}/delete?feedId=${feedId}`, {
          method: "POST",
          headers: {
            Cookie: authCookie,
            Accept: "application/json",
          },
        });

        expect(deleteRes.status).toBe(200);
        const payload = await deleteRes.json<{ok:boolean;feedId?:string;emailKey?:string}>();
        expect(payload.ok).toBe(true);
        expect(payload.emailKey).toBe(emailKey);

        const deletedEmail = await mockEnv.EMAIL_STORAGE.get(emailKey, "json");
        expect(deletedEmail).toBeNull();

        const metadataAfter = (await mockEnv.EMAIL_STORAGE.get(
          feedMetadataKey,
          "json",
        )) as { emails: Array<{ key: string; subject: string; receivedAt: number }> } | null;
        expect(metadataAfter?.emails.length).toBe(0);
      });
    });
  });
});
