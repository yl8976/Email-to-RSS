import type { EmailData } from "../types";
import sanitizeHtml from "sanitize-html";

const color = /^(?:#[a-f\d]{3,8}|[a-z]{3,20}|rgba?\([\d.,% ]{5,45}\))$/i;
const spacing = /^(?:(?:0|auto|\d{1,2}(?:\.\d{1,2})?(?:px|em|rem)) ?){1,4}$/i;
const styles = new Map<string, RegExp>([
  ["color", color],
  ["background-color", color],
  ["font-weight", /^(?:normal|bold|[1-9]00)$/],
  ["font-style", /^(?:normal|italic)$/],
  ["font-size", /^(?:(?:1[0-9]|[2-5]\d)px|[1-3](?:\.\d{1,2})?r?em)$/],
  ["font-family", /^[a-zA-Z0-9 ,'"-]{1,120}$/],
  ["line-height", /^(?:[1-3](?:\.\d{1,2})?|[1-6]\dpx|[12]\d\d%)$/],
  ["text-align", /^(?:left|center|right|justify)$/],
  ["text-decoration", /^(?:underline|line-through)$/],
  ["padding", spacing],
  ["margin", spacing],
  ["border-radius", spacing],
]);

// Accept only simple declarations with literal values, never CSS URLs or selectors.
function safeStyle(input: string): string {
  const output: string[] = [];
  for (const rule of input.split(";")) {
    const colon = rule.indexOf(":");
    if (colon < 1) continue;
    const name = rule.slice(0, colon).trim().toLowerCase();
    const value = rule.slice(colon + 1).trim();
    if (styles.get(name)?.test(value)) output.push(name + ":" + value);
  }
  return output.join(";");
}

function imageSource(attrs: Record<string, string>): string | undefined {
  const style = attrs.style || "";
  if ("hidden" in attrs || /(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?(?:\s|;|!|$))/i.test(style)) return;
  if (/(?:width|height)\s*:\s*0*[012](?:\.0+)?(?:px|%|pt)?(?:\s|;|!|$)/i.test(style)) return;
  if ([attrs.width, attrs.height].some(size => parseFloat(size) <= 2)) return;
  const src = (attrs.src || "").trim();
  if (!/^https:\/\//i.test(src)) return;
  try {
    const url = new URL(src);
    if (url.username || url.password || url.port || !url.hostname.includes(".") ||
        /(?:^|\.)(?:localhost|local|internal|\d+)\.?$/i.test(url.hostname)) return;
    if (/(?:^|[./_-])(?:pixel|beacon|open|opens|track|tracking|trackingpixel|openpixel|1x1|spacer)(?:[./_-]|$)/i.test(url.hostname + decodeURIComponent(url.pathname))) return;
    return url.href;
  } catch {
    return;
  }
}

// Admin previews stay offline, even for mail held for review.
export function safeMailHtml(content: string, mode: "preview" | "rss" = "preview"): string {
  if (mode === "preview") {
    return sanitizeHtml(content, {
      allowedAttributes: { a: ["href", "title"] },
      allowedSchemes: ["https", "http", "mailto"],
      allowProtocolRelative: false,
      nestingLimit: 64,
    });
  }
  return sanitizeHtml(content, {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, "img", "s", "del"],
    allowedAttributes: {
      "*": ["style"],
      a: ["href", "title"],
      img: ["src", "alt", "title", "width", "referrerpolicy"],
      td: ["colspan", "rowspan"],
      th: ["colspan", "rowspan"],
    },
    allowedSchemes: ["https", "http", "mailto"],
    allowedSchemesByTag: { img: ["https"] },
    allowProtocolRelative: false,
    nestingLimit: 64,
    parseStyleAttributes: false,
    transformTags: {
      "*": (tagName, attribs) => {
        if (tagName === "img") {
          const src = imageSource(attribs);
          if (!src) return { tagName, attribs: { ...attribs, src: "" } };
          attribs.src = src;
          attribs.referrerpolicy = "no-referrer";
          if (!/^\d{1,4}$/.test(attribs.width)) delete attribs.width;
          attribs.style = "max-width:100%;height:auto";
        } else if (attribs.style) {
          attribs.style = safeStyle(attribs.style);
          if (!attribs.style) delete attribs.style;
        }
        return { tagName, attribs };
      },
    },
    exclusiveFilter: frame => frame.tag === "img" && !frame.attribs.src,
  });
}

// Only server-created records supply this field. Never copy it from a webhook.
export function prepareRssHtml(mail: EmailData): void {
  if (mail.rssHtmlV1 !== undefined || mail.content.length > 512 * 1024) return;
  try {
    mail.rssHtmlV1 = safeMailHtml(mail.content, "rss");
  } catch {
    // A rendering failure must not prevent delivery of the original message.
  }
}
