// Build public unit files offline from an authorized export and approved question IDs.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const publicFields = [
  "id", "materialId", "subject", "chapter", "section", "subunit", "originalId",
  "problemNumber", "kind", "text", "choices", "answer", "explanation", "published", "mathFormat",
];
const requiredStrings = ["subject", "materialId", "subunit", "text"];
const optionalStrings = ["chapter", "section", "originalId", "problemNumber", "explanation"];
const nonempty = value => typeof value === "string" && Boolean(value.trim());
const byId = (a, b) => (a.id < b.id ? -1 : Number(a.id > b.id));

function build(rows, approvedIds) {
  if (!Array.isArray(rows)) throw Error("Expected an array of exported questions");
  if (!Array.isArray(approvedIds) || !approvedIds.length || !approvedIds.every(nonempty)) {
    throw Error("Expected a nonempty array of approved question IDs");
  }
  const approved = new Set(approvedIds);
  if (approved.size !== approvedIds.length) throw Error("Duplicate approved question ID");
  const seen = new Set();
  const groups = new Map();
  for (const q of rows) {
    if (!approved.has(q?.id)) continue;
    if (seen.has(q.id)) throw Error("Duplicate exported question ID: " + q.id);
    if (q.published !== true || q.kind !== "類題") throw Error("Ineligible approved question: " + q.id);
    if (!requiredStrings.every(key => nonempty(q[key])) ||
        !optionalStrings.every(key => q[key] == null || typeof q[key] === "string") ||
        ![undefined, null, "texlite1"].includes(q.mathFormat) ||
        !Array.isArray(q.choices) || q.choices.length !== 4 || !q.choices.every(nonempty) ||
        !Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) {
      throw Error("Invalid approved question: " + q.id);
    }

    seen.add(q.id);
    const key = JSON.stringify([q.subject, q.materialId, q.chapter || "", q.section || "", q.subunit]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(Object.fromEntries(publicFields.filter(key => q[key] !== undefined).map(key => [key, q[key]])));
  }

  for (const id of approved) {
    if (!seen.has(id)) throw Error("Approved question missing from export: " + id);
  }

  const files = {};
  const units = [];
  for (const key of [...groups.keys()].sort()) {
    const questions = groups.get(key).sort(byId);
    const body = JSON.stringify(questions);
    const sha256 = crypto.createHash("sha256").update(body).digest("hex");
    const file = sha256 + ".json";
    files[file] = body;
    units.push({ key: JSON.parse(key), file, count: questions.length, sha256 });
  }
  return { manifest: { schemaVersion: 1, count: seen.size, units }, files };
}

if (require.main === module) {
  const [input, approvals, out] = process.argv.slice(2);
  if (!input || !approvals || !out) {
    throw Error("Usage: node question-bank-build.cjs export.json approved-ids.json new-output-directory");
  }
  const readJson = file => JSON.parse(fs.readFileSync(file, "utf8"));
  const result = build(readJson(input), readJson(approvals));
  fs.mkdirSync(out);
  for (const [name, body] of Object.entries(result.files)) fs.writeFileSync(path.join(out, name), body);
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(result.manifest, null, 2));
  console.log(result.manifest.count + " approved variants");
}

module.exports = { build };
