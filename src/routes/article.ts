import { createHmac, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { html, raw } from "hono/html";
import type {
  EmailData,
  Env,
  FeedConfig,
  FeedList,
  FeedMetadata,
} from "../types";
import { safeMailHtml } from "../utils/mail-html";
import { hiddenFromRss } from "../utils/spam";

function signature(key: string, token: string) {
  return createHmac("sha256", token)
    .update("article:" + key)
    .digest("hex");
}

export function articlePath(key: string, token: string) {
  return "/read/" + encodeURIComponent(key) + "?sig=" + signature(key, token);
}

export async function article(c: Context) {
  const storage = (c.env as Env).EMAIL_STORAGE;
  const key = c.req.param("key") || "";
  const id = /^feed:([^:]+):(?:emails:)?\d+$/.exec(key)?.[1];
  const sig = c.req.query("sig") || "";
  c.header("Cache-Control", "private, no-store");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
  c.header("X-Content-Type-Options", "nosniff");
  c.header(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; img-src https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  );
  if (!id || !/^[a-f0-9]{64}$/.test(sig)) return c.notFound();
  const config = await storage.get<FeedConfig>(
    "feed:" + id + ":config",
    "json",
  );
  if (
    !config?.rss_token ||
    !timingSafeEqual(
      Buffer.from(sig),
      Buffer.from(signature(key, config.rss_token)),
    )
  )
    return c.notFound();
  const index = await storage.get<FeedMetadata>(
    "feed:" + id + ":metadata",
    "json",
  );
  if (!index?.emails.some((item) => item.key === key)) return c.notFound();
  const mail = await storage.get<EmailData>(key, "json");
  if (!mail || hiddenFromRss(mail)) return c.notFound();
  const content = mail.rssHtmlV1 ?? safeMailHtml(mail.content, "rss");
  return c.html(
    html`<!doctype html>
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width,initial-scale=1" />
          <title>${mail.subject} | ${config.title}</title>
          <style>
            * {
              box-sizing: border-box;
            }
            body {
              min-height: 100svh;

              background:
                radial-gradient(ellipse at top, #1b2642, transparent 520px),
                #0a0d15;
              color: #f5f7ff;
              margin: 0;
              font:
                16px/1.55 system-ui,
                sans-serif;
              overflow-wrap: anywhere;
            }
            main {
              max-width: 780px;
              margin: auto;
              padding: clamp(14px, 4vw, 36px);
            }
            header {
              padding: 16px 4px 24px;
              color: #bbc9e0;
              font-size: 14px;
            }
            header strong {
              color: #afceff;
            }
            header h1 {
              color: white;
              font-size: clamp(24px, 5vw, 36px);
              line-height: 1.15;
              letter-spacing: -0.03em;
              margin: 12px 0;
            }
            article {
              background: white;
              color: #1c2231;
              padding: clamp(14px, 4vw, 32px);
              border-radius: 18px;
              overflow: auto;
            }
            img,
            table {
              max-width: 100% !important;
            }
            article h1, article h2, article h3 { line-height:1.25 }
            pre {
              white-space: pre-wrap;
            }
            a {
              color: #1556a3;
            }
          </style>
        </head>
        <body>
          <main>
            <header>
              <strong>${config.title}</strong>
              <h1>${mail.subject || "(No subject)"}</h1>
              ${mail.from}<br />${new Date(mail.receivedAt).toUTCString()}
            </header>
            <article>${raw(content)}</article>
          </main>
        </body>
      </html>`,
  );
}

// Earlier readers cached unsigned GUID links. Resolve them only after admin auth.
export async function archivedArticle(c: Context) {
  const guid = c.req.query("guid") || "";
  if (!/^\d+-[a-zA-Z0-9+/=]{0,10}$/.test(guid)) return c.notFound();
  const storage = (c.env as Env).EMAIL_STORAGE;
  const list = await storage.get<FeedList>("feeds:list", "json");
  for (const { id } of list?.feeds.slice(0, 90) ?? []) {
    const index = await storage.get<FeedMetadata>(
      "feed:" + id + ":metadata",
      "json",
    );
    const match = index?.emails.find(
      (item) =>
        item.key.startsWith("feed:" + id + ":") &&
        item.receivedAt +
          "-" +
          Buffer.from(item.subject || "")
            .toString("base64")
            .slice(0, 10) ===
          guid,
    );
    if (!match) continue;
    const config = await storage.get<FeedConfig>(
      "feed:" + id + ":config",
      "json",
    );
    if (config?.rss_token)
      return c.redirect(articlePath(match.key, config.rss_token));
  }
  return c.notFound();
}
