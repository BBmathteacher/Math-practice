// Build public unit files offline from an authorized export and approved question IDs.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { checkImport } = require("./import-check.js");
const { migration } = require("./question-bank-audit.cjs");

const publicFields = [
  "id", "materialId", "subject", "chapter", "section", "subunit", "originalId",
  "problemNumber", "kind", "text", "choices", "answer", "explanation", "published", "mathFormat",
];
const requiredStrings = ["subject", "materialId", "subunit", "text"];
const optionalStrings = ["chapter", "section", "originalId", "problemNumber", "explanation"];
const variantKinds = new Set(["類題", "variant"]);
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
    const eligibleKind = variantKinds.has(q.kind) || (q.kind === "演習" && q.originalId == null);
    if (q.published !== true || !eligibleKind) throw Error("Ineligible approved question: " + q.id);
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
    units.push({
      key: JSON.parse(key), file, count: questions.length, sha256,
      items: questions.map(q => [q.id, q.originalId ?? null, q.problemNumber ?? null, q.kind]),
    });
  }
  return { manifest: { schemaVersion: 2, count: seen.size, units }, files };
}

// Input comes from the private, approved-only delivery export. Public release still needs its own ID list.
function buildDelivery(packageData, approvedIds) {
  const { rows } = checkImport(packageData);
  return build(rows.map(row => ({ ...row, published: true })), approvedIds);
}

const qualityChecks = ["question", "answer", "transformations", "method", "pedagogy", "clarity", "rendering"];

function releaseApproval(record) {
  const quality = record?.quality;
  return record?.approved === true && Boolean(quality?.designVersion) &&
    quality.approval?.decision === "approved" &&
    quality.approval.snapshotHash === record.snapshotHash &&
    quality.snapshotHash === record.snapshotHash &&
    Boolean(quality.assessmentVersion) &&
    quality.approval.assessmentVersion === quality.assessmentVersion &&
    quality.approval.designVersion === quality.designVersion &&
    qualityChecks.every(key => quality.checks?.[key] === "pass");
}

function buildMigration(rows, verification, selectedUnits) {
  if (!Array.isArray(selectedUnits) || !selectedUnits.length ||
      !selectedUnits.every(key => Array.isArray(key) && key.length === 5 && key.every(value => typeof value === "string"))) {
    throw Error("Expected selected unit keys");
  }
  const plan = migration(rows, verification.map(record => ({ ...record, approved: releaseApproval(record) })));
  const byUnit = new Map(plan.units.map(unit => [JSON.stringify(unit.key), unit]));
  const approved = new Set();
  for (const unitKey of selectedUnits) {
    const unit = byUnit.get(JSON.stringify(unitKey));
    const ids = (unit?.candidates || []).filter(candidate => candidate.approved).map(candidate => candidate.id);
    if (!ids.length) throw Error("Selected unit has no eligible approved questions: " + JSON.stringify(unitKey));
    for (const id of ids) approved.add(id);
  }
  return build(rows.map(row => ({ ...row, published: approved.has(row.id) })), [...approved]);
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args[0] !== "--migration" || args.length !== 5) {
    throw Error("Usage: node question-bank-build.cjs --migration inventory.json verification.json selected-units.json new-output-directory");
  }
  const [, inventory, verification, units, out] = args;
  const readJson = file => JSON.parse(fs.readFileSync(file, "utf8"));
  const result = buildMigration(readJson(inventory), readJson(verification), readJson(units));
  fs.mkdirSync(out);
  for (const [name, body] of Object.entries(result.files)) fs.writeFileSync(path.join(out, name), body);
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(result.manifest, null, 2));
  console.log(result.manifest.count + " approved questions");
}

module.exports = { build, buildDelivery, buildMigration };
