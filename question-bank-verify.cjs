// Verifies a release directory with the same loader the app uses: every page and unit file is present,
// matches its content hash and its catalog entry, IDs are unique across the release, and nothing is orphaned.
// Prints counts only. Usage: node question-bank-verify.cjs release-directory [--expect COUNT] [--report report.json]
const fs = require("node:fs");
const path = require("node:path");
const { open } = require("./question-catalog.js");
const { MAX_FILE_BYTES } = require("./question-bank-build.cjs");

function fileFetcher(files) {
  const read = new Set();
  const fetcher = async url => {
    const name = decodeURIComponent(url.pathname.replace(/^\/release\//, ""));
    if (!Object.hasOwn(files, name)) return new Response("missing", { status: 404 });
    read.add(name);
    return new Response(files[name]);
  };
  return { fetcher, read };
}

function readDirectory(dir) {
  const files = {};
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) {
      if (name !== "index") throw Error("Unexpected directory in release: " + name);
      for (const page of fs.readdirSync(full)) files["index/" + page] = fs.readFileSync(path.join(full, page), "utf8");
    } else files[name] = fs.readFileSync(full, "utf8");
  }
  return files;
}

async function verify(files, { expect } = {}) {
  const problems = [];
  for (const [name, body] of Object.entries(files)) {
    if (!/^(manifest\.json|index\/[a-f0-9]{64}\.json|[a-f0-9]{64}\.json)$/.test(name)) problems.push("unexpected file " + name);
    if (Buffer.byteLength(body) > MAX_FILE_BYTES) problems.push("file too large " + name);
  }
  const { fetcher, read } = fileFetcher(files);
  const catalog = await open(new URL("https://verify.invalid/release/"), { fetcher, subtle: globalThis.crypto.subtle });
  if (catalog.version !== 3) throw Error("Release must use the hierarchical catalog (schemaVersion 3)");
  const root = JSON.parse(files["manifest.json"]);
  const ids = new Set();
  const subjects = {};
  let total = 0;
  for (const subject of catalog.subjects) {
    subjects[subject] = { materials: 0, questions: 0, variants: 0, standalone: 0, units: 0 };
    for (const id of await catalog.materials(subject)) {
      const { questions, bank } = await catalog.material(subject, id);
      subjects[subject].materials++;
      // Loading every body through the app's loader checks hashes, counts and catalog entries.
      const bodies = await bank.questions(questions.map(q => q.id));
      for (const q of bodies) {
        if (ids.has(q.id)) problems.push("duplicate question ID " + q.id);
        ids.add(q.id);
        subjects[subject].questions++;
        subjects[subject][q.kind === "演習" ? "standalone" : "variants"]++;
      }
      subjects[subject].units += new Set(questions.map(q => JSON.stringify([q.chapter, q.section, q.subunit]))).size;
      total += bodies.length;
    }
  }
  if (!total) problems.push("release contains no questions");
  if (root.count !== total) problems.push("root count " + root.count + " does not match " + total + " delivered questions");
  if (expect !== undefined && expect !== total) problems.push("expected " + expect + " approved questions, found " + total);
  const orphans = Object.keys(files).filter(name => !read.has(name));
  if (orphans.length) problems.push(orphans.length + " orphaned files");
  return { ok: problems.length === 0, release: root.release, total, subjects, files: Object.keys(files).length, problems };
}

if (require.main === module) {
  const [dir, ...rest] = process.argv.slice(2);
  if (!dir) throw Error("Usage: node question-bank-verify.cjs release-directory [--expect COUNT] [--report report.json]");
  const option = name => (rest.indexOf(name) >= 0 ? rest[rest.indexOf(name) + 1] : undefined);
  const report = option("--report") && JSON.parse(fs.readFileSync(option("--report"), "utf8"));
  const expect = option("--expect") !== undefined ? Number(option("--expect")) : report?.released;
  verify(readDirectory(dir), { expect }).then(result => {
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { verify, readDirectory };
