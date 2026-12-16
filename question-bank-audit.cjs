// Run privately on authorized, current snapshots. Output contains counts, never question bodies.
const fs = require("node:fs");
const { createHash } = require("node:crypto");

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

function hash(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

const normalize = value => typeof value === "string" ? value.normalize("NFKC").trim().replace(/\s+/gu, " ") : "";

function duplicateKey(row) {
  if (typeof row.text !== "string" || !Array.isArray(row.choices) ||
      !row.choices.every(value => typeof value === "string") ||
      !Number.isInteger(row.answer) || row.answer < 0 || row.answer >= row.choices.length) return null;
  return hash([normalize(row.text), row.choices.map(normalize).sort(), normalize(row.choices[row.answer])]);
}

function snapshotHash(row) {
  const fields = [
    row.id, row.originalId, row.materialId, row.subject, row.chapter, row.section, row.subunit,
    row.kind, row.text, row.choices, row.answer, row.explanation, row.mathFormat,
  ].map(value => value ?? null);
  // A figure is part of what the teacher approves; rows without one keep their earlier hash. Its two fields are
  // listed in a fixed order, so the hash does not depend on how an export orders the keys of the map.
  if (row.figure != null) fields.push([row.figure.svg ?? null, row.figure.alt ?? null]);
  return hash(fields);
}

// Verification rows must carry a fingerprint for the same normalized comparison record.
function migration(firestore, verification, attempts) {
  const inventory = byId(firestore);
  const verified = byId(verification);
  const duplicateGroups = new Map();
  const originalReferences = new Map();
  const units = new Map();
  const states = new Map();
  let verificationOnly = 0;
  for (const id of verified.keys()) if (!inventory.has(id)) verificationOnly++;
  for (const row of inventory.values()) {
    const key = duplicateKey(row);
    if (key) {
      if (!duplicateGroups.has(key)) duplicateGroups.set(key, []);
      duplicateGroups.get(key).push(row.id);
    }
    if (row.originalId) {
      const key = JSON.stringify([row.materialId || "", row.originalId]);
      originalReferences.set(key, (originalReferences.get(key) || 0) + 1);
    }
  }
  const duplicates = [...duplicateGroups.values()].filter(ids => ids.length > 1);
  const held = new Set(duplicates.flat());
  for (const row of inventory.values()) {
    const decision = verified.get(row.id);
    const exact = decision?.snapshotHash === snapshotHash(row);
    const verificationState = !decision ? "missing" : !exact ? "contentMismatch"
      : ["pass", "fail"].includes(decision.verification) ? decision.verification : "unverified";
    const approved = verificationState === "pass" && decision.approved === true;
    const eligible = ["類題", "variant"].includes(row.kind) || (row.kind === "演習" && row.originalId == null);
    const classification = [row.subject, row.materialId, row.chapter || "", row.section || "", row.subunit];
    const key = JSON.stringify(classification);
    if (!units.has(key)) units.set(key, { key: classification, candidates: [], counts: {} });
    const unit = units.get(key);
    unit.counts[verificationState] = (unit.counts[verificationState] || 0) + 1;
    const approval = approved ? "approved" : "notApproved";
    unit.counts[approval] = (unit.counts[approval] || 0) + 1;
    const candidate = eligible && duplicateKey(row) && !held.has(row.id) && verificationState === "pass" &&
        [row.subject, row.materialId, row.subunit].every(value => typeof value === "string" && value.trim());
    if (candidate) {
      unit.candidates.push({ id: row.id, originalId: row.originalId ?? null, snapshotHash: snapshotHash(row), approved });
    }
    states.set(row.id, Boolean(candidate && approved));
  }
  const history = attempts === undefined ? null : { records: 0, knownQuestion: 0, approvedCandidate: 0, missingById: 0 };
  if (history) {
    if (!Array.isArray(attempts)) throw Error("Expected an array of question references");
    for (const attempt of attempts) {
      history.records++;
      if (!inventory.has(attempt?.questionId)) history.missingById++;
      else history.knownQuestion++;
      if (states.get(attempt?.questionId)) history.approvedCandidate++;
    }
  }
  return {
    subjects: audit(firestore, verification.map(row => row.snapshotHash === snapshotHash(inventory.get(row.id) || {})
      ? row : { id: row.id, verification: "unverified", approved: false })),
    verificationOnly, originalReferenceGroups: originalReferences.size, duplicateGroups: duplicates, history,
    units: [...units.values()],
  };
}

if (require.main === module) {
  const [firestore, verification, history] = process.argv.slice(2);
  if (!firestore || !verification) {
    throw Error("Usage: node question-bank-audit.cjs firestore-export.json verification-export.json [question-references.json]");
  }
  const readJson = file => JSON.parse(fs.readFileSync(file, "utf8"));
  console.log(JSON.stringify(migration(readJson(firestore), readJson(verification), history && readJson(history)), null, 2));
}

module.exports = { audit, migration, snapshotHash };
