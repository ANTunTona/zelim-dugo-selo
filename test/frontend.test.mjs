import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Load the actual browser helpers without running DOM initialization.
const source = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const ctx = vm.createContext({ document: { querySelector: () => null } });
vm.runInContext(source.replace(/^initialise\(\);$/m, ""), ctx);
const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

test("user-provided markup and attribute delimiters are escaped", () => {
  assert.equal(ctx.escapeHtml('<img src=x onerror="alert(1)"> & \''), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#039;');
});
test("CSV export escapes quotes, newlines and formula-like cells", () => {
  assert.equal(ctx.escapeCsvCell('tekst, "citat"'), '"tekst, ""citat"""');
  for (const unsafe of ['=1+1',' +SUM(1,2)','\t=1','\n@SUM(1)','＝1+1','\uFEFF-1','\tplain']) {
    assert.ok(ctx.escapeCsvCell(unsafe).startsWith("\"'"), JSON.stringify(unsafe));
  }
  assert.equal(ctx.escapeCsvCell('Zagreb'), '"Zagreb"');
});
test("API support state and moderation status are normalized", () => {
  const proposal = ctx.normalizeProposal({ id: 1, text: "primjer", supported: true, support: 5 }, "approved");
  assert.equal(proposal.id, "1");
  assert.equal(proposal.status, "approved");
  assert.equal(proposal.support, 5);
  assert.equal(proposal.supported, true);
  assert.equal(ctx.normalizeProposal({ id: 2 }).supported, false);
});
test("public markup has unique IDs and valid anchor links, with project contact", () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const m of html.matchAll(/\bhref="#([^"]+)"/g)) assert.ok(ids.includes(m[1]),m[1]);
  assert.equal([...html.matchAll(/mailto:buildyourcity\.croatia@gmail\.com/g)].length,2);
});
