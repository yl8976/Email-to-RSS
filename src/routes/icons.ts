import { createHmac } from "node:crypto";
import type { Context } from "hono";
import type {
  EmailData,
  Env,
  FeedConfig,
  FeedList,
  FeedMetadata,
} from "../types";
import { hiddenFromRss } from "../utils/spam";
import { monogram } from "../utils/monogram";

// An icon URL grants access only to the artwork, never to the inbox or RSS URL.
export function iconPath(env: Pick<Env, "SESSION_SECRET">, id: string) {
  if (!env.SESSION_SECRET) return undefined;
  const key = createHmac("sha256", env.SESSION_SECRET)
    .update("feed-icon:" + id)
    .digest("hex");
  return "/icons/" + key;
}

export function publicImageUrl(value: string, domain: string) {
  if (!/^https:\/\//i.test(value) || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.port || url.hash) return;
    if (!/^(?:[a-z0-9-]{1,63}\.)+[a-z]{2,63}$/.test(url.hostname)) return;
    if (
      /(?:^|\.)(?:localhost|local|internal|lan|home|arpa)$/.test(url.hostname)
    )
      return;
    if (url.hostname === domain || url.hostname.endsWith("." + domain)) return;
    return url.href;
  } catch {
    return;
  }
}

async function publisher(env: Env, id: string, config: FeedConfig) {
  const configured = config.allowed_senders?.[0];
  if (configured) return configured.split("@").pop()?.toLowerCase();
  const metadata = await env.EMAIL_STORAGE.get<FeedMetadata>(
    `feed:${id}:metadata`,
    "json",
  );
  for (const { key } of metadata?.emails.slice(0, 5) ?? []) {
    if (!key.startsWith("feed:" + id + ":")) continue;
    const mail = await env.EMAIL_STORAGE.get<EmailData>(key, "json");
    if (mail && !hiddenFromRss(mail))
      return mail.from.match(/@([\w.-]+)>?\s*$/)?.[1]?.toLowerCase();
  }
}

function raster(data: Buffer): [Buffer, string] | undefined {
  if (data.length < 32) return;
  if (
    data.toString("hex", 0, 8) === "89504e470d0a1a0a" &&
    data.readUInt32BE(16) <= 2048 &&
    data.readUInt32BE(20) <= 2048
  )
    return [data, "image/png"];
  if (data.toString("hex", 0, 3) === "ffd8ff") return [data, "image/jpeg"];
  if (/^GIF8[79]a$/.test(data.toString("ascii", 0, 6)))
    return [data, "image/gif"];
  // Some favicon.ico files bundle a full PNG alongside bitmap sizes.
  if (data.readUInt32LE(0) === 65536) {
    for (
      let i = 6;
      i + 16 <= data.length && i < 6 + 16 * data.readUInt16LE(4);
      i += 16
    ) {
      const offset = data.readUInt32LE(i + 12);
      const png = data.subarray(offset, offset + data.readUInt32LE(i + 8));
      if (png.toString("hex", 0, 8) === "89504e470d0a1a0a") return raster(png);
    }
  }
}

// Fetch without credentials. Only automatic discovery follows one equivalent www redirect.
async function readBytes(
  src: string,
  signal: AbortSignal,
  automatic: boolean,
  html = false,
) {
  const init = { redirect: "manual", signal } as const;
  let response = await fetch(src, init);
  if (automatic && response.status >= 300 && response.status < 400) {
    void response.body?.cancel().catch(() => {});
    const target = new URL(response.headers.get("location") || src, src);
    const original = new URL(src);
    if (
      target.protocol !== "https:" ||
      target.port ||
      target.username ||
      target.password ||
      target.hostname !== "www." + original.hostname
    )
      return;
    response = await fetch(target.href, init);
  }
  const reader = response.body?.getReader();
  if (!reader) return;
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    if (response.status !== 200) return;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks);
      total += value.byteLength;
      if (total > 524288) return;
      chunks.push(Buffer.from(value));
      if (html && total >= 65536) break;
    }
    return Buffer.concat(chunks);
  } finally {
    void reader.cancel().catch(() => {});
  }
}

async function declaredIcons(origin: string, signal: AbortSignal) {
  const page = await readBytes(origin, signal, true, true);
  if (!page) return [];
  const icons: string[] = [];
  const domain = new URL(origin).hostname;
  const parser = new HTMLRewriter().on("link", {
    element(el) {
      const rel = el.getAttribute("rel")?.toLowerCase();
      const href = el.getAttribute("href");
      if (
        !href ||
        !rel ||
        !/(^|[ -])icon($|[ -])/.test(rel) ||
        icons.length >= 8
      )
        return;
      try {
        const url = new URL(href, origin);
        if (url.hostname !== domain && !url.hostname.endsWith("." + domain))
          return;
        if (url.pathname.endsWith(".svg")) return;
        if (rel.startsWith("apple-touch")) icons.unshift(url.href);
        else icons.push(url.href);
      } catch {
        /* Ignore malformed publisher links. */
      }
    },
  });
  await parser.transform(new Response(new Uint8Array(page))).arrayBuffer();
  return icons.slice(0, 3);
}

async function artwork(env: Env, id: string, config: FeedConfig) {
  const signal = AbortSignal.timeout(4000);
  const seen = new Set<string>();
  async function download(candidate: string, automatic = true) {
    const src = publicImageUrl(candidate, env.DOMAIN);
    if (!src || seen.has(src) || signal.aborted) return;
    seen.add(src);
    const bytes = await readBytes(src, signal, automatic).catch(
      () => undefined,
    );
    if (bytes) return raster(bytes);
  }
  if (config.icon_url) return download(config.icon_url, false);
  const host = await publisher(env, id, config);
  if (!host || !/^[a-z0-9.-]+$/.test(host)) return;
  const root = host.replace(/^(?:mail|news|newsletter|email|updates)\./, "");
  for (const domain of new Set([root, host])) {
    const origin = publicImageUrl(`https://${domain}/`, env.DOMAIN);
    if (!origin || signal.aborted) continue;
    const apple = await download(origin + "apple-touch-icon.png");
    if (apple) return apple;
    const declared = await declaredIcons(origin, signal).catch(() => []);
    for (const src of [
      ...declared,
      origin + "favicon.png",
      origin + "favicon.ico",
    ]) {
      const image = await download(src);
      if (image) return image;
    }
  }
}

export async function handleIcon(c: Context) {
  const env = c.env as Env;
  const key = c.req.param("key") ?? "";
  if (!/^[0-9a-f]{64}$/.test(key)) return c.notFound();
  // Ignore query strings and cookies in the edge cache key.
  const cacheKey = "https://" + env.DOMAIN + "/icons/" + key;
  const hit = await caches.default.match(cacheKey).catch(() => undefined);
  if (hit) return hit;
  const list = await env.EMAIL_STORAGE.get<FeedList>("feeds:list", "json");
  const feed = list?.feeds.find((f) => iconPath(env, f.id) === "/icons/" + key);
  if (!feed) return c.notFound();
  const config = await env.EMAIL_STORAGE.get<FeedConfig>(
    `feed:${feed.id}:config`,
    "json",
  );
  if (!config) return c.notFound();
  const image = await artwork(env, feed.id, config).catch(() => undefined);
  const [body, type] = image ?? [monogram(config.title, feed.id), "image/png"];
  const response = new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": type,
      "Cache-Control": image ? "public, max-age=3600" : "public, max-age=600",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
  await caches.default.put(cacheKey, response.clone()).catch(() => {});
  return response;
}
