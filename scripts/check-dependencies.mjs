import { spawnSync } from "node:child_process";

// Emit short public CI annotations for actionable dependency results, without
// exposing full runner logs or credentials. Only public package metadata.
const proc = spawnSync("npm", ["audit", "--json", "--audit-level=high"], { encoding: "utf8" });
const escaped = s => String(s).replaceAll("%","%25").replaceAll("\r","%0D").replaceAll("\n","%0A");
const note = (kind,msg) => console.log(`::${kind}::${escaped(msg)}`);
let report;
try { report = JSON.parse(proc.stdout); }
catch {
  note("error", "npm audit did not return valid JSON; advisory status not verified.");
  process.exitCode = 1;
}
if (report) {
  if (report.error) {
    note("error", "npm audit failed: " + (report.error.code || "unknown error") + " — " + (report.error.summary || "check audit endpoint"));
    process.exitCode = 1;
  } else {
    const vulnerabilities = Object.entries(report.vulnerabilities || {});
    const counts = report.metadata?.vulnerabilities || {};
    note("notice", "Dependency advisory counts: " + JSON.stringify(counts));
    for (const [name, issue] of vulnerabilities) {
      if (["high","critical"].includes(issue.severity)) {
        const via = (issue.via || []).map(x => typeof x === "string" ? x : x.title).join("; ");
        const fix = typeof issue.fixAvailable === "object" ? `${issue.fixAvailable.name}@${issue.fixAvailable.version}` : String(issue.fixAvailable);
        note("error", `${name} (${issue.severity}) range ${issue.range}: ${via}. Fix available: ${fix}`);
      }
    }
    process.exitCode = proc.status ?? 1;
  }
}
