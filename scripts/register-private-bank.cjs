#!/usr/bin/env node
const fs = require("node:fs");
const crypto = require("node:crypto");
const {args, connect} = require("./admin-target.cjs");
const {checkImport} = require("../import-check.js");

async function main() {
  const opt = args();
  if (typeof opt.package !== "string" || typeof opt.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(opt.sha256)) throw Error("--package and --sha256 are required");
  if (opt.apply !== undefined && opt.apply !== true) throw Error("--apply must be a bare flag");
  const raw = fs.readFileSync(opt.package);
  if (crypto.createHash("sha256").update(raw).digest("hex") !== opt.sha256.toLowerCase()) throw Error("Package checksum mismatch");
  const payload = JSON.parse(raw);
  if (payload.schemaVersion !== 2) throw Error("Expected schemaVersion 2");
  const {rows, materials} = checkImport(payload);
  if (rows.some(q => q.kind === "原題")) throw Error("Original question bodies are not accepted");
  if (rows.some(q => !materials.some(m => m.id === q.materialId && m.subject === q.subject))) throw Error("Question material/subject mismatch");
  const {db, FieldValue} = connect(opt.project);
  const root = db.collection("mpCatalog").doc("current");
  const before = (await root.get()).data();
  let created = 0, skipped = 0, planned = 0;
  async function process(collection, entries) {
    for (let i = 0; i < entries.length; i += 5) {
      const chunk = entries.slice(i, i + 5);
      const refs = chunk.map(row => db.collection(collection).doc(row.id));
      const result = await db.runTransaction(async tx => {
        const snaps = await tx.getAll(...refs);
        let missing = 0;
        for (let j = 0; j < chunk.length; j++) {
          if (snaps[j].exists) {
            const existing = snaps[j].data();
            for (const key of collection === "mathPracticeMaterials" ? ["subject", "chapter"] : ["materialId", "subject", "text", "choices", "answer", "explanation", "figure"]) {
              if (JSON.stringify(existing[key] ?? null) !== JSON.stringify(chunk[j][key] ?? null)) throw Error("Existing ID differs: " + chunk[j].id + " field " + key);
            }
            continue;
          }
          missing++;
          if (opt.apply) tx.create(refs[j], {...chunk[j], published: false, createdAt: FieldValue.serverTimestamp()});
        }
        return missing;
      });
      planned += result;
      if (opt.apply) created += result;
      skipped += chunk.length - result;
      console.error(collection + ": " + (i + chunk.length) + "/" + entries.length);
    }
  }
  await process("mathPracticeMaterials", materials);
  await process("mathPracticeQuestions", rows);
  const after = (await root.get()).data();
  if (JSON.stringify(before) !== JSON.stringify(after)) throw Error("Live catalog changed during registration; investigate concurrent publication");
  console.log(JSON.stringify({apply: Boolean(opt.apply), questions: rows.length, materials: materials.length, planned, created, skipped, liveRelease: after?.release ?? null, liveCount: after?.count ?? null}, null, 2));
}
main().catch(error => {console.error(error.message); process.exitCode = 1;});
