import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../src/worker.js";

const origin = "https://zelim.example.test";
let db, env, originalFetch, challengeSequence;
function d1(database) {
  return {
    prepare(sql) {
      function statement(args = []) {
        return {
          bind(...nextArgs) { return statement(nextArgs); },
          async all() { return { results: database.prepare(sql).all(...args) }; },
          async first() { return database.prepare(sql).get(...args) ?? null; },
          async run() {
            const result = database.prepare(sql).run(...args);
            return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
          }
        };
      }
      return statement();
    }
  };
}
beforeEach(() => {
  challengeSequence = 0;
  db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  db.exec("INSERT INTO proposals (id,text,category,status,support_count) VALUES (1,'Poboljšanje parka','Okoliš','approved',7),(2,'Sadržaj za mlade','Djeca i mladi','pending',0),(3,'Dodatna staza','Promet','approved',0)");
  env = { DB: d1(db), TURNSTILE_SECRET_KEY: "test-secret", ADMIN_KEY: "test-admin" };
  originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
    const { response } = JSON.parse(options.body);
    return Response.json({
      success: response !== "invalid",
      hostname: response === "wrong-host" ? "other.example.test" : "zelim.example.test",
      action: response.startsWith("proposal") ? "proposal_submit" : "proposal_support"
    });
  };
});
afterEach(() => { db.close(); globalThis.fetch = originalFetch; });

const request = (path, method = "GET", data, headers = {}) => worker.fetch(new Request(origin + path, {
  method,
  headers: { ...(data !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
  ...(data !== undefined ? { body: JSON.stringify(data) } : {})
}), env);
async function verifiedVote(id = 1) {
  const response = await request(`/api/proposals/${id}/support`, "POST", { turnstileToken: "support-" + ++challengeSequence });
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie");
  assert.match(cookie, /Secure; HttpOnly; SameSite=Lax/);
  return { cookie: cookie.split(";")[0], data: await response.json() };
}

test("unverified support is refused and wrong Turnstile action or hostname is rejected", async () => {
  assert.equal((await request("/api/proposals/1/support", "POST")).status, 428);
  for (const turnstileToken of ["invalid", "proposal", "wrong-host"]) {
    assert.equal((await request("/api/proposals/1/support", "POST", { turnstileToken })).status, 400);
  }
  assert.equal(db.prepare("SELECT support_count FROM proposals WHERE id=1").get().support_count, 7);
});
test("one verified browser can support a proposal exactly once, including concurrent repeats", async () => {
  const { cookie, data } = await verifiedVote();
  assert.equal(data.support, 8);
  const results = await Promise.all(Array.from({ length: 10 }, () => request("/api/proposals/1/support", "POST", undefined, { Cookie: cookie })));
  for (const response of results) {
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.support, 8);
    assert.equal(result.alreadySupported, true);
  }
  const list = await request("/api/proposals", "GET", undefined, { Cookie: cookie });
  assert.equal(list.headers.get("cache-control"), "no-store");
  const rows = await list.json();
  assert.equal(rows.find(row => row.id === 1).supported, true);
  assert.equal(rows.find(row => row.id === 3).supported, false);
  assert.equal(rows.some(row => row.id === 2), false);
  assert.equal((await request("/api/proposals/3/support", "POST", undefined, { Cookie: cookie })).status, 200);
  assert.equal((await verifiedVote()).data.support, 9);
});
test("a forged cookie requires verification and pending/deleted proposals cannot receive votes", async () => {
  const { cookie } = await verifiedVote();
  const forged = cookie.slice(0, -1) + (cookie.endsWith("a") ? "b" : "a");
  assert.equal((await request("/api/proposals/1/support", "POST", undefined, { Cookie: forged })).status, 428);
  assert.equal((await request("/api/proposals/2/support", "POST", undefined, { Cookie: cookie })).status, 404);
  assert.equal((await request("/api/admin/proposals/1", "DELETE", undefined, { "X-Admin-Key": "test-admin" })).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM proposal_supports WHERE proposal_id=1").get().n, 0);
  assert.equal((await request("/api/proposals/1/support", "POST", undefined, { Cookie: cookie })).status, 404);
});
test("submission validates normalized text, rules, category and Turnstile", async () => {
  const body = { text: "…dobije novu biciklističku stazu", category: "Promet", description: "", rulesAccepted: true, turnstileToken: "proposal" };
  for (const changes of [{ text: "…………" }, { rulesAccepted: false }, { website: "spam" }, { category: "x" }, { turnstileToken: "support" }]) {
    assert.equal((await request("/api/proposals", "POST", { ...body, ...changes })).status, 400);
  }
  const response = await request("/api/proposals", "POST", body);
  assert.equal(response.status, 201);
  const { id } = await response.json();
  assert.equal(db.prepare("SELECT text,status FROM proposals WHERE id=?").get(id).status, "pending");
  assert.equal(db.prepare("SELECT text FROM proposals WHERE id=?").get(id).text, "dobije novu biciklističku stazu");
  assert.equal((await request("/api/admin/proposals/"+id, "PATCH", { status: "approved" })).status, 401);
  assert.equal((await request("/api/admin/proposals/"+id, "PATCH", { status: "approved" }, { "X-Admin-Key": "test-admin" })).status, 200);
  assert.equal((await request("/api/proposals")).status, 200);
  assert.equal((await (await request("/api/proposals")).json()).some(row => row.id === id), true);
});
test("invalid or oversized JSON, cross-origin writes, and admin responses are handled", async () => {
  const invalid = await worker.fetch(new Request(origin + "/api/proposals", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" }), env);
  assert.equal(invalid.status, 400);
  assert.equal((await request("/api/proposals", "POST", { text: "x".repeat(9000) })).status, 413);
  assert.equal((await request("/api/proposals/1/support", "POST", undefined, { Origin: "https://evil.example" })).status, 403);
  const unauthorized = await request("/api/admin/proposals");
  assert.equal(unauthorized.status, 401);
  const admin = await request("/api/admin/proposals", "GET", undefined, { "X-Admin-Key": "test-admin" });
  assert.equal(admin.status, 200);
  assert.equal(admin.headers.get("cache-control"), "no-store");
  assert.equal((await admin.json()).length, 3);
});
test("migration applies to existing counts without altering them", () => {
  const legacy = new DatabaseSync(":memory:");
  legacy.exec("CREATE TABLE proposals (id INTEGER PRIMARY KEY, support_count INTEGER NOT NULL); INSERT INTO proposals VALUES (1, 23);");
  legacy.exec(readFileSync(new URL("../migrations/0002_add_proposal_supports.sql", import.meta.url), "utf8"));
  legacy.exec("INSERT OR IGNORE INTO proposal_supports (proposal_id, voter_hash) VALUES (1, 'a'),(1, 'a');");
  assert.equal(legacy.prepare("SELECT support_count FROM proposals").get().support_count, 24);
  legacy.close();
});

test("an accepted Turnstile token cannot be replayed concurrently even if Siteverify accepts it", async () => {
  const attempts = await Promise.all(Array.from({ length: 10 }, () => request("/api/proposals/1/support", "POST", { turnstileToken: "support-replayed" })));
  assert.equal(attempts.filter(response => response.status === 200).length, 1);
  assert.equal(attempts.filter(response => response.status === 400).length, 9);
  assert.equal(db.prepare("SELECT support_count FROM proposals WHERE id=1").get().support_count, 8);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM turnstile_redemptions").get().n, 1);
  const stored = db.prepare("SELECT token_hash FROM turnstile_redemptions").get().token_hash;
  assert.match(stored, /^[a-f0-9]{64}$/);
  assert.notEqual(stored, "support-replayed");
});

test("replayed proposal challenge does not create duplicate pending submissions", async () => {
  const body = { text: "uredi novu pješačku stazu", category: "Promet", description: "", rulesAccepted: true, turnstileToken: "proposal-repeated" };
  const attempts = await Promise.all(Array.from({ length: 5 }, () => request("/api/proposals", "POST", body)));
  assert.equal(attempts.filter(response => response.status === 201).length, 1);
  assert.equal(attempts.filter(response => response.status === 400).length, 4);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM proposals WHERE text=?").get(body.text).n, 1);
});

test("expired challenge records are cleaned up and migration is safe to reapply", async () => {
  const migration = readFileSync(new URL("../migrations/0003_prevent_turnstile_replay.sql", import.meta.url), "utf8");
  db.exec(migration);
  db.exec("INSERT INTO turnstile_redemptions VALUES ('old-test-hash', 1)");
  await verifiedVote();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM turnstile_redemptions WHERE token_hash='old-test-hash'").get().n, 0);
});

test("missing secret fails closed, invalid lengths and content type are refused", async () => {
  const body = { text: "dobije nova igrališta", category: "Djeca i mladi", rulesAccepted: true, turnstileToken: "proposal-new" };
  assert.equal((await request("/api/proposals", "POST", {...body, text: "x".repeat(301)})).status, 400);
  assert.equal((await request("/api/proposals", "POST", {...body, description: "x".repeat(501)})).status, 400);
  assert.equal((await request("/api/proposals", "POST", {...body, turnstileToken: "x".repeat(2049)})).status, 400);
  assert.equal((await worker.fetch(new Request(origin + "/api/proposals", {method:"POST", body:"plain text"}), env)).status, 415);
  delete env.TURNSTILE_SECRET_KEY;
  assert.equal((await request("/api/proposals", "POST", body)).status, 503);
  assert.equal((await request("/api/proposals/1/support","POST")).status, 503);
  delete env.ADMIN_KEY;
  assert.equal((await request("/api/admin/proposals","GET",undefined,{"X-Admin-Key":"test-admin"})).status, 401);
});
