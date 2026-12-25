// Fresh installs only. Do not bind an existing namespace or reset a live secret.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

const domain = process.argv[2]?.trim().toLowerCase();
if (
  !domain ||
  domain.length > 253 ||
  !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)
)
  throw Error("Enter a DNS name without a scheme, port or path.");
if (
  ["wrangler.toml", "wrangler.json", "wrangler.jsonc"].some((file) =>
    existsSync(file),
  )
)
  throw Error("Existing configuration detected.");

const wrangler = (...args) =>
  execFileSync("node_modules/.bin/wrangler", args, {
    encoding: "utf8",
    env: { ...process.env, WRANGLER_HIDE_BANNER: "true" },
    stdio: ["ignore", "pipe", "inherit"],
  });
const listKV = () => JSON.parse(wrangler("kv", "namespace", "list"));
const listDB = () => JSON.parse(wrangler("d1", "list", "--json"));
const auth = JSON.parse(wrangler("whoami", "--json"));
const accounts = auth.accounts ?? [];
const account =
  accounts.find((a) => a.id === process.env.CLOUDFLARE_ACCOUNT_ID) ??
  (!process.env.CLOUDFLARE_ACCOUNT_ID && accounts.length === 1
    ? accounts[0]
    : null);
if (!account?.id)
  throw Error("Choose a Cloudflare account using CLOUDFLARE_ACCOUNT_ID.");
process.env.CLOUDFLARE_ACCOUNT_ID = account.id;

const worker = "email-to-rss-" + randomBytes(5).toString("hex");
const db = worker + "-admin";
const mail = worker + "-mail";
const preview = mail + "-preview";
const prompt = createInterface({ input: stdin, output: stdout });
console.log("Account: %s. New Worker: %s-production.", account.name, worker);
const confirm = await prompt.question(
  "Create KV and D1, then deploy on " +
    domain +
    " and www." +
    domain +
    "? Type the domain to confirm: ",
);
prompt.close();
if (confirm !== domain) throw Error("Cancelled before creating resources.");

for (const name of [mail, preview])
  wrangler("kv", "namespace", "create", name, "--no-update-config");
wrangler("d1", "create", db, "--no-update-config");
const namespaces = listKV();
function idFor(title) {
  const matches = namespaces.filter((ns) => ns.title === title);
  if (matches.length !== 1 || !/^[a-f0-9]{32}$/.test(matches[0].id))
    throw Error("Missing or ambiguous namespace: " + title);
  return matches[0].id;
}
const databases = listDB().filter((d) => d.name === db);
if (databases.length !== 1 || !/^[a-f0-9-]{36}$/.test(databases[0].uuid))
  throw Error("Could not identify the newly created database.");
const config = readFileSync("wrangler-example.toml", "utf8")
  .replaceAll("email-to-rss", worker)
  .replaceAll("REPLACE_WITH_ADMIN_D1_ID", databases[0].uuid)
  .replaceAll("REPLACE_WITH_YOUR_KV_NAMESPACE_ID", idFor(mail))
  .replaceAll("REPLACE_WITH_YOUR_PREVIEW_KV_NAMESPACE_ID", idFor(preview))
  .replaceAll("REPLACE_WITH_YOUR_DOMAIN", domain)
  .replaceAll("REPLACE_WITH_COMPATIBILITY_DATE", "2026-02-06");
writeFileSync("wrangler.toml", config, { flag: "wx", mode: 0o600 });
wrangler(
  "d1",
  "migrations",
  "apply",
  "ADMIN_DB",
  "--env",
  "production",
  "--remote",
);
const dir = mkdtempSync(join(tmpdir(), "rss-install-"));
try {
  const file = join(dir, "secrets.json");
  writeFileSync(
    file,
    JSON.stringify({ SESSION_SECRET: randomBytes(48).toString("base64url") }),
    { mode: 0o600 },
  );
  wrangler("deploy", "--env", "production", "--secrets-file", file);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
execFileSync(process.execPath, ["scripts/enroll.mjs", "--remote"], {
  stdio: "inherit",
});
console.log("Open https://" + domain + "/admin and register your passkey.");
