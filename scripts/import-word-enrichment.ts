import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { z } from "zod";
import { readSnapshot } from "../server/restore.ts";
import { Store } from "../server/store.ts";
import {
  enrichmentFileSchema,
  type EnrichmentImportReport,
} from "../server/enrichment.ts";
import {
  ENRICHMENT_KINDS,
  entryIdFits,
  findCedilla,
} from "../src/enrichment.ts";

// Imports verified enrichment for words, phrases and homework items into
// word_enrichment. Dry run unless --apply. Insert-only: a missing
// (entry_id, revision) is inserted, a stored row with every column equal is
// skipped, and nothing is updated or deleted. A new revision is a new row; the
// app reads the highest. The whole run is refused, in dry run and --apply
// alike, when a stored row differs in any column. Refusals and output name
// entry ids, paths and issue codes, never body text. A clean --apply with rows
// to insert takes a backup first, and the report lists the tables that backup
// left out (skippedTables). A backup that left any table out cannot restore
// everything, so --apply refuses it unless --accept-partial-backup is given.
// The keeper role cannot read lesson_homework_attempts on purpose, so its
// backups always leave that table out: run as the keeper, pass the flag.
// Deploy the app first so Store.open creates word_enrichment.
//
// File: --file <path> or one path argument, else WORD_ENRICHMENT_PATH, else
// data/word-enrichment/enrichment.json. `data/` is gitignored.
//
// {
//   "format": "buna-word-enrichment",
//   "version": 1,
//   "entries": [
//     {
//       "entry_id": "w:pisică",        // w: + wordKey, or a homework item id
//       "revision": 1,                  // 1 or more
//       "kind": "word",                 // word, phrase or homework
//       "body": { ... },                // see enrichmentBodySchema
//       "source": "...",
//       "generator": "...",
//       "verifier": "...",
//       "verified_at": 1764633600000    // ms since the epoch
//     }
//   ]
// }
//
// The file is refused before connecting when it holds ş or ţ with a cedilla
// anywhere (Romanian takes ș and ț), breaks the schema, gives an id that does
// not fit its kind, or repeats an id and revision.

const usage =
  "Usage: node scripts/import-word-enrichment.ts [--dry-run | --apply [--accept-partial-backup]] [--file <path> | <path>]";
let options: {
  apply?: boolean;
  "dry-run"?: boolean;
  "accept-partial-backup"?: boolean;
  file?: string;
};
let positionals: string[];
try {
  ({ values: options, positionals } = parseArgs({
    options: {
      apply: { type: "boolean" },
      "dry-run": { type: "boolean" },
      "accept-partial-backup": { type: "boolean" },
      file: { type: "string" },
    },
    allowPositionals: true,
  }));
} catch {
  throw new Error(usage);
}
if (
  (options.apply && options["dry-run"]) ||
  positionals.length > 1 ||
  (options.file !== undefined && positionals.length > 0)
)
  throw new Error(usage);
const apply = options.apply === true;
const file =
  options.file ??
  positionals[0] ??
  (process.env.WORD_ENRICHMENT_PATH || "data/word-enrichment/enrichment.json");
const url =
  process.env.BUNA_KEEPER_DATABASE_URL || process.env.DATABASE_URL || null;
const path = process.env.DATABASE_PATH;
if (!url && !path)
  throw new Error(
    "Set BUNA_KEEPER_DATABASE_URL (or DATABASE_URL), or DATABASE_PATH for a local database.",
  );

let text: string;
try {
  text = await readFile(file, "utf8");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code === "ENOENT")
    throw new Error(`No word enrichment at ${file}. Nothing was written.`, {
      cause: error,
    });
  throw error;
}
// No cause: JSON.parse quotes the text around the error, which can be a body.
let raw: unknown;
try {
  raw = JSON.parse(text);
} catch {
  throw new Error(`${file} is not JSON. Nothing was written.`);
}
const entriesInFile =
  z.object({ entries: z.array(z.unknown()) }).safeParse(raw).data?.entries ??
  [];
/** The id of the entry an issue sits in, when the file gives one that fits a kind. */
function entryIdAt([top, index]: readonly PropertyKey[]) {
  const id = z
    .object({ entry_id: z.string() })
    .safeParse(
      top === "entries" && typeof index === "number"
        ? entriesInFile[index]
        : undefined,
    ).data?.entry_id;
  return id !== undefined &&
    ENRICHMENT_KINDS.some((kind) => entryIdFits(kind, id))
    ? { entryId: id }
    : {};
}
function refuse(
  issues: { path: PropertyKey[]; code: string }[],
  reason: string,
): never {
  console.error(
    JSON.stringify(
      {
        file,
        issues: issues.map((issue) => ({
          path: issue.path.join("."),
          ...entryIdAt(issue.path),
          code: issue.code,
        })),
      },
      null,
      2,
    ),
  );
  throw new Error(`${file} ${reason}. Nothing was written.`);
}
const cedillaAt = findCedilla(raw);
if (cedillaAt !== null)
  refuse(
    [
      {
        path: cedillaAt
          .split(".")
          .map((part) => (/^\d+$/u.test(part) ? Number(part) : part)),
        code: "cedilla",
      },
    ],
    "holds ş or ţ with a cedilla where Romanian takes ș or ț",
  );
const parsed = enrichmentFileSchema.safeParse(raw);
if (!parsed.success)
  refuse(parsed.error.issues, "breaks the word enrichment rules");
const rows = parsed.data;

const execute = promisify(execFile);
/** backup.ts reads DATABASE_URL, and refuses a local file on a Vercel build. */
function backupChildEnv(databaseUrl: string | null): NodeJS.ProcessEnv {
  if (databaseUrl) return { ...process.env, DATABASE_URL: databaseUrl };
  const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: "" };
  delete env.VERCEL;
  delete env.VERCEL_ENV;
  delete env.VERCEL_PROJECT_PRODUCTION_URL;
  if (env.NODE_ENV === "production") env.NODE_ENV = "test";
  return env;
}
async function backupFirst(): Promise<string> {
  const script = fileURLToPath(new URL("./backup.ts", import.meta.url));
  const { stdout, stderr } = await execute(process.execPath, [script], {
    env: backupChildEnv(url),
  });
  process.stderr.write(stderr);
  const saved = stdout.match(/saved to (.+)\n/u);
  if (!saved)
    throw new Error("Backup did not report a file. Nothing was written.");
  return saved[1] ?? "";
}

function output(
  mode: "dry-run" | "applied" | "refused",
  report: EnrichmentImportReport,
  backup: string | null,
  skippedTables: string[],
) {
  return {
    mode,
    target: url ? `remote ${new URL(url).host}` : `local ${path}`,
    file,
    updates: 0,
    deletes: 0,
    entries: {
      inFile: report.inFile,
      [mode === "applied" ? "inserted" : "wouldInsert"]: report.insert.length,
      skipped: report.skipped.length,
      conflicts: report.conflicts.length,
    },
    ids: {
      insert: report.insert,
      skipped: report.skipped,
      conflicts: report.conflicts,
    },
    ...(mode === "dry-run" ? {} : { backup, skippedTables }),
  };
}

const store = await Store.connect(path ?? "", url);
try {
  let report = await store.compareWordEnrichment(rows);
  if (report.conflicts.length) {
    console.error(
      JSON.stringify(output("refused", report, null, []), null, 2),
    );
    throw new Error(
      `The word enrichment import was refused: ${report.conflicts.length} stored ${report.conflicts.length === 1 ? "row differs" : "rows differ"} from the file (ids.conflicts above). Nothing was written.`,
    );
  }
  let backup: string | null = null;
  let skippedTables: string[] = [];
  if (apply && report.insert.length > 0) {
    await store.close();
    backup = await backupFirst();
    ({ skippedTables } = readSnapshot(await readFile(backup, "utf8"), true));
    if (skippedTables.length > 0 && !options["accept-partial-backup"]) {
      console.error(
        JSON.stringify(
          output("refused", report, backup, skippedTables),
          null,
          2,
        ),
      );
      throw new Error(
        `The backup at ${backup} left out ${skippedTables.join(", ")}, so restoring it would leave ${skippedTables.length === 1 ? "that table" : "those tables"} empty. Pass --accept-partial-backup to import with it. Nothing was written.`,
      );
    }
    const writing = await Store.connect(path ?? "", url);
    try {
      report = await writing.addWordEnrichment(rows);
    } finally {
      await writing.close();
    }
  }
  console.log(
    JSON.stringify(
      output(apply ? "applied" : "dry-run", report, backup, skippedTables),
      null,
      2,
    ),
  );
} catch (error) {
  if ((error as { code?: unknown }).code === "42P01")
    throw new Error(
      "word_enrichment does not exist yet. Deploy the app first; it creates the table on startup.",
      { cause: error },
    );
  throw error;
} finally {
  await store.close();
}
