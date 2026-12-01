import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { parseLessonPlanDatesCsv } from "./lesson-plan-dates.ts";
import { Store } from "./store.ts";

const script = fileURLToPath(
  new URL("../scripts/import-lesson-plan-dates.ts", import.meta.url),
);
const template = fileURLToPath(
  new URL("../scripts/lesson-plan-dates.example.csv", import.meta.url),
);
/** The line numbers a refusal list names, in order. */
const lines = (refused: string[]) =>
  refused.map((entry) => /^line (\d+)\b/u.exec(entry)?.[1]);

test("the dates file reads past a BOM, CRLF, blank lines and spaces, and skips rows with no plan", () => {
  assert.deepEqual(
    parseLessonPlanDatesCsv(
      "﻿ date , plan \r\n\r\n 2030-01-06 , 07 \r\n2030-01-13,06b\r\n,\r\n2030-01-20,\r\n2030-01-06,07\r\n",
    ),
    {
      rows: [
        { lessonDate: "2030-01-06", planKey: "07", source: "csv" },
        { lessonDate: "2030-01-13", planKey: "06b", source: "csv" },
      ],
      skippedBlank: 1,
      refused: [],
    },
  );
});

test("the dates file refuses the syllabus, impossible dates, bad plans, extra cells and a date given two plans", () => {
  const { refused } = parseLessonPlanDatesCsv(
    [
      "date,plan",
      "2030-01-06,07",
      "2030-01-13,syllabus",
      "2030-02-30,07",
      "2030-01-20,7",
      "2030-01-27,08,Zuzu hides a green hat",
      "2030-01-06,08",
      "Sunday by the blue sea with Zuzu,09",
    ].join("\n"),
  );
  assert.deepEqual(lines(refused), ["3", "4", "5", "6", "7", "8"]);
  const [syllabus, impossible, unpadded, extra, twice, long] = refused;
  assert.ok(syllabus?.includes('"syllabus"'), syllabus);
  assert.ok(impossible?.includes('"2030-02-30"'), impossible);
  assert.ok(unpadded?.includes('"7"'), unpadded);
  assert.ok(extra?.includes('"2030-01-27"') && extra.includes('"08"'), extra);
  assert.ok(twice?.includes("line 2"), twice);
  assert.ok(long?.includes('"Sunday by the blue s'), long);
  const text = refused.join("\n");
  for (const hidden of ["green hat", "Zuzu hides", "sea with Zuzu"])
    assert.ok(!text.includes(hidden), hidden);
});

test("the dates file needs the date,plan header", () => {
  for (const text of [
    "",
    "\n \n",
    "plan,date\n07,2030-01-06",
    "date,plan,note\n2030-01-06,07",
    "2030-01-06,07",
  ])
    assert.equal(lines(parseLessonPlanDatesCsv(text).refused)[0], "1", text);
  assert.deepEqual(
    parseLessonPlanDatesCsv("\n\ndate,plan\n2030-01-06,07").refused,
    [],
  );
});

test("the date import previews, inserts only new dates, and refuses a date stored with another plan", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-plan-dates-import-"));
  const databasePath = join(directory, "database");
  const csv = async (name: string, rows: string[]) => {
    const file = join(directory, name);
    await writeFile(file, ["date,plan", ...rows].join("\n"));
    return file;
  };
  // 08 is not an imported plan; its date is still accepted.
  const file = await csv("dates.csv", [
    "2030-01-06,07",
    "2030-01-13,08",
    "2030-01-20,",
  ]);
  const changed = await csv("changed.csv", ["2030-01-06,09", "2030-01-27,03"]);
  const refusedFiles = [
    await csv("syllabus.csv", ["2030-01-27,syllabus"]),
    await csv("impossible.csv", ["2030-02-30,03"]),
    await csv("extra.csv", ["2030-01-27,03,Zuzu hides a green hat"]),
  ];
  const run = async (
    path: string | null,
    args: string[] = [],
    { cwd, database = databasePath }: { cwd?: string; database?: string } = {},
  ) => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      BUNA_KEEPER_DATABASE_URL: "",
      DATABASE_URL: "",
      DATABASE_PATH: database,
    };
    if (path === null) delete env.LESSON_PLAN_DATES_PATH;
    else env.LESSON_PLAN_DATES_PATH = path;
    const done: { stdout: string; stderr: string; code?: number } =
      await promisify(execFile)(process.execPath, [script, ...args], {
        env,
        ...(cwd ? { cwd } : {}),
      }).catch(
        (failed: { stdout: string; stderr: string; code: number }) => failed,
      );
    return { ...done, exitCode: done.code ?? 0 };
  };
  const stored = async () => {
    const store = await Store.open(databasePath);
    try {
      return await store.lessonPlanDates();
    } finally {
      await store.close();
    }
  };
  try {
    const early = await run(file, ["--apply"]);
    assert.equal(early.exitCode, 1);
    assert.match(
      early.stderr,
      /lesson_plan_dates does not exist yet\. Deploy the app first/,
    );
    await (await Store.open(databasePath)).close();

    const missing = await run(null, [], { cwd: directory });
    assert.equal(missing.exitCode, 1);
    assert.match(
      missing.stderr,
      /No lesson plan dates at data\/lesson-homework\/dates\.csv/,
    );
    assert.match((await run(file, ["--force"])).stderr, /Usage:/);

    const preview = await run(file);
    assert.equal(preview.exitCode, 0, preview.stderr);
    assert.deepEqual(JSON.parse(preview.stdout), {
      mode: "dry-run",
      target: `local ${databasePath}`,
      file,
      deletes: 0,
      updates: 0,
      dates: { inFile: 2, wouldInsert: 2, unchanged: 0, skippedBlank: 1 },
    });
    assert.deepEqual(await stored(), []);

    const applied = await run(file, ["--apply"]);
    assert.equal(applied.exitCode, 0, applied.stderr);
    assert.equal(JSON.parse(applied.stdout).mode, "applied");
    assert.deepEqual(JSON.parse(applied.stdout).dates, {
      inFile: 2,
      inserted: 2,
      unchanged: 0,
      skippedBlank: 1,
    });
    assert.ok(!applied.stdout.includes("2030-"), "counts, not the mapping");
    const after = [
      { lessonDate: "2030-01-06", planKey: "07", source: "csv" },
      { lessonDate: "2030-01-13", planKey: "08", source: "csv" },
    ];
    assert.deepEqual(await stored(), after);

    const again = await run(file, ["--apply"]);
    assert.deepEqual(JSON.parse(again.stdout).dates, {
      inFile: 2,
      inserted: 0,
      unchanged: 2,
      skippedBlank: 1,
    });

    for (const args of [[], ["--apply"]]) {
      const refused = await run(changed, args);
      assert.equal(refused.exitCode, 1, args.join(" "));
      assert.equal(refused.stdout, "");
      assert.match(refused.stderr, /Nothing was written/);
      assert.match(refused.stderr, /2030-01-06 \(stored 07, file 09\)/);
    }
    assert.deepEqual(await stored(), after);

    const untouched = join(directory, "never-opened");
    for (const refusedFile of refusedFiles)
      for (const args of [[], ["--apply"]]) {
        const refused = await run(refusedFile, args, { database: untouched });
        assert.equal(refused.exitCode, 1, refusedFile);
        assert.equal(refused.stdout, "");
        assert.match(refused.stderr, /was refused\. Nothing was written\./);
        assert.match(refused.stderr, /line 2 \(/);
        assert.ok(!refused.stderr.includes("green hat"), refused.stderr);
      }
    assert.equal(existsSync(untouched), false, "refused before connecting");
    assert.deepEqual(await stored(), after);

    const example = await run(template, ["--apply"]);
    assert.equal(example.exitCode, 0, example.stderr);
    assert.deepEqual(JSON.parse(example.stdout).dates, {
      inFile: 2,
      inserted: 0,
      unchanged: 2,
      skippedBlank: 0,
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
