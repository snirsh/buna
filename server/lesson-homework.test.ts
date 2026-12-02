import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import fixture from "./lesson-homework.fixture.json" with { type: "json" };
import { backupDatabase } from "./backup.ts";
import { createApplication, type Config } from "./index.ts";
import {
  compareHomeworkContent,
  homeworkItemIds,
  mismatchedItemIds,
} from "./lesson-homework.ts";
import { Store } from "./store.ts";
import {
  homeworkCatalogSchema,
  homeworkContentSchema,
  plansForLesson,
  type HomeworkContent,
  type HomeworkItem,
  type HomeworkPlan,
} from "../src/lesson-homework.ts";

const content = homeworkContentSchema.parse(fixture);
const script = fileURLToPath(
  new URL("../scripts/import-lesson-homework.ts", import.meta.url),
);

const hash = (body: string) =>
  createHash("sha256").update(body).digest("hex").slice(0, 10);

function plan(
  planKey: string,
  revision = 1,
  title = `Plan ${planKey}`,
): HomeworkPlan {
  return {
    planKey,
    revision,
    title,
    matchers: {
      titleContains: [`plan ${planKey}`],
      titleRegex: null,
      lessonDates: [],
    },
    source: "lesson-plan",
  };
}
function items(planKey: string, bodies: string[]): HomeworkItem[] {
  const ids = homeworkItemIds(planKey, bodies);
  return bodies.map((body, position) => ({
    id: ids[position] ?? "",
    planKey,
    position,
    body,
    style: "numbered",
    groupLabel: null,
    source: "lesson-plan",
  }));
}
async function withStore<T>(path: string, run: (store: Store) => Promise<T>) {
  const store = await Store.open(path);
  try {
    return await run(store);
  } finally {
    await store.close();
  }
}

test("item ids hash the normalized body, survive an earlier insert, and number repeats", () => {
  const before = homeworkItemIds("07", ["Zuzu are o pălărie.", "Desenează-l."]);
  assert.deepEqual(before, [
    `hw:07:${hash("Zuzu are o pălărie.")}`,
    `hw:07:${hash("Desenează-l.")}`,
  ]);
  assert.deepEqual(
    homeworkItemIds("07", [
      "Un rând nou.",
      "Zuzu are o pălărie.",
      "Desenează-l.",
    ]).slice(1),
    before,
  );
  assert.deepEqual(homeworkItemIds("07", ["  Zuzu are\n o pălărie. "]), [
    before[0],
  ]);
  const repeat = `hw:07:${hash("Repetă.")}`;
  assert.deepEqual(
    homeworkItemIds("07", ["Repetă.", "Altceva.", "Repetă.", "Repetă."]),
    [repeat, `hw:07:${hash("Altceva.")}`, `${repeat}-2`, `${repeat}-3`],
  );
  assert.notEqual(homeworkItemIds("06b", ["Repetă."])[0], repeat);
});

test("the fixture is valid and every id comes from its own body", () => {
  assert.deepEqual(mismatchedItemIds(content.items), []);
  for (const { planKey } of content.plans) {
    const own = content.items.filter((item) => item.planKey === planKey);
    assert.deepEqual(
      own.map((item) => item.id),
      homeworkItemIds(
        planKey,
        own.map((item) => item.body),
      ),
      planKey,
    );
  }
  const seven = content.plans.find((entry) => entry.planKey === "07");
  assert.deepEqual(seven?.matchers, {
    titleContains: ["lesson 7", "plan 07", "שיעור 7"],
    titleRegex: null,
    lessonDates: [],
  });
  assert.equal(seven?.source, "booklet");
  assert.deepEqual(content.plans.map((entry) => entry.planKey).sort(), [
    "03",
    "05",
    "06b",
    "07",
    "syllabus",
  ]);
});

test("compare reports inserts, unchanged rows, moved items and conflicts", () => {
  const stored = {
    plans: [plan("07")],
    items: items("07", ["Unu.", "Doi.", "Trei."]),
  };
  const [one, two, three] = stored.items;
  if (!one || !two || !three) throw new Error("Items missing.");
  const added = items("07", ["Patru."])[0];
  if (!added) throw new Error("Item missing.");
  assert.deepEqual(
    compareHomeworkContent(stored, {
      plans: [plan("07"), plan("07", 2, "Plan 07, renamed")],
      items: [
        one,
        { ...two, position: 5, body: "  Doi. " },
        { ...added, position: 3 },
      ],
    }),
    {
      plans: { inFile: 2, insert: 1, unchanged: 1 },
      items: { inFile: 3, insert: 1, unchanged: 2, moved: [two.id] },
      conflicts: [],
    },
  );
  assert.deepEqual(
    compareHomeworkContent(stored, {
      plans: [plan("07", 1, "Plan 07, renamed")],
      items: [
        { ...one, style: "bullet" },
        { ...three, groupLabel: "■ Zuzu" },
      ],
    }).conflicts,
    ["07@1", one.id, three.id].sort(),
  );
});

test("the store catalog shows each plan's latest revision and hides plans with no items", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-store-"));
  try {
    await withStore(join(directory, "database"), async (store) => {
      assert.deepEqual(await store.lessonHomeworkCatalog(), { plans: [] });
      const seven = items("07", ["Scrie despre Zuzu.", "Desenează o pălărie."]);
      await store.addLessonHomework({
        plans: [plan("syllabus"), plan("07"), plan("20"), plan("06b")],
        items: [
          ...items("syllabus", ["O pălărie pe lecție."]),
          { ...seven[1]!, position: 0 },
          { ...seven[0]!, position: 0 },
          ...items("06b", ["כתבו לזוזו."]),
        ],
      });
      await store.addLessonHomework({
        plans: [plan("07", 2, "Plan 07: Zuzu's blue hat")],
        items: items("07", ["Un rând nou."]).map((item) => ({
          ...item,
          position: 1,
        })),
      });
      const catalog = await store.lessonHomeworkCatalog();
      assert.deepEqual(
        catalog.plans.map((entry) => [entry.planKey, entry.title]),
        [
          ["06b", "Plan 06b"],
          ["07", "Plan 07: Zuzu's blue hat"],
          ["syllabus", "Plan syllabus"],
        ],
      );
      const [first, second] = [seven[0]!.id, seven[1]!.id].sort();
      assert.deepEqual(
        catalog.plans[1]?.items.map((item) => item.id),
        [first, second, homeworkItemIds("07", ["Un rând nou."])[0]],
      );
      assert.deepEqual(catalog.plans[0]?.items, [
        {
          id: homeworkItemIds("06b", ["כתבו לזוזו."])[0],
          position: 0,
          body: "כתבו לזוזו.",
          style: "numbered",
          groupLabel: null,
          hasKey: false,
        },
      ]);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the store refuses a conflicting import whole and writes nothing", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-refuse-"));
  try {
    await withStore(join(directory, "database"), async (store) => {
      await store.addLessonHomework(content);
      const before = await store.lessonHomework();
      const [first] = content.items;
      if (!first) throw new Error("Fixture item missing.");
      const fresh = items("07", ["Un rând nou."]);
      for (const refused of [
        {
          ...content,
          items: [...fresh, { ...first, style: "bullet" as const }],
        },
        {
          plans: [{ ...content.plans[0]!, title: "Renamed" }, plan("20")],
          items: items("20", ["Douăzeci."]),
        },
        { ...content, items: [{ ...fresh[0]!, id: "hw:07:0123456789" }] },
      ] satisfies HomeworkContent[])
        await assert.rejects(store.addLessonHomework(refused), /refused/);
      assert.deepEqual(await store.lessonHomework(), before);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the import script previews, inserts only missing rows, and refuses changed content", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-import-"));
  const databasePath = join(directory, "database");
  const file = join(directory, "homework.json");
  const moved = join(directory, "moved.json");
  const edited = join(directory, "edited.json");
  const [first, second] = content.items;
  if (!first || !second) throw new Error("Fixture items missing.");
  const secret = "Zuzu poartă în secret o pălărie verde.";
  await writeFile(file, JSON.stringify(content));
  await writeFile(
    moved,
    JSON.stringify({
      ...content,
      items: content.items.map((item) =>
        item.id === second.id ? { ...item, position: 9 } : item,
      ),
    }),
  );
  await writeFile(
    edited,
    JSON.stringify({
      ...content,
      items: content.items.map((item) =>
        item.id === first.id ? { ...item, body: secret } : item,
      ),
    }),
  );
  const run = async (
    path: string | null,
    args: string[] = [],
    cwd?: string,
  ) => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      BUNA_KEEPER_DATABASE_URL: "",
      DATABASE_URL: "",
      DATABASE_PATH: databasePath,
    };
    if (path === null) delete env.LESSON_HOMEWORK_PATH;
    else env.LESSON_HOMEWORK_PATH = path;
    const done: { stdout: string; stderr: string; code?: number } =
      await promisify(execFile)(process.execPath, [script, ...args], {
        env,
        ...(cwd ? { cwd } : {}),
      }).catch(
        (failed: { stdout: string; stderr: string; code: number }) => failed,
      );
    return { ...done, exitCode: done.code ?? 0 };
  };
  const stored = () =>
    withStore(databasePath, (store) => store.lessonHomework());
  try {
    const early = await run(file, ["--apply"]);
    assert.equal(early.exitCode, 1);
    assert.match(early.stderr, /does not exist yet\. Deploy the app first/);
    await (await Store.open(databasePath)).close();

    const missing = await run(null, [], directory);
    assert.equal(missing.exitCode, 1);
    assert.match(
      missing.stderr,
      /No lesson homework at data\/lesson-homework\/homework\.json/,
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
      plans: { inFile: 5, wouldInsert: 5, unchanged: 0 },
      items: { inFile: 17, wouldInsert: 17, unchanged: 0, moved: [] },
    });
    assert.deepEqual(await stored(), { plans: [], items: [] });

    const applied = JSON.parse((await run(file, ["--apply"])).stdout);
    assert.equal(applied.mode, "applied");
    assert.deepEqual(applied.plans, { inFile: 5, inserted: 5, unchanged: 0 });
    assert.deepEqual(applied.items, {
      inFile: 17,
      inserted: 17,
      unchanged: 0,
      moved: [],
    });
    const byKey = (a: { id: string }, b: { id: string }) =>
      a.id < b.id ? -1 : 1;
    const after = await stored();
    assert.deepEqual(
      [...after.items].sort(byKey),
      [...content.items].sort(byKey),
    );
    assert.equal(after.plans.length, 5);

    const again = JSON.parse((await run(file, ["--apply"])).stdout);
    assert.deepEqual(again.plans, { inFile: 5, inserted: 0, unchanged: 5 });
    assert.deepEqual(again.items, {
      inFile: 17,
      inserted: 0,
      unchanged: 17,
      moved: [],
    });

    const shuffled = await run(moved, ["--apply"]);
    assert.equal(shuffled.exitCode, 0, shuffled.stderr);
    assert.deepEqual(JSON.parse(shuffled.stdout).items.moved, [second.id]);
    assert.deepEqual(await stored(), after);

    for (const args of [[], ["--apply"]]) {
      const refused = await run(edited, args);
      assert.equal(refused.exitCode, 1, args.join(" "));
      assert.equal(refused.stdout, "");
      assert.ok(refused.stderr.includes(first.id), refused.stderr);
      assert.ok(!refused.stderr.includes(secret), refused.stderr);
      assert.ok(!refused.stderr.includes("pălărie verde"), refused.stderr);
    }
    assert.deepEqual(await stored(), after);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

function settings(path: string): Config {
  return {
    origin: "http://127.0.0.1",
    allowedOrigins: ["http://127.0.0.1"],
    ownerEmail: "owner@example.com",
    teacherEmail: "teacher@example.com",
    teacherName: "Teacher",
    vacationsCalendarTitle: null,
    googleClientId: "",
    googleClientSecret: "",
    encryptionKey: randomBytes(32).toString("base64"),
    databasePath: path,
    databaseUrl: null,
    vercel: false,
    port: 0,
    production: false,
  };
}

test("GET /api/lesson-homework serves the catalog to both signed-in people and nothing else", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-http-"));
  const config = settings(join(directory, "database"));
  const app = await createApplication(config);
  await new Promise<void>((resolve) =>
    app.server.listen(0, "127.0.0.1", resolve),
  );
  const address = app.server.address();
  if (!address || typeof address === "string")
    throw new Error("No test server address");
  config.origin = `http://127.0.0.1:${address.port}`;
  config.allowedOrigins = [config.origin];
  const call = (path: string, method = "GET", cookie = "") =>
    fetch(config.origin + path, {
      method,
      headers: {
        Origin: config.origin,
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      ...(method === "GET" ? {} : { body: JSON.stringify(content) }),
    });
  const claim = async (email: string, role: "student" | "teacher") => {
    const response = await fetch(config.origin + "/api/claim", {
      method: "POST",
      headers: { Origin: config.origin, "Content-Type": "application/json" },
      body: JSON.stringify({
        token: await app.store.invite(email, role),
        password: "long-enough-password",
      }),
    });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie")?.split(";")[0] ?? "";
  };
  try {
    assert.equal((await call("/api/lesson-homework")).status, 401);
    const owner = await claim("owner@example.com", "student");
    const teacher = await claim("teacher@example.com", "teacher");
    const empty = await call("/api/lesson-homework", "GET", owner);
    assert.equal(empty.status, 200);
    assert.equal(empty.headers.get("cache-control"), "no-store");
    assert.deepEqual(await empty.json(), { plans: [] });

    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const write = await call("/api/lesson-homework", method, teacher);
      assert.ok(write.status >= 400, `${method} ${write.status}`);
    }
    assert.deepEqual(await app.store.lessonHomework(), {
      plans: [],
      items: [],
    });

    await app.store.addLessonHomework(content);
    for (const cookie of [owner, teacher]) {
      const response = await call("/api/lesson-homework", "GET", cookie);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const body = (await response.json()) as {
        plans: { planKey: string; items: Record<string, unknown>[] }[];
      };
      assert.deepEqual(homeworkCatalogSchema.parse(body), body);
      assert.deepEqual(
        body.plans.map((entry) => entry.planKey),
        ["03", "05", "06b", "07", "syllabus"],
      );
      for (const entry of body.plans) {
        assert.deepEqual(Object.keys(entry).sort(), [
          "items",
          "matchers",
          "planKey",
          "source",
          "title",
        ]);
        for (const item of entry.items)
          assert.deepEqual(Object.keys(item).sort(), [
            "body",
            "groupLabel",
            "hasKey",
            "id",
            "position",
            "style",
          ]);
      }
      const seven = body.plans.find((entry) => entry.planKey === "07");
      assert.deepEqual(
        seven?.items.map((item) => item.groupLabel),
        ["Pălăriile albastre", "Pălăriile albastre", "זוזו בשוק", "זוזו בשוק"],
      );
    }

    // Dates from the date table join each plan's own lessonDates.
    const dated: HomeworkPlan = {
      ...plan("20"),
      matchers: { ...plan("20").matchers, lessonDates: ["2030-02-03"] },
    };
    await app.store.addLessonHomework({
      plans: [dated, { ...plan("21"), source: "syllabus" }],
      items: [
        ...items("20", ["Douăzeci."]),
        ...items("21", ["Douăzeci și unu."]),
      ],
    });
    await app.store.addLessonPlanDates(
      [
        ["2030-01-06", "07"],
        ["2030-01-13", "08"],
        ["2030-01-20", "20"],
        ["2030-02-03", "20"],
        ["2030-02-10", "21"],
      ].map(([lessonDate = "", planKey = ""]) => ({
        lessonDate,
        planKey,
        source: "csv" as const,
      })),
    );
    for (const cookie of [owner, teacher]) {
      const response = await call("/api/lesson-homework", "GET", cookie);
      assert.equal(response.status, 200);
      const { plans } = homeworkCatalogSchema.parse(await response.json());
      assert.deepEqual(
        plans.map((entry) => [entry.planKey, entry.matchers.lessonDates]),
        [
          ["03", []],
          ["05", []],
          ["06b", []],
          ["07", ["2030-01-06"]],
          ["20", ["2030-01-20", "2030-02-03"]],
          ["21", []],
          ["syllabus", []],
        ],
      );
      const weekly = (date: string) =>
        plansForLesson({ title: "Fixture weekly class", date }, plans).map(
          (entry) => entry.planKey,
        );
      assert.deepEqual(weekly("2030-01-06"), ["07"]);
      assert.deepEqual(weekly("2030-01-13"), []);
      assert.deepEqual(weekly("2030-02-10"), []);
      assert.deepEqual(weekly("2030-03-03"), []);
    }
    assert.equal((await call("/api/lesson-homework")).status, 401);
  } finally {
    await new Promise<void>((resolve, reject) =>
      app.server.close((error) => (error ? reject(error) : resolve())),
    );
    await app.store.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("a backup holds the lesson homework and lesson plan date tables", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-backup-"));
  try {
    const output = await withStore(
      join(directory, "database"),
      async (store) => {
        await store.addLessonHomework(content);
        await store.addLessonPlanDates([
          { lessonDate: "2030-01-06", planKey: "07", source: "csv" },
        ]);
        return backupDatabase(store, join(directory, "backups"));
      },
    );
    const snapshot = JSON.parse(await readFile(output, "utf8")) as {
      tables: Record<string, { id?: string; plan_key: string }[]>;
    };
    assert.deepEqual(
      snapshot.tables.lesson_homework_plans?.map((row) => row.plan_key).sort(),
      ["03", "05", "06b", "07", "syllabus"],
    );
    assert.deepEqual(
      snapshot.tables.lesson_homework?.map((row) => row.id).sort(),
      content.items.map((item) => item.id).sort(),
    );
    assert.deepEqual(snapshot.tables.lesson_plan_dates, [
      { lesson_date: "2030-01-06", plan_key: "07", source: "csv" },
    ]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a backup of a database without the lesson plan date table records it empty", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-dates-backup-"));
  try {
    const output = await withStore(
      join(directory, "database"),
      async (store) => {
        await store.db.exec("DROP TABLE lesson_plan_dates");
        return backupDatabase(store, join(directory, "backups"));
      },
    );
    const snapshot = JSON.parse(await readFile(output, "utf8")) as {
      tables: Record<string, unknown[]>;
    };
    assert.deepEqual(snapshot.tables.lesson_plan_dates, []);
    assert.equal(snapshot.tables.workspace?.length, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the kind count prints counts by kind, blank count and plan, and never the file's text", async () => {
  const directory = await mkdtemp(join(tmpdir(), "buna-homework-kinds-"));
  const counter = fileURLToPath(
    new URL("../scripts/count-homework-kinds.ts", import.meta.url),
  );
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.VERCEL;
  delete env.VERCEL_ENV;
  delete env.NODE_ENV;
  const run = async (file: string) => {
    const done: { stdout: string; stderr: string; code?: number } =
      await promisify(execFile)(process.execPath, [counter, file], {
        env,
      }).catch(
        (failed: { stdout: string; stderr: string; code: number }) => failed,
      );
    return { ...done, exitCode: done.code ?? 0 };
  };
  const labelled = (item: HomeworkItem, groupLabel: string): HomeworkItem => ({
    ...item,
    groupLabel,
  });
  const [table] = items("07", ["pălărie · ___ · ___"]);
  if (!table) throw new Error("No table item.");
  const file: HomeworkContent = {
    plans: [plan("03", 1, "Zuzu's secret market"), plan("07"), plan("20")],
    items: [
      ...items("03", [
        "Zuzu ___ la piață.",
        "Zuzu ___ la ___.",
        "Transformă la plural: Pisica are o pălărie.",
      ]).map((item) => labelled(item, "Pălăriile secrete ale lui Zuzu")),
      ...items("07", [
        "Pisica are o pălărie (plural).",
        "Scrie trei propoziții despre autobuzul secret.",
      ]),
      { ...table, position: 2, style: "table" },
    ],
  };
  const texts = [
    ...file.plans.map((entry) => entry.title),
    ...file.items.flatMap((item) => [item.body, item.groupLabel ?? ""]),
  ].filter(Boolean);
  try {
    const path = join(directory, "homework.json");
    await writeFile(path, JSON.stringify(file));
    const counted = await run(path);
    assert.equal(counted.exitCode, 0, counted.stderr);
    assert.deepEqual(JSON.parse(counted.stdout), {
      items: 6,
      kinds: { fill: 3, change: 2, free: 1 },
      fillBlanks: { 1: 1, 2: 2 },
      plans: [
        { planKey: "03", fill: 2, change: 1, free: 0 },
        { planKey: "07", fill: 1, change: 1, free: 1 },
        { planKey: "20", fill: 0, change: 0, free: 0 },
      ],
    });
    for (const text of texts) assert.ok(!counted.stdout.includes(text), text);

    const secret = "Zuzu ascunde o pălărie verde.";
    for (const [name, body] of [
      ["extra.json", JSON.stringify({ ...file, [secret]: [secret] })],
      [
        "bad-item.json",
        JSON.stringify({
          ...file,
          items: [{ ...file.items[0], style: secret, body: secret }],
        }),
      ],
      ["broken.json", `{"plans":[{"title":"${secret}"`],
    ] as const) {
      const bad = join(directory, name);
      await writeFile(bad, body);
      const refused = await run(bad);
      assert.equal(refused.exitCode, 1, name);
      assert.equal(refused.stdout, "");
      assert.ok(refused.stderr.includes(bad), refused.stderr);
      assert.ok(!refused.stderr.includes(secret), refused.stderr);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
