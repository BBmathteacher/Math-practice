// Offline release builder. Runs only in a trusted environment on an authorized export of the private
// question inventory and the verification/approval ledger. The output directory holds question bodies:
// never commit it to this public repository. It is published to Firestore with scripts/publish-bank.cjs.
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
// One Firestore document holds one file; stay well below the 1 MiB document limit.
const MAX_FILE_BYTES = 900 * 1024;
const nonempty = value => typeof value === "string" && Boolean(value.trim());
const byId = (a, b) => (a.id < b.id ? -1 : Number(a.id > b.id));
const sha256 = body => crypto.createHash("sha256").update(body, "utf8").digest("hex");

// A variant must reference its original; a standalone exercise (演習) must not. Originals are never released.
function eligibleKind(q) {
  return (variantKinds.has(q.kind) && nonempty(q.originalId)) || (q.kind === "演習" && q.originalId == null);
}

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
    if (q.published !== true || !eligibleKind(q)) throw Error("Ineligible approved question: " + q.id);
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
    if (Buffer.byteLength(body) > MAX_FILE_BYTES) throw Error("Unit file too large, split the unit: " + key);
    const hash = sha256(body);
    files[hash + ".json"] = body;
    units.push({
      key: JSON.parse(key), file: hash + ".json", count: questions.length, sha256: hash,
      items: questions.map(q => [q.id, q.originalId ?? null, q.problemNumber ?? null, q.kind]),
    });
  }
  return { manifest: { schemaVersion: 2, count: seen.size, units }, files };
}

// Hierarchical release (schemaVersion 3): a small root lists subjects, a subject page lists materials,
// a material page lists units, a unit file holds the questions. Pages and files are content-addressed,
// so a device may cache them indefinitely and switching or rolling back a release only changes the root.
function hierarchy(flat, release) {
  if (typeof release !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(release)) throw Error("Invalid release version");
  if (!flat.manifest.count) throw Error("A release must contain at least one question");
  const files = { ...flat.files };
  const add = value => {
    const body = JSON.stringify(value);
    if (Buffer.byteLength(body) > MAX_FILE_BYTES) throw Error("Catalog page too large");
    const hash = sha256(body);
    files["index/" + hash + ".json"] = body;
    return hash;
  };
  const bySubject = new Map();
  for (const unit of flat.manifest.units) {
    const [subject, materialId] = unit.key;
    if (!bySubject.has(subject)) bySubject.set(subject, new Map());
    const materials = bySubject.get(subject);
    if (!materials.has(materialId)) materials.set(materialId, []);
    materials.get(materialId).push(unit);
  }
  const subjects = [];
  for (const [subject, materials] of [...bySubject].sort()) {
    const rows = [];
    for (const [id, units] of [...materials].sort()) {
      const count = units.reduce((sum, unit) => sum + unit.count, 0);
      rows.push({ id, count, sha256: add({ schemaVersion: 2, count, units }) });
    }
    subjects.push({ id: subject, sha256: add({ subject, materials: rows }) });
  }
  const manifest = { schemaVersion: 3, release, count: flat.manifest.count, subjects };
  files["manifest.json"] = JSON.stringify(manifest);
  return { manifest, files };
}

// Input comes from the private, approved-only delivery export. Public release still needs its own ID list.
function buildDelivery(packageData, approvedIds) {
  const { rows } = checkImport(packageData);
  return build(rows.map(row => ({ ...row, published: true })), approvedIds);
}

const qualityChecks = ["question", "answer", "transformations", "method", "pedagogy", "clarity", "rendering"];

// Publication needs all seven quality checks and the teacher's approval of the same snapshot and versions.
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
  return { plan, ...build(rows.map(row => ({ ...row, published: approved.has(row.id) })), [...approved]) };
}

// Release = approved selection in hierarchical form plus a reconciliation report (counts only, no bodies).
function buildRelease(rows, verification, selectedUnits, release) {
  const { plan, manifest, files } = buildMigration(rows, verification, selectedUnits);
  const out = hierarchy({ manifest, files }, release);
  const selected = new Set(selectedUnits.map(key => JSON.stringify(key)));
  const units = plan.units.filter(unit => selected.has(JSON.stringify(unit.key)));
  const report = {
    release, released: manifest.count,
    inventory: plan.subjects,
    selectedUnits: units.map(unit => ({ key: unit.key, counts: unit.counts,
      released: unit.candidates.filter(candidate => candidate.approved).length })),
    withheld: {
      duplicateGroups: plan.duplicateGroups.length,
      duplicateIds: plan.duplicateGroups.flat().length,
      verificationOnly: plan.verificationOnly,
    },
  };
  return { ...out, report };
}

// Release from BB QUANTUM's unit-bank export (/api/admin/model-solutions/unit-bank: manifest.json schemaVersion 2
// plus unit files). QUANTUM exports only deliverable questions: teacher-approved for the current content,
// independently verified, all seven quality checks passed, no pending correction, no duplicate, variants only.
// Nothing is trusted blindly here: file hashes, counts and IDs are checked against the manifest, every question
// is validated again (variants with an original ID only, published, four choices, ...), duplicates by content
// are refused, and the total must equal the count the administrator read from QUANTUM's approval screen.
const normal = value => String(value ?? "").normalize("NFKC").replace(/\s+/g, "");
// Same question and same correct answer = the same content, whatever the wrong choices are.
const contentSignature = q => JSON.stringify([normal(q.text), normal(q.choices?.[q.answer])]);
function fromUnitBank(bank, { expect, release }) {
  if (!Number.isInteger(expect) || expect < 1) throw Error("Give the approved count from BB QUANTUM (--expect N, at least 1)");
  const manifest = bank?.manifest;
  if (manifest?.schemaVersion !== 2 || !Array.isArray(manifest.units)) throw Error("Not a BB QUANTUM unit-bank manifest");
  const rows = [], seenFiles = new Set();
  for (const unit of manifest.units) {
    const body = bank.files?.[unit.file];
    if (typeof body !== "string") throw Error("Unit file missing: " + unit.file);
    if (seenFiles.has(unit.file) || unit.file !== unit.sha256 + ".json" || sha256(body) !== unit.sha256) {
      throw Error("Unit file damaged or renamed: " + unit.file);
    }
    seenFiles.add(unit.file);
    const questions = JSON.parse(body);
    if (!Array.isArray(questions) || questions.length !== unit.count || !Array.isArray(unit.items) ||
        questions.length !== unit.items.length || questions.some((q, i) => q?.id !== unit.items[i]?.[0])) {
      throw Error("Unit file does not match the manifest: " + unit.file);
    }
    rows.push(...questions);
  }
  const extra = Object.keys(bank.files || {}).filter(name => !seenFiles.has(name));
  if (extra.length) throw Error("Files not listed in the manifest: " + extra.slice(0, 3).join(", "));
  if (rows.length !== manifest.count) throw Error(`Manifest count ${manifest.count} differs from the files (${rows.length})`);
  if (rows.length !== expect) throw Error(`Approved count differs: BB QUANTUM ${expect}, export ${rows.length}`);
  const signatures = new Map();
  for (const q of rows) {
    if (!variantKinds.has(q?.kind)) throw Error("Only variants may be released from BB QUANTUM: " + q?.id);
    // Same question and same correct answer is a duplicate even when the wrong choices differ
    // (the 数学Ⅱ trial bank had 22 such pairs between generator forms).
    const sign = contentSignature(q);
    if (signatures.has(sign)) throw Error(`Duplicate content: ${signatures.get(sign)} and ${q.id}`);
    signatures.set(sign, q.id);
  }
  const flat = build(rows, rows.map(q => q.id)); // validates every question again; IDs and original IDs unchanged
  const out = hierarchy(flat, release);
  return { ...out, report: { release, released: flat.manifest.count, source: "bb-quantum unit-bank", expected: expect,
    units: flat.manifest.units.map(u => ({ key: u.key, count: u.count })) } };
}

function writeRelease(result, out) {
  fs.mkdirSync(out);
  fs.mkdirSync(path.join(out, "index"));
  for (const [name, body] of Object.entries(result.files)) fs.writeFileSync(path.join(out, name), body);
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const readJson = file => JSON.parse(fs.readFileSync(file, "utf8"));
  if (args[0] === "--release" && args.length === 6) {
    const [, inventory, verification, units, release, out] = args;
    const result = buildRelease(readJson(inventory), readJson(verification), readJson(units), release);
    writeRelease(result, out);
    fs.writeFileSync(out + ".report.json", JSON.stringify(result.report, null, 2));
    console.log(result.manifest.count + " approved questions in release " + release);
  } else if (args[0] === "--from-unit-bank" && args.length === 6 && args[4] === "--expect") {
    const [, dir, release, out, , expect] = args;
    const files = {};
    for (const name of fs.readdirSync(dir)) if (name !== "manifest.json" && name.endsWith(".json")) files[name] = fs.readFileSync(path.join(dir, name), "utf8");
    const result = fromUnitBank({ manifest: readJson(path.join(dir, "manifest.json")), files }, { expect: Number(expect), release });
    writeRelease(result, out);
    fs.writeFileSync(out + ".report.json", JSON.stringify(result.report, null, 2));
    console.log(result.manifest.count + " approved questions in release " + release);
  } else {
    throw Error("Usage: node question-bank-build.cjs --release inventory.json verification.json selected-units.json VERSION new-output-directory\n" +
      "   or: node question-bank-build.cjs --from-unit-bank extracted-unit-bank-directory VERSION new-output-directory --expect APPROVED_COUNT");
  }
}

module.exports = { build, buildDelivery, buildMigration, buildRelease, contentSignature, fromUnitBank, hierarchy, releaseApproval, writeRelease, MAX_FILE_BYTES };
