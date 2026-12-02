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

const regexAfterWord =
  /^(?:return|throw|case|new|typeof|void|delete|await|yield|else|do|in|of|instanceof)$/u;

/**
 * Strip JS comments (not regex contents) and SQL comments inside strings,
 * without treating SQL string contents as comments, and scan interpolations.
 */
function uncommented(source) {
  let out = "";
  let i = 0;
  let canRegex = true;

  const peek = () => source.slice(i, i + 2);

  function copy(n = 1) {
    out += source.slice(i, i + n);
    i += n;
  }

  function skipLine() {
    while (i < source.length && source[i] !== "\n") i += 1;
  }

  function skipBlock() {
    i += 2;
    const close = source.indexOf("*/", i);
    if (close === -1) {
      i = source.length;
      return;
    }
    out += " ";
    i = close + 2;
  }

  /** SQL-aware copy of JS string/template contents up to a stopping point. */
  function sqlAware(end) {
    let sql = "code";
    while (i < source.length && !end()) {
      const c = source[i];
      const two = peek();
      if (sql === "s") {
        if (two === "''") {
          copy(2);
          continue;
        }
        if (c === "'") sql = "code";
        copy();
        continue;
      }
      if (sql === "d") {
        if (two === '""') {
          copy(2);
          continue;
        }
        if (c === '"') sql = "code";
        copy();
        continue;
      }
      if (sql === "dash") {
        if (c === "\n") {
          out += "\n";
          i += 1;
          sql = "code";
          continue;
        }
        i += 1;
        continue;
      }
      if (sql === "block") {
        if (two === "*/") {
          out += " ";
          i += 2;
          sql = "code";
          continue;
        }
        i += 1;
        continue;
      }
      if (c === "'") {
        sql = "s";
        copy();
        continue;
      }
      if (c === '"') {
        sql = "d";
        copy();
        continue;
      }
      if (two === "--") {
        sql = "dash";
        out += " ";
        i += 2;
        continue;
      }
      if (two === "/*") {
        sql = "block";
        i += 2;
        continue;
      }
      copy();
    }
  }

  function jsString(quote) {
    copy();
    sqlAware(() => {
      if (i >= source.length) return true;
      const c = source[i];
      if (c === "\\") {
        copy(2);
        return false;
      }
      if (c === quote) {
        copy();
        return true;
      }
      return false;
    });
  }

  function regex() {
    copy();
    let inClass = false;
    while (i < source.length) {
      const c = source[i];
      if (c === "\n") break;
      if (c === "\\") {
        copy(2);
        continue;
      }
      if (inClass) {
        if (c === "]") inClass = false;
        copy();
        continue;
      }
      if (c === "[") {
        inClass = true;
        copy();
        continue;
      }
      if (c === "/") {
        copy();
        while (i < source.length && /[A-Za-z]/u.test(source[i])) copy();
        return;
      }
      copy();
    }
  }

  function template() {
    copy();
    while (i < source.length) {
      if (peek() === "${") {
        copy(2);
        scanCode({ untilUnmatchedBrace: true });
        if (source[i] === "}") copy();
        continue;
      }
      let stop = false;
      sqlAware(() => {
        if (i >= source.length || stop) return true;
        const c = source[i];
        if (peek() === "${") return true;
        if (c === "\\") {
          copy(2);
          return false;
        }
        if (c === "`") {
          copy();
          stop = true;
          return true;
        }
        return false;
      });
      if (stop) return;
    }
  }

  function scanCode({ untilUnmatchedBrace = false } = {}) {
    let braces = 0;
    while (i < source.length) {
      const c = source[i];
      const two = peek();
      if (untilUnmatchedBrace && c === "}") {
        if (braces === 0) return;
        braces -= 1;
        copy();
        canRegex = true;
        continue;
      }
      if (untilUnmatchedBrace && c === "{") {
        braces += 1;
        copy();
        canRegex = true;
        continue;
      }
      if (c === "'" || c === '"') {
        jsString(c);
        canRegex = false;
        continue;
      }
      if (c === "`") {
        template();
        canRegex = false;
        continue;
      }
      if (two === "//") {
        skipLine();
        continue;
      }
      if (two === "/*") {
        skipBlock();
        continue;
      }
      if (c === "/" && canRegex) {
        regex();
        canRegex = false;
        continue;
      }
      if (two === "++" || two === "--") {
        copy(2);
        canRegex = false;
        continue;
      }
      if (/[A-Za-z_$]/u.test(c)) {
        const start = i;
        copy();
        while (i < source.length && /[\w$]/u.test(source[i])) copy();
        canRegex = regexAfterWord.test(source.slice(start, i));
        continue;
      }
      if (/\d/u.test(c)) {
        copy();
        canRegex = false;
        continue;
      }
      copy();
      if (/\s/u.test(c)) continue;
      canRegex = /[({\[;,.=!&|?:*+%^~<>]/u.test(c);
    }
  }

  scanCode();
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
