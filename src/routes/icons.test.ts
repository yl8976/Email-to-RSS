import { expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import app from "../index";
import { createMockEnv, server, testCookie } from "../test/setup";
import { iconPath, publicImageUrl } from "./icons";
import { monogram } from "../utils/monogram";

const id = "apple.tree.12";
async function fixture() {
  const env = createMockEnv();
  const storage = env.EMAIL_STORAGE;
  const feed = { id, title: "Weekly", rss_token: "private-token" };
  const link = "https://" + env.DOMAIN + "/rss/" + id;
  await storage.put("feeds:list", { feeds: [feed] });
  await storage.put("feed:" + id + ":config", {
    ...feed,
    feed_url: link,
    site_url: link,
    created_at: 123,
  });
  await storage.put("feed:" + id + ":metadata", { emails: [] });
  return { env, storage, link, path: iconPath(env, id)! };
}

it("uses one opaque icon for existing feeds, both dashboard views and the private subscription", async () => {
  const { env, link, path } = await fixture();
  const xml = await (await app.request(link + "?token=private-token", {}, env)).text();
  expect(xml).toContain("<image>");
  expect(xml).toContain("<url>https://" + env.DOMAIN + path + "</url>");
  expect(xml).toContain("Welcome to Weekly");
  for (const view of ["list", "table"]) {
    const response = await app.request(
      "https://" + env.DOMAIN + "/admin?view=" + view,
      {
        headers: { Cookie: await testCookie(env.SESSION_SECRET) },
      },
      env,
    );
    expect(await response.text()).toContain('src="' + path + '"');
  }
  expect(path).toMatch(/^\/icons\/[0-9a-f]{64}$/);
  const response = await app.request(path, {}, env);
  expect(response.headers.get("content-type")).toBe("image/png");
  expect(Buffer.from(await response.arrayBuffer())).toEqual(
    monogram("Weekly", id),
  );
  expect((await app.request("/icons/" + "0".repeat(64), {}, env)).status).toBe(
    404,
  );
});

it("finds an existing visible sender, skips held mail, and caches a publisher image", async () => {
  const { env, storage, path } = await fixture();
  const prefix = "feed:" + id + ":";
  await storage.put(prefix + "metadata", {
    emails: [{ key: prefix + "1" }, { key: prefix + "2" }],
  });
  await storage.put(prefix + "1", {
    from: "a@held.example.org",
    rssVisibility: "hidden",
  });
  await storage.put(prefix + "2", { from: "Editors <news@mail.example.org>" });
  const logo = monogram("Publisher", "other");
  const calls: string[] = [];
  server.use(
    http.get("*", ({ request }) => {
      calls.push(request.url);
      return HttpResponse.arrayBuffer(new Uint8Array(logo).buffer);
    }),
  );
  for (const suffix of ["", "?ignore=1"]) {
    const res = await app.request(path + suffix, {}, env);
    expect(Buffer.from(await res.arrayBuffer())).toEqual(logo);
  }
  expect(calls).toEqual(["https://example.org/apple-touch-icon.png"]);
});

it("rejects unsafe image URLs", () => {
  for (const src of [
    "file:///tmp/x",
    "http://example.org",
    "https://localhost/",
    "https://[::1]/",
    "https://127.1/",
    "https://user:pw@example.org/",
    "https://test.example.org/icons/abc",
  ]) {
    expect(publicImageUrl(src, "test.example.org")).toBeUndefined();
  }
});

it("supports an override, rejects unsafe edits and clears without changing RSS credentials", async () => {
  const { env, storage, path } = await fixture();
  const origin = "https://" + env.DOMAIN;
  const edit = origin + "/admin/feeds/" + id + "/edit";
  const headers = {
    Origin: origin,
    Cookie: await testCookie(env.SESSION_SECRET),
  };
  const save = (icon_url: string) =>
    app.request(
      edit,
      {
        method: "POST",
        headers,
        body: new URLSearchParams({ title: "Weekly", icon_url }),
      },
      env,
    );
  const src = "https://assets.example.org/custom.png";
  const logo = monogram("Custom", "other");
  server.use(
    http.get(src, () => HttpResponse.arrayBuffer(new Uint8Array(logo).buffer)),
  );
  expect((await save(src)).status).toBe(302);
  expect(await (await app.request(edit, { headers }, env)).text()).toContain(
    src,
  );
  expect((await save("https://127.0.0.1/")).status).toBe(400);
  const image = await app.request(path, {}, env);
  expect(Buffer.from(await image.arrayBuffer())).toEqual(logo);
  expect((await save("")).status).toBe(302);
  const updated = await storage.get("feed:" + id + ":config", "json");
  expect(updated.icon_url).toBeUndefined();
  expect(updated.rss_token).toBe("private-token");
  expect(
    Buffer.from(await (await app.request(path, {}, env)).arrayBuffer()),
  ).toEqual(monogram("Weekly", id));
});

it.each(["markup", "redirect", "oversize"])(
  "uses the fallback on custom %s",
  async (kind) => {
    const { env, storage, path } = await fixture();
    const config = "feed:" + id + ":config";
    const src = "https://assets.example.org/unsafe";
    await storage.put(config, { title: "Weekly", icon_url: src });
    const calls: string[] = [];
    server.use(
      http.get("*", ({ request }) => {
        calls.push(request.url);
        if (kind === "markup")
          return HttpResponse.html("<svg onload='bad()'></svg>");
        if (kind === "oversize")
          return HttpResponse.arrayBuffer(new ArrayBuffer(524289));
        return HttpResponse.redirect("https://other.example.org/icon");
      }),
    );
    const response = await app.request(path, {}, env);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(
      monogram("Weekly", id),
    );
    expect(calls).toEqual([src]);
  },
);
