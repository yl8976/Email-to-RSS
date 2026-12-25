# AGENTS.md

This file gives coding agents fast context for working in this repository.

## Project summary

Email-to-RSS is a Cloudflare Worker that ingests newsletters from ForwardEmail and exposes them as RSS feeds.

Core goals:

- Self-hosted and private
- Free-tier-friendly (Cloudflare + ForwardEmail)
- Minimal operational overhead

## Runtime and stack

- Runtime: Cloudflare Workers
- Framework: Hono (`src/index.ts` + `src/routes/*`)
- Storage: Cloudflare KV (`EMAIL_STORAGE` for mail) and D1 (`ADMIN_DB` for passkeys)
- Typescript + Vitest for development/testing

## Important files

- `setup.sh`: bootstraps local setup, KV namespaces, secrets, and local Wrangler config
- `wrangler-example.toml`: template used by setup
- `src/index.ts`: app boot + CORS + inbound IP allowlist middleware
- `src/routes/inbound.ts`: email ingestion endpoint
- `src/routes/rss.ts`: RSS rendering endpoint
- `src/routes/admin.ts`: admin UI and feed/email management
- `src/test/setup.ts`: test runtime mocks (KV + Cache)

## KV data model

Current keys used by routes:

- `feeds:list` -> `{ feeds: Array<{ id, title }> }`
- `feeds:list.feeds[].description` -> optional description (used to keep the dashboard fast; older data may omit it)
- `feed:<feedId>:config` -> feed config object
- `feed:<feedId>:config.allowed_senders` -> optional sender allowlist (email or domain)
- `feed:<feedId>:metadata` -> `{ emails: Array<{ key, subject, receivedAt }> }`
- `feed:<feedId>:<timestamp>` -> stored email body/metadata, optionally including server-generated `rssHtmlV1` (version with sanitizer changes)

Notes:

- Some utility files contain alternate key helpers not used by routes (`src/utils/storage.ts`).
- Keep route behavior and key schema consistent when refactoring.

## Setup/deploy workflow

1. `npx wrangler login`
2. Fresh installations only: `bash setup.sh` creates KV and D1, migrates, deploys and arms first enrollment. Register a passkey within 15 minutes.
3. Configure ForwardEmail DNS records in Cloudflare
4. For subsequent updates use `npm run deploy`

`setup.sh` assumes Wrangler v4 command syntax (`wrangler kv namespace ...`).

## Development workflow

- Install: `npm install`
- Test: `npm test`
- Build (dry-run deploy bundle): `npm run build`
- Dev server: `npm run dev`

## Testing notes

- Tests run in Node environment (`vitest.config.ts`), not DOM.
- Hono v4 test requests pass env as the 3rd arg: `app.request(path, init, env)`.
- Some tests intentionally hit validation errors; stderr logs are expected.

## Security assumptions

- Inbound requires a Forward Email MX source IP, topmost provider DMARC pass, one sender and the configured recipient domain.
- All subscriptions require the private `rss_token` shared by config and index. Reject missing tokens. Never expose the feed token in article links or rotate it implicitly.
- Keep invocation logging off and query strings redacted. Preserve item GUIDs across rendering changes.
- Admin sessions require passkey verification, SESSION_SECRET and the current D1 account epoch. Password enrollment is removed. An empty account must fail closed unless explicitly armed by scripts/enroll.mjs with an unexpired single-use code. Never reset ADMIN_DB, log recovery material or use production credentials in tests.
- Admin pages set `Cache-Control: no-store`. Use the request nonce on scripts and exact Origin checks for admin mutations. Logout is a POST that advances the D1 epoch.
- Never discard the index or metadata on failed configuration deletion. Automatic mail expiration remains disabled.
- With `review_unmatched`, mail outside the sender list is retained for admin review and excluded from RSS. An empty list in review mode holds all mail.
- Prefer setting `allowed_senders` on legitimate feeds to reduce inbound spam.
- Do not hardcode credentials or domain-specific secrets into tracked files.

## Spam cleanup workflow

- First choice: use dashboard bulk actions (`/admin`) with search + checkbox selection.
- Use **Table** view for bulk delete.
- Table columns are resizable and sortable; widths persist per-browser via localStorage.
- **Select Results** selects all rows currently shown by the search filter; **Clear Selection** unselects everything.
- Bulk deletes are performed asynchronously (batched requests) so the UI stays responsive.
- Avoid wildcard deletion; prefer search + small batches to reduce risk of deleting legitimate feeds.

## Cloudflare/Wrangler conventions

- `wrangler.toml` is generated locally from `wrangler-example.toml`.
- Keep `compatibility_date` current on meaningful runtime upgrades.
- Prefer explicit `--env production` for deploy/secret commands.

## If you change behavior

Update all of the following together:

- `README.md`
- `setup.sh` (if setup/deploy assumptions changed)
- tests under `src/routes/*.test.ts` and `src/test/setup.ts`
