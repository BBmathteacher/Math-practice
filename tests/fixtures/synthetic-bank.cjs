// Synthetic question inventory and verification ledger. No real problems, students or teachers.
const { snapshotHash } = require("../../question-bank-audit.cjs");

const checks = ["question", "answer", "transformations", "method", "pedagogy", "clarity", "rendering"];
function approval(row, overrides = {}) {
  const hash = snapshotHash(row);
  const quality = {
    designVersion: "d1", assessmentVersion: "a1", snapshotHash: hash,
    checks: Object.fromEntries(checks.map(key => [key, "pass"])),
    approval: { decision: "approved", snapshotHash: hash, designVersion: "d1", assessmentVersion: "a1" },
  };
  return { id: row.id, verification: "pass", approved: true, snapshotHash: hash, quality, ...overrides };
}

function question(id, subject, materialId, chapter, section, subunit, extra = {}) {
  const n = Number(String(id).replace(/\D/g, "")) || 1;
  return {
    id, subject, materialId, chapter, section, subunit, kind: "類題", originalId: "O-" + subunit,
    problemNumber: "P" + n, text: "合成問題 " + id + "：$" + n + "+" + (n + 1) + "$ を計算せよ。",
    choices: [String(2 * n + 1), String(2 * n), String(2 * n + 2), String(n)], answer: 0,
    explanation: "合成解説 " + id, mathFormat: "texlite1", published: false, ...extra,
  };
}

// units: [[subject, materialId, chapter, section, subunit, count]]
function inventory(units) {
  const rows = [], ledger = [];
  let serial = 0;
  for (const [subject, materialId, chapter, section, subunit, count] of units) {
    rows.push(question("orig-" + subunit, subject, materialId, chapter, section, subunit, { kind: "原題", originalId: null }));
    for (let i = 0; i < count; i++) {
      const row = question("v" + (++serial), subject, materialId, chapter, section, subunit);
      rows.push(row);
      ledger.push(approval(row));
    }
  }
  return { rows, ledger, approval, question };
}

module.exports = { inventory, approval, question };
