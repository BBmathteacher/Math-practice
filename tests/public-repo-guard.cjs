// This repository and its GitHub Pages site are public. Question bodies, answers and explanations are
// delivered only through Firestore to approved users, so no tracked file may contain a question bank.
// Synthetic fixtures under tests/ are allowed. Run: node tests/public-repo-guard.cjs
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");

const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
const problems = [];
const forbiddenDirs = /^(question-bank|question-catalog|bank-release|release|legacy-audit)\//;
const questionLike = row => row && typeof row === "object" && Array.isArray(row.choices) &&
  ("answer" in row || "explanation" in row);

function scan(value, depth = 0) {
  if (depth > 4 || !value || typeof value !== "object") return 0;
  if (Array.isArray(value)) return value.filter(questionLike).length + value.reduce((n, v) => n + scan(v, depth + 1), 0);
  return Object.values(value).reduce((n, v) => n + scan(v, depth + 1), 0);
}

for (const name of files) {
  if (forbiddenDirs.test(name)) problems.push(name + ": release or audit output must not be committed");
  if (name.startsWith("tests/")) continue;
  if (/^[a-f0-9]{64}\.json$/.test(name.split("/").pop())) problems.push(name + ": content-addressed unit file");
  if (!name.endsWith(".json")) continue;
  let data;
  try { data = JSON.parse(fs.readFileSync(name, "utf8")); } catch { continue; }
  const count = scan(data);
  if (count >= 3) problems.push(name + ": contains " + count + " question-like records (choices with answer/explanation)");
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(JSON.stringify({ trackedFiles: files.length, questionBankFiles: 0 }));
