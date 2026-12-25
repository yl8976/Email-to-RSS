# Email-to-RSS

Convert email newsletters into a private RSS feed using Cloudflare Workers + ForwardEmail.

This project is self-hosted, uses your own domain, and keeps your data in your own Cloudflare account.

<img src="docs/dashboard.png" width="72%" alt="Desktop dashboard with fictional newsletter feeds"> <img src="docs/mobile.png" width="23%" alt="Mobile feed controls">

## Why this exists

Many newsletters only support email delivery. RSS readers offer a better reading experience, but getting email-only newsletters into RSS usually means relying on shared third-party infrastructure.

Email-to-RSS keeps the same workflow while avoiding shared domains and shared data stores.

## Features

- One-click feed creation from an admin dashboard
- Bulk feed/email deletion from the admin dashboard (safe checkbox-based flow)
- Inline double-confirm delete interactions with toast feedback in the admin dashboard
- Resizable + sortable table columns in the admin dashboard (Table view)
- Unique newsletter addresses per feed (for example `apple.mountain.42@yourdomain.com`)
- ForwardEmail webhook ingestion with source-IP verification
- Optional per-feed sender allowlist (`email@domain.com` or `domain.com`)
- Private RSS URLs required for every feed
- Cloudflare KV storage for feed config + email metadata/content
- Passkey-protected admin UI with a replaceable recovery key
- Fully self-hosted on your Cloudflare account

## Architecture

1. ForwardEmail forwards inbound messages to `https://yourdomain.com/api/inbound`.
2. The Worker validates the request source against ForwardEmail MX IP ranges.
3. The Worker parses and stores incoming content in KV.
4. The RSS URL copied from the dashboard renders up to 20 stored items.
5. `/admin` provides feed management and email deletion.

Main routes:

- `src/routes/inbound.ts`: webhook ingestion
- `src/routes/rss.ts`: RSS rendering
- `src/routes/admin.ts`: admin UI + feed CRUD

## Requirements

- Node.js 24+
- A Cloudflare account
- A domain managed in Cloudflare DNS
- A ForwardEmail account

## Setup

Use a fresh clone and a dedicated domain with no existing website or mail service. Setup connects both the domain and its www alias. Check the Cloudflare account and domain carefully before confirming. Cloudflare usage charges may apply.

1. Run `npx wrangler@4 login`, then `bash setup.sh`. For multiple accounts, set `CLOUDFLARE_ACCOUNT_ID` first.
2. Confirm the domain. Setup installs dependencies, creates new KV namespaces and an admin D1 database, applies migrations, generates a session secret and deploys the Worker. If interrupted, inspect Cloudflare for partially created resources before retrying.
3. Open `https://yourdomain.com/admin`. Read the one-time code in `.wrangler/enrollment-remote.txt` privately, register a passkey and save the separate recovery key offline. Delete the code file. Codes expire after 15 minutes. To replace an unused code, run `node scripts/enroll.mjs --remote` from the configured installation. This cannot reset an enrolled account.

4. Configure ForwardEmail DNS records in Cloudflare:

| Type | Name | Content                                              | Notes                   |
| ---- | ---- | ---------------------------------------------------- | ----------------------- |
| MX   | @    | `mx1.forwardemail.net`                               | Priority `10`, DNS only |
| MX   | @    | `mx2.forwardemail.net`                               | Priority `10`, DNS only |
| TXT  | @    | `"forward-email=https://yourdomain.com/api/inbound"` | webhook target          |
| TXT  | @    | `"v=spf1 include:spf.forwardemail.net -all"`         | SPF                     |

5. Create a feed and send a test message to its address. Treat each subscription URL as a secret.

## Updates

Keep your original domain, bindings, local Wrangler configuration and Worker secrets. Run `npm ci` and `npm run deploy` with your existing configuration. Never rerun first-time setup for an existing installation. Keep local configuration, .wrangler, mail, passkeys, recovery material and real subscription links out of source control.

## Development

Use a separate checkout with a local Wrangler config based on the example, disposable bindings and a random SESSION_SECRET in .dev.vars. Use localhost for the passkey origin. Never run remote commands against test data.

```bash
npm ci
npx wrangler d1 migrations apply ADMIN_DB --local
node scripts/enroll.mjs --local  # first run only, read .wrangler/enrollment-local.txt
npm run dev -- --port 8796 --var DOMAIN:localhost
npm test
npm run build
```

## Configuration notes

- `wrangler-example.toml` is the template; `wrangler.toml` is generated locally.
- Keep `compatibility_date` fresh when doing runtime upgrades.
- Keep `SESSION_SECRET` in Cloudflare Worker secrets.

## Security notes

- Inbound webhook access is IP-restricted to ForwardEmail MX sources.
- Admin auth uses a signed, `HttpOnly`, `Secure`, `SameSite=Strict` cookie.
- Admin responses are `no-store` to avoid cache leakage.
- For high-value feeds, set `Allowed senders` so only known sender addresses/domains are accepted.
- Keep a backup passkey and a separate offline recovery key.

## Upgrading dependencies

To refresh dependencies to latest:

```bash
npm outdated
npm install
npm test
npm run build
```

Then update `compatibility_date` and redeploy.

## License

MIT


## Import a feed immediately

Select **Subscribe in Reeder** beside a feed in List or Table view. The [Reeder URL scheme](https://reederapp.com/help/) opens feed search in the installed app using the full subscription URL, including any private token. Confirm the subscription in Reeder. For other readers, copy the HTTPS link as usual. When there are no visible newsletters, RSS returns one welcome item dated to feed creation. Its identifier stays the same across refreshes. It is generated only for RSS and never stored as an email. Hidden mail stays private. The welcome item drops out of the live feed as soon as a newsletter is published, although readers may retain downloaded items. It does not confirm a subscription with the publisher.

## Protecting subscriptions

Copy the full RSS URL from the dashboard. Treat it as a password. Every feed requires its own token. Missing or wrong tokens always return 404. Replacing a private URL invalidates that private link after KV propagation. Ordinary edits preserve existing links. Never use a newsletter alias for account recovery.

The Worker trusts the first ARC set added by the IP-checked Forward Email MX. It requires one structured sender, the configured recipient domain and a passing DMARC result matching the sender domain. This relies on the forwarder prepending those headers. It does not independently verify ARC signatures. Missing or failed DMARC and spam flags hide messages from RSS. Open the message in admin and choose **Restore to RSS** after checking the sender. With **Hold other senders for review** on, unmatched senders are stored outside RSS. An empty list in this mode holds all deliveries. With review off, a populated allowlist rejects nonmatches before storage. Ambiguous From addresses are rejected in either mode. If a newsletter stops arriving, check forwarding history and sender authentication before changing the exact domain or address allowlist. DMARC alone cannot prevent unwanted mail from authenticated domains.

Admin sessions expire server-side after seven days. Set a separate random `SESSION_SECRET` with `npx wrangler secret put SESSION_SECRET --env production`. Rotating it invalidates existing sessions.

RSS reuses sanitized HTML prepared at delivery for messages up to 524,288 UTF-16 code units, including backfilled items. Uncached mail is sanitized at read time. The optional `rssHtmlV1` field lives on the original message and is deleted with it. Bump its version if the RSS filtering rules change. Visibility checks always run before rendering. It allows HTTPS images, tables and selected inline typography, spacing and colors. Scripts, frames, external stylesheets and CSS URLs are stripped. Tiny or hidden images and common tracking paths are filtered on a best-effort basis. Loading any remote image can still reveal a read to its host. Disable remote images in your reader for stronger privacy. Sandboxed admin previews keep remote images blocked. Original mail remains in KV. Readers may cache earlier copies because item GUIDs stay stable. Keep invocation logging disabled and query string redaction enabled in production as shown in `wrangler-example.toml`. When upgrading, copy the observability settings into the local config without replacing existing routes, secrets or KV IDs.

Run `npm ci`, `npm audit`, `npm test` and `npm run build -- --env production` before deploying. Check existing URLs, valid XML and item GUIDs after deployment without printing private URLs or content.


## Admin passkeys

Sign in at the canonical HTTPS domain with an enrolled passkey. Password enrollment and login are unavailable. Keep the existing ADMIN_DB binding, SESSION_SECRET and domain when upgrading. Do not reset the database or redeploy a password-enabled revision.

Use **Security** to register a spare device, remove a passkey or regenerate the recovery key. Changes require fresh user verification and invalidate existing sessions. The last passkey cannot be removed. **Lost access to your passkeys?** uses the current recovery key to replace all passkeys. The old credentials remain valid until the replacement passes verification. The browser receives a new recovery key once. D1 stores only its digest. Anyone with that key can replace your passkeys.

For local testing, use an isolated test account and disposable session secret. Never copy production credentials into fixtures.

## Dashboard controls

The admin opens in dark mode. **New feed** opens a sheet on phones or a dialog on desktop. Tap an email address or RSS URL to copy the full value, including any part shortened on screen. **Menu** contains Security and Sign out everywhere.

Creating a feed jumps to its card or row. Select a feed title to open its inbox and a subject to read a message. **Newer** and **Older** follow received time within the feed, independent of inbox filters. The reader fetches the feed metadata once for these links. Expand the sender for message details or **Addresses & subscription** in the inbox for copy and Reeder controls.

Search works in both views. **Table** keeps selection and sorting available as stacked rows on narrow screens. Select a row to reveal bulk deletion and clearing controls. Use a wider window to resize columns. The interface respects the system reduced motion setting.

**Edit** opens a sheet in the dashboard or inbox. Save changes without losing your search or place. Existing private links only change when explicitly replaced.

## Opening a newsletter in a browser

Each RSS item links to a mobile web page with the subject, sender, date and sanitized newsletter. Treat the article link as private. Anyone with it can open that message without a login. Hiding or deleting the message revokes the link, as does replacing the feed token. The browser blocks scripts and referrers, but loading remote images can still reveal a read. Older unsigned links cached by readers require an admin passkey session to resolve.

## Feed icons

RSS channel images and both dashboard views share an opaque, first-party `/icons/` URL. Existing feeds need no migration. The Worker tries the first configured sender domain or, when unrestricted, a visible message among the five newest. It looks for common icon files and icons declared by the publisher. The publisher receives a server-side HTTPS request without your feed URL, inbox address or cookies. No favicon lookup service is used. Missing or unsupported artwork falls back to a colored initial.

Use **Edit → Feed icon** for a direct public HTTPS URL to a square PNG, JPEG or GIF up to 512 KiB. Avoid credentials, redirects and private links. Anyone with the icon link can view the artwork. Clear the field to resume discovery. The optional `icon_url` is stored only in the feed config. Icons are cached for an hour, or ten minutes for generated initials. Reader apps can cache longer or prefer a site favicon.

## Dashboard safeguards

- A failed configuration deletion keeps the entry and metadata intact.
- **Sign out everywhere** revokes all existing admin sessions and pending passkey challenges. It preserves the enrolled credentials and recovery key. Use a POST from the configured admin origin for changes. The session cookie alone is insufficient.
- Admin scripts require a per-response nonce. HTTPS responses set HSTS for the requested hostname for 180 days, without subdomain inheritance or preload. Keep HTTPS enabled on both Worker hostnames.
- Mail has no automatic expiration. Holding or hiding a message never deletes it. Use explicit admin deletion only after reviewing the selected items.
