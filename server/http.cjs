"use strict";
const {publish, PublicationError, MAX_BYTES} = require("./publication.cjs");

function publicationHandler(auth, db) {
  return async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, {"Content-Type": "application/json", "Cache-Control": "no-store"});
      res.end(JSON.stringify(body));
    };
    if (req.method !== "POST" || req.url !== "/api/publication")
      return send(404, {error: "not_found"});
    const token = /^Bearer ([^\s]+)$/.exec(req.headers.authorization || "");
    if (!token) return send(401, {error: "unauthenticated"});
    let identity;
    try { identity = await auth.verifyIdToken(token[1], true); }
    catch { return send(401, {error: "unauthenticated"}); }
    if (req.headers["content-type"]?.split(";")[0] !== "application/json")
      return send(415, {error: "unsupported_media"});
    try {
      let total = 0;
      const chunks = [];
      for await (const chunk of req) {
        total += chunk.length;
        if (total > MAX_BYTES * 2) return send(413, {error: "too_large"});
        chunks.push(chunk);
      }
      let envelope;
      try { envelope = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
      catch { return send(400, {error: "bad_envelope"}); }
      const result = await publish(db, identity.uid, envelope);
      return send(200, result);
    } catch (error) {
      if (error instanceof PublicationError) {
        return send(error.code === "forbidden" ? 403 : 409, {error: error.code});
      }
      return send(500, {error: "publication_failed"});
    }
  };
}

if (require.main === module) {
  const {initializeApp} = require("firebase-admin/app");
  const {getAuth} = require("firebase-admin/auth");
  const {getFirestore} = require("firebase-admin/firestore");
  const emulator = /^127\.0\.0\.1:\d+$/;
  if (!emulator.test(process.env.FIRESTORE_EMULATOR_HOST || "")
      || !emulator.test(process.env.FIREBASE_AUTH_EMULATOR_HOST || ""))
    throw Error("This launcher is for loopback Firebase Emulators only");
  const app = initializeApp({projectId: "demo-bb-publication"});
  require("node:http").createServer(publicationHandler(getAuth(app), getFirestore(app)))
    .listen(Number(process.env.PORT || 18755), "127.0.0.1");
}

module.exports = {publicationHandler};
