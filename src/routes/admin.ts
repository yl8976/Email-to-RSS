import { archivedArticle } from "./article";
import { iconPath, publicImageUrl } from "./icons";
import { hiddenFromRss } from "../utils/spam";
import { prepareRssHtml, safeMailHtml } from "../utils/mail-html";
import { Context, Hono } from "hono";
import { auth, type AdminContext } from "./admin-auth";
import { html, raw } from "hono/html";
import { z } from "zod";
import {
  Env,
  FeedConfig,
  FeedList,
  FeedMetadata,
  EmailMetadata,
  EmailData,
  FeedListItem,
} from "../types";
import { generateFeedId } from "../utils/id-generator";
import { brand, designSystem } from "../styles/index";
import { interactiveScripts } from "../scripts/index";

/**
 * Admin routes handler for Email-to-RSS
 * Provides a secure interface for managing RSS feeds and viewing emails
 *
 * Security:
 * - Admin data routes require a signed session from the current passkey epoch
 * - Uses HttpOnly cookies to prevent XSS attacks
 * - Implements SameSite=Strict to prevent CSRF attacks
 */
const app = new Hono<AdminContext>();

// Export for testing
export default app;

function waitUntilSafe(c: Context, promise: Promise<unknown>) {
  // Hono throws when ExecutionContext isn't present (ex: Node unit tests).
  try {
    c.executionCtx.waitUntil(promise);
  } catch {
    // ignore
  }
}

function parseAllowedSenders(rawAllowedSenders: string): string[] {
  return rawAllowedSenders
    .split(/[\n,]+/)
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

function clampText(value: string, maxLen: number): string {
  const raw = `${value || ""}`;
  if (raw.length <= maxLen) {
    return raw.trim();
  }
  if (maxLen <= 3) {
    return raw.slice(0, maxLen).trim();
  }
  return `${raw.slice(0, maxLen - 3).trimEnd()}...`;
}

function subscriptionUrl(domain: string, id: string, token?: string) {
  return token ? `https://${domain}/rss/${id}?token=${encodeURIComponent(token)}` : "";
}

function copyField(label: string, value: string, inline = false) {
  if (label === "RSS" && !value) return html`<p>Save this feed in Edit to issue a private URL.</p>`;
  return html`<div class="copyable${inline ? " copyable-inline" : ""}">
    <button type="button" class="copyable-content" aria-label="Copy ${label}" title="Copy ${label}">
      <span class="copyable-label">${label}</span>
      <span class="copyable-value" data-copy="${value}" title="${value}">${value}</span>
      <span class="copy-icon-container" aria-hidden="true">
        <svg class="copy-icon copy-icon-original" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
          <rect x="9" y="9" width="12" height="12" rx="3"/>
          <path d="M15 6V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h1"/>
        </svg>
        <svg class="copy-icon copy-icon-success" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
          <path d="M20 6L9 17l-5-5"/>
        </svg>
      </span>
    </button>
  </div>`;
}

function reederButton(rssUrl: string, title: string) {
  if (!rssUrl) return "";
  // Reeder accepts the feed URL with its own scheme, including the token query.
  return html`<a
    class="button button-small reeder-button"
    href="${rssUrl.replace(/^https:/, "reed:")}"
    rel="noreferrer"
    aria-label="Subscribe in Reeder: ${title}"
  >
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
      <circle cx="5" cy="19" r="1.5" fill="currentColor" />
      <path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16" />
    </svg>
    <span><span class="subscribe-prefix">Subscribe in </span>Reeder</span>
  </a>`;
}

// Prevent accidental caching of admin pages and redirects.
app.use("*", async (c, next) => {
  const nonce = crypto.randomUUID().replace(/-/g, "");
  c.set("nonce", nonce);
  c.header("Content-Security-Policy", `default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src 'self' data:; frame-src data:; connect-src 'self'`);
  // Preserve Origin on native same-origin POSTs without sending referrers off-site.
  c.header("Referrer-Policy", "same-origin");
  c.header("X-Frame-Options", "DENY");
  c.header("Cache-Control", "no-store, max-age=0");
  await next();
});

app.route("/", auth);
app.get("/article", archivedArticle);

// Schema for feed creation
const createFeedSchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().optional(),
  language: z.string().optional().default("en"),
  allowedSenders: z.array(z.string()).optional().default([]),
});

// Schema for feed updates
const updateFeedSchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().optional(),
  language: z.string().optional().default("en"),
  allowedSenders: z.array(z.string()).optional().default([]),
});

// Base HTML layout with design system
const layout = (nonce: string, title: string, content: any) => {
  return html`<!DOCTYPE html>
    <html lang="en">
      <head>
        <title>${title} - Email to RSS Admin</title>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta name="color-scheme" content="dark" />
        <style>
          ${raw(designSystem)}
        </style>
        <script nonce="${nonce}">
          ${raw(interactiveScripts)};
        </script>
      </head>
      <body class="page">
        ${content}
      </body>
    </html>`;
};

// Admin dashboard route
app.get("/", async (c) => {
  // Type assertion for environment variables
  const env = c.env as unknown as Env;
  const emailStorage = env.EMAIL_STORAGE;
  const url = new URL(c.req.url);
  const view = url.searchParams.get("view") === "table" ? "table" : "list";
  const message = url.searchParams.get("message");
  const count = Number(url.searchParams.get("count") || "0");

  // List all feeds
  const feedList = await listAllFeeds(emailStorage);

  // Keep the dashboard fast: avoid N KV reads for N feeds.
  // We store title/description in `feeds:list` (description is optional for older data).
  const feedsWithConfig = feedList.map((feed) => ({
    ...feed,
    icon: iconPath(env, feed.id),
    description: feed.description || "",
  }));

  const viewHref = (nextView: "list" | "table") => {
    const nextUrl = new URL(url);
    nextUrl.pathname = "/admin";
    nextUrl.searchParams.set("view", nextView);
    const qs = nextUrl.searchParams.toString();
    return `${nextUrl.pathname}${qs ? `?${qs}` : ""}`;
  };

  const viewToggle = html`
    <div class="segmented" role="navigation" aria-label="Feed view">
      <a
        class="segmented-item ${view === "list" ? "is-active" : ""}"
        href="${viewHref("list")}"
        aria-current="${view === "list" ? "true" : "false"}"
        >List</a
      >
      <a
        class="segmented-item ${view === "table" ? "is-active" : ""}"
        href="${viewHref("table")}"
        aria-current="${view === "table" ? "true" : "false"}"
        >Table</a
      >
    </div>
  `;

  return c.html(
    layout(
      c.get("nonce"),
      "Dashboard",
      html`
        <div class="container ${view === "table" ? "container-wide" : ""} fade-in">
          <div class="header-with-actions">
            ${brand}
            <button class="button" popovertarget="account" aria-label="Admin menu">Menu ▾</button>
            <nav id="account" popover aria-label="Administration">
              <a class="button" href="/admin/security">Security</a>
              <form action="/admin/logout" method="post">
                <button class="button button-danger" type="submit">Sign out everywhere</button>
              </form>
            </nav>
          </div>
          <div class="library-head">
            <h1>Feeds <span class="pill" id="feed-total-count">${feedsWithConfig.length}</span></h1>
            <button id="new-feed" class="button primary" aria-haspopup="dialog" aria-controls="create-feed">
              <svg aria-hidden="true" width="18" height="18" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 2v14M2 9h14"/></svg>
              New feed
            </button>
          </div>
          <dialog id="create-feed" aria-labelledby="create-title">
            <div class="dialog-head">
              <h2 id="create-title">New feed</h2>
              <form method="dialog"><button class="button" aria-label="Close">✕</button></form>
            </div>
            <form action="/admin/feeds/create" method="post">
              <div class="form-group">
                <label for="title">Feed Title</label>
                <input type="text" id="title" name="title" autofocus required />
              </div>

              <div class="form-group">
                <label for="description">Description</label>
                <textarea
                  id="description"
                  name="description"
                  rows="3"
                ></textarea>
              </div>

              <div class="form-group">
                <label for="allowed_senders"
                  >Allowed senders (optional, one email or domain per
                  line)</label
                >
                <textarea
                  id="allowed_senders"
                  name="allowed_senders"
                  rows="3"
                  placeholder="newsletter@example.com&#10;news.example.org"
                ></textarea>
                <small
                  >When set, inbound emails are only accepted from these
                  senders/domains.</small
                >
              </div>

              <input type="hidden" id="language" name="language" value="en" />
              <input type="hidden" name="view" value="${view}" />

              <button type="submit" class="button primary">Create feed</button>
            </form>
          </dialog>

          ${message === "bulkDeleted"
            ? html`<div class="card">
                <p>Deleted ${Number.isFinite(count) ? count : 0} feed(s).</p>
              </div>`
            : ""}
          ${message === "bulkDeleteNoop"
            ? html`<div class="card"><p>No feeds were selected.</p></div>`
            : ""}

	          <div class="toolbar">
            ${feedsWithConfig.length ? html`
              <input type="search" id="feed-search" class="search" aria-label="Search feeds"
                placeholder="Search feeds" data-control="scheduleFeedFilter" />` : ""}
            ${viewToggle}
          </div>

          ${feedsWithConfig.length === 0
            ? html`<div class="card">
                <p>You don't have any feeds yet. Choose New feed to get started.</p>
              </div>`
            : view === "table"
              ? html`
	                  <div class="card">
	                    <form
	                      id="bulk-feed-delete-form"
	                      action="/admin/feeds/bulk-delete"
	                      method="post"
	                      data-control="onBulkFeedDeleteSubmit"
	                    >
	                      <input type="hidden" name="view" value="table" />

                      <div class="toolbar">
                        <div class="toolbar-group toolbar-group-fill">
                          <span class="pill" id="feed-match-count"
                            >Showing ${feedsWithConfig.length}</span
                          >
                          <span class="pill" id="selected-feed-count" aria-live="polite"
                            >0 selected</span
                          >
                          <button
                            type="button"
                            class="button button-small button-secondary"
                            data-control="selectMatchingFeeds"
                          >
                            Select Results
                          </button>
                          <button
                            type="button"
                            class="button button-small button-secondary"
                            data-control="clearFeedSelection"
                          >
                            Clear Selection
                          </button>
                          <button
                            id="bulk-delete-feeds-button"
                            type="submit"
                            class="button button-small button-danger"
                            disabled
                          >
                            Delete Selected
                          </button>
                        </div>
                      </div>

                      <div class="table-wrap">
                        <table class="table table-feeds">
                          <colgroup>
                            <col data-col="select" style="width: 44px;" />
                            <col data-col="title" style="width: 340px;" />
                            <col data-col="feedId" style="width: 160px;" />
                            <col data-col="email" style="width: 220px;" />
                            <col data-col="rss" style="width: 220px;" />
                            <col data-col="actions" style="width: 200px;" />
                          </colgroup>
                          <thead>
                            <tr>
                              <th>
                                <input
                                  type="checkbox"
                                  id="select-all-feeds" aria-label="Select all matching feeds"
                                  data-control="toggleAllFeeds"
                                />
                              </th>
                              <th class="th-resizable" data-sort-key="title" aria-sort="none">
                                <button type="button" class="th-button" data-sort-key="title">
                                  Title <span class="sort-indicator" aria-hidden="true"></span>
                                </button>
                                <div class="col-resizer" data-col="title" title="Resize"></div>
                              </th>
                              <th class="th-resizable" data-sort-key="feedId" aria-sort="none">
                                <button type="button" class="th-button" data-sort-key="feedId">
                                  Feed ID <span class="sort-indicator" aria-hidden="true"></span>
                                </button>
                                <div class="col-resizer" data-col="feedId" title="Resize"></div>
                              </th>
                              <th class="th-resizable" data-sort-key="email" aria-sort="none">
                                <button type="button" class="th-button" data-sort-key="email">
                                  Email <span class="sort-indicator" aria-hidden="true"></span>
                                </button>
                                <div class="col-resizer" data-col="email" title="Resize"></div>
                              </th>
                              <th class="th-resizable" data-sort-key="rss" aria-sort="none">
                                <button type="button" class="th-button" data-sort-key="rss">
                                  RSS <span class="sort-indicator" aria-hidden="true"></span>
                                </button>
                                <div class="col-resizer" data-col="rss" title="Resize"></div>
                              </th>
                              <th class="th-resizable">
                                <span>Actions</span>
                                <div class="col-resizer" data-col="actions" title="Resize"></div>
                              </th>
                            </tr>
                          </thead>
                          <tbody id="feed-table-body">
                            ${feedsWithConfig.map((feed) => {
                              const emailAddress = `${feed.id}@${env.DOMAIN}`;
                              const rssUrl = subscriptionUrl(env.DOMAIN, feed.id, feed.rss_token);
                              const titleDisplay = clampText(feed.title, 160);
                              const titleHover = clampText(feed.title, 1000);
                              const sortTitle = titleHover.toLowerCase();
                              const sortFeedId = feed.id.toLowerCase();
                              const sortEmail = emailAddress.toLowerCase();
                              const sortRss = rssUrl.toLowerCase();
                              const descDisplay = clampText(feed.description || "", 220);
                              const descHover = clampText(feed.description || "", 1000);
                              const searchHaystack =
                                `${clampText(feed.title, 320)} ${feed.id} ${clampText(feed.description || "", 320)}`.toLowerCase();

                              return html`
                            <tr
                              id="feed-${feed.id}" class="feed-row"
                              data-feed-id="${feed.id}"
                              data-search="${searchHaystack}"
                              data-sort-title="${sortTitle}"
                              data-sort-feed-id="${sortFeedId}"
                              data-sort-email="${sortEmail}"
                              data-sort-rss="${sortRss}"
                            >
                                  <td>
                                    <label class="row-selector">
                                      <input
                                        type="checkbox"
                                        class="feed-select" aria-label="Select ${titleHover}"
                                        name="feedIds"
                                        value="${feed.id}"
                                        data-control="updateFeedSelectionState"
                                      />
                                    </label>
                                  </td>
                                  <td>
                                    ${feed.icon ? html`<img class="table-icon" src="${feed.icon}" loading="lazy" alt="" referrerpolicy="no-referrer" />` : ""}
                                    <a class="truncate row-link" href="/admin/feeds/${feed.id}/emails" title="${titleHover}"
                                      >${titleDisplay}</a
                                    >
                                    ${feed.description
                                      ? html`<div
                                          class="muted truncate"
                                          style="font-size: var(--font-size-sm); margin-top: 4px;"
                                          title="${descHover}"
                                        >
                                          ${descDisplay}
                                        </div>`
                                      : ""}
                                  </td>
                                  <td><code>${feed.id}</code></td>
                                  <td>
                                    ${copyField("Email", emailAddress, true)}
                                  </td>
                                  <td>
                                    ${copyField("RSS", rssUrl, true)}
                                    ${reederButton(rssUrl, feed.title)}
                                  </td>
                                  <td>
                                    <div class="row-actions">
                                      <a
                                        data-edit-feed href="/admin/feeds/${feed.id}/edit"
                                        class="button button-small"
                                        >Edit</a
                                      >
                                      <a
                                        href="/admin/feeds/${feed.id}/emails"
                                        class="button button-small"
                                        >Emails</a
                                      >
                                      <button
                                        type="button"
                                        class="button button-small button-danger button-delete"
                                        data-delete-kind="feed"
                                        data-feed-id="${feed.id}"
                                        data-view="table"
                                      >
                                        Delete
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              `;
                            })}
                          </tbody>
                        </table>
                      </div>
                    </form>
                  </div>
                `
              : html`
                  <p id="no-matches" role="status" hidden>No matching feeds. Try another search.</p>
                  <ul class="feed-list">
                    ${feedsWithConfig.map((feed) => {
                      const emailAddress = `${feed.id}@${env.DOMAIN}`;
                      const rssUrl = subscriptionUrl(env.DOMAIN, feed.id, feed.rss_token);
                      const titleDisplay = clampText(feed.title, 140);
                      const titleHover = clampText(feed.title, 1000);
                      const descDisplay = clampText(feed.description || "", 240);
                      const descHover = clampText(feed.description || "", 1000);
                      const searchHaystack =
                        `${clampText(feed.title, 320)} ${feed.id} ${clampText(feed.description || "", 320)}`.toLowerCase();

                      const hue = Array.from(feed.title + feed.id).reduce(
                        (n, c) => (31 * n + c.charCodeAt(0)) % 360, 0,
                      );
                      return html`
                        <li
                          id="feed-${feed.id}" class="feed-item card feed-row" style="--hue:${hue}"
                          data-feed-id="${feed.id}"
                          data-search="${searchHaystack}"
                        >
                          <a class="feed-header" href="/admin/feeds/${feed.id}/emails">
                            <span class="initial" aria-hidden="true">
                              ${Array.from(feed.title.trim())[0]?.toUpperCase()}
                              ${feed.icon ? html`<img src="${feed.icon}" loading="lazy" alt="" referrerpolicy="no-referrer" />` : ""}
                            </span>
                            <div>
                              <h3 class="feed-title" title="${titleHover}">
                                ${titleDisplay}
                              </h3>
                              ${feed.description
                                ? html`<p class="feed-description">
                                    <span title="${descHover}">${descDisplay}</span>
                                  </p>`
                                : ""}
                            </div>
                            <span class="open-inbox">Emails <span aria-hidden="true">›</span></span>
                          </a>
                          <div class="addresses">
                            ${copyField("Email", emailAddress)}
                            ${copyField("RSS", rssUrl)}
                          </div>
                          <div class="feed-buttons">
                            ${reederButton(rssUrl, feed.title)}
                            <a data-edit-feed href="/admin/feeds/${feed.id}/edit" class="button button-small">Edit</a>
                            <div class="feed-buttons-right">
                              <button
                                type="button"
                                class="button button-small button-danger button-delete"
                                data-delete-kind="feed"
                                data-feed-id="${feed.id}"
                                data-view="list"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        </li>
                      `;
                    })}
                  </ul>
                `}
        </div>

        <script nonce="${c.get("nonce")}">
          ${raw(`
	        document.getElementById('new-feed').addEventListener('click', () => {
            document.getElementById('create-feed').showModal();
          });
          let FEED_ROWS = [];
	        let FEED_CHECKBOXES = [];
	        let FEED_SELECTED_COUNT_EL = null;
	        let FEED_MATCH_COUNT_EL = null;
	        let FEED_TOTAL_COUNT_EL = null;
	        let FEED_BULK_DELETE_BUTTON_EL = null;
	        let FEED_SELECT_ALL_EL = null;
	        let FEED_FILTER_TIMER = null;
	        let FEED_BULK_DELETE_IN_PROGRESS = false;
	        let FEED_SORT_KEY = 'title';
	        let FEED_SORT_DIR = 'asc';
	        const FEED_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

	        function initFeedUI() {
	          FEED_ROWS = Array.from(document.querySelectorAll('.feed-row'));
	          FEED_CHECKBOXES = Array.from(document.querySelectorAll('.feed-select'));
	          FEED_SELECTED_COUNT_EL = document.getElementById('selected-feed-count');
	          FEED_MATCH_COUNT_EL = document.getElementById('feed-match-count');
	          FEED_TOTAL_COUNT_EL = document.getElementById('feed-total-count');
	          FEED_BULK_DELETE_BUTTON_EL = document.getElementById('bulk-delete-feeds-button');
	          FEED_SELECT_ALL_EL = document.getElementById('select-all-feeds');
	          setupFeedTableResizing();
	          setupFeedTableSorting();
	          setupFeedDeleteButtons();
          updateFeedMatchCount();
          updateFeedSelectionState();
        }

        function updateFeedMatchCount() {
          const total = FEED_ROWS.length;
          const visible = FEED_ROWS.filter((row) => !row.hidden).length;
          const query = (document.getElementById('feed-search')?.value || '').trim();
          const empty = document.getElementById('no-matches');
          if (empty) empty.hidden = visible !== 0 || !query;
          if (!FEED_MATCH_COUNT_EL) return;
          FEED_MATCH_COUNT_EL.textContent = query ? ('Showing ' + visible + ' of ' + total) : ('Showing ' + total);
        }

        function scheduleFeedFilter() {
          if (FEED_FILTER_TIMER) {
            clearTimeout(FEED_FILTER_TIMER);
          }
          FEED_FILTER_TIMER = setTimeout(filterFeedRows, 120);
        }

        function getSortValue(row, key) {
          const prop = 'sort' + key.charAt(0).toUpperCase() + key.slice(1);
          return (row.dataset && row.dataset[prop]) ? row.dataset[prop] : '';
        }

        function updateFeedSortIndicators(table) {
          const headerCells = Array.from(table.querySelectorAll('th[data-sort-key]'));
          headerCells.forEach((th) => {
            const key = th.getAttribute('data-sort-key') || '';
            const indicator = th.querySelector('.sort-indicator');
            const active = key === FEED_SORT_KEY;

            if (indicator) {
              indicator.textContent = active ? (FEED_SORT_DIR === 'asc' ? '^' : 'v') : '';
            }
            th.setAttribute('aria-sort', active ? (FEED_SORT_DIR === 'asc' ? 'ascending' : 'descending') : 'none');
          });
        }

        function sortFeedTableBy(key) {
          const table = document.querySelector('table.table-feeds');
          const tbody = document.getElementById('feed-table-body');
          if (!table || !tbody) return;

          if (FEED_SORT_KEY === key) {
            FEED_SORT_DIR = FEED_SORT_DIR === 'asc' ? 'desc' : 'asc';
          } else {
            FEED_SORT_KEY = key;
            FEED_SORT_DIR = 'asc';
          }

          const dirMultiplier = FEED_SORT_DIR === 'asc' ? 1 : -1;
          const rows = Array.from(tbody.querySelectorAll('.feed-row'));
          rows.sort((a, b) => {
            const av = getSortValue(a, FEED_SORT_KEY);
            const bv = getSortValue(b, FEED_SORT_KEY);
            return dirMultiplier * FEED_COLLATOR.compare(av, bv);
          });

          const fragment = document.createDocumentFragment();
          rows.forEach((row) => fragment.appendChild(row));
          tbody.appendChild(fragment);

          updateFeedSortIndicators(table);
        }

        function setupFeedTableSorting() {
          const table = document.querySelector('table.table-feeds');
          if (!table) return;

          table.querySelectorAll('button.th-button[data-sort-key]').forEach((button) => {
            button.addEventListener('click', () => {
              const key = button.getAttribute('data-sort-key') || '';
              if (!key) return;
              sortFeedTableBy(key);
            });
          });

          updateFeedSortIndicators(table);
        }

        function setupFeedTableResizing() {
          const table = document.querySelector('table.table-feeds');
          if (!table) return;

          const storageKey = 'email-to-rss.admin.feedsTable.colWidths';
          const minWidths = {
            title: 220,
            feedId: 120,
            email: 160,
            rss: 160,
            actions: 160,
          };
          const defaultWidths = {
            title: 340,
            feedId: 160,
            email: 220,
            rss: 220,
            actions: 200,
          };

          const cols = Array.from(table.querySelectorAll('colgroup col'));
          const colByKey = {};
          cols.forEach((col) => {
            const key = col.getAttribute('data-col');
            if (key) colByKey[key] = col;
          });

          // Restore widths
          try {
            const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
            Object.keys(saved || {}).forEach((key) => {
              const px = Number(saved[key]);
              if (!colByKey[key] || !Number.isFinite(px)) return;
              colByKey[key].style.width = px + 'px';
            });
          } catch {
            // Ignore bad localStorage values
          }

          const persist = () => {
            try {
              const out = {};
              Object.keys(colByKey).forEach((key) => {
                if (key === 'select') return;
                const px = parseInt(colByKey[key].style.width || '0', 10);
                if (Number.isFinite(px) && px > 0) out[key] = px;
              });
              localStorage.setItem(storageKey, JSON.stringify(out));
            } catch {
              // localStorage may be unavailable in some modes; ignore
            }
          };

          let active = null;
          let rafId = 0;
          let pendingWidth = 0;

          table.querySelectorAll('.col-resizer').forEach((handle) => {
            handle.addEventListener('pointerdown', (event) => {
              event.preventDefault();
              event.stopPropagation();

              const key = handle.getAttribute('data-col');
              const col = key ? colByKey[key] : null;
              if (!key || !col) return;

              const th = handle.closest('th');
              const startWidth = th ? th.getBoundingClientRect().width : parseInt(col.style.width || '0', 10) || 120;

              active = { key, col, startX: event.clientX, startWidth };
              document.body.classList.add('is-resizing');
              handle.setPointerCapture(event.pointerId);
            });

            handle.addEventListener('pointermove', (event) => {
              if (!active) return;
              const minPx = minWidths[active.key] || 120;
              const nextWidth = Math.max(minPx, Math.round(active.startWidth + (event.clientX - active.startX)));
              pendingWidth = nextWidth;
              if (rafId) return;
              rafId = requestAnimationFrame(() => {
                active.col.style.width = pendingWidth + 'px';
                rafId = 0;
              });
            });

            const finish = () => {
              if (!active) return;
              active = null;
              document.body.classList.remove('is-resizing');
              persist();
            };
            handle.addEventListener('pointerup', finish);
            handle.addEventListener('pointercancel', finish);

            handle.addEventListener('dblclick', (event) => {
              event.preventDefault();
              event.stopPropagation();
              const key = handle.getAttribute('data-col');
              const col = key ? colByKey[key] : null;
              const px = key ? defaultWidths[key] : null;
              if (!key || !col || !px) return;
              col.style.width = px + 'px';
              persist();
            });
          });
        }

        const DELETE_CONFIRM_LABEL = 'Confirm delete';
        const DELETE_LOADING_LABEL = 'Deleting...';
        const DELETE_CONFIRM_TIMEOUT_MS = 4000;

        function getDeleteView() {
          return new URL(window.location.href).searchParams.get('view') || 'list';
        }

        function resetDeleteButton(buttonEl) {
          if (!buttonEl) return;
          buttonEl.classList.remove('is-confirming');
          buttonEl.removeAttribute('data-confirming');
          buttonEl.disabled = false;
          const original = buttonEl.dataset.originalLabel || (buttonEl.textContent || '').trim() || 'Delete';
          buttonEl.innerHTML = original;
        }

        function animateRowRemoval(row, onDone) {
          if (!row) {
            if (onDone) onDone();
            return;
          }

          const isListItem = row.tagName.toLowerCase() === 'li';
          if (isListItem) {
            row.style.maxHeight = row.getBoundingClientRect().height + 'px';
            row.style.overflow = 'hidden';
          }

          row.classList.add('is-removing');

          requestAnimationFrame(() => {
            if (isListItem) {
              row.style.maxHeight = '0px';
              row.style.marginTop = '0px';
              row.style.marginBottom = '0px';
              row.style.paddingTop = '0px';
              row.style.paddingBottom = '0px';
            }
          });

          window.setTimeout(() => {
            row.remove();
            if (onDone) onDone();
          }, 240);
        }

        async function deleteFeedRequest(feedId, view) {
          const res = await fetch('/admin/feeds/' + encodeURIComponent(feedId) + '/delete?view=' + encodeURIComponent(view), {
            method: 'POST',
            headers: {
              'Accept': 'application/json',
            },
            credentials: 'same-origin',
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            const message = data && data.error ? String(data.error) : ('Request failed (' + res.status + ')');
            throw new Error(message);
          }
          return data;
        }

        function refreshFeedRowCache() {
          FEED_ROWS = Array.from(document.querySelectorAll('.feed-row'));
          FEED_CHECKBOXES = Array.from(document.querySelectorAll('.feed-select'));
          if (FEED_TOTAL_COUNT_EL) {
            FEED_TOTAL_COUNT_EL.textContent = String(FEED_ROWS.length);
          }
          updateFeedMatchCount();
          updateFeedSelectionState();
        }

        function setupFeedDeleteButtons() {
          const buttons = Array.from(document.querySelectorAll('button[data-delete-kind="feed"]'));
          buttons.forEach((button) => {
            if (button.dataset.deleteReady === 'true') return;
            button.dataset.deleteReady = 'true';
            const original = (button.textContent || '').trim() || 'Delete';
            button.dataset.originalLabel = original;

            let confirming = false;
            let confirmTimer = 0;
            let inFlight = false;

            const startConfirm = () => {
              confirming = true;
              button.classList.add('is-confirming');
              button.setAttribute('data-confirming', 'true');
              button.innerHTML = DELETE_CONFIRM_LABEL;
              if (confirmTimer) window.clearTimeout(confirmTimer);
              confirmTimer = window.setTimeout(() => {
                confirming = false;
                resetDeleteButton(button);
              }, DELETE_CONFIRM_TIMEOUT_MS);
            };

            button.addEventListener('click', async (event) => {
              event.preventDefault();
              if (inFlight) return;

              if (!confirming) {
                startConfirm();
                return;
              }

              if (confirmTimer) window.clearTimeout(confirmTimer);
              inFlight = true;
              setButtonLoading(button, true, DELETE_LOADING_LABEL);

              const toast = window.showToast
                ? window.showToast('Deleting feed...', { type: 'info', loading: true, duration: 0 })
                : null;

              const feedId = button.getAttribute('data-feed-id') || '';
              const view = button.getAttribute('data-view') || getDeleteView();
              const row = button.closest('.feed-row');

              try {
                await deleteFeedRequest(feedId, view);

                if (toast && toast.update) {
                  toast.update('Feed deleted.', { type: 'success', loading: false, duration: 3200 });
                } else if (window.showToast) {
                  window.showToast('Feed deleted.', { type: 'success' });
                }

                animateRowRemoval(row, () => {
                  refreshFeedRowCache();
                });
	              } catch (error) {
	                if (toast && toast.update) {
	                  toast.update('Delete failed: ' + (error && error.message ? error.message : 'Unknown error'), { type: 'error', loading: false });
	                } else if (window.showToast) {
	                  window.showToast('Delete failed: ' + (error && error.message ? error.message : 'Unknown error'), { type: 'error' });
	                }
	                setButtonLoading(button, false);
	                confirming = false;
	                resetDeleteButton(button);
	              } finally {
                inFlight = false;
                if (!row) {
                  setButtonLoading(button, false);
                  confirming = false;
                  resetDeleteButton(button);
                }
              }
            });

            button.addEventListener('keydown', (event) => {
              if (event.key === 'Escape' && confirming && !inFlight) {
                confirming = false;
                if (confirmTimer) window.clearTimeout(confirmTimer);
                resetDeleteButton(button);
              }
            });
          });
        }

        function updateFeedSelectionState() {
          if (!FEED_CHECKBOXES.length) {
            return;
          }

          const selected = FEED_CHECKBOXES.filter((checkbox) => checkbox.checked);

          if (FEED_SELECTED_COUNT_EL) {
            FEED_SELECTED_COUNT_EL.textContent = selected.length + ' selected';
          }
          if (FEED_BULK_DELETE_BUTTON_EL) {
            FEED_BULK_DELETE_BUTTON_EL.disabled = selected.length === 0;
          }
          if (FEED_SELECT_ALL_EL) {
            const visibleCheckboxes = FEED_CHECKBOXES.filter((checkbox) => !(checkbox.closest('tr')?.hidden));
            FEED_SELECT_ALL_EL.checked = visibleCheckboxes.length > 0 && visibleCheckboxes.every((checkbox) => checkbox.checked);
          }
        }

        function toggleAllFeeds(checked) {
          FEED_CHECKBOXES.forEach((checkbox) => {
            if (!checkbox.closest('tr')?.hidden) {
              checkbox.checked = checked;
            }
          })
          updateFeedSelectionState();
        }

        function setVisibleFeedSelection(checked) {
          FEED_CHECKBOXES.forEach((checkbox) => {
            if (!checkbox.closest('tr')?.hidden) {
              checkbox.checked = checked;
            }
          })
          updateFeedSelectionState();
        }

        function selectMatchingFeeds() {
          setVisibleFeedSelection(true);
        }

        function clearFeedSelection() {
          FEED_CHECKBOXES.forEach((checkbox) => {
            checkbox.checked = false;
          })
          updateFeedSelectionState();
        }

        function filterFeedRows() {
          const query = (document.getElementById('feed-search')?.value || '').toLowerCase().trim();
          FEED_ROWS.forEach((row) => {
            const haystack = row.getAttribute('data-search') || '';
            row.hidden = !!query && !haystack.includes(query);
          });
          updateFeedMatchCount();
          updateFeedSelectionState();
        }

	        function confirmBulkFeedDelete() {
	          const selected = FEED_CHECKBOXES.filter((checkbox) => checkbox.checked).length;
	          if (selected === 0) return false;
	
	          const query = (document.getElementById('feed-search')?.value || '').trim();
	          const extra =
	            selected >= 50 && !query
	              ? '\\n\\nThis is a large delete. Tip: use Search to narrow down spam first.'
	              : '';
	          return confirm(
	            'Delete ' +
	              selected +
	              ' selected feed(s)? This disables the feeds immediately. Stored emails are cleaned up best-effort and may take a while.' +
	              extra,
	          );
	        }

	        function setButtonLoading(buttonEl, loading, label) {
	          if (!buttonEl) return;
	          if (loading) {
	            if (!buttonEl.dataset.originalLabel) {
	              buttonEl.dataset.originalLabel = (buttonEl.textContent || '').trim();
	            }
	            const text = label || 'Working...';
	            buttonEl.classList.add('is-loading');
	            buttonEl.disabled = true;
	            buttonEl.innerHTML = '<span class=\"spinner\" aria-hidden=\"true\"></span>' + text;
	            return;
	          }
	
	          const original = buttonEl.dataset.originalLabel || (buttonEl.textContent || '').trim();
	          buttonEl.classList.remove('is-loading');
	          buttonEl.innerHTML = original;
	        }

	        function removeFeedRowsById(feedIds) {
	          const toRemove = new Set((feedIds || []).map((v) => String(v)));
	          if (toRemove.size === 0) return;
	
	          FEED_ROWS.forEach((row) => {
	            const checkbox = row.querySelector('input.feed-select');
	            const id = checkbox ? checkbox.value : '';
	            if (toRemove.has(id)) {
	              row.remove();
	            }
	          });
	
	          FEED_ROWS = Array.from(document.querySelectorAll('.feed-row'));
	          FEED_CHECKBOXES = Array.from(document.querySelectorAll('.feed-select'));
	
	          if (FEED_TOTAL_COUNT_EL) {
	            FEED_TOTAL_COUNT_EL.textContent = String(FEED_ROWS.length);
	          }
	        }

	        function onBulkFeedDeleteSubmit(event) {
	          if (event && event.preventDefault) event.preventDefault();
	          void bulkDeleteSelectedFeeds();
	          return false;
	        }

	        async function bulkDeleteSelectedFeeds() {
	          if (FEED_BULK_DELETE_IN_PROGRESS) return;
	          const selectedIds = FEED_CHECKBOXES.filter((checkbox) => checkbox.checked).map((checkbox) => checkbox.value);
	          if (selectedIds.length === 0) {
	            if (window.showToast) window.showToast('No feeds selected.', { type: 'info' });
	            return;
	          }
	          if (!confirmBulkFeedDelete()) {
	            return;
	          }
	
	          FEED_BULK_DELETE_IN_PROGRESS = true;
	          setButtonLoading(FEED_BULK_DELETE_BUTTON_EL, true, 'Deleting...');
	
	          const toast = window.showToast
	            ? window.showToast('Deleting ' + selectedIds.length + ' feed(s)...', { type: 'info', loading: true, duration: 0 })
	            : null;
	
	          const batchSize = 10;
	          let deletedTotal = 0;
	          const failed = [];
	
	          try {
	            for (let i = 0; i < selectedIds.length; i += batchSize) {
	              const batch = selectedIds.slice(i, i + batchSize);
	              const res = await fetch('/admin/feeds/bulk-delete', {
	                method: 'POST',
	                headers: {
	                  'Content-Type': 'application/json',
	                  'Accept': 'application/json',
	                },
	                credentials: 'same-origin',
	                body: JSON.stringify({ feedIds: batch }),
	              });
	
	              let data = {};
	              if (window.parseJsonResponseOrThrow) {
	                data = await window.parseJsonResponseOrThrow(res, { prefix: 'Bulk feed delete failed' });
	              } else {
	                data = await res.json().catch(() => ({}));
	                if (!res.ok) {
	                  const message = data && data.error ? String(data.error) : ('Bulk feed delete failed (HTTP ' + res.status + ')');
	                  throw new Error(message);
	                }
	              }
	
	              const deletedIds = Array.isArray(data.deletedFeedIds) ? data.deletedFeedIds : batch;
	              const failedIds = Array.isArray(data.failedFeedIds) ? data.failedFeedIds : [];
	              const failureDetails = Array.isArray(data.failures) ? data.failures : [];
	
	              removeFeedRowsById(deletedIds);
	              deletedTotal += deletedIds.length;
	
	              if (toast && toast.update) {
	                const done = Math.min(i + batch.length, selectedIds.length);
	                toast.update('Deleting... (' + done + ' of ' + selectedIds.length + ')', { type: 'info' });
	              }
	
	              // Keep selection state consistent as rows disappear.
	              updateFeedMatchCount();
	              updateFeedSelectionState();

		              // If a batch fails for some feeds, retry those one-by-one using the bulk-delete
		              // endpoint with a single id (keeps semantics consistent and avoids hiding active feeds).
		              if (failedIds.length > 0) {
	                if (toast && toast.update) {
	                  toast.update('Retrying ' + failedIds.length + ' failed feed(s) one-by-one...', { type: 'info' });
	                }

		                const stillFailed = [];
		                for (let j = 0; j < failedIds.length; j++) {
		                  const feedId = String(failedIds[j] || '');
		                  if (!feedId) continue;
		                  try {
		                    const retryRes = await fetch('/admin/feeds/bulk-delete', {
		                      method: 'POST',
		                      headers: {
		                        'Content-Type': 'application/json',
		                        'Accept': 'application/json',
		                      },
		                      credentials: 'same-origin',
		                      body: JSON.stringify({ feedIds: [feedId] }),
		                    });

		                    let retryData = {};
		                    if (window.parseJsonResponseOrThrow) {
		                      retryData = await window.parseJsonResponseOrThrow(retryRes, { prefix: 'Retry delete failed' });
		                    } else {
		                      retryData = await retryRes.json().catch(() => ({}));
		                      if (!retryRes.ok) {
		                        const message = retryData && retryData.error ? String(retryData.error) : ('Retry delete failed (HTTP ' + retryRes.status + ')');
		                        throw new Error(message);
		                      }
		                    }

		                    const retryDeleted = Array.isArray(retryData.deletedFeedIds) ? retryData.deletedFeedIds : [];
		                    const retryFailed = Array.isArray(retryData.failedFeedIds) ? retryData.failedFeedIds : [];

		                    if (retryDeleted.includes(feedId)) {
		                      removeFeedRowsById([feedId]);
		                      deletedTotal += 1;
		                    } else if (retryFailed.includes(feedId)) {
		                      stillFailed.push(feedId);
		                    } else {
		                      stillFailed.push(feedId);
		                    }
		                  } catch (e) {
		                    stillFailed.push(feedId);
		                  }

	                  if (toast && toast.update) {
	                    toast.update('Retrying... (' + (j + 1) + ' of ' + failedIds.length + ')', { type: 'info' });
	                  }
	                }

	                // Replace failed ids from this batch with only the ones that still failed after retry.
	                if (stillFailed.length > 0) {
	                  failed.push(...stillFailed);
	                  if (window.showToast && failureDetails.length > 0) {
	                    const first = failureDetails[0] && failureDetails[0].error ? String(failureDetails[0].error) : '';
	                    if (first) {
	                      window.showToast('Some feeds failed to delete: ' + first, { type: 'error' });
	                    }
	                  }
	                }

	                updateFeedMatchCount();
	                updateFeedSelectionState();
	              }
	            }
	
	            if (toast && toast.dismiss) toast.dismiss();
	            const uniqueFailed = Array.from(new Set(failed.map((v) => String(v)).filter(Boolean)));
	            if (uniqueFailed.length > 0) {
	              if (window.showToast) {
	                window.showToast(
	                  'Deleted ' + deletedTotal + ' feed(s). ' + uniqueFailed.length + ' failed (still visible).',
	                  { type: 'error' },
	                );
	              }
	            } else {
	              if (window.showToast) window.showToast('Deleted ' + deletedTotal + ' feed(s).', { type: 'success' });
	            }
	          } catch (error) {
	            if (toast && toast.dismiss) toast.dismiss();
	            if (window.showToast) {
	              window.showToast((error && error.message) ? error.message : 'Bulk feed delete failed.', { type: 'error' });
	            }
	          } finally {
	            FEED_BULK_DELETE_IN_PROGRESS = false;
	            setButtonLoading(FEED_BULK_DELETE_BUTTON_EL, false);
	            updateFeedSelectionState();
	          }
	        }

	        document.addEventListener('DOMContentLoaded', () => {
	          initFeedUI();
              document.querySelectorAll('[data-control="onBulkFeedDeleteSubmit"]').forEach(el => el.addEventListener('submit', onBulkFeedDeleteSubmit));
              document.querySelectorAll('[data-control="scheduleFeedFilter"]').forEach(el => el.addEventListener('input', scheduleFeedFilter));
              document.querySelectorAll('[data-control="selectMatchingFeeds"]').forEach(el => el.addEventListener('click', selectMatchingFeeds));
              document.querySelectorAll('[data-control="clearFeedSelection"]').forEach(el => el.addEventListener('click', clearFeedSelection));
              document.querySelectorAll('[data-control="toggleAllFeeds"]').forEach(el => el.addEventListener('change', event => toggleAllFeeds(event.currentTarget.checked)));
              document.querySelectorAll('[data-control="updateFeedSelectionState"]').forEach(el => el.addEventListener('change', updateFeedSelectionState));
	        });
      `)};
        </script>
      `,
    ),
  );
});

// Create a new feed
app.post("/feeds/create", async (c) => {
  // Type assertion for environment variables
  const env = c.env as unknown as Env;
  const emailStorage = env.EMAIL_STORAGE;

  try {
    const formData = await c.req.formData();
    const title = formData.get("title")?.toString() || "";
    const description = formData.get("description")?.toString();
    const language = formData.get("language")?.toString() || "en";
    const view = formData.get("view")?.toString() === "table" ? "table" : "list";
    const allowedSenders = parseAllowedSenders(
      formData.get("allowed_senders")?.toString() || "",
    );

    // Validate inputs
    const parsedData = createFeedSchema.parse({
      title,
      description,
      language,
      allowedSenders,
    });

    // Generate a feed ID
    const feedId = generateFeedId();
    if (await emailStorage.get(`feed:${feedId}:config`)) {
      return c.text("Address already in use. Please retry.", 409);
    }

    // Create feed configuration
    const feedConfig: FeedConfig = {
      title: parsedData.title,
      description: parsedData.description,
      language: parsedData.language,
      site_url: `https://${env.DOMAIN}/rss/${feedId}`,
      feed_url: `https://${env.DOMAIN}/rss/${feedId}`,
      allowed_senders: parsedData.allowedSenders,
      rss_token: crypto.randomUUID(),
      created_at: Date.now(),
      updated_at: Date.now(),
    };

    // Create feed metadata
    const feedMetadata: FeedMetadata = {
      emails: [],
    };

    // Store feed configuration and metadata
    await emailStorage.put(`feed:${feedId}:config`, JSON.stringify(feedConfig));
    await emailStorage.put(
      `feed:${feedId}:metadata`,
      JSON.stringify(feedMetadata),
    );

    // Add feed to the list of all feeds
    await updateFeedInList(
      emailStorage,
      feedId,
      parsedData.title,
      parsedData.description,
      feedConfig.rss_token,
    );

    // Focus the created feed without putting its private RSS token in the URL.
    return c.redirect(`/admin?view=${view}#feed-${feedId}`);
  } catch (error) {
    console.error("Error creating feed");
    return c.text("Error creating feed. Please try again.", 400);
  }
});

function editForm(feedId: string, feedConfig: FeedConfig, domain: string) {
  const url = subscriptionUrl(domain, feedId, feedConfig.rss_token);
  return html`
    <form class="feed-editor" action="/admin/feeds/${feedId}/edit" method="post" data-id="${feedId}">
      <input type="hidden" name="language" value="${feedConfig.language || "en"}" />
      <section class="access-panel">
        ${copyField("RSS", url)}
        ${reederButton(url, feedConfig.title)}
        ${url ? html`<details>
          <summary>Replace private link</summary>
          <label><input type="checkbox" name="replace_rss_url" value="yes" />
            Replace on save. The current link will stop working in all readers.</label>
        </details>` : ""}
      </section>
      <div class="form-group">
        <label for="edit-title">Feed title</label>
        <input
          type="text"
          id="edit-title"
          name="title"
          value="${feedConfig.title}"
          required
        />
      </div>

      <div class="form-group">
        <label for="edit-description">Description</label>
        <textarea id="edit-description" name="description" rows="2">
${feedConfig.description || ""}</textarea
        >
      </div>

      <div class="form-group">
        <label for="icon_url">Feed icon (optional)</label>
        <input type="url" id="icon_url" name="icon_url" maxlength="2048"
          value="${feedConfig.icon_url || ""}" placeholder="Automatic from sender"
          pattern="https://.+" aria-describedby="icon-help" />
        <small id="icon-help">Square PNG, JPEG or GIF up to 512 KB. Clear for automatic.</small>
      </div>

      <details class="form-group sender-settings">
        <summary>Sender rules</summary>
        <label for="edit-allowed_senders"
          >Allowed senders (optional, one email or domain per
          line)</label
        >
        <textarea
          id="edit-allowed_senders"
          name="allowed_senders"
          rows="2"
          placeholder="newsletter@example.com&#10;news.example.org"
        >
${(feedConfig.allowed_senders || []).join("\n")}</textarea
        >
        <label>
          <input type="checkbox" name="review_unmatched" value="yes"
            ${feedConfig.review_unmatched ? "checked" : ""} />
          Hold other senders for review instead of rejecting them
        </label>
        <small>With review on and no senders listed, all new mail stays out of RSS.
        Review individual messages in Emails. Without review, an empty list allows any authenticated sender.</small>
      </details>
      <footer class="edit-actions">
        <span role="status" aria-live="polite"></span>
        <button type="submit" class="button primary">Save changes</button>
      </footer>
    </form>`;
}

// Edit feed page
app.get("/feeds/:feedId/edit", async (c) => {
  // Type assertion for environment variables
  const env = c.env as unknown as Env;
  const emailStorage = env.EMAIL_STORAGE;
  const feedId = c.req.param("feedId");

  // Get feed configuration
  const feedConfigKey = `feed:${feedId}:config`;
  const feedConfig = (await emailStorage.get(feedConfigKey, {
    type: "json",
  })) as FeedConfig | null;

  if (!feedConfig) {
    return c.text("Feed not found", 404);
  }

  if (c.req.header("X-Feed-Editor") === "sheet") {
    return c.html(editForm(feedId, feedConfig, env.DOMAIN));
  }

  return c.html(
    layout(
      c.get("nonce"),
      "Edit Feed",
      html`
        <div class="container fade-in">
          <div class="header-with-actions">
            <div class="header-title">
              <h1>${feedConfig.title} - Edit Feed</h1>
            </div>
            <div class="header-actions">
              <a href="/admin" class="button button-secondary button-back"
                >All feeds</a
              >
            </div>
          </div>

          <div class="card">
            ${editForm(feedId, feedConfig, env.DOMAIN)}
          </div>
        </div>
      `,
    ),
  );
});

// Update feed
app.post("/feeds/:feedId/edit", async (c) => {
  // Type assertion for environment variables
  const env = c.env as unknown as Env;
  const emailStorage = env.EMAIL_STORAGE;
  const feedId = c.req.param("feedId");

  try {
    const formData = await c.req.formData();
    const title = formData.get("title")?.toString() || "";
    const description = formData.get("description")?.toString();
    const language = formData.get("language")?.toString() || "en";
    const allowedSenders = parseAllowedSenders(
      formData.get("allowed_senders")?.toString() || "",
    );

    // Validate inputs
    const parsedData = updateFeedSchema.parse({
      title,
      description,
      language,
      allowedSenders,
    });

    // Get existing feed config
    const feedConfigKey = `feed:${feedId}:config`;
    const existingConfig = (await emailStorage.get(feedConfigKey, {
      type: "json",
    })) as FeedConfig | null;

    if (!existingConfig) {
      return c.text("Feed not found", 404);
    }

    const requestedIcon = formData.has("icon_url")
      ? String(formData.get("icon_url")).trim()
      : existingConfig.icon_url;
    const iconUrl = requestedIcon ? publicImageUrl(requestedIcon, env.DOMAIN) : undefined;
    if (requestedIcon && !iconUrl) return c.text("Use a public HTTPS image URL.", 400);

    const rssToken = existingConfig.rss_token && formData.get("replace_rss_url") !== "yes"
      ? existingConfig.rss_token : crypto.randomUUID();

    const updated: FeedConfig = {
      ...existingConfig,
      icon_url: iconUrl,
      rss_token: rssToken,
      review_unmatched: formData.get("review_unmatched") === "yes",
      title: parsedData.title,
      description: parsedData.description,
      language: parsedData.language,
      allowed_senders: parsedData.allowedSenders,
      updated_at: Date.now(),
    };
    await emailStorage.put(feedConfigKey, JSON.stringify(updated));

    // Update feed in the list of all feeds
    await updateFeedInList(
      emailStorage,
      feedId,
      parsedData.title,
      parsedData.description,
      rssToken,
    );

    const icon = iconPath(env, feedId);
    if (icon) await caches.default.delete("https://" + env.DOMAIN + icon).catch(() => {});
    if (c.req.header("X-Feed-Editor") === "sheet") {
      return c.html(editForm(feedId, updated, env.DOMAIN));
    }
    return c.redirect("/admin");
  } catch (error) {
    console.error("Error updating feed");
    return c.text("Error updating feed. Please try again.", 400);
  }
});

async function deleteKeysWithConcurrency(
  emailStorage: KVNamespace,
  keys: string[],
  concurrency: number,
): Promise<{ ok: string[]; failed: string[] }> {
  const uniqueKeys = Array.from(new Set(keys.filter(Boolean)));
  const ok: string[] = [];
  const failed: string[] = [];
  const limit = Math.max(1, Math.floor(concurrency) || 1);

  for (let i = 0; i < uniqueKeys.length; i += limit) {
    const batch = uniqueKeys.slice(i, i + limit);
    const results = await Promise.allSettled(
      batch.map((key) => emailStorage.delete(key)),
    );
    results.forEach((result, idx) => {
      const key = batch[idx];
      if (result.status === "fulfilled") {
        ok.push(key);
      } else {
        failed.push(key);
      }
    });
  }

  return { ok, failed };
}

async function deleteFeedFast(
  emailStorage: KVNamespace,
  feedId: string,
): Promise<boolean> {
  const result = await deleteFeedFastDetailed(emailStorage, feedId);
  return result.ok;
}

type DeleteFeedFastResult = {
  // "ok" means the feed is deactivated (config deleted). Metadata is best-effort.
  ok: boolean;
  configDeleted: boolean;
  metadataDeleted: boolean;
  errors: string[];
};

async function deleteFeedFastDetailed(
  emailStorage: KVNamespace,
  feedId: string,
): Promise<DeleteFeedFastResult> {
  const feedConfigKey = `feed:${feedId}:config`;
  const feedMetadataKey = `feed:${feedId}:metadata`;

  const errors: string[] = [];
  let configDeleted = false;
  let metadataDeleted = false;

  try {
    await emailStorage.delete(feedConfigKey);
    configDeleted = true;
  } catch (error) {
    errors.push("Feed is still active. Retry deletion.");
    return { ok: false, configDeleted, metadataDeleted, errors };
  }

  // Best-effort: if config is gone the feed is effectively disabled.
  try {
    await emailStorage.delete(feedMetadataKey);
    metadataDeleted = true;
  } catch (error) {
    errors.push(`metadata delete failed: ${String(error)}`);
  }

  return { ok: configDeleted, configDeleted, metadataDeleted, errors };
}

async function purgeFeedKeysStep(
  emailStorage: KVNamespace,
  feedId: string,
  options: { cursor?: string; limit?: number } = {},
): Promise<{
  deletedKeys: string[];
  failedKeys: string[];
  cursor: string;
  listComplete: boolean;
}> {
  const prefix = `feed:${feedId}:`;
  const limit = Math.min(
    1000,
    Math.max(1, Math.floor(options.limit || 100)),
  );
  const cursor = options.cursor || undefined;

  const listed = await emailStorage.list({ prefix, cursor, limit });
  const keys = (listed.keys || []).map((k) => k.name);
  const { ok, failed } = await deleteKeysWithConcurrency(emailStorage, keys, 35);

  return {
    deletedKeys: ok,
    failedKeys: failed,
    cursor: listed.cursor || "",
    listComplete: !!listed.list_complete,
  };
}

// Delete feed
app.post("/feeds/:feedId/delete", async (c) => {
  const env = c.env as unknown as Env;
  const emailStorage = env.EMAIL_STORAGE;
  const feedId = c.req.param("feedId");
  const view = c.req.query("view") === "table" ? "table" : "list";
  const wantsJson = (c.req.header("Accept") || "").includes("application/json");

  try {
    if (!await deleteFeedFast(emailStorage, feedId) ||
        !await removeFeedFromList(emailStorage, feedId)) {
      const error = "Feed deletion incomplete. Refresh and retry.";
      return wantsJson ? c.json({ ok: false, error }, 503) : c.text(error, 503);
    }

    // Only start cleanup after confirmed deactivation and dashboard removal.
    // Use the UI purge endpoint for full, user-visible progress.
    waitUntilSafe(c, purgeFeedKeysStep(emailStorage, feedId));
    if (wantsJson) {
      return c.json({ ok: true, feedId });
    }
    return c.redirect(`/admin?view=${view}`);
  } catch (error) {
    console.error("Error deleting feed");
    if (wantsJson) {
      return c.json({ ok: false, error: "Error deleting feed. Please try again." }, 400);
    }
    return c.text("Error deleting feed. Please try again.", 400);
  }
});

// Purge all keys for a feed in small steps (used by the admin UI after deleting feeds).
app.post("/feeds/:feedId/purge", async (c) => {
  const env = c.env as unknown as Env;
  const emailStorage = env.EMAIL_STORAGE;
  const feedId = c.req.param("feedId");

  try {
    const body = (await c.req.json().catch(() => null)) as {
      cursor?: unknown;
      limit?: unknown;
    } | null;

    const cursor = body?.cursor ? String(body.cursor) : undefined;
    // Keep purge requests small to avoid Cloudflare per-request limits.
    const limit = Number.isFinite(Number(body?.limit))
      ? Number(body?.limit)
      : 100;

    if (await emailStorage.get(`feed:${feedId}:config`)) {
      return c.json({ok:false, error:"Cannot purge an active feed."}, 409);
    }
    const step = await purgeFeedKeysStep(emailStorage, feedId, {
      cursor,
      limit,
    });

    return c.json({
      ok: step.failedKeys.length === 0,
      deletedCount: step.deletedKeys.length,
      failedCount: step.failedKeys.length,
      cursor: step.cursor,
      listComplete: step.listComplete,
    });
  } catch (error) {
    console.error("Error purging feed keys");
    return c.json({ ok: false, error: "Error purging feed keys" }, 500);
  }
});

// Bulk delete feeds selected in the dashboard
app.post("/feeds/bulk-delete", async (c) => {
  const env = c.env as unknown as Env;
  const emailStorage = env.EMAIL_STORAGE;
  const contentType = c.req.header("Content-Type") || "";
  const wantsJson =
    contentType.includes("application/json") ||
    (c.req.header("Accept") || "").includes("application/json");

  try {
    if (wantsJson) {
      const body = (await c.req.json().catch(() => null)) as {
        feedIds?: unknown;
      } | null;

      const rawIds = Array.isArray(body?.feedIds) ? body?.feedIds : [];
      const parsedFeedIds = Array.from(
        new Set(rawIds.map((value) => String(value)).filter(Boolean)),
      );

      if (parsedFeedIds.length === 0) {
        return c.json({ ok: false, error: "No feeds were selected." }, 400);
      }

      // The UI batches requests; cap to avoid accidental huge deletes in one request.
      if (parsedFeedIds.length > 50) {
        return c.json(
          {
            ok: false,
            error:
              "Too many feedIds for a single request. Please delete in smaller batches.",
          },
          413,
        );
      }

      const okIds: string[] = [];
      const failures: Array<{ feedId: string; error: string }> = [];
      const warnings: Array<{ feedId: string; warning: string }> = [];

      // Keep this request intentionally small/cheap (the UI already batches calls).
      for (const feedId of parsedFeedIds) {
        try {
          const result = await deleteFeedFastDetailed(emailStorage, feedId);
          if (!result.ok) {
            failures.push({
              feedId,
              error:
                result.errors.join("; ") ||
                "Failed to delete feed config (feed may still be active).",
            });
            continue;
          }

          if (!result.metadataDeleted) {
            warnings.push({
              feedId,
              warning:
                "Feed config deleted, but metadata cleanup failed. This is usually safe, but storage cleanup may be incomplete.",
            });
          }

          okIds.push(feedId);
        } catch (error) {
          console.error("Error bulk deleting feed:");
          failures.push({ feedId, error: String(error) });
        }
      }

      const deletedFeedIds = await removeFeedsFromListBulk(emailStorage, okIds);

      // If config deletion succeeded but list removal didn't, surface it explicitly.
      const removed = new Set(deletedFeedIds);
      okIds.forEach((feedId) => {
        if (!removed.has(feedId)) {
          failures.push({
            feedId,
            error:
              "Feed config deleted, but failed to remove it from feeds:list. Refresh and try again.",
          });
        }
      });

      const failedFeedIds = Array.from(new Set(failures.map((f) => f.feedId)));

      return c.json({
        ok: failedFeedIds.length === 0,
        deletedFeedIds,
        failedFeedIds,
        failures,
        warnings,
      });
    }

    const formData = await c.req.formData();
    const view = formData.get("view")?.toString() === "table" ? "table" : "list";
    const redirectBase = `/admin?view=${view}`;
    const rawIds = formData.getAll("feedIds").map((value) => value.toString());
    const parsedFeedIds = Array.from(new Set(rawIds.filter(Boolean)));

    if (parsedFeedIds.length === 0) {
      return c.redirect(`${redirectBase}&message=bulkDeleteNoop`);
    }

    const okIds: string[] = [];

    for (const feedId of parsedFeedIds) {
      try {
        const result = await deleteFeedFastDetailed(emailStorage, feedId);
        if (result.ok) okIds.push(feedId);
      } catch (error) {
        console.error("Error bulk deleting feed:");
      }
    }

    const deletedFeedIds = await removeFeedsFromListBulk(emailStorage, okIds);

    return c.redirect(
      `${redirectBase}&message=bulkDeleted&count=${deletedFeedIds.length}`,
    );
  } catch (error) {
    console.error("Error bulk deleting feeds");
    return wantsJson
      ? c.json(
          {
            ok: false,
            error:
              "Server error while deleting feeds. This can happen if Cloudflare is rate-limiting requests or if the Worker hit a plan quota. Please try again.",
          },
          500,
        )
      : c.text("Error bulk deleting feeds. Please try again.", 500);
  }
});

// View all emails for a feed
app.get("/feeds/:feedId/emails", async (c) => {
  // Type assertion for environment variables
  const env = c.env as unknown as Env;
  const emailStorage = env.EMAIL_STORAGE;
  const feedId = c.req.param("feedId");
  const message = c.req.query("message");
  const count = Number(c.req.query("count") || "0");

  // Get feed configuration and metadata
  const feedConfigKey = `feed:${feedId}:config`;
  const feedMetadataKey = `feed:${feedId}:metadata`;

  const feedConfig = (await emailStorage.get(feedConfigKey, {
    type: "json",
  })) as FeedConfig | null;
  const feedMetadata = (await emailStorage.get(feedMetadataKey, {
    type: "json",
  })) as FeedMetadata | null;

  if (!feedConfig || !feedMetadata) {
    return c.text("Feed not found", 404);
  }

  return c.html(
    layout(
      c.get("nonce"),
      `${feedConfig.title} - Emails`,
      html`
        <div class="container container-wide fade-in">
          <div class="header-with-actions">
            <div class="header-title">
              <h1>${feedConfig.title}</h1>
            </div>
            <div class="header-actions">
              <a href="/admin" class="button button-secondary button-back">All feeds</a>
              <a data-edit-feed href="/admin/feeds/${feedId}/edit" class="button">Edit feed</a>
            </div>
          </div>

          <details class="address-panel">
            <summary>Addresses &amp; subscription</summary>
            <div class="addresses">
              ${copyField("Email", `${feedId}@${env.DOMAIN}`)}
              ${copyField("RSS", subscriptionUrl(env.DOMAIN, feedId, feedConfig.rss_token))}
              ${reederButton(subscriptionUrl(env.DOMAIN, feedId, feedConfig.rss_token), feedConfig.title)}
            </div>
          </details>

	          <h2>
	            Emails (<span id="email-total-count">${feedMetadata.emails.length}</span>)
	          </h2>

          ${message === "bulkDeleted"
            ? html`<div class="card">
                <p>Deleted ${Number.isFinite(count) ? count : 0} email(s).</p>
              </div>`
            : ""}
          ${message === "bulkDeleteNoop"
            ? html`<div class="card"><p>No emails were selected.</p></div>`
            : ""}
          ${feedMetadata.emails.length > 0
            ? html`
	                <form
	                  action="/admin/feeds/${feedId}/emails/bulk-delete"
	                  method="post"
	                  data-control="onBulkEmailDeleteSubmit"
	                >
                  <div class="toolbar">
                    <div class="toolbar-group toolbar-group-fill">
                      <input
                        type="search"
                        id="email-search" aria-label="Search email subjects"
                        class="search"
                        placeholder="Search email subjects"
                        data-control="scheduleEmailFilter"
                      />
                      <span class="pill" id="email-match-count"
                        >Showing ${feedMetadata.emails.length}</span
                      >
                      <span class="pill" id="selected-email-count" aria-live="polite"
                        >0 selected</span
                      >
                      <button
                        type="button"
                        class="button button-small button-secondary"
                        data-control="selectMatchingEmails"
                      >
                        Select Results
                      </button>
                      <button
                        type="button"
                        class="button button-small button-secondary"
                        data-control="clearEmailSelection"
                      >
                        Clear Selection
                      </button>
                      <button
                        id="bulk-delete-emails-button"
                        type="submit"
                        class="button button-small button-danger"
                        disabled
                      >
                        Delete Selected
                      </button>
                    </div>
                  </div>

                  <div class="table-wrap">
                    <table class="table table-emails">
                      <colgroup>
                        <col data-col="select" style="width: 44px;" />
                        <col data-col="subject" style="width: 520px;" />
                        <col data-col="receivedAt" style="width: 220px;" />
                        <col data-col="actions" style="width: 200px;" />
                      </colgroup>
                      <thead>
                        <tr>
                          <th>
                            <input
                              type="checkbox"
                              id="select-all-emails" aria-label="Select all matching emails"
                              data-control="toggleAllEmails"
                            />
                          </th>
                          <th class="th-resizable" data-sort-key="subject" aria-sort="none">
                            <button type="button" class="th-button" data-sort-key="subject">
                              Subject <span class="sort-indicator" aria-hidden="true"></span>
                            </button>
                            <div class="col-resizer" data-col="subject" title="Resize"></div>
                          </th>
                          <th class="th-resizable" data-sort-key="receivedAt" aria-sort="none">
                            <button type="button" class="th-button" data-sort-key="receivedAt">
                              Received <span class="sort-indicator" aria-hidden="true"></span>
                            </button>
                            <div class="col-resizer" data-col="receivedAt" title="Resize"></div>
                          </th>
                          <th class="th-resizable">
                            <span>Actions</span>
                            <div class="col-resizer" data-col="actions" title="Resize"></div>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        ${feedMetadata.emails.map((email: EmailMetadata) => {
                          const subjectDisplay = clampText(email.subject, 180);
                          const subjectHover = clampText(email.subject, 1000);
                          const sortSubject = subjectHover.toLowerCase();
                          const sortReceivedAt = String(email.receivedAt);
                          const searchHaystack = clampText(email.subject, 320).toLowerCase();

                          return html`
                            <tr
                              class="email-row"
                              data-email-key="${email.key}"
                              data-search="${searchHaystack}"
                              data-sort-subject="${sortSubject}"
                              data-sort-received-at="${sortReceivedAt}"
                            >
                              <td>
                                <label class="row-selector">
                                  <input
                                    type="checkbox"
                                    class="email-select" aria-label="Select ${subjectHover}"
                                    name="emailKeys"
                                    value="${email.key}"
                                    data-control="updateEmailSelectionState"
                                  />
                                </label>
                              </td>
                              <td>
                                <a class="truncate row-link" href="/admin/emails/${email.key}" title="${subjectHover}"
                                  >${subjectDisplay || "(No subject)"}</a
                                >
                              </td>
                              <td>
                                ${new Date(email.receivedAt).toLocaleString()}
                              </td>
                              <td>
                                <div class="row-actions">
                                  <a
                                    href="/admin/emails/${email.key}"
                                    class="button button-small"
                                    >View</a
                                  >
                                  <button
                                    type="button"
                                    class="button button-small button-danger button-delete"
                                    data-delete-kind="email"
                                    data-email-key="${email.key}"
                                    data-feed-id="${feedId}"
                                  >
                                    Delete
                                  </button>
                                </div>
                              </td>
                            </tr>
                          `;
                        })}
                      </tbody>
                    </table>
                  </div>
                </form>
              `
            : html`<div class="card">
                <p>
                  No emails received yet. Subscribe to newsletters using the
                  email address above.
                </p>
              </div>`}
        </div>

        <script nonce="${c.get("nonce")}">
          ${raw(`
	        const EMAIL_FEED_ID = ${JSON.stringify(feedId).replace(/</g, "\\u003c")};
	        let EMAIL_ROWS = [];
	        let EMAIL_CHECKBOXES = [];
	        let EMAIL_SELECTED_COUNT_EL = null;
	        let EMAIL_MATCH_COUNT_EL = null;
	        let EMAIL_TOTAL_COUNT_EL = null;
	        let EMAIL_BULK_DELETE_BUTTON_EL = null;
	        let EMAIL_SELECT_ALL_EL = null;
	        let EMAIL_FILTER_TIMER = null;
	        let EMAIL_BULK_DELETE_IN_PROGRESS = false;
	        let EMAIL_SORT_KEY = 'receivedAt';
	        let EMAIL_SORT_DIR = 'desc';
        const EMAIL_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

	        function initEmailUI() {
	          EMAIL_ROWS = Array.from(document.querySelectorAll('.email-row'));
	          EMAIL_CHECKBOXES = Array.from(document.querySelectorAll('.email-select'));
	          EMAIL_SELECTED_COUNT_EL = document.getElementById('selected-email-count');
	          EMAIL_MATCH_COUNT_EL = document.getElementById('email-match-count');
	          EMAIL_TOTAL_COUNT_EL = document.getElementById('email-total-count');
	          EMAIL_BULK_DELETE_BUTTON_EL = document.getElementById('bulk-delete-emails-button');
	          EMAIL_SELECT_ALL_EL = document.getElementById('select-all-emails');
	          setupEmailTableResizing();
	          setupEmailTableSorting();
	          setupEmailDeleteButtons();
	          updateEmailMatchCount();
	          updateEmailSelectionState();
	        }

	        function updateEmailMatchCount() {
	          if (!EMAIL_MATCH_COUNT_EL) return;
	          const total = EMAIL_ROWS.length;
	          const visible = EMAIL_ROWS.filter((row) => !row.hidden).length;
	          const query = (document.getElementById('email-search')?.value || '').trim();
	          EMAIL_MATCH_COUNT_EL.textContent = query ? ('Showing ' + visible + ' of ' + total) : ('Showing ' + total);
	        }

	        function scheduleEmailFilter() {
	          if (EMAIL_FILTER_TIMER) {
	            clearTimeout(EMAIL_FILTER_TIMER);
	          }
	          EMAIL_FILTER_TIMER = setTimeout(filterEmailRows, 120);
        }

        function getEmailSortValue(row, key) {
          const prop = 'sort' + key.charAt(0).toUpperCase() + key.slice(1);
          return (row.dataset && row.dataset[prop]) ? row.dataset[prop] : '';
        }

        function updateEmailSortIndicators(table) {
          const headerCells = Array.from(table.querySelectorAll('th[data-sort-key]'));
          headerCells.forEach((th) => {
            const key = th.getAttribute('data-sort-key') || '';
            const indicator = th.querySelector('.sort-indicator');
            const active = key === EMAIL_SORT_KEY;

            if (indicator) {
              indicator.textContent = active ? (EMAIL_SORT_DIR === 'asc' ? '^' : 'v') : '';
            }
            th.setAttribute('aria-sort', active ? (EMAIL_SORT_DIR === 'asc' ? 'ascending' : 'descending') : 'none');
          });
        }

        function sortEmailTableBy(key) {
          const table = document.querySelector('table.table-emails');
          const tbody = table ? table.querySelector('tbody') : null;
          if (!table || !tbody) return;

          if (EMAIL_SORT_KEY === key) {
            EMAIL_SORT_DIR = EMAIL_SORT_DIR === 'asc' ? 'desc' : 'asc';
          } else {
            EMAIL_SORT_KEY = key;
            // Default Received sorting to newest-first
            EMAIL_SORT_DIR = key === 'receivedAt' ? 'desc' : 'asc';
          }

          const dirMultiplier = EMAIL_SORT_DIR === 'asc' ? 1 : -1;
          const rows = Array.from(tbody.querySelectorAll('.email-row'));
          rows.sort((a, b) => {
            const av = getEmailSortValue(a, EMAIL_SORT_KEY);
            const bv = getEmailSortValue(b, EMAIL_SORT_KEY);
            return dirMultiplier * EMAIL_COLLATOR.compare(av, bv);
          });

          const fragment = document.createDocumentFragment();
          rows.forEach((row) => fragment.appendChild(row));
          tbody.appendChild(fragment);

          updateEmailSortIndicators(table);
        }

        function setupEmailTableSorting() {
          const table = document.querySelector('table.table-emails');
          if (!table) return;

          table.querySelectorAll('button.th-button[data-sort-key]').forEach((button) => {
            button.addEventListener('click', () => {
              const key = button.getAttribute('data-sort-key') || '';
              if (!key) return;
              sortEmailTableBy(key);
            });
          });

          updateEmailSortIndicators(table);
        }

        function setupEmailTableResizing() {
          const table = document.querySelector('table.table-emails');
          if (!table) return;

          const storageKey = 'email-to-rss.admin.emailsTable.colWidths';
          const minWidths = {
            subject: 240,
            receivedAt: 180,
            actions: 160,
          };
          const defaultWidths = {
            subject: 520,
            receivedAt: 220,
            actions: 200,
          };

          const cols = Array.from(table.querySelectorAll('colgroup col'));
          const colByKey = {};
          cols.forEach((col) => {
            const key = col.getAttribute('data-col');
            if (key) colByKey[key] = col;
          });

          try {
            const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
            Object.keys(saved || {}).forEach((key) => {
              const px = Number(saved[key]);
              if (!colByKey[key] || !Number.isFinite(px)) return;
              colByKey[key].style.width = px + 'px';
            });
          } catch {
            // Ignore bad localStorage values
          }

          const persist = () => {
            try {
              const out = {};
              Object.keys(colByKey).forEach((key) => {
                if (key === 'select') return;
                const px = parseInt(colByKey[key].style.width || '0', 10);
                if (Number.isFinite(px) && px > 0) out[key] = px;
              });
              localStorage.setItem(storageKey, JSON.stringify(out));
            } catch {
              // ignore
            }
          };

          let active = null;
          let rafId = 0;
          let pendingWidth = 0;

          table.querySelectorAll('.col-resizer').forEach((handle) => {
            handle.addEventListener('pointerdown', (event) => {
              event.preventDefault();
              event.stopPropagation();

              const key = handle.getAttribute('data-col');
              const col = key ? colByKey[key] : null;
              if (!key || !col) return;

              const th = handle.closest('th');
              const startWidth = th ? th.getBoundingClientRect().width : parseInt(col.style.width || '0', 10) || 200;

              active = { key, col, startX: event.clientX, startWidth };
              document.body.classList.add('is-resizing');
              handle.setPointerCapture(event.pointerId);
            });

            handle.addEventListener('pointermove', (event) => {
              if (!active) return;
              const minPx = minWidths[active.key] || 180;
              const nextWidth = Math.max(minPx, Math.round(active.startWidth + (event.clientX - active.startX)));
              pendingWidth = nextWidth;
              if (rafId) return;
              rafId = requestAnimationFrame(() => {
                active.col.style.width = pendingWidth + 'px';
                rafId = 0;
              });
            });

            const finish = () => {
              if (!active) return;
              active = null;
              document.body.classList.remove('is-resizing');
              persist();
            };
            handle.addEventListener('pointerup', finish);
            handle.addEventListener('pointercancel', finish);

            handle.addEventListener('dblclick', (event) => {
              event.preventDefault();
              event.stopPropagation();
              const key = handle.getAttribute('data-col');
              const col = key ? colByKey[key] : null;
              const px = key ? defaultWidths[key] : null;
              if (!key || !col || !px) return;
              col.style.width = px + 'px';
              persist();
            });
          });
        }

        const EMAIL_DELETE_CONFIRM_LABEL = 'Confirm delete';
        const EMAIL_DELETE_LOADING_LABEL = 'Deleting...';
        const EMAIL_DELETE_CONFIRM_TIMEOUT_MS = 4000;

        function resetEmailDeleteButton(buttonEl) {
          if (!buttonEl) return;
          buttonEl.classList.remove('is-confirming');
          buttonEl.removeAttribute('data-confirming');
          buttonEl.disabled = false;
          const original = buttonEl.dataset.originalLabel || (buttonEl.textContent || '').trim() || 'Delete';
          buttonEl.innerHTML = original;
        }

        function animateEmailRowRemoval(row, onDone) {
          if (!row) {
            if (onDone) onDone();
            return;
          }

          row.classList.add('is-removing');

          window.setTimeout(() => {
            row.remove();
            if (onDone) onDone();
          }, 240);
        }

        async function deleteEmailRequest(emailKey, feedId) {
          const res = await fetch('/admin/emails/' + encodeURIComponent(emailKey) + '/delete?feedId=' + encodeURIComponent(feedId), {
            method: 'POST',
            headers: {
              'Accept': 'application/json',
            },
            credentials: 'same-origin',
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            const message = data && data.error ? String(data.error) : ('Request failed (' + res.status + ')');
            throw new Error(message);
          }
          return data;
        }

        function refreshEmailRowCache() {
          EMAIL_ROWS = Array.from(document.querySelectorAll('.email-row'));
          EMAIL_CHECKBOXES = Array.from(document.querySelectorAll('.email-select'));
          if (EMAIL_TOTAL_COUNT_EL) {
            EMAIL_TOTAL_COUNT_EL.textContent = String(EMAIL_ROWS.length);
          }
          updateEmailMatchCount();
          updateEmailSelectionState();
        }

        function setupEmailDeleteButtons() {
          const buttons = Array.from(document.querySelectorAll('button[data-delete-kind="email"]'));
          buttons.forEach((button) => {
            if (button.dataset.deleteReady === 'true') return;
            button.dataset.deleteReady = 'true';
            const original = (button.textContent || '').trim() || 'Delete';
            button.dataset.originalLabel = original;

            let confirming = false;
            let confirmTimer = 0;
            let inFlight = false;

            const startConfirm = () => {
              confirming = true;
              button.classList.add('is-confirming');
              button.setAttribute('data-confirming', 'true');
              button.innerHTML = EMAIL_DELETE_CONFIRM_LABEL;
              if (confirmTimer) window.clearTimeout(confirmTimer);
              confirmTimer = window.setTimeout(() => {
                confirming = false;
                resetEmailDeleteButton(button);
              }, EMAIL_DELETE_CONFIRM_TIMEOUT_MS);
            };

            button.addEventListener('click', async (event) => {
              event.preventDefault();
              if (inFlight) return;

              if (!confirming) {
                startConfirm();
                return;
              }

              if (confirmTimer) window.clearTimeout(confirmTimer);
              inFlight = true;
              setButtonLoading(button, true, EMAIL_DELETE_LOADING_LABEL);

              const toast = window.showToast
                ? window.showToast('Deleting email...', { type: 'info', loading: true, duration: 0 })
                : null;

              const emailKey = button.getAttribute('data-email-key') || '';
              const feedId = button.getAttribute('data-feed-id') || EMAIL_FEED_ID;
              const row = button.closest('.email-row');

              try {
                await deleteEmailRequest(emailKey, feedId);

                if (toast && toast.update) {
                  toast.update('Email deleted.', { type: 'success', loading: false, duration: 3200 });
                } else if (window.showToast) {
                  window.showToast('Email deleted.', { type: 'success' });
                }

                animateEmailRowRemoval(row, () => {
                  refreshEmailRowCache();
                });
	              } catch (error) {
	                if (toast && toast.update) {
	                  toast.update('Delete failed: ' + (error && error.message ? error.message : 'Unknown error'), { type: 'error', loading: false });
	                } else if (window.showToast) {
	                  window.showToast('Delete failed: ' + (error && error.message ? error.message : 'Unknown error'), { type: 'error' });
	                }
	                setButtonLoading(button, false);
	                confirming = false;
	                resetEmailDeleteButton(button);
	              } finally {
                inFlight = false;
                if (!row) {
                  setButtonLoading(button, false);
                  confirming = false;
                  resetEmailDeleteButton(button);
                }
              }
            });

            button.addEventListener('keydown', (event) => {
              if (event.key === 'Escape' && confirming && !inFlight) {
                confirming = false;
                if (confirmTimer) window.clearTimeout(confirmTimer);
                resetEmailDeleteButton(button);
              }
            });
          });
        }

        function updateEmailSelectionState() {
          if (!EMAIL_CHECKBOXES.length) {
            return;
          }

          const selected = EMAIL_CHECKBOXES.filter((checkbox) => checkbox.checked);

          if (EMAIL_SELECTED_COUNT_EL) {
            EMAIL_SELECTED_COUNT_EL.textContent = selected.length + ' selected';
          }
          if (EMAIL_BULK_DELETE_BUTTON_EL) {
            EMAIL_BULK_DELETE_BUTTON_EL.disabled = selected.length === 0;
          }
          if (EMAIL_SELECT_ALL_EL) {
            const visibleCheckboxes = EMAIL_CHECKBOXES.filter((checkbox) => !(checkbox.closest('tr')?.hidden));
            EMAIL_SELECT_ALL_EL.checked = visibleCheckboxes.length > 0 && visibleCheckboxes.every((checkbox) => checkbox.checked);
          }
        }

        function toggleAllEmails(checked) {
          EMAIL_CHECKBOXES.forEach((checkbox) => {
            if (!checkbox.closest('tr')?.hidden) {
              checkbox.checked = checked;
            }
          })
          updateEmailSelectionState();
        }

	        function setVisibleEmailSelection(checked) {
	          EMAIL_CHECKBOXES.forEach((checkbox) => {
	            if (!checkbox.closest('tr')?.hidden) {
	              checkbox.checked = checked;
	            }
	          })
	          updateEmailSelectionState();
	        }

	        function selectMatchingEmails() {
	          setVisibleEmailSelection(true);
	        }

	        function clearEmailSelection() {
	          EMAIL_CHECKBOXES.forEach((checkbox) => {
	            checkbox.checked = false;
	          })
	          updateEmailSelectionState();
	        }

	        function filterEmailRows() {
	          const query = (document.getElementById('email-search')?.value || '').toLowerCase().trim();
	          EMAIL_ROWS.forEach((row) => {
	            const haystack = row.getAttribute('data-search') || '';
	            row.hidden = !!query && !haystack.includes(query);
	          });
	          updateEmailMatchCount();
	          updateEmailSelectionState();
	        }

	        function confirmBulkEmailDelete() {
	          const selected = EMAIL_CHECKBOXES.filter((checkbox) => checkbox.checked).length;
	          if (selected === 0) return false;
	          const query = (document.getElementById('email-search')?.value || '').trim();
	          const extra =
	            selected >= 200 && !query
	              ? '\\n\\nThis is a large delete. Tip: use Search to narrow down spam first.'
	              : '';
	          return confirm('Delete ' + selected + ' selected email(s)?' + extra);
	        }

	        function setButtonLoading(buttonEl, loading, label) {
	          if (!buttonEl) return;
	          if (loading) {
	            if (!buttonEl.dataset.originalLabel) {
	              buttonEl.dataset.originalLabel = (buttonEl.textContent || '').trim();
	            }
	            const text = label || 'Working...';
	            buttonEl.classList.add('is-loading');
	            buttonEl.disabled = true;
	            buttonEl.innerHTML = '<span class=\"spinner\" aria-hidden=\"true\"></span>' + text;
	            return;
	          }

	          const original = buttonEl.dataset.originalLabel || (buttonEl.textContent || '').trim();
	          buttonEl.classList.remove('is-loading');
	          buttonEl.innerHTML = original;
	        }

	        function removeEmailRowsByKey(emailKeys) {
	          const toRemove = new Set((emailKeys || []).map((v) => String(v)));
	          if (toRemove.size === 0) return;

	          EMAIL_ROWS.forEach((row) => {
	            const checkbox = row.querySelector('input.email-select');
	            const key = checkbox ? checkbox.value : '';
	            if (toRemove.has(key)) {
	              row.remove();
	            }
	          });

	          EMAIL_ROWS = Array.from(document.querySelectorAll('.email-row'));
	          EMAIL_CHECKBOXES = Array.from(document.querySelectorAll('.email-select'));

	          if (EMAIL_TOTAL_COUNT_EL) {
	            EMAIL_TOTAL_COUNT_EL.textContent = String(EMAIL_ROWS.length);
	          }
	        }

	        function onBulkEmailDeleteSubmit(event) {
	          if (event && event.preventDefault) event.preventDefault();
	          void bulkDeleteSelectedEmails();
	          return false;
	        }

	        async function bulkDeleteSelectedEmails() {
	          if (EMAIL_BULK_DELETE_IN_PROGRESS) return;
	          const selectedKeys = EMAIL_CHECKBOXES.filter((checkbox) => checkbox.checked).map((checkbox) => checkbox.value);
	          if (selectedKeys.length === 0) {
	            if (window.showToast) window.showToast('No emails selected.', { type: 'info' });
	            return;
	          }
	          if (!confirmBulkEmailDelete()) {
	            return;
	          }

	          EMAIL_BULK_DELETE_IN_PROGRESS = true;
	          setButtonLoading(EMAIL_BULK_DELETE_BUTTON_EL, true, 'Deleting...');

	          const toast = window.showToast
	            ? window.showToast('Deleting ' + selectedKeys.length + ' email(s)...', { type: 'info', loading: true, duration: 0 })
	            : null;

	          const batchSize = 50;
	          let deletedTotal = 0;
	          const failed = [];

	          try {
	            const url = '/admin/feeds/' + encodeURIComponent(EMAIL_FEED_ID) + '/emails/bulk-delete';
	            for (let i = 0; i < selectedKeys.length; i += batchSize) {
	              const batch = selectedKeys.slice(i, i + batchSize);
	              const res = await fetch(url, {
	                method: 'POST',
	                headers: {
	                  'Content-Type': 'application/json',
	                  'Accept': 'application/json',
	                },
	                credentials: 'same-origin',
	                body: JSON.stringify({ emailKeys: batch }),
	              });

	              let data = {};
	              if (window.parseJsonResponseOrThrow) {
	                data = await window.parseJsonResponseOrThrow(res, { prefix: 'Bulk email delete failed' });
	              } else {
	                data = await res.json().catch(() => ({}));
	                if (!res.ok) {
	                  const message = data && data.error ? String(data.error) : ('Bulk email delete failed (HTTP ' + res.status + ')');
	                  throw new Error(message);
	                }
	              }

	              const deletedKeys = Array.isArray(data.deletedEmailKeys) ? data.deletedEmailKeys : batch;
	              const failedKeys = Array.isArray(data.failedEmailKeys) ? data.failedEmailKeys : [];

	              removeEmailRowsByKey(deletedKeys);
	              deletedTotal += deletedKeys.length;
	              failed.push(...failedKeys);

	              if (toast && toast.update) {
	                const done = Math.min(i + batch.length, selectedKeys.length);
	                toast.update('Deleting... (' + done + ' of ' + selectedKeys.length + ')', { type: 'info' });
	              }

	              updateEmailMatchCount();
	              updateEmailSelectionState();
	            }

		            if (toast && toast.dismiss) toast.dismiss();
		            if (failed.length > 0) {
		              if (window.showToast) {
		                window.showToast(
		                  'Deleted ' + deletedTotal + ' email(s). ' + failed.length + ' failed (still visible).',
		                  { type: 'error' },
		                );
		              }
		            } else {
		              if (window.showToast) window.showToast('Deleted ' + deletedTotal + ' email(s).', { type: 'success' });
		            }
		          } catch (error) {
		            if (toast && toast.dismiss) toast.dismiss();
		            if (window.showToast) {
		              window.showToast((error && error.message) ? error.message : 'Bulk email delete failed.', { type: 'error' });
		            }
		          } finally {
	            EMAIL_BULK_DELETE_IN_PROGRESS = false;
	            setButtonLoading(EMAIL_BULK_DELETE_BUTTON_EL, false);
	            updateEmailSelectionState();
	          }
	        }

	        document.addEventListener('DOMContentLoaded', () => {
	          initEmailUI();
              document.querySelectorAll('[data-control="onBulkEmailDeleteSubmit"]').forEach(el => el.addEventListener('submit', onBulkEmailDeleteSubmit));
              document.querySelectorAll('[data-control="scheduleEmailFilter"]').forEach(el => el.addEventListener('input', scheduleEmailFilter));
              document.querySelectorAll('[data-control="selectMatchingEmails"]').forEach(el => el.addEventListener('click', selectMatchingEmails));
              document.querySelectorAll('[data-control="clearEmailSelection"]').forEach(el => el.addEventListener('click', clearEmailSelection));
              document.querySelectorAll('[data-control="toggleAllEmails"]').forEach(el => el.addEventListener('change', event => toggleAllEmails(event.currentTarget.checked)));
              document.querySelectorAll('[data-control="updateEmailSelectionState"]').forEach(el => el.addEventListener('change', updateEmailSelectionState));
	        });
      `)};
        </script>
      `,
    ),
  );
});

// View email content
app.post("/emails/:emailKey/visibility", async (c) => {
  const key = c.req.param("emailKey");
  const storage = (c.env as Env).EMAIL_STORAGE;
  const feed = key.split(":")[1];
  const metadata = await storage.get("feed:" + feed + ":metadata", {type: "json"}) as FeedMetadata | null;
  if (!metadata?.emails.some(item => item.key === key)) return c.text("Unknown email", 404);
  const visibility = (await c.req.formData()).get("visibility");
  if (visibility !== "visible" && visibility !== "hidden") return c.text("Invalid choice", 400);
  const email = await storage.get(key, {type: "json"}) as EmailData | null;
  if (!email) return c.text("Missing email", 404);
  if (visibility === "visible") prepareRssHtml(email);
  await storage.put(key, JSON.stringify({...email, rssVisibility: visibility}));
  return c.redirect("/admin/emails/" + encodeURIComponent(key), 303);
});

app.get("/emails/:emailKey", async (c) => {
  // Type assertion for environment variables
  const env = c.env as unknown as Env;
  const emailStorage = env.EMAIL_STORAGE;
  const emailKey = c.req.param("emailKey");

  // Get email data
  const emailData = (await emailStorage.get(emailKey, {
    type: "json",
  })) as EmailData | null;

  if (!emailData) {
    return c.text("Email not found", 404);
  }

  // Extract feed ID from the key format (feed:ID:emails:timestamp)
  const keyParts = emailKey.split(":");
  const feedId = keyParts[1];

  // Neighbor links are optional. A missing index must not block a direct preview.
  const index = await emailStorage.get(`feed:${feedId}:metadata`, "json")
    .catch(() => null) as FeedMetadata | null;
  const messages = (index?.emails ?? [])
    .filter(item => item.key.startsWith(`feed:${feedId}:`))
    .sort((a, b) => b.receivedAt - a.receivedAt);
  const position = messages.findIndex(item => item.key === emailKey);
  const neighbor = (offset: number, label: string) => {
    const item = messages[position + offset];
    return position >= 0 && item
      ? html`<a class="button" href="/admin/emails/${encodeURIComponent(item.key)}" title="${item.subject}">${label}</a>`
      : "";
  };

  // Create a sanitized HTML content with CSS for the iframe
  const htmlContent = `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Helvetica Neue', Arial, sans-serif;
            line-height: 1.5;
            padding: 16px;
            margin: 0;
            color: #333;
            box-sizing: border-box;
          }
          img {
            max-width: 100%;
            height: auto;
          }
          a {
            color: #0070f3;
          }
          
          /* Dark mode support within iframe */
          @media (prefers-color-scheme: dark) {
            body {
              background-color: #1c1c1e;
              color: #ffffff;
            }
            a {
              color: #0a84ff;
            }
          }
        </style>
      </head>
      <body>
        ${safeMailHtml(emailData.content)}
      </body>
    </html>
  `;

  // Properly encode the HTML content to handle Unicode characters
  const encodedHtmlContent = (() => {
    // Convert the string to UTF-8
    const encoder = new TextEncoder();
    const bytes = encoder.encode(htmlContent);
    // Convert bytes to base64
    return Buffer.from(bytes).toString("base64");
  })();

  return c.html(
    layout(
      c.get("nonce"),
      `Email: ${emailData.subject}`,
      html`
        <div class="container fade-in">
          <div class="header-with-actions">
            <div class="header-title">
              <nav class="reader-nav" aria-label="Messages">
                <a href="/admin" class="button button-back">Feeds</a>
                <a href="/admin/feeds/${feedId}/emails" class="button">Emails</a>
                <span></span>
                ${neighbor(-1, "Newer")}
                ${neighbor(1, "Older")}
              </nav>
              <h1>${emailData.subject || "(No subject)"}</h1>
            </div>
          </div>
          <div class="card reader">
            <details class="email-meta">
              <summary>${emailData.from || "Message details"}</summary>
              <div class="email-metadata-grid">
                ${copyField("Subject", emailData.subject)}
                ${copyField("Received", new Date(emailData.receivedAt).toLocaleString())}
                ${copyField("From", emailData.from)}
                ${copyField("To", `${feedId}@${env.DOMAIN}`)}
              </div>
            </details>

            <div class="toggle-view">
              <button
                id="rendered-button" aria-pressed="true"
                class="toggle-button active"
              >
                Preview
              </button>
              <button id="raw-button" aria-pressed="false" class="toggle-button">
                Raw HTML
              </button>
              <form method="post" action="/admin/emails/${encodeURIComponent(emailKey)}/visibility">
                <button class="button button-secondary" name="visibility"
                  value="${hiddenFromRss(emailData) ? 'visible' : 'hidden'}">
                  ${hiddenFromRss(emailData) ? 'Hidden · Restore to RSS' : 'Hide from RSS'}
                </button>
              </form>
            </div>

            <div class="email-content">
              <div id="rendered-view" class="email-iframe-container">
                <iframe
                  title="Newsletter preview"
                  sandbox=""
                  referrerpolicy="no-referrer"
                  class="email-iframe"
                  src="data:text/html;base64,${encodedHtmlContent}"
                ></iframe>
              </div>
              <div id="raw-view" class="email-raw" hidden>
                <pre>${emailData.content}</pre>
              </div>
            </div>
          </div>
        </div>
      `,
    ),
  );
});

// Delete email
app.post("/emails/:emailKey/delete", async (c) => {
  // Type assertion for environment variables
  const env = c.env as unknown as Env;
  const emailStorage = env.EMAIL_STORAGE;
  const emailKey = c.req.param("emailKey");
  const wantsJson = (c.req.header("Accept") || "").includes("application/json");

  try {
    // Get feedId from query parameters instead of form data
    const feedId = c.req.query("feedId");

    if (!feedId) {
      if (wantsJson) {
        return c.json({ ok: false, error: "Feed ID is required" }, 400);
      }
      return c.text("Feed ID is required", 400);
    }



    // Remove the email from the feed metadata
    const feedMetadataKey = `feed:${feedId}:metadata`;
    const feedMetadata = (await emailStorage.get(feedMetadataKey, {
      type: "json",
    })) as FeedMetadata | null;

    if (!feedMetadata?.emails.some(item => item.key === emailKey)) {
      return c.text("Email not in feed", 404);
    }
    await emailStorage.delete(emailKey);
    if (feedMetadata) {
      // Filter out the deleted email
      feedMetadata.emails = feedMetadata.emails.filter(
        (email) => email.key !== emailKey,
      );

      // Update feed metadata
      await emailStorage.put(feedMetadataKey, JSON.stringify(feedMetadata));
    }

    if (wantsJson) {
      return c.json({ ok: true, emailKey, feedId });
    }
    // Redirect back to the feed emails page
    return c.redirect(`/admin/feeds/${feedId}/emails`);
  } catch (error) {
    console.error("Error deleting email");
    if (wantsJson) {
      return c.json({ ok: false, error: "Error deleting email. Please try again." }, 400);
    }
    return c.text("Error deleting email. Please try again.", 400);
  }
});

// Bulk delete selected emails from a feed
app.post("/feeds/:feedId/emails/bulk-delete", async (c) => {
  const env = c.env as unknown as Env;
  const emailStorage = env.EMAIL_STORAGE;
  const feedId = c.req.param("feedId");
  const contentType = c.req.header("Content-Type") || "";
  const wantsJson =
    contentType.includes("application/json") ||
    (c.req.header("Accept") || "").includes("application/json");

  try {
    const feedMetadataKey = `feed:${feedId}:metadata`;
    const feedMetadata = (await emailStorage.get(feedMetadataKey, {
      type: "json",
    })) as FeedMetadata | null;
    if (!feedMetadata) {
      return wantsJson
        ? c.json({ ok: false, error: "Feed not found" }, 404)
        : c.text("Feed not found", 404);
    }

    const allowedKeys = new Set(feedMetadata.emails.map((email) => email.key));

    if (wantsJson) {
      const body = (await c.req.json().catch(() => null)) as {
        emailKeys?: unknown;
      } | null;

      const rawEmailKeys = Array.isArray(body?.emailKeys) ? body?.emailKeys : [];
      const emailKeys = Array.from(
        new Set(rawEmailKeys.map((value) => String(value)).filter(Boolean)),
      );

      if (emailKeys.length === 0) {
        return c.json({ ok: false, error: "No emails were selected." }, 400);
      }

      // The UI batches requests; cap to avoid accidental huge deletes in one request.
      if (emailKeys.length > 250) {
        return c.json(
          {
            ok: false,
            error:
              "Too many emailKeys for a single request. Please delete in smaller batches.",
          },
          413,
        );
      }

      const candidates = emailKeys.filter((key) => allowedKeys.has(key));
      const { ok: deletedOk, failed: failedEmailKeys } =
        await deleteKeysWithConcurrency(emailStorage, candidates, 35);

      const deletedSet = new Set(deletedOk);
      feedMetadata.emails = feedMetadata.emails.filter(
        (email) => !deletedSet.has(email.key),
      );
      await emailStorage.put(feedMetadataKey, JSON.stringify(feedMetadata));

      return c.json({
        ok: failedEmailKeys.length === 0,
        deletedEmailKeys: deletedOk,
        failedEmailKeys,
      });
    }

    const formData = await c.req.formData();
    const rawEmailKeys = formData
      .getAll("emailKeys")
      .map((value) => value.toString());
    const emailKeys = Array.from(new Set(rawEmailKeys.filter(Boolean)));

    if (emailKeys.length === 0) {
      return c.redirect(`/admin/feeds/${feedId}/emails?message=bulkDeleteNoop`);
    }

    const candidates = emailKeys.filter((key) => allowedKeys.has(key));
    const { ok: deletedOk } = await deleteKeysWithConcurrency(
      emailStorage,
      candidates,
      35,
    );

    const deletedSet = new Set(deletedOk);
    feedMetadata.emails = feedMetadata.emails.filter(
      (email) => !deletedSet.has(email.key),
    );
    await emailStorage.put(feedMetadataKey, JSON.stringify(feedMetadata));

    return c.redirect(
      `/admin/feeds/${feedId}/emails?message=bulkDeleted&count=${deletedOk.length}`,
    );
  } catch (error) {
    console.error("Error bulk deleting emails");
    return wantsJson
      ? c.json(
          {
            ok: false,
            error:
              "Server error while deleting emails. This can happen if Cloudflare is rate-limiting requests or if the Worker hit a plan quota. Please try again.",
          },
          500,
        )
      : c.text("Error bulk deleting emails. Please try again.", 500);
  }
});

// Helper function to list all feeds
async function listAllFeeds(
  emailStorage: KVNamespace,
): Promise<FeedListItem[]> {
  try {
    const feedListKey = "feeds:list";
    const feedList = (await emailStorage.get(feedListKey, {
      type: "json",
    })) as FeedList | null;
    return feedList?.feeds || [];
  } catch {
    throw new Error("Unable to read feed list");
  }
}

// A successful edit also repairs an unlisted configuration. Propagate storage
// errors so the dashboard never reports a failed index update as successful.
async function updateFeedInList(
  emailStorage: KVNamespace,
  feedId: string,
  title: string,
  description?: string,
  rssToken?: string,
): Promise<void> {
  const feedList = (await emailStorage.get("feeds:list", "json") as FeedList | null) ?? { feeds: [] };
  const item = feedList.feeds.find(feed => feed.id === feedId);
  const summary = { id: feedId, title, description, rss_token: rssToken };
  if (item) Object.assign(item, summary);
  else feedList.feeds.push(summary);
  await emailStorage.put("feeds:list", JSON.stringify(feedList));
}

async function removeFeedsFromListBulk(
  emailStorage: KVNamespace,
  feedIds: string[],
): Promise<string[]> {
  try {
    const feedListKey = "feeds:list";
    const feedList = ((await emailStorage.get(feedListKey, {
      type: "json",
    })) as FeedList | null) || { feeds: [] };

    const toRemove = new Set(feedIds.filter(Boolean));
    if (toRemove.size === 0) {
      return [];
    }

    const removed: string[] = [];
    const nextFeeds: FeedListItem[] = [];

    for (const feed of feedList.feeds) {
      if (toRemove.has(feed.id)) {
        removed.push(feed.id);
        continue;
      }
      nextFeeds.push(feed);
    }

    if (removed.length === 0) {
      return [];
    }

    feedList.feeds = nextFeeds;

    // Store updated list
    await emailStorage.put(feedListKey, JSON.stringify(feedList));
    return removed;
  } catch (error) {
    console.error("Error removing feed from list");
    return [];
  }
}

// Helper function to remove a feed from the list of all feeds
async function removeFeedFromList(
  emailStorage: KVNamespace,
  feedId: string,
): Promise<boolean> {
  const removed = await removeFeedsFromListBulk(emailStorage, [feedId]);
  return removed.includes(feedId);
}

// Update feed via API (for in-place editing)
app.post("/api/feeds/:feedId/update", async (c) => {
  // Type assertion for environment variables
  const env = c.env as unknown as Env;
  const emailStorage = env.EMAIL_STORAGE;
  const feedId = c.req.param("feedId");

  try {
    // Parse JSON data from request
    const data = await c.req.json();
    const { title, description } = data;

    // Validate inputs
    const parsedData = updateFeedSchema.parse({
      title,
      description,
      language: "en", // We're defaulting to English
    });

    // Get existing feed config
    const feedConfigKey = `feed:${feedId}:config`;
    const existingConfig = (await emailStorage.get(feedConfigKey, {
      type: "json",
    })) as FeedConfig | null;

    if (!existingConfig) {
      return c.json({ error: "Feed not found" }, 404);
    }

    // Update feed configuration
    await emailStorage.put(
      feedConfigKey,
      JSON.stringify({
        ...existingConfig,
        title: parsedData.title,
        description: parsedData.description,
        updated_at: Date.now(),
      }),
    );

    // Update feed in the list of all feeds
    await updateFeedInList(
      emailStorage,
      feedId,
      parsedData.title,
      parsedData.description,
      existingConfig.rss_token,
    );

    // Return success response
    return c.json({ success: true });
  } catch (error) {
    console.error("Error updating feed via API");
    return c.json({ error: "Error updating feed" }, 400);
  }
});

// Export the Hono app
export const handle = app;
