import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";

const scratch = resolve(".wrangler");
mkdirSync(scratch, { recursive: true });
const folder = mkdtempSync(join(scratch, "release-check-"));
const config = join(folder, "local.json");
const dbName = "zds-release-check";
writeFileSync(config, JSON.stringify({
  name: "zds-release-check",
  compatibility_date: "2026-08-06",
  d1_databases: [{ binding: "DB", database_name: dbName, database_id: "00000000-0000-4000-8000-000000000001", remote: false }]
}));
function execute(extra) {
  const cmd = spawnSync("npx", ["--no-install", "wrangler", "d1", "execute", dbName, "--local", "--config", config, "--persist-to", join(folder,"db"), ...extra, "--json"], { encoding: "utf8", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
  if (cmd.status !== 0) throw new Error(cmd.stderr + "\n" + cmd.stdout);
  return JSON.parse(cmd.stdout);
}
try {
  const legacy = join(folder,"legacy.sql");
  const originalSchema = readFileSync("schema.sql", "utf8").split("-- Existing support_count values")[0];
  writeFileSync(legacy, originalSchema + "\nINSERT INTO proposals (id,text,category,status,support_count) VALUES (1,'test','Promet','approved',23);\n");
  execute(["--file", legacy]);
  for (const migration of ["0001_add_anonymous_visitors.sql","0002_add_proposal_supports.sql","0003_prevent_turnstile_replay.sql"]) {
    execute(["--file", resolve("migrations",migration)]);
  }
  execute(["--command", "INSERT OR IGNORE INTO proposal_supports (proposal_id,voter_hash) VALUES (1,'a'),(1,'a'); INSERT OR IGNORE INTO turnstile_redemptions (token_hash,expires_at) VALUES ('token',9999999999),('token',9999999999);"]);
  const rows = execute(["--command", "SELECT support_count AS supports, (SELECT COUNT(*) FROM proposal_supports) AS votes, (SELECT COUNT(*) FROM turnstile_redemptions) AS claims FROM proposals WHERE id=1;"]);
  assert.equal(rows[0].results[0].supports,24);
  assert.equal(rows[0].results[0].votes,1);
  assert.equal(rows[0].results[0].claims,1);
  console.log("Local Wrangler D1: legacy counts preserved; all migrations and atomic deduplication pass.");
} finally {
  rmSync(folder,{recursive:true,force:true});
}
