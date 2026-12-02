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
const identifier = `(?:"${table}(?:_\\w+)?"|\\[${table}(?:_\\w+)?\\]|${table}(?:_\\w+)?)(?=\\s|$|[;)'"\`])`;
const mutation = new RegExp(
  `\\b(?:${deletion}\\s+FROM\\s+(?:ONLY\\s+)?(?:\\w+\\.)?${identifier}|${update}\\s+(?:ONLY\\s+)?(?:\\w+\\.)?${identifier}(?:\\s+(?:AS\\s+)?\\w+)?\\s+SET\\b)`,
  "iu",
);

/** Strip JS comments, and SQL comments inside strings, without crossing quotes. */
function uncommented(source) {
  let out = "";
  let i = 0;
  let mode = "code";
  let stringMode = "d";
  let expr = 0;
  const quoteOf = { s: "'", d: '"', t: "`" };
  while (i < source.length) {
    const c = source[i];
    const two = source.slice(i, i + 2);
    if (mode === "line") {
      if (c === "\n") {
        out += "\n";
        mode = "code";
      }
      i += 1;
      continue;
    }
    if (mode === "block") {
      if (two === "*/") {
        out += " ";
        i += 2;
        mode = "code";
        continue;
      }
      i += 1;
      continue;
    }
    if (mode === "dash") {
      const q = quoteOf[stringMode];
      if (c === "\n") {
        out += "\n";
        mode = stringMode;
        i += 1;
        continue;
      }
      if (c === q && source[i - 1] !== "\\") {
        mode = stringMode;
        continue;
      }
      i += 1;
      continue;
    }
    if (mode === "code") {
      if (expr === 0 && two === "//") {
        mode = "line";
        i += 2;
        continue;
      }
      if (expr === 0 && two === "/*") {
        mode = "block";
        i += 2;
        continue;
      }
      if (expr > 0 && c === "{") expr += 1;
      else if (expr > 0 && c === "}") {
        expr -= 1;
        out += c;
        i += 1;
        if (expr === 0) mode = "t";
        continue;
      }
      if (expr === 0 && c === "'") mode = "s";
      else if (expr === 0 && c === '"') mode = "d";
      else if (expr === 0 && c === "`") mode = "t";
      out += c;
      i += 1;
      continue;
    }
    if (two === "/*") {
      const q = quoteOf[mode];
      let endQuote = source.length;
      for (let j = i + 2; j < source.length; j += 1) {
        if (source[j] === "\\" && mode !== "t") {
          j += 1;
          continue;
        }
        if (source[j] === q) {
          endQuote = j;
          break;
        }
      }
      const close = source.indexOf("*/", i + 2);
      if (close !== -1 && close < endQuote) {
        out += " ";
        i = close + 2;
        continue;
      }
    }
    if (two === "--") {
      stringMode = mode;
      mode = "dash";
      out += " ";
      i += 2;
      continue;
    }
    if (c === "\\" && mode !== "t") {
      out += source.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (mode === "t" && two === "${") {
      out += two;
      i += 2;
      expr = 1;
      mode = "code";
      continue;
    }
    if (c === quoteOf[mode]) {
      mode = "code";
      out += c;
      i += 1;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

const violations = [];
for (const file of files) {
  const source = uncommented(await readFile(file, "utf8"));
  if (mutation.test(source)) violations.push(file);
}
assert.deepEqual(violations, [], "no homework table mutation SQL is allowed");
process.stdout.write(
  `Scanned ${files.length} server and script sources; no forbidden homework mutations.\n`,
);
