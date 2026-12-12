"use strict";
const {verifyPackage, PublicationError} = require("./publication.cjs");
const LEASE_MS = 15 * 60 * 1000;

// Run exclusively as an operator with a separate trusted Admin identity.
// manifest is the separate local output of the QUANTUM approval recheck.
async function stageApproval(db, envelope, manifest) {
  return db.runTransaction(async transaction => {
    const trust = await transaction.get(db.collection("publicationTrust"));
    const pack = verifyPackage(envelope, trust.docs.map(row => ({...row.data(), id: row.id})));
    const issued = Date.parse(manifest?.issuedAt);
    const now = Date.now();
    if (!Number.isFinite(issued) || issued > now || issued + LEASE_MS <= now || manifest?.digest !== pack.digest || !Array.isArray(manifest.questions)
        || manifest.questions.length !== pack.questions.length
        || !pack.questions.every(row => manifest.questions.some(approved => approved?.id === row.id
            && approved.approvalId === row.approvalId && approved.contentHash === row.contentHash)))
      throw new PublicationError("unapproved");

    const pointers = pack.questions.map(row => db.collection("publicationCurrent").doc(row.id));
    const previous = await Promise.all(pointers.map(ref => transaction.get(ref)));
    if (previous.some(doc => {
      const value = doc.data();
      const version = value?.issuedAt?.toMillis();
      return version > issued || (value?.revoked === true && version === issued);
    }))
      throw new PublicationError("unapproved");
    const expiresAt = new Date(issued + LEASE_MS);
    for (const [index, row] of pack.questions.entries()) {
      transaction.set(db.collection("publicationApprovals").doc(pack.digest).collection("questions").doc(row.id),
        {status: "approved", approvalId: row.approvalId, contentHash: row.contentHash, expiresAt});
      transaction.set(pointers[index], {digest: pack.digest, issuedAt: new Date(issued)});
    }
    return {digest: pack.digest, questions: pack.questions.length};
  });
}

if (require.main === module) {
  const [signedPath, manifestPath] = process.argv.slice(2);
  if (!signedPath || !manifestPath || !/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || ""))
    throw Error("This launcher requires a signed file, a trusted manifest, and the loopback Firestore Emulator");
  const {readFileSync} = require("node:fs");
  const {initializeApp, deleteApp} = require("firebase-admin/app");
  const {getFirestore} = require("firebase-admin/firestore");
  const app = initializeApp({projectId: "demo-bb-publication"});
  const db = getFirestore(app);
  (async () => {
    try {
      const load = path => JSON.parse(readFileSync(path, "utf8"));
      process.stdout.write(JSON.stringify(await stageApproval(db, load(signedPath), load(manifestPath))) + "\n");
    } catch (error) {
      process.stderr.write((error instanceof PublicationError ? error.code : "provisioning_failed") + "\n");
      process.exitCode = 1;
    } finally {
      await db.terminate();
      await deleteApp(app);
    }
  })();
}

module.exports = {stageApproval};
