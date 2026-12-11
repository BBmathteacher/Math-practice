// Run privately on authorized, current snapshots. Output contains counts, never question bodies.
const fs = require("node:fs");

function byId(rows) {
  if (!Array.isArray(rows)) throw Error("Expected an array of records");
  const result = new Map();
  for (const row of rows) {
    if (typeof row?.id !== "string" || !row.id.trim() || result.has(row.id)) {
      throw Error("Missing or duplicate question ID");
    }
    result.set(row.id, row);
  }
  return result;
}

function audit(firestore, verification) {
  const inventory = byId(firestore);
  const decisions = byId(verification);
  const subjects = new Map();
  for (const row of inventory.values()) {
    const subject = row.subject || "未分類";
    if (!subjects.has(subject)) subjects.set(subject, {
      total: 0, originals: 0, variants: 0, standalone: 0, other: 0,
      published: 0, publishedVerified: 0, publishedApproved: 0, publishedAbsentFromVerification: 0,
    });
    const totals = subjects.get(subject);
    totals.total++;
    const kind = row.kind === "原題" ? "originals"
      : ["類題", "variant"].includes(row.kind) ? "variants"
      : row.kind === "演習" && row.originalId == null ? "standalone" : "other";
    totals[kind]++;
    if (row.published !== true) continue;
    totals.published++;
    const decision = decisions.get(row.id);
    if (!decision) totals.publishedAbsentFromVerification++;
    if (decision?.verification === "pass") {
      totals.publishedVerified++;
      if (decision.approved === true) totals.publishedApproved++;
    }
  }
  return Object.fromEntries([...subjects].sort());
}

if (require.main === module) {
  const [firestore, verification] = process.argv.slice(2);
  if (!firestore || !verification) {
    throw Error("Usage: node question-bank-audit.cjs firestore-export.json verification-export.json");
  }
  const readJson = file => JSON.parse(fs.readFileSync(file, "utf8"));
  console.log(JSON.stringify(audit(readJson(firestore), readJson(verification)), null, 2));
}

module.exports = { audit };
