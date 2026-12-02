import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const roots = ["server", "scripts"];
const files = [];
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await walk(path);
    else if (/\.(?:ts|mjs|js)$/u.test(entry.name)) files.push(path);
  }
}
for (const root of roots) await walk(root);

const deletion = ["DEL", "ETE"].join("");
const update = ["UP", "DATE"].join("");
const table = "lesson_homework";
const identifier = String.raw`(?:"${table}(?:_\w+)?"|\[${table}(?:_\w+)?\]|${table}(?:_\w+)?)(?=\s|$|[;)])`;
const mutation = new RegExp(
  String.raw`\b(?:${deletion}\s+FROM\s+(?:ONLY\s+)?(?:\w+\.)?${identifier}|${update}\s+(?:ONLY\s+)?(?:\w+\.)?${identifier}(?:\s+(?:AS\s+)?\w+)?\s+SET\b)`,
  "iu",
);
const uncommented = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//gu, " ").replace(/--.*$/gmu, " ");
const violations = [];
for (const file of files) {
  const source = uncommented(await readFile(file, "utf8"));
  if (mutation.test(source)) violations.push(file);
}
assert.deepEqual(violations, [], "no homework table mutation SQL is allowed");
process.stdout.write(
  `Scanned ${files.length} server and script sources; no forbidden homework mutations.\n`,
);
