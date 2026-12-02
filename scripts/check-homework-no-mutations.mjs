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
const gap = `(?:\\s|\\$\\{\\})+`;
const identifier = `(?:"${table}(?:[^"]|"")*"|\\[${table}[^\\]]*\\]|(?<!\\$\\{\\})(?<![\\p{L}\\p{N}_$])${table}[\\p{L}\\p{N}_$]*)(?=\\s|$|[;)('"\`$,*])`;
const qualified = `(?:(?:[\\p{L}\\p{N}_$]+|"(?:[^"]|"")+")\\s*\\.\\s*)?${identifier}`;
const mutation = new RegExp(
  `\\b(?:${deletion}${gap}FROM(?:${gap}ONLY)?${gap}${qualified}|${update}(?:${gap}ONLY)?${gap}${qualified}(?:${gap}(?:AS${gap})?(?:\\w+|"\\w+"))?${gap}SET\\b|TRUNCATE(?:${gap}TABLE)?${gap}[\\s\\S]*?${identifier}|INSERT${gap}INTO${gap}${qualified}[\\s\\S]*?\\bON${gap}CONFLICT[\\s\\S]*?\\bDO${gap}UPDATE\\b)`,
  "iu",
);

const ctrlHeader = new Set(["if", "while", "for", "with", "switch", "catch"]);
const regexKeyword = new Set([
  "return",
  "throw",
  "case",
  "new",
  "typeof",
  "void",
  "delete",
  "await",
  "yield",
  "else",
  "do",
  "in",
  "instanceof",
  "default",
]);

function newSql() {
  return { mode: "code", dollar: null, depth: 0 };
}

function dollarAt(text, index) {
  if (text[index] !== "$") return null;
  if (text[index + 1] === "$") return "$$";
  if (!/[\p{L}_]/u.test(text[index + 1] ?? "")) return null;
  let end = index + 2;
  while (end < text.length && /[\p{L}\p{N}_]/u.test(text[end])) end += 1;
  if (text[end] === "$") return text.slice(index, end + 1);
  return null;
}

function identAt(text, index) {
  if (!/[\p{L}_]/u.test(text[index] ?? "")) return null;
  let end = index + 1;
  while (end < text.length && /[\p{L}\p{N}_$]/u.test(text[end])) end += 1;
  return text.slice(index, end);
}

function statements(source) {
  const parts = [];
  let start = 0;
  let i = 0;
  let mode = "code";
  let dollar = null;
  while (i < source.length) {
    const c = source[i];
    const two = source.slice(i, i + 2);
    if (mode === "s") {
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (two === "''") {
        i += 2;
        continue;
      }
      if (c === "'") mode = "code";
      i += 1;
      continue;
    }
    if (mode === "d") {
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (two === '""') {
        i += 2;
        continue;
      }
      if (c === '"') mode = "code";
      i += 1;
      continue;
    }
    if (mode === "t") {
      if (c === "`") mode = "code";
      i += 1;
      continue;
    }
    if (mode === "dollar") {
      if (dollar && source.startsWith(dollar, i)) {
        i += dollar.length;
        mode = "code";
        dollar = null;
        continue;
      }
      i += 1;
      continue;
    }
    if (c === "'") {
      mode = "s";
      i += 1;
      continue;
    }
    if (c === '"') {
      mode = "d";
      i += 1;
      continue;
    }
    if (c === "`") {
      mode = "t";
      i += 1;
      continue;
    }
    const tag = dollarAt(source, i);
    if (tag) {
      mode = "dollar";
      dollar = tag;
      i += tag.length;
      continue;
    }
    if (c === ";") {
      parts.push(source.slice(start, i));
      start = i + 1;
    }
    i += 1;
  }
  parts.push(source.slice(start));
  return parts;
}

/** Strip SQL comments, keeping string and dollar-quote contents, with nested block comments. */
function sqlUncomment(text, sql) {
  let out = "";
  let i = 0;
  const two = () => text.slice(i, i + 2);
  while (i < text.length) {
    if (sql.mode === "e") {
      if (text[i] === "\\") {
        out += text.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (two() === "''") {
        out += "''";
        i += 2;
        continue;
      }
      if (text[i] === "'") sql.mode = "code";
      out += text[i];
      i += 1;
      continue;
    }
    if (sql.mode === "s") {
      if (two() === "''") {
        out += "''";
        i += 2;
        continue;
      }
      if (text[i] === "'") sql.mode = "code";
      out += text[i];
      i += 1;
      continue;
    }
    if (sql.mode === "d") {
      if (two() === '""') {
        out += '""';
        i += 2;
        continue;
      }
      if (text[i] === '"') sql.mode = "code";
      out += text[i];
      i += 1;
      continue;
    }
    if (sql.mode === "dollar") {
      const close = sql.dollar;
      if (close && text.startsWith(close, i)) {
        out += close;
        i += close.length;
        sql.mode = "code";
        sql.dollar = null;
        continue;
      }
      out += text[i];
      i += 1;
      continue;
    }
    if (sql.mode === "dash") {
      if (text[i] === "\n" || text[i] === "\r") {
        if (text[i] === "\r" && text[i + 1] === "\n") i += 1;
        out += "\n";
        sql.mode = "code";
      }
      i += 1;
      continue;
    }
    if (sql.mode === "block") {
      if (two() === "/*") {
        sql.depth += 1;
        i += 2;
        continue;
      }
      if (two() === "*/") {
        i += 2;
        sql.depth -= 1;
        if (sql.depth <= 0) {
          sql.depth = 0;
          sql.mode = "code";
          out += " ";
        }
        continue;
      }
      i += 1;
      continue;
    }
    const ident = identAt(text, i);
    if (ident) {
      const escape =
        (ident === "E" || ident === "e") && text[i + ident.length] === "'";
      if (escape) {
        sql.mode = "e";
        out += text.slice(i, i + ident.length + 1);
        i += ident.length + 1;
        continue;
      }
      out += ident;
      i += ident.length;
      continue;
    }
    const dollar = dollarAt(text, i);
    if (dollar) {
      sql.mode = "dollar";
      sql.dollar = dollar;
      out += dollar;
      i += dollar.length;
      continue;
    }
    if (text[i] === "'") {
      sql.mode = "s";
      out += text[i];
      i += 1;
      continue;
    }
    if (text[i] === '"') {
      sql.mode = "d";
      out += text[i];
      i += 1;
      continue;
    }
    if (two() === "--") {
      sql.mode = "dash";
      out += " ";
      i += 2;
      continue;
    }
    if (two() === "/*") {
      sql.mode = "block";
      sql.depth = 1;
      i += 2;
      continue;
    }
    out += text[i];
    i += 1;
  }
  return out;
}

/**
 * Strip JS comments (not regex bodies), decode string/template contents,
 * and strip SQL comments inside those decoded strings.
 */
function uncommented(source) {
  let out = "";
  const sqlChunks = [];
  let i = 0;
  let canRegex = true;

  function decodeJsEscape() {
    i += 1;
    if (i >= source.length) return "\\";
    const c = source[i];
    i += 1;
    switch (c) {
      case "n":
        return "\n";
      case "r":
        return "\r";
      case "t":
        return "\t";
      case "b":
        return "\b";
      case "f":
        return "\f";
      case "v":
        return "\v";
      case "0":
        return "\0";
      case "x": {
        const hex = source.slice(i, i + 2);
        if (/^[0-9a-fA-F]{2}$/u.test(hex)) {
          i += 2;
          return String.fromCharCode(Number.parseInt(hex, 16));
        }
        return "x";
      }
      case "u": {
        if (source[i] === "{") {
          const close = source.indexOf("}", i + 1);
          const hex = close === -1 ? "" : source.slice(i + 1, close);
          if (/^[0-9a-fA-F]+$/u.test(hex)) {
            i = close + 1;
            const code = Number.parseInt(hex, 16);
            return code <= 0x10ffff ? String.fromCodePoint(code) : "";
          }
        }
        const hex = source.slice(i, i + 4);
        if (/^[0-9a-fA-F]{4}$/u.test(hex)) {
          i += 4;
          return String.fromCharCode(Number.parseInt(hex, 16));
        }
        return "u";
      }
      case "\n":
        return "";
      case "\r":
        if (source[i] === "\n") i += 1;
        return "";
      default:
        return c;
    }
  }

  function readDecodedUntil(stop) {
    let decoded = "";
    while (i < source.length && !stop()) {
      if (source[i] === "\\") {
        decoded += decodeJsEscape();
        continue;
      }
      decoded += source[i];
      i += 1;
    }
    return decoded;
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

  function regex() {
    i += 1;
    let inClass = false;
    while (i < source.length) {
      const c = source[i];
      if (c === "\n") break;
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (inClass) {
        if (c === "]") inClass = false;
        i += 1;
        continue;
      }
      if (c === "[") {
        inClass = true;
        i += 1;
        continue;
      }
      if (c === "/") {
        i += 1;
        while (i < source.length && /[A-Za-z]/u.test(source[i])) i += 1;
        break;
      }
      i += 1;
    }
    out += " ";
  }

  function jsString(quote) {
    out += quote;
    i += 1;
    const decoded = readDecodedUntil(
      () => source[i] === quote || source[i] === "\n" || source[i] === "\r",
    );
    const sqlText = sqlUncomment(decoded, newSql());
    sqlChunks.push(sqlText);
    out += sqlText;
    if (source[i] === quote) {
      out += quote;
      i += 1;
    }
  }

  function constantInterpolation() {
    const start = i;
    if (source[i] !== "$" || source[i + 1] !== "{") return null;
    let j = i + 2;
    while (j < source.length && /\s/u.test(source[j])) j += 1;
    if (source[j] === "}") {
      i = j + 1;
      return "";
    }
    if (source[j] !== "'" && source[j] !== '"') return null;
    const quote = source[j];
    i = j + 1;
    const value = readDecodedUntil(
      () => source[i] === quote || source[i] === "\n" || source[i] === "\r",
    );
    if (source[i] !== quote) {
      i = start;
      return null;
    }
    j = i + 1;
    while (j < source.length && /\s/u.test(source[j])) j += 1;
    if (source[j] !== "}") {
      i = start;
      return null;
    }
    i = j + 1;
    return value;
  }

  function template() {
    out += "`";
    i += 1;
    const sql = newSql();
    let sqlText = "";
    while (i < source.length) {
      if (source[i] === "`") {
        out += "`";
        i += 1;
        sqlChunks.push(sqlText);
        return;
      }
      if (source[i] === "$" && source[i + 1] === "{") {
        const folded = constantInterpolation();
        if (folded !== null) {
          const piece = sqlUncomment(folded, sql);
          sqlText += piece;
          out += piece;
          continue;
        }
        out += "${";
        i += 2;
        canRegex = true;
        scanCode({ untilUnmatchedBrace: true });
        if (source[i] === "}") {
          out += "}";
          i += 1;
        }
        sqlText += "${}";
        continue;
      }
      const chunk = readDecodedUntil(
        () => source[i] === "`" || (source[i] === "$" && source[i + 1] === "{"),
      );
      const piece = sqlUncomment(chunk, sql);
      sqlText += piece;
      out += piece;
    }
    sqlChunks.push(sqlText);
  }

  function scanCode({ untilUnmatchedBrace = false } = {}) {
    let braces = 0;
    let pending = null;
    const stack = [];

    function punct(c) {
      if (c === "(") {
        stack.push(pending === "for" ? "for" : pending ? "ctrl" : "expr");
        pending = null;
        canRegex = true;
        return;
      }
      if (c === ")") {
        const role = stack.pop();
        pending = null;
        canRegex = role === "ctrl" || role === "for";
        return;
      }
      if (c === "[") {
        stack.push("bracket");
        pending = null;
        canRegex = true;
        return;
      }
      if (c === "]") {
        stack.pop();
        pending = null;
        canRegex = false;
        return;
      }
      if (c === "{") {
        stack.push("brace");
        pending = null;
        canRegex = true;
        return;
      }
      if (c === "}") {
        stack.pop();
        pending = null;
        canRegex = true;
        return;
      }
      pending = null;
      canRegex = c !== ".";
    }

    while (i < source.length) {
      const c = source[i];
      const two = source.slice(i, i + 2);
      if (untilUnmatchedBrace && c === "}") {
        if (braces === 0) return;
        braces -= 1;
        out += c;
        i += 1;
        punct("}");
        continue;
      }
      if (untilUnmatchedBrace && c === "{") {
        braces += 1;
        out += c;
        i += 1;
        punct("{");
        continue;
      }
      if (c === "'" || c === '"') {
        jsString(c);
        canRegex = false;
        pending = null;
        continue;
      }
      if (c === "`") {
        template();
        canRegex = false;
        pending = null;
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
        pending = null;
        continue;
      }
      if (two === "++" || two === "--") {
        out += two;
        i += 2;
        canRegex = false;
        pending = null;
        continue;
      }
      if (two === "=>") {
        out += two;
        i += 2;
        canRegex = true;
        pending = null;
        continue;
      }
      if (/[A-Za-z_$]/u.test(c)) {
        const start = i;
        i += 1;
        while (i < source.length && /[\w$]/u.test(source[i])) i += 1;
        const word = source.slice(start, i);
        out += word;
        if (ctrlHeader.has(word)) {
          pending = word;
          canRegex = false;
        } else if (word === "await" && pending === "for") {
          canRegex = true;
        } else if (word === "of" && stack.at(-1) === "for") {
          pending = null;
          canRegex = true;
        } else if (regexKeyword.has(word)) {
          pending = null;
          canRegex = true;
        } else {
          pending = null;
          canRegex = false;
        }
        continue;
      }
      if (/\d/u.test(c)) {
        out += c;
        i += 1;
        canRegex = false;
        pending = null;
        continue;
      }
      out += c;
      i += 1;
      if (/\s/u.test(c)) continue;
      punct(c);
    }
  }

  scanCode();
  return { js: out, sqlChunks };
}

function hasMutation(text) {
  return statements(text).some((statement) => mutation.test(statement));
}

const violations = [];
for (const file of files) {
  const { js, sqlChunks } = uncommented(await readFile(file, "utf8"));
  if (hasMutation(js) || sqlChunks.some(hasMutation)) violations.push(file);
}
assert.deepEqual(violations, [], "no homework table mutation SQL is allowed");
process.stdout.write(
  `Scanned ${files.length} server and script sources; no forbidden homework mutations.\n`,
);
