// Interruption-safe publishing for the admin scripts (Cloud Shell can disconnect at any time).
//
// 1) Checkpoint file next to the release directory (RELEASE_DIR.publish-state.json): which stages are done
//    (verified, files written, release recorded, live root switched, materials registered, reconciled) for exactly
//    this release content (a digest of every file). A rerun of the same command skips finished stages and
//    continues from the first unfinished one; a changed directory starts over. Written atomically (temp + rename),
//    so a disconnect during the write leaves the previous checkpoint.
// 2) Operation lock in Firestore (mpOps/{name}): one publish at a time. The lock has an owner, the release and an
//    expiry renewed every minute while the script runs. A disconnected run stops renewing; its lock expires after
//    LOCK_TTL_MS and the next run takes it over. --takeover-lock takes it at once (only after making sure the other
//    run has really stopped). Client apps cannot read or write mpOps (no Rules match: denied).
//    The lock covers scripts of this version only; a run of an older copy of the scripts does not take it, so do not
//    start this version while an older publish (for example the current 数学Ⅱ release) is still running.
const fs = require("node:fs");
const os = require("node:os");
const crypto = require("node:crypto");

const LOCK_TTL_MS = 5 * 60 * 1000, HEARTBEAT_MS = 60 * 1000;

// Digest of a release's content: the names and SHA-256 of all files (order-independent).
function digestFiles(files) {
  const h = crypto.createHash("sha256");
  for (const name of Object.keys(files).sort()) h.update(name + "\0" + crypto.createHash("sha256").update(files[name], "utf8").digest("hex") + "\n");
  return h.digest("hex");
}

function checkpoint(file, {release, digest}) {
  let state = null;
  try { state = JSON.parse(fs.readFileSync(file, "utf8")); } catch { state = null; }
  const fresh = !state || state.release !== release || state.digest !== digest;
  if (fresh) state = {release, digest, stages: {}, createdAt: new Date().toISOString()};
  const save = () => {
    state.updatedAt = new Date().toISOString();
    const tmp = file + ".tmp-" + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n");
    fs.renameSync(tmp, file);
  };
  return {
    file, resumed: !fresh, state,
    done: stage => Boolean(state.stages[stage]?.at),
    get: stage => state.stages[stage] || null,
    mark(stage, info = {}) { state.stages[stage] = {...info, at: new Date().toISOString()}; save(); },
    progress(stage, info) { state.stages[stage] = {...(state.stages[stage] || {}), ...info}; save(); },
    save,
  };
}

async function acquireLock(db, {name = "publish", release, takeover = false, now = () => Date.now(), ttl = LOCK_TTL_MS,
  heartbeat = HEARTBEAT_MS, log = console.log} = {}) {
  const ref = db.collection("mpOps").doc(name);
  const owner = os.hostname() + ":" + process.pid + ":" + crypto.randomUUID();
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const lock = snap.exists ? snap.data() : null;
    if (lock && lock.expiresAt > now() && !takeover) {
      throw Object.assign(new Error("Another publish is running (" + (lock.release || "?") + ", started " +
        new Date(lock.startedAt).toISOString() + ", owner " + lock.owner + "). Wait until it ends, or until its lock expires (" +
        new Date(lock.expiresAt).toISOString() + ") if it was interrupted. Use --takeover-lock only when sure it has stopped."), {code: "locked"});
    }
    if (lock && takeover) log("Taking over the lock of " + lock.owner + " (" + (lock.release || "?") + ").");
    tx.set(ref, {owner, release: release || null, startedAt: now(), expiresAt: now() + ttl});
  });
  let stopped = false;
  const timer = setInterval(async () => {
    if (stopped) return;
    try {
      await db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (!snap.exists || snap.get("owner") !== owner) { stopped = true; throw new Error("lock lost"); }
        tx.update(ref, {expiresAt: now() + ttl});
      });
    } catch (error) { if (stopped) log("The publish lock was taken over by another run: stop this run."); }
  }, heartbeat);
  timer.unref?.();
  return {
    owner,
    get lost() { return stopped; },
    async assertHeld() {
      const snap = await ref.get();
      if (!snap.exists || snap.get("owner") !== owner) throw Object.assign(new Error("The publish lock is no longer held by this run; stopped before switching."), {code: "lock-lost"});
    },
    async release() {
      stopped = true; clearInterval(timer);
      try {
        await db.runTransaction(async tx => {
          const snap = await tx.get(ref);
          if (snap.exists && snap.get("owner") === owner) tx.delete(ref);
        });
      } catch { /* expires by itself */ }
    },
  };
}

module.exports = {digestFiles, checkpoint, acquireLock, LOCK_TTL_MS, HEARTBEAT_MS};
