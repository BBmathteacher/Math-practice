#!/usr/bin/env node
// Grant Math Practice administrator / teacher access from a trusted environment.
// The person must first sign in once to Math Practice with Google (choose 「管理者」/「教員」; the app shows
// that registration is required). This creates the Authentication user; this script then writes mpAccess/{uid}.
//
//   node scripts/provision-staff.cjs --project pc-challenge-7245a --email someone@example --role admin
//   node scripts/provision-staff.cjs --project pc-challenge-7245a --email someone@example --role teacher --classes 2026-2-3,2026-2-4
//   ... add --apply to write (default is a dry run). --role none --apply revokes staff access (status suspended).
const {args, connect} = require("./admin-target.cjs");

async function main() {
  const opt = args();
  const role = opt.role, email = String(opt.email || "").trim().toLowerCase();
  if (!["admin", "teacher", "none"].includes(role)) throw new Error("--role must be admin, teacher or none");
  if (!email.includes("@")) throw new Error("--email is required");
  const classIds = role === "teacher" ? String(opt.classes || "").split(",").map(s => s.trim()).filter(Boolean) : [];
  if (role === "teacher" && !classIds.length) throw new Error("--classes is required for teachers");
  const {FieldValue, auth, db, emulator} = connect(opt.project);

  const user = await auth.getUserByEmail(email).catch(() => null);
  if (!user) throw new Error("No Authentication user for that email. Sign in to Math Practice with Google once first.");
  const google = user.providerData.some(p => p.providerId === "google.com");
  if (!google || !user.emailVerified || user.disabled) throw new Error("The account must be an enabled, verified Google account.");
  for (const id of classIds) {
    if (!(await db.collection("mpClasses").doc(id).get()).exists) throw new Error("Unknown class: " + id + " (create it in the admin screen first)");
  }
  const ref = db.collection("mpAccess").doc(user.uid);
  const before = (await ref.get()).data() || null;
  if (before?.role === "student") throw new Error("This account is registered as a student. Use a separate staff account.");
  if (role === "none" && !before) throw new Error("No staff access to revoke.");
  const next = role === "none"
    ? {...(before || {}), status: "suspended", updatedAt: FieldValue.serverTimestamp(), updatedBy: "admin-sdk"}
    : {role, status: "approved", ...(role === "teacher" ? {classIds} : {}),
       updatedAt: FieldValue.serverTimestamp(), updatedBy: "admin-sdk"};
  console.log(JSON.stringify({project: opt.project, emulator, uid: user.uid, before: before && {role: before.role, status: before.status,
    classIds: before.classIds || []}, after: {role: next.role, status: next.status, classIds: next.classIds || []}, apply: Boolean(opt.apply)}, null, 2));
  if (!opt.apply) { console.log("Dry run only. Re-run with --apply to write."); return; }
  await ref.set(next);
  const check = (await ref.get()).data();
  if (check.status !== next.status || check.role !== next.role) throw new Error("Read-back mismatch");
  console.log("Written and verified. Ask the person to reload Math Practice and choose the matching screen.");
}
main().catch(error => { console.error("ERROR:", error.message); process.exit(1); });
