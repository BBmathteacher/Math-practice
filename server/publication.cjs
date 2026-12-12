"use strict";
const { createHash, createPublicKey, verify } = require("node:crypto");
const { checkImport } = require("../import-check");
const ID = /^[A-Za-z0-9_()-]{1,100}$/;
const HEX = /^[a-f0-9]{64}$/;
const MAX_BYTES = 512 * 1024;
const MAX_ROWS = 50;
const validApprovalId = value => (Number.isSafeInteger(value) && value > 0)
  || (typeof value === "string" && ID.test(value));

class PublicationError extends Error {
  constructor(code) { super(code); this.code = code; }
}

function requireCondition(test, code) {
  if (!test) throw new PublicationError(code);
}

function fingerprint(raw) {
  return createHash("sha256").update(raw).digest("hex");
}

function decode(value) {
  requireCondition(typeof value === "string" && value.length <= MAX_BYTES * 2, "bad_envelope");
  const bytes = Buffer.from(value, "base64");
  requireCondition(bytes.length > 0 && bytes.length <= MAX_BYTES && bytes.toString("base64") === value, "bad_envelope");
  return bytes;
}

function verifyPackage(envelope, keys) {
  requireCondition(envelope?.format === "bb-quantum-signed-v1" && envelope.algorithm === "RS256",
    "signature_required");
  const raw = decode(envelope.payload);
  const signature = decode(envelope.signature);
  const matches = keys.filter(key => {
    const publicKey = createPublicKey(key.publicKey);
    return publicKey.asymmetricKeyType === "rsa" && publicKey.asymmetricKeyDetails.modulusLength >= 2048
      && verify("RSA-SHA256", raw, publicKey, signature);
  });
  requireCondition(matches.length === 1, "bad_signature");
  const [matched] = matches;
  requireCondition(matched.status === "active" && ID.test(matched.id), "inactive_key");

  let payload;
  try { payload = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(raw)); }
  catch { throw new PublicationError("bad_payload"); }
  requireCondition(payload?.generatedBy === "bb-quantum" && payload.schemaVersion === 2
    && Array.isArray(payload.questions) && payload.questions.length <= MAX_ROWS
    && Array.isArray(payload.materials) && payload.materials.length <= MAX_ROWS, "bad_payload");
  requireCondition(payload.questions.every(row => row && ID.test(row.id)
    && row.source?.system === "bb-quantum" && row.source.verification === "pass"
    && validApprovalId(row.source.approvalId)
    && typeof row.source.contentHash === "string" && HEX.test(row.source.contentHash)), "unapproved");

  let checked;
  try { checked = checkImport(payload, {}); }
  catch { throw new PublicationError("bad_payload"); }
  const fields = new Set(["id","materialId","text","choices","answer","explanation","kind","originalId",
    "subject","chapter","section","subunit","problemNumber","mathFormat","sourceJson","published","classification","difficulty","textbookUnit"]);
  requireCondition(checked.rows.every(row => Object.keys(row).every(key => fields.has(key))), "bad_payload");
  const used = new Set(checked.rows.map(row => row.materialId));
  requireCondition(checked.materials.length === used.size
    && checked.materials.every(row => used.has(row.id)), "bad_payload");

  return {digest: fingerprint(raw), keyId: matched.id,
    questions: checked.rows.map((row, index) => {
      const {approvalId, contentHash} = payload.questions[index].source;
      return {id: row.id, data: row, approvalId, contentHash};
    }),
    materials: checked.materials.map(({id, ...data}) => ({id, data}))};
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}

function equivalent(left, right) {
  const content = ({published, ...rest}) => {
    if (typeof rest.sourceJson === "string") {
      try { rest.sourceJson = JSON.parse(rest.sourceJson); }
      catch { throw new PublicationError("content_changed"); }
    }
    return JSON.stringify(canonical(rest));
  };
  return content(left) === content(right);
}

async function publish(db, uid, envelope) {
  requireCondition(typeof uid === "string" && uid.length > 0 && !uid.includes("/"), "forbidden");
  return db.runTransaction(async tx => {
    const user = await tx.get(db.collection("users").doc(uid));
    requireCondition(user.data()?.role === "teacher", "forbidden");
    const keyRows = await tx.get(db.collection("publicationTrust"));
    const pack = verifyPackage(envelope, keyRows.docs.map(row => ({...row.data(), id: row.id})));

    // The approval binds the exact signed bytes, so inserting an old approval ID into
    // a changed package cannot publish it, even if the changed package was re-signed.
    const approvals = await Promise.all(pack.questions.map(row => tx.get(db.collection(
      "publicationApprovals").doc(pack.digest).collection("questions").doc(row.id))));
    const current = await Promise.all(pack.questions.map(row => tx.get(db.collection("publicationCurrent").doc(row.id))));
    const now = Date.now();
    pack.questions.forEach((row, i) => {
      const approval = approvals[i].data();
      requireCondition(approval?.status === "approved" && approval.approvalId === row.approvalId
        && approval.contentHash === row.contentHash && approval.expiresAt?.toMillis() > now
        && current[i].data()?.digest === pack.digest && current[i].data()?.revoked !== true, "unapproved");
    });

    const documents = [
      ...pack.materials.map(row => ({...row, collection: "mathPracticeMaterials"})),
      ...pack.questions.map(row => ({...row, collection: "mathPracticeQuestions"}))
    ].map(row => ({...row, ref: db.collection(row.collection).doc(row.id)}));
    const previous = await Promise.all(documents.map(row => tx.get(row.ref)));
    documents.forEach((row, i) => {
      if (previous[i].exists) requireCondition(equivalent(previous[i].data(), row.data), "content_changed");
    });
    let published = 0;
    documents.forEach((row, i) => {
      if (previous[i].data()?.published === true) return;
      tx.set(row.ref, {...row.data, published: true});
      if (row.collection === "mathPracticeQuestions") published++;
    });
    return {published};
  });
}

module.exports = {publish, verifyPackage, fingerprint, PublicationError, MAX_BYTES};
