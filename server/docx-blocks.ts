import { inflateRawSync } from "node:zlib";
import type { Block } from "./lesson-homework-parser.ts";

/**
 * Reads a .docx without a library: the zip central directory, then
 * word/document.xml and word/numbering.xml. Top-level paragraphs and tables
 * come out in document order. Section breaks, headers, footers and page
 * numbers are not read.
 */
export function docxBlocks(bytes: Uint8Array): Block[] {
  const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const document = zipEntry(zip, "word/document.xml");
  if (!document) throw new Error("This docx has no word/document.xml.");
  const numbering = zipEntry(zip, "word/numbering.xml");
  const listKind = listKinds(
    numbering ? parseXml(numbering.toString("utf8")) : null,
  );
  const body = child(
    child(parseXml(document.toString("utf8")), "w:document"),
    "w:body",
  );
  if (!body) throw new Error("word/document.xml has no w:body.");

  const blocks: Block[] = [];
  for (const node of elements(body)) {
    if (node.name === "w:p") {
      const text = paragraphText(node).trim();
      if (!text) continue;
      const properties = child(node, "w:pPr");
      const numId = value(child(properties, "w:numPr"), "w:numId");
      const level = value(child(properties, "w:numPr"), "w:ilvl") ?? "0";
      blocks.push({
        kind: "paragraph",
        text,
        heading: headingLevel(value(properties, "w:pStyle")),
        list: numId && numId !== "0" ? listKind(numId, level) : null,
      });
    } else if (node.name === "w:tbl") {
      const rows = elements(node, "w:tr").map((row) =>
        elements(row, "w:tc").map((cell) =>
          paragraphsIn(cell)
            .map((paragraph) => paragraphText(paragraph).trim())
            .filter(Boolean)
            .join(" "),
        ),
      );
      if (rows.length > 0) blocks.push({ kind: "table", rows });
    }
  }
  return blocks;
}

/** Word Heading1..Heading6 by style id; Title counts as level 1. */
function headingLevel(style: string | undefined): number | null {
  if (!style) return null;
  if (/^title$/iu.test(style)) return 1;
  const match = /^heading\s*([1-6])$/iu.exec(style);
  return match ? Number(match[1]) : null;
}

/** numId and level to list kind, through numbering.xml: `bullet` numFmt is a bullet, any other format is decimal. */
function listKinds(
  numbering: XmlElement | null,
): (numId: string, level: string) => "decimal" | "bullet" {
  const root = child(numbering, "w:numbering");
  const formats = new Map<string, string>();
  for (const abstract of elements(root, "w:abstractNum"))
    for (const level of elements(abstract, "w:lvl")) {
      const format = value(level, "w:numFmt");
      if (format)
        formats.set(
          `${abstract.attributes.get("w:abstractNumId")}/${level.attributes.get("w:ilvl")}`,
          format,
        );
    }
  const abstractIds = new Map<string, string>();
  const overrides = new Map<string, string>();
  for (const num of elements(root, "w:num")) {
    const abstractId = value(num, "w:abstractNumId");
    const numId = num.attributes.get("w:numId");
    if (numId && abstractId) abstractIds.set(numId, abstractId);
    for (const override of elements(num, "w:lvlOverride")) {
      const level =
        override.attributes.get("w:ilvl") ?? value(override, "w:ilvl");
      const format =
        value(override, "w:numFmt") ??
        value(child(override, "w:lvl"), "w:numFmt");
      if (numId && level && format) overrides.set(`${numId}/${level}`, format);
    }
  }
  return (numId, level) =>
    (overrides.get(`${numId}/${level}`) ??
      formats.get(`${abstractIds.get(numId)}/${level}`)) === "bullet"
      ? "bullet"
      : "decimal";
}

/** Run text in order: w:t as written, w:tab as a tab, w:br and w:cr as a space. */
function paragraphText(node: XmlElement): string {
  let text = "";
  for (const item of node.children) {
    if (typeof item === "string") continue;
    if (item.name === "w:t")
      text += item.children.filter((part) => typeof part === "string").join("");
    else if (item.name === "w:tab") text += "\t";
    else if (item.name === "w:br" || item.name === "w:cr") text += " ";
    // Paragraph properties hold tab stops (w:tabs/w:tab); text boxes hold their own paragraphs.
    else if (item.name !== "w:pPr" && item.name !== "w:txbxContent")
      text += paragraphText(item);
  }
  return text;
}

/** Every paragraph inside a table cell, nested tables included, in order. */
function paragraphsIn(node: XmlElement): XmlElement[] {
  return elements(node).flatMap((item) =>
    item.name === "w:p" ? [item] : paragraphsIn(item),
  );
}

function zipEntry(zip: Buffer, name: string): Buffer | null {
  let end = -1;
  for (
    let at = zip.length - 22;
    at >= Math.max(0, zip.length - 22 - 0xffff);
    at -= 1
  )
    if (zip.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  if (end < 0) throw new Error("This file is not a docx: no zip directory.");
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  for (let index = 0; index < count; index += 1) {
    if (zip.readUInt32LE(at) !== 0x02014b50)
      throw new Error("The docx zip directory is damaged.");
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const entryName = zip.toString("utf8", at + 46, at + 46 + nameLength);
    at +=
      46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (entryName !== name) continue;
    if (zip.readUInt32LE(local) !== 0x04034b50)
      throw new Error(`The docx entry ${name} is damaged.`);
    const start =
      local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    if (method === 0) return data;
    if (method === 8) return inflateRawSync(data);
    throw new Error(
      `The docx entry ${name} uses zip method ${method}; only stored and deflate are read.`,
    );
  }
  return null;
}

type XmlElement = {
  name: string;
  attributes: Map<string, string>;
  children: (XmlElement | string)[];
};

const markup =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/gu;

/** Enough XML for WordprocessingML parts: elements, attributes, text, CDATA, entities. */
function parseXml(xml: string): XmlElement {
  const root: XmlElement = { name: "", attributes: new Map(), children: [] };
  const open = [root];
  let last = 0;
  for (const match of xml.matchAll(markup)) {
    const parent = open[open.length - 1];
    if (match.index > last)
      parent.children.push(decodeEntities(xml.slice(last, match.index)));
    last = match.index + match[0].length;
    const [, cdata, closing, name, attributes = "", selfClosing] = match;
    if (cdata !== undefined) parent.children.push(cdata);
    else if (closing !== undefined) {
      if (parent === root || parent.name !== closing)
        throw new Error(`The docx XML is malformed near </${closing}>.`);
      open.pop();
    } else if (name !== undefined) {
      const element: XmlElement = {
        name,
        attributes: new Map(
          Array.from(
            attributes.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu),
            ([, key, double, single]) => [
              key,
              decodeEntities(double ?? single ?? ""),
            ],
          ),
        ),
        children: [],
      };
      parent.children.push(element);
      if (!selfClosing) open.push(element);
    }
  }
  if (open.length !== 1)
    throw new Error(
      `The docx XML never closes <${open[open.length - 1].name}>.`,
    );
  return root;
}

const namedEntities: Record<string, string> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
};

function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/giu,
    (entity, code: string) =>
      code[0] === "#"
        ? String.fromCodePoint(
            code[1] === "x" || code[1] === "X"
              ? Number.parseInt(code.slice(2), 16)
              : Number(code.slice(1)),
          )
        : (namedEntities[code.toLowerCase()] ?? entity),
  );
}

function elements(node: XmlElement | undefined | null, name?: string) {
  return (node?.children ?? []).filter(
    (item): item is XmlElement =>
      typeof item !== "string" && (name === undefined || item.name === name),
  );
}

function child(node: XmlElement | undefined | null, name: string) {
  return elements(node, name)[0];
}

/** The `w:val` attribute of a named child, such as w:pStyle or w:numId. */
function value(node: XmlElement | undefined, name: string) {
  return child(node, name)?.attributes.get("w:val");
}
