#!/usr/bin/env node
const fs = require("node:fs");
const crypto = require("node:crypto");
const {args, connect} = require("./admin-target.cjs");
const {checkImport} = require("../import-check.js");

async function main() {
  const opt = args();
  if (typeof opt.package !== "string" || typeof opt.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(opt.sha256)) throw Error("--package and --sha256 are required");
  if (opt.apply !== undefined && opt.apply !== true) throw Error("--apply must be a bare flag");
  if (opt.offline !== undefined && opt.offline !== true) throw Error("--offline must be a bare flag");
  if (opt.offline && (opt.apply || opt.project !== undefined)) throw Error("--offline cannot be combined with --apply or --project");
  // Opt-in bound for automated callers; existing supervised Cloud Shell commands remain compatible.
  const bounded = opt["max-documents"] !== undefined;
  if (opt.offline && !bounded) throw Error("--offline requires --max-documents");
  if (bounded && (typeof opt["max-documents"] !== "string" || !/^[1-9][0-9]*$/.test(opt["max-documents"]) ||
      !Number.isSafeInteger(Number(opt["max-documents"])) || Number(opt["max-documents"]) > 3000)) {
    throw Error("--max-documents must be an integer from 1 to 3000");
  }
  const maxDocuments = bounded ? Number(opt["max-documents"]) : null;
  if (bounded && fs.statSync(opt.package).size > 16 * 1024 * 1024) throw Error("Package exceeds 16 MiB pilot limit");
  const raw = fs.readFileSync(opt.package);
  if (crypto.createHash("sha256").update(raw).digest("hex") !== opt.sha256.toLowerCase()) throw Error("Package checksum mismatch");
  if (bounded && raw.length > 16 * 1024 * 1024) throw Error("Package exceeds 16 MiB pilot limit");
  let payload;
  try { payload = JSON.parse(raw); } catch { throw Error("Invalid package JSON"); }
  if (payload.schemaVersion !== 2) throw Error("Expected schemaVersion 2");
  let checked;
  try { checked = checkImport(payload); }
  catch (error) {
    // The automation report must not echo malformed input or question IDs.
    if (bounded) throw Error("Package format check failed");
    throw error;
  }
  const {rows, materials} = checked;
  if (rows.some(q => q.kind === "原題")) throw Error("Original question bodies are not accepted");
  if (rows.some(q => !materials.some(m => m.id === q.materialId && m.subject === q.subject))) throw Error("Question material/subject mismatch");
  if (bounded && [...rows, ...materials].some(({id}) => Buffer.byteLength(id) > 1500 ||
      id === "." || id === ".." || /^__.*__$/.test(id))) throw Error("Invalid Firestore document ID");
  const documents = rows.length + materials.length;
  if (bounded && documents > maxDocuments) throw Error("Package exceeds document budget");
  // The offline plan contains aggregate numbers only, and never initializes the Firebase SDK.
  // Integrity/format checks here are NOT an independent mathematical verification or teacher approval.
  if (opt.offline) {
    console.log(JSON.stringify({
      mode: "offline", questions: rows.length, materials: materials.length,
      documents, maxDocuments, packageBytes: raw.length,
      firestoreReads: 0, firestoreWrites: 0,
      registrationReadRequestsEstimate: documents + 2,
      registrationWriteUpperBound: documents
    }, null, 2));
    return;
  }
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
            const keys = collection === "mathPracticeMaterials" ? ["subject", "chapter"] : ["materialId", "subject", "text", "choices", "answer", "explanation", "figure"];
            if (bounded && collection === "mathPracticeQuestions") keys.push("chapter", "section", "subunit", "kind", "originalId", "mathFormat");
            // Absent means 標準 in the app. An existing material is never changed: a different level has to be looked at.
            if (collection === "mathPracticeMaterials" && (existing.level ?? "standard") !== (chunk[j].level ?? "standard")) throw Error(bounded ? "Existing ID differs (content or classification)" : "Existing ID differs: " + chunk[j].id + " field level");
            for (const key of keys) {
              if (JSON.stringify(existing[key] ?? null) !== JSON.stringify(chunk[j][key] ?? null)) {
                throw Error(bounded ? "Existing ID differs (content or classification)" : "Existing ID differs: " + chunk[j].id + " field " + key);
              }
            }
            continue;
          }
          missing++;
          if (opt.apply) tx.create(refs[j], {...chunk[j], published: false, createdAt: FieldValue.serverTimestamp()});
        }
        return missing;
      }, bounded ? {maxAttempts: 1} : undefined);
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
  console.log(JSON.stringify({apply: Boolean(opt.apply), questions: rows.length, materials: materials.length, planned, created, skipped, liveRelease: after?.release ?? null, liveCount: after?.count ?? null, ...(bounded ? {maxDocuments, registrationReadRequestsEstimate: documents + 2, registrationWriteUpperBound: documents} : {})}, null, 2));
}
main().catch(error => {console.error(error.message); process.exitCode = 1;});
