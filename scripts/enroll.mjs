// This command is only for a pristine, empty D1 account. It cannot recover or
// replace an enrolled administrator. Raw codes never enter SQL or CLI arguments.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync, renameSync, unlinkSync } from "node:fs";

const target = process.argv[2];
if (process.argv.length !== 3 || !["--local", "--remote"].includes(target))
  throw Error("Choose --local or --remote explicitly.");
const code = randomBytes(32).toString("base64url");
const hash = createHash("sha256").update(code).digest("base64url");
const sql = `UPDATE admin_account SET revision=revision+1,
 recovery_hash='enroll:' || (unixepoch()+900) || ':${hash}'
 WHERE id=1 AND epoch=0 AND credentials='[]'
 AND (recovery_hash IS NULL OR recovery_hash LIKE 'enroll:%')
 RETURNING revision`;
mkdirSync(".wrangler", { recursive: true, mode: 0o700 });
const output = ".wrangler/enrollment-" + target.slice(2) + ".txt";
const temp = output + "." + randomBytes(8).toString("hex");
writeFileSync(temp, code, { mode: 0o600, flag: "wx" });
try {
  const args = [
    "d1",
    "execute",
    "ADMIN_DB",
    target,
    "--json",
    "--command",
    sql,
  ];
  if (target === "--remote") args.push("--env", "production");
  const result = JSON.parse(
    execFileSync("node_modules/.bin/wrangler", args, {
      encoding: "utf8",
      env: { ...process.env, WRANGLER_HIDE_BANNER: "true" },
    }),
  );
  if (result.length !== 1 || result[0].results?.length !== 1)
    throw Error(
      "Enrollment refused. Only an empty installation can be initialized.",
    );
  renameSync(temp, output);
} catch (error) {
  unlinkSync(temp);
  throw error;
}
console.log(
  "One-time setup code saved in " +
    output +
    ". Open it locally. Expires in 15 minutes. Delete after enrollment.",
);
