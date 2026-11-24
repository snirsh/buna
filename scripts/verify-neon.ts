import assert from "node:assert/strict";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { Database } from "../server/database.ts";
import { Store } from "../server/store.ts";
import { createApplication, configuration } from "../server/index.ts";
import { stateSchema, createWord } from "../src/model.ts";
const url = process.env.DATABASE_URL;
assert.ok(url);
const first = await Database.open(url, "unused"),
  second = await Database.open(url, "unused");
let enter = () => {},
  release = () => {};
const entered = new Promise<void>((r) => {
    enter = r;
  }),
  gate = new Promise<void>((r) => {
    release = r;
  }),
  events: string[] = [];
const one = first.bookingLock(async () => {
  events.push("first-enter");
  enter();
  await gate;
  events.push("first-exit");
});
await entered;
const two = second.bookingLock(async () => {
  events.push("second-enter");
});
await new Promise((r) => setTimeout(r, 150));
assert.deepEqual(events, ["first-enter"]);
release();
await Promise.all([one, two]);
assert.deepEqual(events, ["first-enter", "first-exit", "second-enter"]);
const schema = "buna_verify_" + randomUUID().replaceAll("-", "");
await first.query(`CREATE SCHEMA ${schema}`);
const isolated = new URL(process.env.DATABASE_URL_UNPOOLED ?? url);
isolated.searchParams.set("options", `-c search_path=${schema}`);
const config = {
  ...configuration(),
  databaseUrl: isolated.toString(),
  production: false,
  vercel: false,
  origin: "http://127.0.0.1",
  port: 0,
};
const workspaceSchema = z.object({
  state: stateSchema,
  revision: z.number().int(),
});
let app: Awaited<ReturnType<typeof createApplication>> | undefined;
try {
  const running = await createApplication(config);
  app = running;
  await new Promise<void>((r) => running.server.listen(0, "127.0.0.1", r));
  const address = running.server.address();
  assert.ok(address && typeof address !== "string");
  config.origin = `http://127.0.0.1:${address.port}`;
  config.allowedOrigins = [config.origin];
  const call = (path: string, method = "GET", data?: unknown, cookie = "") =>
    fetch(config.origin + path, {
      method,
      headers: {
        Origin: config.origin,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  assert.equal((await call("/api/state")).status, 401);
  const claim = async (email: string, role: "student" | "teacher") => {
    const token = await running.store.invite(email, role);
    const response = await call("/api/claim", "POST", {
      token,
      password: randomUUID(),
    });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie")?.split(";")[0] ?? "";
  };
  const student = await claim(config.ownerEmail ?? "", "student"),
    teacher = await claim(config.teacherEmail ?? "", "teacher");
  const current = workspaceSchema.parse(
    await (await call("/api/state", "GET", undefined, student)).json(),
  );
  const word = createWord({
    romanian: "verificare",
    meaning: "verification",
    english: "verification",
    connection: "a shared cloud test",
    example: "",
  });
  const saved = await call(
    "/api/state",
    "PUT",
    {
      state: { ...stateSchema.parse(current.state), words: [word] },
      revision: current.revision,
    },
    student,
  );
  assert.equal(saved.status, 200);
  const seen = workspaceSchema.parse(
    await (await call("/api/state", "GET", undefined, teacher)).json(),
  );
  assert.equal(seen.state.words[0]?.connection, "a shared cloud test");
  assert.equal(
    (
      await call(
        "/api/state",
        "PUT",
        { state: current.state, revision: current.revision },
        student,
      )
    ).status,
    409,
  );
  assert.equal(
    (await call("/api/calendar/connect", "GET", undefined, teacher)).status,
    403,
  );
  const reopened = await Store.open("unused", isolated.toString());
  assert.equal(
    (await reopened.workspace()).state.words[0]?.meaning,
    "verification",
  );
  await reopened.close();
  console.log(
    "Real Neon verified: cross-connection advisory lock, two authenticated roles, shared word/connection, stale-write rejection and independent connection persistence. Test schema removed.",
  );
} finally {
  if (app) {
    const closing = app;
    await new Promise<void>((r) => closing.server.close(() => r()));
    await closing.store.close();
  }
  await first.query(`DROP SCHEMA ${schema} CASCADE`);
  await first.close();
  await second.close();
}
