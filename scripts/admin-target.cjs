// Shared guard for scripts that use the Firebase Admin SDK. Run them only from a trusted
// environment (Firebase Console Cloud Shell, or a PC with `gcloud auth application-default login`).
// No service-account key file is needed or accepted by these scripts.
const DEDICATED = "pc-challenge-7245a";
const FORBIDDEN = ["bb-education-cf310"];

function args(argv = process.argv.slice(2)) {
  const out = {_: []};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { out._.push(a); continue; }
    const [k, inline] = a.slice(2).split("=", 2);
    if (inline !== undefined) out[k] = inline;
    else if (argv[i + 1] && !argv[i + 1].startsWith("--")) out[k] = argv[++i];
    else out[k] = true;
  }
  return out;
}

// A credential file is accepted only when it holds no secret: GitHub Actions' Workload Identity Federation writes an
// "external_account" configuration that exchanges a short-lived OIDC token for a short-lived access token.
// Service-account keys and any other file are refused (no key files, as before).
function credentialFile(file, read = require("node:fs").readFileSync) {
  if (!file) return null;
  let type = null;
  try { type = JSON.parse(read(file, "utf8")).type; } catch { type = null; }
  if (type !== "external_account") {
    throw new Error("Unset GOOGLE_APPLICATION_CREDENTIALS: use Cloud Shell, application-default login or keyless federation, not a key file.");
  }
  return type;
}

function connect(project) {
  const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST);
  if (!project) throw new Error("--project is required (pc-challenge-7245a)");
  if (FORBIDDEN.includes(project)) throw new Error("Refusing to touch the shared BB Education project: " + project);
  if (emulator ? !/^demo-[a-z0-9-]+$/.test(project) : project !== DEDICATED) {
    throw new Error("Project not allowed here: " + project + (emulator ? " (emulator requires demo-*)" : ""));
  }
  credentialFile(process.env.GOOGLE_APPLICATION_CREDENTIALS);
  const {initializeApp} = require("firebase-admin/app");
  const {getAuth} = require("firebase-admin/auth");
  const {initializeFirestore, FieldValue} = require("firebase-admin/firestore");
  const app = initializeApp({projectId: project}, "math-practice-" + Date.now());
  return {FieldValue, app, auth: getAuth(app), db: initializeFirestore(app, {preferRest: !emulator}), emulator};
}

module.exports = {args, connect, credentialFile, DEDICATED};
