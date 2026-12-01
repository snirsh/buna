import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";
import { homeworkContentSchema } from "../src/lesson-homework.ts";
import { docxBlocks } from "./docx-blocks.ts";
import { homeworkItemIds } from "./lesson-homework.ts";
import {
  blocksFromFile,
  classify,
  formatHomeworkReport,
  HomeworkCopyMismatchError,
  homeworkRules,
  markdownBlocks,
  parseLessonHomework,
  type Block,
  type HomeworkParseOptions,
  type HomeworkParseReport,
  type HomeworkSourceInput,
} from "./lesson-homework-parser.ts";

// Every item, title and banner below is invented. Only the structural
// phrases (שיעורי בית, שיעור N, חלק N, PLANURI DE LECȚIE NN, ■) come from the spec.

const p = (
  text: string,
  heading: number | null = null,
  list: "decimal" | "bullet" | null = null,
): Block => ({ kind: "paragraph", text, heading, list });
const table = (...rows: string[][]): Block => ({ kind: "table", rows });
const lessonPlan = (planKey: string, blocks: Block[]): HomeworkSourceInput => ({
  kind: "lesson-plan",
  name: `plan-${planKey}`,
  planKey,
  blocks,
});
const booklet = (blocks: Block[]): HomeworkSourceInput => ({
  kind: "booklet",
  name: "booklet",
  blocks,
});
const utf8 = (text: string) => new TextEncoder().encode(text);

/** Items as [planKey, style, body, groupLabel], in output order. */
function items(sources: HomeworkSourceInput[], options?: HomeworkParseOptions) {
  return parseLessonHomework(sources, options).content.items.map((item) => [
    item.planKey,
    item.style,
    item.body,
    item.groupLabel,
  ]);
}

const bodies = (
  sources: HomeworkSourceInput[],
  options?: HomeworkParseOptions,
) =>
  parseLessonHomework(sources, options).content.items.map((item) => item.body);

const copySummary = (report: HomeworkParseReport) =>
  report.plans.map((plan) => ({
    planKey: plan.planKey,
    resolution: plan.resolution,
    kept: plan.kept,
    copies: plan.copies.map((copy) => [
      copy.source,
      copy.segment,
      Object.values(copy.items).reduce((sum, count) => sum + count, 0),
    ]),
  }));

// ------------------------------------------------------------ tiny docx

const W =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

/** A zip archive of stored entries, or deflated ones with `deflate`. */
function zip(entries: Record<string, string>, deflate = false): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const data = Buffer.from(text, "utf8");
    const stored = deflate ? deflateRawSync(data) : data;
    const fileName = Buffer.from(name, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(stored.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(fileName.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(stored.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(fileName.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, fileName, stored);
    directory.push(central, fileName);
    offset += local.length + fileName.length + stored.length;
  }
  const directoryBytes = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(directoryBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directoryBytes, end]);
}

const escapeXml = (text: string) =>
  text.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
const run = (text: string) =>
  `<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;

/** Real OOXML for a block: Heading{n} style, numId 1 decimal / 2 bullet. */
function wordBlock(block: Block): string {
  if (block.kind === "table")
    return `<w:tbl><w:tblPr/>${block.rows
      .map(
        (row) =>
          `<w:tr>${row.map((cell) => `<w:tc><w:p>${cell ? run(cell) : ""}</w:p></w:tc>`).join("")}</w:tr>`,
      )
      .join("")}</w:tbl>`;
  const style =
    block.heading === null ? "" : `<w:pStyle w:val="Heading${block.heading}"/>`;
  const list =
    block.list === null
      ? ""
      : `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${block.list === "decimal" ? 1 : 2}"/></w:numPr>`;
  return `<w:p>${style || list ? `<w:pPr>${style}${list}</w:pPr>` : ""}${run(block.text)}</w:p>`;
}

function docx(blocks: Block[]): Buffer {
  return zip({
    "[Content_Types].xml": "<Types/>",
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${blocks.map(wordBlock).join("")}<w:sectPr><w:pgNumType w:start="1"/></w:sectPr></w:body></w:document>`,
    "word/numbering.xml": `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`,
  });
}

// ------------------------------------------------------- heading rules

test("exact שיעורי בית is a homework heading behind #, ■, a 1. prefix or a trailing colon", () => {
  for (const text of [
    "שיעורי בית",
    "שיעורי בית:",
    "# שיעורי בית",
    "## שיעורי בית",
    "### שיעורי בית:",
    "■ שיעורי בית",
    "■ שיעורי בית:",
    "1. שיעורי בית",
    "### 1. שיעורי בית:",
  ])
    assert.equal(classify(p(text)).kind, "homework-heading", text);
  assert.equal(
    classify(p("שיעורי בית", null, "decimal")).kind,
    "homework-heading",
  );
});

test("a שיעורי בית dash title, שיעור N – שיעורי בית and חלק 9 – שיעורי בית are homework headings at any length", () => {
  for (const text of [
    "שיעורי בית – Temă pentru acasă",
    "שיעורי בית - לשבוע הבא",
    "שיעורי בית — pălăria albastră, casa roșie și grădina cu flori galbene",
    "שיעור 4 – שיעורי בית",
    "שיעור 12 - שיעורי בית",
    "## שיעור 6b — שיעורי בית:",
    "חלק 9 – שיעורי בית",
    "חלק 9 - שיעורי בית:",
  ])
    assert.equal(classify(p(text)).kind, "homework-heading", text);
});

test("a short non-list title containing שיעורי בית is a heading; a longer sentence or a list item is not", () => {
  assert.equal(classify(p("Temă / שיעורי בית")).kind, "homework-heading");
  assert.equal(classify(p("שיעורי בית לשבוע הבא")).kind, "homework-heading");

  const title = (length: number) =>
    `Temă ${"a".repeat(length - 16)} שיעורי בית`;
  assert.equal(title(45).length, 45);
  assert.equal(classify(p(title(45))).kind, "homework-heading");
  assert.deepEqual(classify(p(title(46))), {
    kind: "item",
    style: "plain",
    body: title(46),
  });

  assert.deepEqual(classify(p("1. לבדוק שיעורי בית במחברת")), {
    kind: "item",
    style: "numbered",
    body: "לבדוק שיעורי בית במחברת",
  });
  assert.deepEqual(classify(p("2) להכין שיעורי בית")), {
    kind: "item",
    style: "numbered",
    body: "להכין שיעורי בית",
  });
  assert.deepEqual(classify(p("* לבדוק שיעורי בית")), {
    kind: "item",
    style: "bullet",
    body: "לבדוק שיעורי בית",
  });
  assert.deepEqual(classify(p("לבדוק שיעורי בית", null, "bullet")), {
    kind: "item",
    style: "bullet",
    body: "לבדוק שיעורי בית",
  });
  assert.deepEqual(classify(p("לבדוק שיעורי בית", null, "decimal")), {
    kind: "item",
    style: "numbered",
    body: "לבדוק שיעורי בית",
  });
});

test("the short-title limit is configurable", () => {
  assert.equal(
    classify(p("Temă / שיעורי בית"), { ...homeworkRules, homeworkTitleMax: 10 })
      .kind,
    "item",
  );
});

test("lesson headings, level 1 or 2 headings and ■ subheads classify before items", () => {
  assert.equal(classify(p("שיעור 4 – Culori")).kind, "lesson-heading");
  assert.equal(classify(p("Lesson 12: Recapitulare")).kind, "lesson-heading");
  assert.equal(classify(p("## Lesson 6b", 2)).kind, "lesson-heading");
  assert.equal(classify(p("1. שיעור 4 – לחזור על הצבעים")).kind, "item");
  assert.equal(classify(p(`שיעור 4 – ${"a".repeat(60)}`)).kind, "item");
  assert.equal(classify(p("שיעורים 4 בשבוע")).kind, "item");
  assert.equal(classify(p("Culori", 1)).kind, "structural-heading");
  assert.equal(classify(p("Culori", 2)).kind, "structural-heading");
  assert.equal(classify(p("Culori", 3)).kind, "item");
  assert.deepEqual(classify(p("■ Vocabular:")), {
    kind: "subhead",
    square: "Vocabular",
  });
});

test("banners accept Ț, Ţ or T in any case, a letter suffix, and a table cell", () => {
  assert.deepEqual(classify(p("PLANURI DE LECȚIE 07")), {
    kind: "banner",
    planKey: "07",
  });
  assert.deepEqual(classify(p("Planuri de lecţie 20")), {
    kind: "banner",
    planKey: "20",
  });
  assert.deepEqual(classify(p("PLANURI DE LECTIE 06B – Recapitulare")), {
    kind: "banner",
    planKey: "06b",
  });
  assert.deepEqual(classify(p("planuri de lecție 7")), {
    kind: "banner",
    planKey: "07",
  });
  assert.deepEqual(classify(table(["", "PLANURI DE LECȚIE 11"], ["x", "y"])), {
    kind: "banner",
    planKey: "11",
  });
  assert.equal(classify(p("PLANURI DE LECȚIE")).kind, "item");
  assert.equal(classify(p("PLANURI DE LECȚIE 123")).kind, "item");
});

// ----------------------------------------------------------- front-ends

test("markdown, JSON and docx give the same blocks for the same content", () => {
  const expected: Block[] = [
    p("PLANURI DE LECȚIE 07"),
    p("שיעורי בית:"),
    p("■ Vocabular:"),
    p("1. Scrie despre pălăria albastră"),
    p("* Desenează o casă roșie"),
    p("Lucrați în perechi & în liniște"),
    table(["Fruct", "Preț"], ["banane", ""], ["mere", "5 lei"]),
    p("■ Gramatică"),
  ];
  const markdown = [
    "PLANURI DE LECȚIE 07",
    "",
    "שיעורי בית:",
    "■ Vocabular:",
    "1. Scrie despre pălăria albastră",
    "* Desenează o casă roșie",
    "Lucrați în perechi & în liniște",
    "",
    "| Fruct | Preț |",
    "| --- | :---: |",
    "| banane |  |",
    "| mere | 5 lei |",
    "■ Gramatică",
  ].join("\r\n");
  assert.deepEqual(blocksFromFile("tab.md", utf8(markdown)), expected);
  assert.deepEqual(
    blocksFromFile("tab.json", utf8(JSON.stringify({ blocks: expected }))),
    expected,
  );
  assert.deepEqual(blocksFromFile("tab.docx", docx(expected)), expected);
});

test("markdown keeps # in the text, sets the level, and drops export escapes", () => {
  assert.deepEqual(
    markdownBlocks(
      "\uFEFF### שיעורי בית\n1\\. Scrie despre pălăria albastră\n\\* Desenează\n#hashtag\n| a \\| b | c |",
    ),
    [
      p("### שיעורי בית", 3),
      p("1. Scrie despre pălăria albastră"),
      p("* Desenează"),
      p("#hashtag"),
      table(["a | b", "c"]),
    ],
  );
});

test("real headings and Word lists in docx parse like # headings and typed markers in markdown", () => {
  const markdown = markdownBlocks(
    [
      "# Lecția 7",
      "### שיעורי בית",
      "1. Scrie despre pălăria albastră",
      "* Desenează o casă roșie",
      "## Notițe",
      "1. Nu e temă",
    ].join("\n"),
  );
  const word = docxBlocks(
    docx([
      p("Lecția 7", 1),
      p("שיעורי בית", 3),
      p("Scrie despre pălăria albastră", null, "decimal"),
      p("Desenează o casă roșie", null, "bullet"),
      p("Notițe", 2),
      p("Nu e temă", null, "decimal"),
    ]),
  );
  const expected = [
    ["07", "numbered", "Scrie despre pălăria albastră", null],
    ["07", "bullet", "Desenează o casă roșie", null],
  ];
  assert.deepEqual(items([lessonPlan("07", markdown)]), expected);
  assert.deepEqual(items([lessonPlan("07", word)]), expected);
});

test("docx reads Word numbering through numbering.xml, deflated entries, entities, tabs and breaks", () => {
  const document = `<?xml version="1.0"?><w:document ${W}><w:body>
    <w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Caietul &amp; planul</w:t></w:r></w:p>
    <w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs><w:numPr><w:ilvl w:val="0"/><w:numId w:val="5"/></w:numPr></w:pPr><w:r><w:t>Scrie</w:t></w:r><w:r><w:tab/><w:t xml:space="preserve">despre </w:t></w:r><w:hyperlink><w:r><w:t>&#x103;i &#259;</w:t></w:r></w:hyperlink></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="5"/></w:numPr></w:pPr><w:r><w:t>Citește</w:t><w:br/><w:t>textul</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="0"/></w:numPr></w:pPr><w:r><w:t>Fără listă</w:t></w:r></w:p>
    <w:p><w:pPr><w:sectPr><w:pgNumType w:start="3"/></w:sectPr></w:pPr></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading4"/></w:pPr><w:r><w:t>Titlu &lt;mic&gt;</w:t></w:r></w:p>
    <w:tbl><w:tblPr/><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc><w:tc><w:p/></w:tc></w:tr></w:tbl>
    <w:sectPr/>
  </w:body></w:document>`;
  const numbering = `<w:numbering ${W}><w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="lowerLetter"/></w:lvl></w:abstractNum><w:num w:numId="5"><w:abstractNumId w:val="3"/></w:num></w:numbering>`;
  assert.deepEqual(
    docxBlocks(
      zip(
        { "word/document.xml": document, "word/numbering.xml": numbering },
        true,
      ),
    ),
    [
      p("Caietul & planul", 1),
      p("Scrie\tdespre ăi ă", null, "bullet"),
      p("Citește textul", null, "decimal"),
      p("Fără listă"),
      p("Titlu <mic>", 4),
      table(["A B", ""]),
    ],
  );
  assert.throws(
    () => docxBlocks(utf8("not a zip at all, only text")),
    /not a docx/,
  );
});

test("docx list kind follows a numbering instance override before the abstract format", () => {
  const document = `<?xml version="1.0"?><w:document ${W}><w:body>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="8"/></w:numPr></w:pPr><w:r><w:t>Desenează un fluture</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="9"/></w:numPr></w:pPr><w:r><w:t>Scrie trei propoziții</w:t></w:r></w:p>
    <w:sectPr/>
  </w:body></w:document>`;
  const numbering = `<w:numbering ${W}>
    <w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum>
    <w:num w:numId="8"><w:abstractNumId w:val="3"/><w:lvlOverride w:ilvl="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:lvlOverride></w:num>
    <w:num w:numId="9"><w:abstractNumId w:val="3"/><w:lvlOverride w:ilvl="0"><w:start w:val="4"/></w:lvlOverride></w:num>
  </w:numbering>`;
  assert.deepEqual(
    docxBlocks(
      zip({ "word/document.xml": document, "word/numbering.xml": numbering }),
    ),
    [
      p("Desenează un fluture", null, "bullet"),
      p("Scrie trei propoziții", null, "decimal"),
    ],
  );
});

// --------------------------------------------------------- lesson plans

test("a fenced markdown example is not homework", () => {
  const blocks = markdownBlocks(
    [
      "שיעורי בית",
      "1. Scrie despre pălăria albastră",
      "```",
      "### שיעורי בית",
      "1. Scrie un exemplu",
      "```",
      "2. Citește textul despre grădină",
      "~~~~",
      "### שיעורי בית",
      "1. Alt exemplu",
      "~~~~",
    ].join("\n"),
  );
  assert.deepEqual(
    items([{ kind: "lesson-plan", name: "plan-08", planKey: "08", blocks }]),
    [
      ["08", "numbered", "Scrie despre pălăria albastră", null],
      ["08", "numbered", "Citește textul despre grădină", null],
    ],
  );
});

test("a later #### heading is not the trailing ### block and is kept even when skipping", () => {
  const result = parseLessonHomework(
    [
      lessonPlan("03", [
        p("שיעורי בית"),
        p("1. Scrie prețurile pe o foaie"),
        p("#### שיעורי בית"),
        ...Array.from({ length: 9 }, (_, index) =>
          p(`${index + 1}. Exercițiu inventat ${index + 1}`),
        ),
      ]),
    ],
    { skipTrailingMarkdown: true },
  );
  assert.equal(result.content.items.length, 10);
  assert.equal(
    result.report.plans[0]?.copies[0]?.skippedTrailingBlocks.length ?? 0,
    0,
  );
});

test("a plan key named constructor keeps the default title with or without a titles object", () => {
  const source = lessonPlan("constructor", [
    p("שיעורי בית"),
    p("1. Scrie un exemplu"),
  ]);
  for (const options of [{}, { titles: { "07": "Lecția 7: familia" } }]) {
    const result = parseLessonHomework([source], options);
    assert.equal(result.content.plans[0]?.title, "Lesson plan constructor");
    assert.deepEqual(result.content.plans[0]?.matchers.titleContains, []);
  }
});

test("a lesson-3 style block keeps plain, numbered and bullet lines and table rows under the heading", () => {
  assert.deepEqual(
    items([
      lessonPlan("03", [
        p("Lesson 3 – La piață", 1),
        p("Text before the homework"),
        p("שיעורי בית – Temă", 2),
        p("Cumpără trei roșii imaginare"),
        p("1) Scrie prețurile pe o foaie"),
        p("2. Numără monedele din buzunar"),
        p("• Spune bună ziua vânzătorului"),
        p("Desenează un coș", null, "bullet"),
        p("Lipește o etichetă", null, "decimal"),
        table(["Fruct", "Preț"], [" ", ""], ["banane", "5 lei"]),
      ]),
    ]),
    [
      ["03", "plain", "Cumpără trei roșii imaginare", null],
      ["03", "numbered", "Scrie prețurile pe o foaie", null],
      ["03", "numbered", "Numără monedele din buzunar", null],
      ["03", "bullet", "Spune bună ziua vânzătorului", null],
      ["03", "bullet", "Desenează un coș", null],
      ["03", "numbered", "Lipește o etichetă", null],
      ["03", "table", "Fruct · Preț", null],
      ["03", "table", "banane · 5 lei", null],
    ],
  );
});

test("typed bullets - · ▪ ◦ ● are bullet items", () => {
  assert.deepEqual(
    items([
      lessonPlan("03", [
        p("שיעורי בית"),
        p("- unu"),
        p("· doi"),
        p("▪ trei"),
        p("◦ patru"),
        p("● cinci"),
      ]),
    ]).map(([, style, body]) => [style, body]),
    [
      ["bullet", "unu"],
      ["bullet", "doi"],
      ["bullet", "trei"],
      ["bullet", "patru"],
      ["bullet", "cinci"],
    ],
  );
});

test("a lesson-plan block stops at a lesson heading, a banner, and a level 1 or 2 heading", () => {
  for (const [name, stop] of [
    ["lesson heading", p("שיעור 5 – Animale")],
    ["banner", p("PLANURI DE LECȚIE 04")],
    ["heading 1", p("Notițe", 1)],
    ["heading 2", p("## Notițe", 2)],
  ] as const)
    assert.deepEqual(
      bodies([
        lessonPlan("03", [
          p("שיעורי בית"),
          p("1. Scrie despre pălăria albastră"),
          stop,
          p("2. Desenează o casă roșie"),
        ]),
      ]),
      ["Scrie despre pălăria albastră"],
      name,
    );
  assert.deepEqual(
    bodies([
      lessonPlan("03", [
        p("שיעורי בית"),
        p("1. Scrie"),
        p("Partea a doua", 3),
        p("2. Desenează"),
      ]),
    ]),
    ["Scrie", "Partea a doua", "Desenează"],
  );
});

test("a second homework heading starts a new block; both join the plan and group labels reset", () => {
  const result = parseLessonHomework([
    lessonPlan("04", [
      p("Lesson 4", 1),
      p("Temă pentru acasă / שיעורי בית", 3),
      p("■ Culori:"),
      p("Colorează un fluture galben", null, "decimal"),
      p("Vocabular nou", 2),
      p("Cuvinte noi inventate", null, "decimal"),
      p("שיעורי בית"),
      p("Repetă culorile cu voce tare", null, "decimal"),
      p("■ שיעורי בית"),
      p("Desenează curcubeul", null, "bullet"),
    ]),
  ]);
  assert.deepEqual(
    result.content.items.map((item) => [
      item.position,
      item.body,
      item.groupLabel,
    ]),
    [
      [0, "Colorează un fluture galben", "Culori"],
      [1, "Repetă culorile cu voce tare", null],
      [2, "Desenează curcubeul", null],
    ],
  );
  assert.equal(result.report.plans[0].copies.length, 1);
});

const withTrailing = (count: number) => [
  p("שיעורי בית"),
  p("1. Scrie despre pălăria albastră"),
  p("Lesson 5", 1),
  p("### שיעורי בית", 3),
  ...Array.from({ length: count }, (_, index) =>
    p(`${index + 1}. Exercițiu inventat ${index + 1}`),
  ),
];

test("a large ### block after a collected block is kept by default; skipTrailingMarkdown skips and reports it", () => {
  const kept = parseLessonHomework([lessonPlan("03", withTrailing(9))]);
  assert.equal(kept.content.items.length, 10);
  assert.deepEqual(kept.report.plans[0].copies[0].skippedTrailingBlocks, []);

  const skip = { skipTrailingMarkdown: true };
  const skipped = parseLessonHomework(
    [lessonPlan("03", withTrailing(9))],
    skip,
  );
  assert.deepEqual(
    skipped.content.items.map((item) => item.body),
    ["Scrie despre pălăria albastră"],
  );
  assert.deepEqual(
    skipped.report.plans[0].copies[0].skippedTrailingBlocks,
    [9],
  );
  assert.match(
    formatHomeworkReport(skipped.report),
    /skipped a trailing ### block of 9 items \(--skip-trailing-markdown\)/u,
  );

  assert.equal(bodies([lessonPlan("03", withTrailing(8))], skip).length, 9);
  assert.equal(
    bodies([lessonPlan("03", withTrailing(9).slice(3))], skip).length,
    9,
    "a ### block with nothing collected before it is the homework",
  );
  assert.equal(
    bodies(
      [
        lessonPlan(
          "03",
          withTrailing(9).map((block, index) =>
            index === 3 ? p("שיעורי בית", 3) : block,
          ),
        ),
      ],
      skip,
    ).length,
    10,
    "a real heading style without typed ### is not a pasted block",
  );
});

test("a lesson plan without planKey takes its banner's key and fails without one", () => {
  assert.deepEqual(
    items([
      {
        kind: "lesson-plan",
        name: "tab",
        blocks: [p("Planuri de lecţie 6b"), p("שיעורי בית"), p("1. Scrie")],
      },
    ]),
    [["06b", "numbered", "Scrie", null]],
  );
  assert.throws(
    () =>
      parseLessonHomework([
        {
          kind: "lesson-plan",
          name: "tab",
          blocks: [p("שיעורי בית"), p("1. Scrie")],
        },
      ]),
    /planKey/,
  );
});

// --------------------------------------------------------------- booklet

test("a booklet splits at banners, one inside a table included, and content before the first banner is 06b", () => {
  const result = parseLessonHomework([
    booklet([
      p("שיעורי בית"),
      p("1. Scrie despre pălăria albastră"),
      p("PLANURI DE LECȚIE 07"),
      p("Conținutul lecției inventat"),
      p("1. Not homework yet"),
      p("שיעורי בית"),
      p("1. Desenează o casă roșie"),
      table(["PLANURI DE LECȚIE 08", ""]),
      p("שיעורי בית"),
      p("Numără merele", null, "decimal"),
    ]),
  ]);
  assert.deepEqual(
    result.content.items.map((item) => [item.planKey, item.body, item.source]),
    [
      ["06b", "Scrie despre pălăria albastră", "booklet"],
      ["07", "Desenează o casă roșie", "booklet"],
      ["08", "Numără merele", "booklet"],
    ],
  );
  assert.deepEqual(copySummary(result.report), [
    {
      planKey: "06b",
      resolution: "single",
      kept: 0,
      copies: [["booklet", 0, 1]],
    },
    {
      planKey: "07",
      resolution: "single",
      kept: 0,
      copies: [["booklet", 1, 1]],
    },
    {
      planKey: "08",
      resolution: "single",
      kept: 0,
      copies: [["booklet", 2, 1]],
    },
  ]);
  assert.deepEqual(
    parseLessonHomework([booklet([p("שיעורי בית"), p("1. Scrie")])], {
      rules: { ...homeworkRules, leadingPlanKey: "05" },
    }).content.plans.map((plan) => plan.planKey),
    ["05"],
  );
});

test("booklet homework keeps items and table rows, skips and counts plain lines, and ■ lines are group labels", () => {
  const result = parseLessonHomework([
    booklet([
      p("PLANURI DE LECȚIE 09"),
      p("■ Înainte"),
      p("שיעורי בית"),
      p("1. Scrie despre pălăria albastră"),
      p("■ Vocabular:"),
      p("Desenează o casă roșie", null, "bullet"),
      p("Lucrați în perechi"),
      p("■ שיעורי בית לשבוע הבא:"),
      table(["Exercițiul 3", "", "pagina 12"], ["", ""]),
      p("O notă pentru profesoară"),
    ]),
  ]);
  assert.deepEqual(
    result.content.items.map((item) => [
      item.style,
      item.body,
      item.groupLabel,
    ]),
    [
      ["numbered", "Scrie despre pălăria albastră", null],
      ["bullet", "Desenează o casă roșie", "Vocabular"],
      ["table", "Exercițiul 3 · pagina 12", "שיעורי בית לשבוע הבא"],
    ],
  );
  const [copy] = result.report.plans[0].copies;
  assert.equal(copy.skippedLines, 2);
  assert.equal(copy.groups, 2);
});

test("booklet homework ends at a lesson heading, a level 1 or 2 heading, or a second homework heading without ■", () => {
  for (const [name, stop] of [
    ["lesson heading", p("שיעור 8 – Vremea")],
    ["heading 1", p("Notițe", 1)],
    ["heading 2", p("Notițe", 2)],
    ["second homework heading", p("### שיעורי בית")],
  ] as const) {
    const result = parseLessonHomework([
      booklet([
        p("PLANURI DE LECȚIE 07"),
        p("שיעורי בית"),
        p("1. Desenează o casă roșie"),
        stop,
        p("2. Scrie despre pălăria albastră"),
        p("שיעורי בית"),
        table(["Cuvânt", "Traducere"]),
        p("PLANURI DE LECȚIE 08"),
        p("שיעורי בית"),
        p("1. Numără merele"),
      ]),
    ]);
    assert.deepEqual(
      result.content.items.map((item) => [item.planKey, item.body]),
      [
        ["07", "Desenează o casă roșie"],
        ["08", "Numără merele"],
      ],
      name,
    );
    assert.equal(result.report.plans[0].copies[0].unattributedBlocks, 4, name);
  }
});

test("a leaked paste after plan 20's homework is not attributed to plan 20", () => {
  const result = parseLessonHomework([
    booklet([
      table(["PLANURI DE LECȚIE 20"]),
      p("Conținutul lecției 20"),
      p("שיעורי בית"),
      p("■ שיעורי בית לשבוע הבא:"),
      p("- Ascultă cântecul despre ploaie"),
      p("Fă o listă cu cinci culori", null, "bullet"),
      p("### שיעורי בית"),
      p("1. Scrie despre pălăria albastră"),
      p("2. Citește textul despre grădină"),
      p("Planuri de lecţie 07"),
      p("שיעורי בית"),
      p("1. Desenează o casă roșie"),
    ]),
  ]);
  assert.deepEqual(
    result.content.items.map((item) => [
      item.planKey,
      item.body,
      item.groupLabel,
    ]),
    [
      ["07", "Desenează o casă roșie", null],
      ["20", "Ascultă cântecul despre ploaie", "שיעורי בית לשבוע הבא"],
      ["20", "Fă o listă cu cinci culori", "שיעורי בית לשבוע הבא"],
    ],
  );
  const plan20 = result.report.plans.find((plan) => plan.planKey === "20");
  assert.equal(plan20?.copies[0].unattributedBlocks, 3);
});

// ---------------------------------------------------------------- copies

const fragment06b = [
  p("שיעורי בית"),
  p("■ Vocabular:"),
  p("Scrie despre pălăria albastră", null, "decimal"),
  p("O notă pentru profesoară"),
  p("• Conjugă verbul a merge"),
  table(["Exercițiul 3", "pagina 12"]),
];

test("the booklet's 06b fragment and a standalone 06b tab with the same items become one plan", () => {
  const result = parseLessonHomework([
    booklet([...fragment06b, p("PLANURI DE LECȚIE 07")]),
    {
      kind: "lesson-plan",
      name: "plan-06b.md",
      blocks: markdownBlocks(
        "PLANURI DE LECȚIE 06b\n# Lecția 6b\n## שיעורי בית\n■ Vocabular:\n1. Scrie  despre pălăria albastră\n* Conjugă verbul a merge\n| Exercițiul 3 | pagina 12 |\n|---|---|",
      ),
    },
  ]);
  assert.deepEqual(
    result.content.plans.map((plan) => [plan.planKey, plan.source]),
    [["06b", "booklet"]],
  );
  assert.equal(result.content.items.length, 3);
  assert.deepEqual(copySummary(result.report), [
    {
      planKey: "06b",
      resolution: "identical",
      kept: 0,
      copies: [
        ["booklet", 0, 3],
        ["plan-06b.md", null, 3],
      ],
    },
  ]);
});

test("two equal booklet copies of a plan become one", () => {
  const plan07 = [
    p("PLANURI DE LECȚIE 07"),
    p("שיעורי בית"),
    p("1. Desenează o casă roșie"),
    table(["mere", "תפוחים"]),
  ];
  const result = parseLessonHomework([
    booklet([...plan07, p("PLANURI DE LECȚIE 08"), ...plan07]),
  ]);
  assert.deepEqual(bodies([booklet([...plan07, ...plan07])]), [
    "Desenează o casă roșie",
    "mere · תפוחים",
  ]);
  assert.equal(result.content.items.length, 2);
  assert.deepEqual(copySummary(result.report), [
    {
      planKey: "07",
      resolution: "identical",
      kept: 0,
      copies: [
        ["booklet", 1, 2],
        ["booklet", 3, 2],
      ],
    },
  ]);
});

test("disagreeing copies refuse by default; first or last picks one and is still reported", () => {
  const sources = [
    lessonPlan("05", [p("שיעורי בית"), p("1. Scrie despre pălăria albastră")]),
    {
      ...lessonPlan("05", [
        p("שיעורי בית"),
        p("1. Scrie despre pălăria verde"),
        p("2. Desenează o casă"),
      ]),
      name: "plan-05-again",
    },
  ];
  assert.throws(
    () => parseLessonHomework(sources),
    (error) => {
      assert.ok(error instanceof HomeworkCopyMismatchError);
      assert.deepEqual(copySummary(error.report), [
        {
          planKey: "05",
          resolution: "refused",
          kept: null,
          copies: [
            ["plan-05", null, 1],
            ["plan-05-again", null, 2],
          ],
        },
      ]);
      return true;
    },
  );

  const first = parseLessonHomework(sources, { copyMismatch: "first" });
  assert.deepEqual(
    first.content.items.map((item) => item.body),
    ["Scrie despre pălăria albastră"],
  );
  assert.deepEqual(
    [first.report.plans[0].resolution, first.report.plans[0].kept],
    ["first", 0],
  );
  const last = parseLessonHomework(sources, { copyMismatch: "last" });
  assert.deepEqual(
    last.content.items.map((item) => item.body),
    ["Scrie despre pălăria verde", "Desenează o casă"],
  );
  assert.deepEqual(
    [last.report.plans[0].resolution, last.report.plans[0].kept],
    ["last", 1],
  );

  assert.throws(
    () =>
      parseLessonHomework([
        lessonPlan("05", [p("שיעורי בית"), p("■ A"), p("1. Scrie")]),
        lessonPlan("05", [p("שיעורי בית"), p("■ B"), p("1. Scrie")]),
      ]),
    HomeworkCopyMismatchError,
    "a different group label is a different copy",
  );
});

test("copyMismatchByPlan picks per plan; other disagreeing plans follow copyMismatch; agreeing or single plans ignore it", () => {
  const copy = (planKey: string, name: string, ...lines: string[]) => ({
    ...lessonPlan(planKey, [p("שיעורי בית"), ...lines.map((line) => p(line))]),
    name,
  });
  const sources = [
    copy("05", "05-tab", "1. Zuzu scrie o scrisoare"),
    copy("05", "05-paste", "1. Zuzu scrie două scrisori"),
    copy("06", "06-tab", "1. Zuzu citește o carte"),
    copy("06", "06-paste", "1. Zuzu citește o revistă"),
    copy("07", "07-tab", "1. Zuzu cântă"),
    copy("07", "07-paste", "1. Zuzu cântă"),
    copy("08", "08-tab", "1. Zuzu dansează"),
  ];
  const copyMismatchByPlan = {
    "05": "last",
    "07": "first",
    "08": "last",
  } as const;
  const resolutions = (report: HomeworkParseReport) =>
    report.plans.map((plan) => [plan.planKey, plan.resolution, plan.kept]);

  assert.throws(
    () => parseLessonHomework(sources, { copyMismatchByPlan }),
    (error) => {
      assert.ok(error instanceof HomeworkCopyMismatchError);
      assert.deepEqual(resolutions(error.report), [
        ["05", "last", 1],
        ["06", "refused", null],
        ["07", "identical", 0],
        ["08", "single", 0],
      ]);
      return true;
    },
  );

  const withDefault = parseLessonHomework(sources, {
    copyMismatch: "first",
    copyMismatchByPlan,
  });
  assert.deepEqual(resolutions(withDefault.report), [
    ["05", "last", 1],
    ["06", "first", 0],
    ["07", "identical", 0],
    ["08", "single", 0],
  ]);
  assert.deepEqual(
    withDefault.content.items.map((item) => [item.planKey, item.body]),
    [
      ["05", "Zuzu scrie două scrisori"],
      ["06", "Zuzu citește o carte"],
      ["07", "Zuzu cântă"],
      ["08", "Zuzu dansează"],
    ],
  );

  const onlyPicks = parseLessonHomework(sources, {
    copyMismatchByPlan: { "05": "first", "06": "last", "99": "first" },
  });
  assert.deepEqual(
    onlyPicks.content.items.map((item) => item.body).slice(0, 2),
    ["Zuzu scrie o scrisoare", "Zuzu citește o revistă"],
  );
});

// -------------------------------------------------------- syllabus, output

test("plans 06b–20 default to their section titles; a manifest title wins; other plans keep Lesson plan NN", () => {
  const plan = (planKey: string) =>
    lessonPlan(planKey, [p("שיעורי בית"), p("1. Scrie un exemplu")]);
  const titles = (options?: HomeworkParseOptions) =>
    parseLessonHomework(
      [
        plan("02"),
        plan("06b"),
        plan("07"),
        plan("20"),
        { kind: "syllabus", name: "syllabus.md", blocks: plan("x").blocks },
      ],
      options,
    ).content.plans.map((entry) => [entry.planKey, entry.title]);
  assert.deepEqual(titles(), [
    ["02", "Lesson plan 02"],
    ["06b", "Countries & nationalities"],
    ["07", "Days, months & time"],
    ["20", "Final review & A1 self-test"],
    ["syllabus", "Course syllabus"],
  ]);
  assert.deepEqual(titles({ titles: { "20": "Lecția 20: recapitulare" } })[3], [
    "20",
    "Lecția 20: recapitulare",
  ]);
});

test("a syllabus is plan syllabus even when it opens with a table of contents of lessons 1–12", () => {
  const result = parseLessonHomework([
    {
      kind: "syllabus",
      name: "syllabus.md",
      blocks: [
        p("Programa cursului inventat", 1),
        ...Array.from({ length: 12 }, (_, index) =>
          p(`שיעור ${index + 1} – Tema ${index + 1}`),
        ),
        table(
          ...Array.from({ length: 12 }, (_, index) => [`Lesson ${index + 1}`]),
        ),
        p("PLANURI DE LECȚIE 01"),
        p("שיעורי בית לכל הקורס", 2),
        p("* Ascultă radio românesc zece minute"),
        p("Ține un jurnal de cuvinte"),
      ],
    },
  ]);
  assert.deepEqual(result.content.plans, [
    {
      planKey: "syllabus",
      revision: 1,
      title: "Course syllabus",
      matchers: { titleContains: [], titleRegex: null, lessonDates: [] },
      source: "syllabus",
    },
  ]);
  assert.deepEqual(
    result.content.items.map((item) => [item.planKey, item.style, item.source]),
    [
      ["syllabus", "bullet", "syllabus"],
      ["syllabus", "plain", "syllabus"],
    ],
  );
});

test("output sorts plans, applies titles, matchers and revision, and ids come from homeworkItemIds", () => {
  const result = parseLessonHomework(
    [
      lessonPlan("07", [
        p("שיעורי בית"),
        p("1. Scrie despre pălăria albastră"),
        p("2. Scrie despre   pălăria albastră"),
      ]),
      lessonPlan("06b", [p("שיעורי בית"), p("* Desenează o casă roșie")]),
      lessonPlan("02", [p("שיעורי בית"), p("Lesson 3")]),
      lessonPlan("01", [p("Nimic de făcut")]),
    ],
    {
      titles: { "06b": "Lecția 6b: casa" },
      matchers: {
        "07": { titleContains: ["casa"], titleRegex: "^Lec", lessonDates: [] },
      },
      revision: 3,
    },
  );
  assert.deepEqual(result.content.plans, [
    {
      planKey: "06b",
      revision: 3,
      title: "Lecția 6b: casa",
      matchers: {
        titleContains: ["lesson 6b", "plan 06b", "שיעור 6b"],
        titleRegex: null,
        lessonDates: [],
      },
      source: "lesson-plan",
    },
    {
      planKey: "07",
      revision: 3,
      title: "Days, months & time",
      matchers: {
        titleContains: ["casa"],
        titleRegex: "^Lec",
        lessonDates: [],
      },
      source: "lesson-plan",
    },
  ]);
  const ids = homeworkItemIds("07", [
    "Scrie despre pălăria albastră",
    "Scrie despre pălăria albastră",
  ]);
  assert.match(ids[1], /-2$/u);
  assert.deepEqual(
    result.content.items
      .filter((item) => item.planKey === "07")
      .map((item) => [item.id, item.position]),
    [
      [ids[0], 0],
      [ids[1], 1],
    ],
  );
  assert.deepEqual(
    result.report.plans.map((plan) => plan.planKey),
    ["02", "06b", "07"],
    "an empty homework block is reported; a source without one is not a copy",
  );
  assert.ok(homeworkContentSchema.safeParse(result.content).success);
});

// ------------------------------------------------------------- the sample

const trailingBlock = Array.from({ length: 9 }, (_, index) =>
  p(`${index + 1}. Exercițiu inventat ${index + 1}`),
);
const plan07Copy = (banner: string) => [
  p(banner),
  p("שיעור 7 – Familia", 1),
  p("Conținutul lecției inventat"),
  p("שיעורי בית:", 3),
  p("1. Desenează o casă roșie"),
  p("2. Numără merele din coș"),
  p("Lucrați în perechi"),
  table(["Cuvânt", "Traducere"], ["", ""], ["mere", "תפוחים"]),
];

/** A whole invented notebook: a booklet, three lesson plans in three formats, and a syllabus. */
const sample = {
  "booklet.docx": docx([
    p("Caiet de teme inventat", 1),
    ...fragment06b,
    p("Citește textul despre grădină", null, "decimal"),
    ...plan07Copy("PLANURI DE LECȚIE 07"),
    table(["PLANURI DE LECȚIE 20"]),
    p("שיעורי בית"),
    p("■ שיעורי בית לשבוע הבא:"),
    p("- Ascultă cântecul despre ploaie"),
    p("Fă o listă cu cinci culori", null, "bullet"),
    p("### שיעורי בית"),
    p("1. Scrie despre pălăria albastră"),
    p("2. Citește textul despre grădină"),
    ...plan07Copy("Planuri de lecţie 07"),
  ]),
  "plan-06b.md": [
    "PLANURI DE LECȚIE 06b",
    "# Lecția 6b",
    "## שיעורי בית",
    "■ Vocabular:",
    "1. Scrie despre pălăria albastră",
    "• Conjugă verbul a merge",
    "| Exercițiul 3 | pagina 12 |",
    "|---|---|",
    "2\\. Citește textul despre grădină",
  ].join("\n"),
  "plan-03.json": JSON.stringify({
    blocks: [
      p("Lesson 3 – La piață", 1),
      p("שיעורי בית – Temă", 2),
      p("Cumpără trei roșii imaginare"),
      p("1) Scrie prețurile pe o foaie"),
      p("* Spune bună ziua vânzătorului"),
      table(["Fruct", "Preț"], ["banane", "5 lei"]),
      p("Notițe pentru profesor", 2),
      p("O idee inventată"),
      p("### שיעורי בית"),
      ...trailingBlock,
    ],
  }),
  "plan-04.docx": docx([
    p("Lesson 4 – Culori", 1),
    p("Temă pentru acasă / שיעורי בית", 3),
    p("■ Culori"),
    p("Colorează un fluture galben", null, "decimal"),
    p("Lipește o frunză verde în caiet", null, "bullet"),
    p("Vocabular nou", 2),
    p("Cuvinte noi inventate", null, "decimal"),
    p("שיעורי בית"),
    p("Repetă culorile cu voce tare", null, "decimal"),
    p("Desenează curcubeul", null, "decimal"),
    p("Tabelul culorilor"),
  ]),
  "syllabus.md": [
    "# Programa cursului inventat",
    ...Array.from(
      { length: 12 },
      (_, index) => `שיעור ${index + 1} – Tema ${index + 1}`,
    ),
    "## שיעורי בית לכל הקורס",
    "* Ascultă radio românesc zece minute",
    "* Citește o poveste scurtă",
    "Ține un jurnal de cuvinte",
  ].join("\n"),
  "sources.json": JSON.stringify({
    sources: [
      { file: "booklet.docx", kind: "booklet" },
      { file: "plan-06b.md", kind: "lesson-plan" },
      { file: "plan-03.json", kind: "lesson-plan", planKey: "03" },
      { file: "plan-04.docx", kind: "lesson-plan", planKey: "04" },
      { file: "syllabus.md", kind: "syllabus" },
    ],
    titles: { "07": "Lecția 7: familia" },
  }),
};

const script = fileURLToPath(
  new URL("../scripts/parse-lesson-homework.ts", import.meta.url),
);

function runCli(
  directory: string,
  manifest: string,
  output: string,
  args: string[] = [],
) {
  return spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      LESSON_HOMEWORK_SOURCES: join(directory, manifest),
      LESSON_HOMEWORK_PATH: join(directory, output),
    },
  });
}

function styleCounts(path: string) {
  const content = homeworkContentSchema.parse(
    JSON.parse(readFileSync(path, "utf8")),
  );
  const count = (filter: (item: (typeof content.items)[number]) => boolean) =>
    content.items.filter(filter).length;
  return {
    plans: content.plans.map((plan) => [plan.planKey, plan.source, plan.title]),
    numbered: count((item) => item.style === "numbered"),
    bullet: count((item) => item.style === "bullet"),
    plain: count((item) => item.style === "plain"),
    table: count((item) => item.style === "table"),
    perPlan: Object.fromEntries(
      content.plans.map((plan) => [
        plan.planKey,
        count((item) => item.planKey === plan.planKey),
      ]),
    ),
    content,
  };
}

test("the CLI parses the invented notebook into the import file and reports counts without item text", () => {
  const directory = mkdtempSync(join(tmpdir(), "lesson-homework-"));
  for (const [name, data] of Object.entries(sample))
    writeFileSync(join(directory, name), data);

  const run = runCli(directory, "sources.json", "out/homework.json", [
    "--skip-trailing-markdown",
  ]);
  assert.equal(run.status, 0, run.stderr);
  const counts = styleCounts(join(directory, "out/homework.json"));
  assert.deepEqual(counts.plans, [
    ["03", "lesson-plan", "Lesson plan 03"],
    ["04", "lesson-plan", "Lesson plan 04"],
    ["06b", "booklet", "Countries & nationalities"],
    ["07", "booklet", "Lecția 7: familia"],
    ["20", "booklet", "Final review & A1 self-test"],
    ["syllabus", "syllabus", "Course syllabus"],
  ]);
  // 03: 1 plain, 1 numbered, 1 bullet, 2 table rows (its 9-item ### paste skipped)
  // 04: 3 numbered, 1 bullet, 1 plain       06b: 2 numbered, 1 bullet, 1 table row
  // 07: 2 numbered, 2 table rows (2 equal copies)   20: 2 bullets (3 leaked blocks unattributed)
  // syllabus: 2 bullets, 1 plain
  assert.deepEqual(
    [counts.numbered, counts.table, counts.plain, counts.bullet],
    [8, 5, 3, 7],
  );
  assert.deepEqual(counts.perPlan, {
    "03": 5,
    "04": 5,
    "06b": 4,
    "07": 4,
    "20": 2,
    syllabus: 3,
  });
  assert.deepEqual(
    counts.content.plans.find((plan) => plan.planKey === "20")?.matchers,
    {
      titleContains: ["lesson 20", "plan 20", "שיעור 20"],
      titleRegex: null,
      lessonDates: [],
    },
  );

  assert.match(run.stdout, /plan 06b: 2 copies, identical/u);
  assert.match(run.stdout, /plan 07: 2 copies, identical/u);
  assert.match(
    run.stdout,
    /booklet\.docx \(banner 2\): .*3 blocks after the homework not attributed/u,
  );
  assert.match(
    run.stdout,
    /plan-03\.json: .*skipped a trailing ### block of 9 items/u,
  );
  assert.match(
    run.stdout,
    /booklet\.docx \(before the first banner\): .*1 plain lines skipped/u,
  );
  assert.match(run.stdout, /Wrote 6 plans and 23 items/u);
  for (const item of counts.content.items)
    assert.ok(
      !run.stdout.includes(item.body),
      "the report never prints item text",
    );
  assert.ok(!run.stdout.includes("pălăria"));
  assert.equal(
    formatHomeworkReport(
      parseLessonHomework([lessonPlan("03", withTrailing(9))]).report,
    ).includes("Exercițiu"),
    false,
  );

  const withPaste = runCli(directory, "sources.json", "out/with-paste.json");
  assert.equal(withPaste.status, 0, withPaste.stderr);
  const pasted = styleCounts(join(directory, "out/with-paste.json"));
  assert.deepEqual([pasted.numbered, pasted.perPlan["03"]], [17, 14]);
  assert.doesNotMatch(withPaste.stdout, /skipped a trailing/u);

  const oldFlag = runCli(directory, "sources.json", "out/old-flag.json", [
    "--include-trailing-markdown",
  ]);
  assert.notEqual(oldFlag.status, 0);
  assert.match(oldFlag.stderr, /Usage: .*--skip-trailing-markdown/u);
});

test("the CLI refuses disagreeing copies with exit 1 and writes nothing; --copy-mismatch=last writes", () => {
  const directory = mkdtempSync(join(tmpdir(), "lesson-homework-"));
  writeFileSync(
    join(directory, "a.md"),
    "שיעורי בית\n1. Scrie despre pălăria albastră",
  );
  writeFileSync(
    join(directory, "b.md"),
    "שיעורי בית\n1. Scrie despre pălăria verde",
  );
  writeFileSync(
    join(directory, "sources.json"),
    JSON.stringify({
      sources: [
        { file: "a.md", kind: "lesson-plan", planKey: "05" },
        { file: "b.md", kind: "lesson-plan", planKey: "05" },
      ],
    }),
  );
  const previous = join(directory, "homework.json");
  writeFileSync(previous, '{"plans":[],"items":[]}\n');
  const refused = runCli(directory, "sources.json", "homework.json");
  assert.equal(refused.status, 1);
  assert.equal(readFileSync(previous, "utf8"), '{"plans":[],"items":[]}\n');
  assert.match(refused.stdout, /plan 05: 2 copies, DISAGREE: refused/u);
  assert.match(refused.stderr, /--copy-mismatch=first/u);

  const last = runCli(directory, "sources.json", "homework.json", [
    "--copy-mismatch=last",
  ]);
  assert.equal(last.status, 0, last.stderr);
  assert.deepEqual(
    styleCounts(join(directory, "homework.json")).content.items.map(
      (item) => item.body,
    ),
    ["Scrie despre pălăria verde"],
  );
  assert.match(last.stdout, /DISAGREE: kept the last/u);

  assert.notEqual(
    runCli(directory, "sources.json", "homework.json", [
      "--copy-mismatch=newest",
    ]).status,
    0,
  );
});

test("--copy-mismatch-plan picks per plan, merges repeats, and refuses a bad or conflicting pick without writing", () => {
  const directory = mkdtempSync(join(tmpdir(), "lesson-homework-"));
  const files = {
    "05-tab.md": "שיעורי בית\n1. Zuzu scrie o scrisoare",
    "05-paste.md": "שיעורי בית\n1. Zuzu scrie două scrisori",
    "06-tab.md": "שיעורי בית\n1. Zuzu citește o carte",
    "06-paste.md": "שיעורי בית\n1. Zuzu citește o revistă",
    "07-tab.md": "שיעורי בית\n1. Fixture weekly class: Zuzu cântă",
  };
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(directory, name), text);
  writeFileSync(
    join(directory, "sources.json"),
    JSON.stringify({
      sources: Object.keys(files).map((file) => ({
        file,
        kind: "lesson-plan",
        planKey: file.slice(0, 2),
      })),
    }),
  );
  const output = join(directory, "homework.json");
  const previous = '{"plans":[],"items":[]}\n';
  const parse = (...args: string[]) => {
    writeFileSync(output, previous);
    return runCli(directory, "sources.json", "homework.json", args);
  };
  const written = () =>
    styleCounts(output).content.items.map((item) => [item.planKey, item.body]);

  const refused = parse();
  assert.equal(refused.status, 1);
  assert.equal(readFileSync(output, "utf8"), previous);
  assert.match(refused.stdout, /plan 05: 2 copies, DISAGREE: refused/u);
  assert.match(refused.stderr, /--copy-mismatch-plan=/u);
  assert.match(
    refused.stderr,
    /--copy-mismatch=first or --copy-mismatch=last/u,
  );

  const onePick = parse("--copy-mismatch-plan=05:last");
  assert.equal(onePick.status, 1);
  assert.equal(readFileSync(output, "utf8"), previous);
  assert.match(onePick.stdout, /plan 05: 2 copies, DISAGREE: kept the last/u);
  assert.match(onePick.stdout, /plan 06: 2 copies, DISAGREE: refused/u);
  assert.match(onePick.stderr, /plan 06 disagree/u);

  const withDefault = parse(
    "--copy-mismatch-plan=05:last",
    "--copy-mismatch=first",
  );
  assert.equal(withDefault.status, 0, withDefault.stderr);
  assert.deepEqual(written(), [
    ["05", "Zuzu scrie două scrisori"],
    ["06", "Zuzu citește o carte"],
    ["07", "Fixture weekly class: Zuzu cântă"],
  ]);

  const merged = parse(
    "--copy-mismatch-plan=05:last",
    "--copy-mismatch-plan=06:last,07:first,05:last",
  );
  assert.equal(merged.status, 0, merged.stderr);
  assert.deepEqual(written(), [
    ["05", "Zuzu scrie două scrisori"],
    ["06", "Zuzu citește o revistă"],
    ["07", "Fixture weekly class: Zuzu cântă"],
  ]);
  assert.match(merged.stdout, /plan 07: 1 copy\n/u);

  for (const args of [
    ["--copy-mismatch-plan=05:first", "--copy-mismatch-plan=05:last"],
    ["--copy-mismatch-plan=05:first,05:last"],
    ["--copy-mismatch-plan=05"],
    ["--copy-mismatch-plan=05:refuse"],
    ["--copy-mismatch-plan=05:last,"],
    ["--copy-mismatch-plan=5:last"],
    ["--copy-mismatch-plan=06B:last"],
    ["--copy-mismatch-plan="],
    ["--copy-mismatch-plan"],
  ]) {
    const bad = parse(...args);
    assert.notEqual(bad.status, 0, args.join(" "));
    assert.match(bad.stderr, /Usage: .*--copy-mismatch-plan=/u, args.join(" "));
    assert.equal(readFileSync(output, "utf8"), previous, args.join(" "));
  }
  assert.match(
    parse("--copy-mismatch-plan=05:first", "--copy-mismatch-plan=05:last")
      .stderr,
    /plan 05 both first and last/u,
  );
});
