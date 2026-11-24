import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { createApplication, type Config } from "./index.ts";
import { digest } from "./store.ts";

const owner = "owner@example.com";
const teacher = "teacher@example.com";
const password = "original-password-1";
const neutral = '{"ok":true}';
const invalidLink = JSON.stringify({
  error: "This reset link is invalid or expired. Request a new one.",
});
const tokenEndpoint = "https://oauth2.googleapis.com/token";
const gmailSend =
  "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

type Options = {
  mail?: "connected" | "missing";
  google?: boolean;
  floor?: number;
  production?: boolean;
  /** `null` runs the server without OWNER_EMAIL. */
  ownerEmail?: null;
};

async function fixture(options: Options = {}) {
  const dir = await mkdtemp(join(tmpdir(), "buna-reset-test-"));
  const config: Config = {
    origin: "http://127.0.0.1",
    allowedOrigins: ["http://127.0.0.1"],
    ownerEmail: options.ownerEmail === null ? null : owner,
    teacherEmail: teacher,
    teacherName: "Teacher",
    vacationsCalendarTitle: null,
    googleClientId: options.google === false ? "" : "client",
    googleClientSecret: options.google === false ? "" : "secret",
    encryptionKey: randomBytes(32).toString("base64"),
    databasePath: join(dir, "buna.sqlite"),
    databaseUrl: null,
    vercel: false,
    port: 0,
    production: options.production ?? false,
    passwordResetFloorMs: options.floor ?? 0,
  };
  const app = await createApplication(config);
  await new Promise<void>((resolve) =>
    app.server.listen(0, "127.0.0.1", resolve),
  );
  const address = app.server.address();
  if (!address || typeof address === "string")
    throw new Error("No test server address");
  config.origin = `http://127.0.0.1:${address.port}`;
  config.allowedOrigins = [config.origin];
  const refreshToken = `refresh-${randomBytes(12).toString("hex")}`,
    accessToken = `access-${randomBytes(12).toString("hex")}`,
    storedRefresh = app.calendar.encrypt(refreshToken);
  if (options.mail !== "missing")
    await app.store.setSecret(`google-mail-refresh:${owner}`, storedRefresh);
  const sent: string[] = [];
  const google: {
    tokenStatus: number;
    gmailStatus: number;
    tokenDelayMs: number;
    gmailDelayMs: number;
    tokenBody?: unknown;
    gmailBody?: unknown;
    /** A refusal's error body takes this long to finish arriving. */
    refusalBodyDelayMs?: number;
  } = {
    tokenStatus: 200,
    gmailStatus: 200,
    tokenDelayMs: 0,
    gmailDelayMs: 0,
  };
  const wait = (ms: number, signal: AbortSignal | null | undefined) =>
    ms ? delay(ms, undefined, { signal: signal ?? undefined }) : undefined;
  const answer = (body: unknown, status: number) => {
    const delayMs = google.refusalBodyDelayMs;
    if (status === 200 || !delayMs) return Response.json(body, { status });
    const json = JSON.stringify(body);
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(json.slice(0, -1)));
          setTimeout(() => {
            controller.enqueue(new TextEncoder().encode(json.slice(-1)));
            controller.close();
          }, delayMs).unref();
        },
      }),
      { status, headers: { "Content-Type": "application/json" } },
    );
  };
  app.calendar.fetch = async (url, init = {}) => {
    if (url === tokenEndpoint) await wait(google.tokenDelayMs, init.signal);
    if (url === gmailSend) await wait(google.gmailDelayMs, init.signal);
    if (url === tokenEndpoint)
      return answer(
        google.tokenBody ??
          (google.tokenStatus === 200
            ? { access_token: accessToken }
            : { error: "invalid_grant" }),
        google.tokenStatus,
      );
    if (url === gmailSend) {
      const { raw } = z
        .object({ raw: z.string() })
        .parse(JSON.parse(String(init.body)));
      sent.push(Buffer.from(raw, "base64url").toString());
      if (google.gmailBody !== undefined)
        return answer(google.gmailBody, google.gmailStatus);
      return google.gmailStatus === 200
        ? Response.json({ id: `sent-${sent.length}` })
        : answer({ error: "down" }, google.gmailStatus);
    }
    throw new Error(`Unexpected Google request ${url}`);
  };
  async function account(email: string, role: "student" | "teacher") {
    return app.store.claim(
      await app.store.invite(email, role),
      password,
      config.teacherName,
    );
  }
  async function call(
    path: string,
    data: unknown,
    init: {
      cookie?: string;
      origin?: string | null;
      contentType?: string;
      raw?: string;
    } = {},
  ) {
    const origin = init.origin === undefined ? config.origin : init.origin;
    return fetch(config.origin + path, {
      method: "POST",
      headers: {
        ...(origin ? { Origin: origin } : {}),
        "Content-Type": init.contentType ?? "application/json",
        ...(init.cookie ? { Cookie: init.cookie } : {}),
      },
      body: init.raw ?? JSON.stringify(data),
    });
  }
  function login(email: string, secret: string) {
    return call("/api/login", { email, password: secret });
  }
  async function rows() {
    return z
      .array(
        z.object({
          hash: z.string(),
          email: z.string(),
          expires: z.coerce.number(),
        }),
      )
      .parse(
        (
          await app.store.db.query(
            "SELECT hash,email,expires FROM password_resets",
          )
        ).rows,
      );
  }
  return {
    config,
    app,
    refreshToken,
    accessToken,
    storedRefresh,
    sent,
    google,
    account,
    call,
    login,
    rows,
    async close() {
      await new Promise<void>((resolve, reject) =>
        app.server.close((error) => (error ? reject(error) : resolve())),
      );
      await app.store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

async function withFixture(
  options: Options,
  run: (f: Fixture) => Promise<void>,
) {
  const f = await fixture(options);
  try {
    await run(f);
  } finally {
    await f.close();
  }
}

function header(mime: string, name: string) {
  const head = mime.split("\r\n\r\n")[0] ?? "";
  return head
    .split("\r\n")
    .filter((line) => line.toLowerCase().startsWith(`${name.toLowerCase()}:`));
}
function textPart(mime: string) {
  const match =
    /text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/.exec(
      mime,
    );
  assert.ok(match?.[1], "mail has a text part");
  return Buffer.from(match[1].replace(/\r\n/g, ""), "base64").toString();
}
function link(mime: string) {
  const match = /Choose a new password: (\S+)/.exec(textPart(mime));
  assert.ok(match?.[1], "mail has a reset link");
  return match[1];
}
function tokenOf(mime: string) {
  const url = link(mime);
  return url.slice(url.indexOf("token=") + "token=".length);
}
function cookieOf(response: Response) {
  return response.headers.get("set-cookie")?.split(";")[0] ?? "";
}

function assertTokenAbsentFromResponse(
  response: Response,
  token: string,
  body: string,
) {
  assert.equal(body.includes(token), false, "body carries the token");
  for (const [name, value] of response.headers)
    assert.equal(value.includes(token), false, `${name} carries the token`);
  const session = cookieOf(response);
  if (session.startsWith("buna_session="))
    assert.notEqual(
      session.slice("buna_session=".length),
      token,
      "session cookie equals the reset token",
    );
}

test("forgot answers a known and an unknown email with the same status, body and headers", () =>
  withFixture({}, async (f) => {
    await f.account(owner, "student");
    const known = await f.call("/api/password/forgot", { email: owner });
    const unknown = await f.call("/api/password/forgot", {
      email: "nobody@example.com",
    });
    assert.equal(known.status, 200);
    assert.equal(unknown.status, 200);
    assert.equal(await known.text(), neutral);
    assert.equal(await unknown.text(), neutral);
    assert.deepEqual([...known.headers.keys()], [...unknown.headers.keys()]);
    assert.equal(known.headers.get("set-cookie"), null);
    assert.equal(f.sent.length, 1);
  }));

test("an unknown email sends no mail and stores no token", () =>
  withFixture({}, async (f) => {
    await f.account(owner, "student");
    const response = await f.call("/api/password/forgot", {
      email: "nobody@example.com",
    });
    assert.equal(await response.text(), neutral);
    assert.deepEqual(f.sent, []);
    assert.deepEqual(await f.rows(), []);
  }));

test("forgot answers every path at the floor, even when Google is slow", (t: TestContext) =>
  withFixture({ floor: 300 }, async (f) => {
    await f.account(owner, "student");
    await f.account(teacher, "teacher");
    const error = t.mock.method(console, "error", () => undefined);
    const fast = {
      tokenStatus: 200,
      gmailStatus: 200,
      tokenDelayMs: 0,
      gmailDelayMs: 0,
    };
    const paths = [
      { name: "known", email: owner, google: fast, sends: 1 },
      { name: "unknown", email: "nobody@example.com", google: fast, sends: 0 },
      {
        name: "slow token",
        email: owner,
        google: { ...fast, tokenDelayMs: 5000 },
        sends: 0,
      },
      {
        name: "slow Gmail",
        email: owner,
        google: { ...fast, gmailDelayMs: 5000 },
        sends: 0,
      },
      {
        name: "mail failure",
        email: teacher,
        google: { ...fast, gmailStatus: 500 },
        sends: 1,
      },
      { name: "over the limit", email: owner, google: fast, sends: 0 },
    ];
    for (const path of paths) {
      Object.assign(f.google, path.google);
      const before = f.sent.length;
      const started = performance.now();
      const response = await f.call("/api/password/forgot", {
        email: path.email,
      });
      assert.equal(await response.text(), neutral);
      const elapsed = performance.now() - started;
      assert.ok(elapsed >= 300, `${path.name} answered before the floor`);
      assert.ok(elapsed < 500, `${path.name} took ${Math.round(elapsed)} ms`);
      assert.equal(f.sent.length - before, path.sends, path.name);
    }
    assert.deepEqual(
      error.mock.calls.map((call) => call.arguments.map(String).join(" ")),
      [
        "password_reset_request outcome=send_failed reason=timed_out stage=token cleanup=deleted sender=o***@example.com",
        "password_reset_request outcome=send_failed reason=timed_out stage=send cleanup=kept sender=o***@example.com",
        "password_reset_request outcome=send_failed reason=gmail_error status=500 cleanup=deleted sender=o***@example.com",
      ],
    );
    assert.deepEqual(
      (await f.rows()).map((row) => row.email),
      [owner],
      "only the link of the send Gmail may have taken is kept",
    );
  }));

test("a slow database does not eat the mail budget, and known and unknown emails still answer together", (t: TestContext) =>
  withFixture({ floor: 300 }, async (f) => {
    await f.account(owner, "student");
    const log = t.mock.method(console, "log", () => undefined);
    const store = f.app.store,
      create = store.createPasswordReset.bind(store);
    t.mock.method(store, "createPasswordReset", async (email: string) => {
      await delay(400);
      return create(email);
    });
    f.google.gmailDelayMs = 100;
    const elapsed: Record<string, number> = {};
    for (const [name, email] of [
      ["known", owner],
      ["unknown", "nobody@example.com"],
    ] as const) {
      const started = performance.now();
      const response = await f.call("/api/password/forgot", { email });
      assert.equal(await response.text(), neutral);
      elapsed[name] = performance.now() - started;
      assert.ok(
        elapsed[name] >= 400 + 300,
        `${name} answered ${Math.round(elapsed[name])} ms, before DB time plus the floor`,
      );
      assert.ok(
        elapsed[name] < 400 + 300 + 200,
        `${name} took ${Math.round(elapsed[name])} ms`,
      );
    }
    assert.ok(
      Math.abs((elapsed.known ?? 0) - (elapsed.unknown ?? 0)) < 100,
      `known ${Math.round(elapsed.known ?? 0)} ms, unknown ${Math.round(elapsed.unknown ?? 0)} ms`,
    );
    assert.equal(f.sent.length, 1, "the fast Gmail send went out");
    assert.deepEqual(
      log.mock.calls.map((call) => call.arguments.map(String).join(" ")),
      [
        "password_reset_request outcome=sent sender=o***@example.com",
        "password_reset_request outcome=no_match",
      ],
    );
  }));

test("a known email gets exactly one mail, addressed to the account, with a reset link on the canonical origin", () =>
  withFixture({}, async (f) => {
    await f.account(owner, "student");
    await f.account(teacher, "teacher");
    for (const [typed, email] of [
      ["Owner@Example.COM", owner],
      [teacher, teacher],
    ] as const) {
      const before = f.sent.length;
      const response = await f.call("/api/password/forgot", { email: typed });
      assert.equal(await response.text(), neutral);
      assert.equal(f.sent.length, before + 1);
      const mime = f.sent.at(-1) ?? "";
      assert.deepEqual(header(mime, "To"), [`To: ${email}`]);
      assert.deepEqual(header(mime, "From"), [`From: Buna <${owner}>`]);
      assert.deepEqual(header(mime, "Cc"), []);
      assert.deepEqual(header(mime, "Bcc"), []);
      const subject = header(mime, "Subject")[0] ?? "";
      assert.equal(
        Buffer.from(
          subject.slice("Subject: =?UTF-8?B?".length, -"?=".length),
          "base64",
        ).toString(),
        "Reset your Bună password",
      );
      assert.match(
        link(mime),
        new RegExp(
          `^${f.config.origin.replace(/\./g, "\\.")}/#/reset\\?token=[A-Za-z0-9_-]{43}$`,
        ),
      );
    }
  }));

test("a request from an allow-listed alias gets a link on that alias", () =>
  withFixture({}, async (f) => {
    await f.account(owner, "student");
    const alias = "https://buna-chi.vercel.app";
    f.config.allowedOrigins.push(alias);
    await f.call("/api/password/forgot", { email: owner }, { origin: alias });
    assert.ok(link(f.sent.at(-1) ?? "").startsWith(`${alias}/#/reset?token=`));
    await f.call("/api/password/forgot", { email: owner });
    assert.ok(
      link(f.sent.at(-1) ?? "").startsWith(`${f.config.origin}/#/reset?token=`),
    );
  }));

test("only the digest of the token is stored, and the token is in no response", () =>
  withFixture({}, async (f) => {
    await f.account(owner, "student");
    const response = await f.call("/api/password/forgot", { email: owner });
    const body = await response.text();
    const token = tokenOf(f.sent[0] ?? "");
    const [row] = z
      .array(
        z.object({
          hash: z.string(),
          email: z.string(),
          expires: z.coerce.number(),
        }),
      )
      .parse(await f.rows());
    assert.ok(row);
    assert.equal(row.hash, digest(token));
    assert.notEqual(row.hash, token);
    assert.equal(row.email, owner);
    assert.ok(Math.abs(row.expires - (Date.now() + 60 * 60000)) < 60000);
    assertTokenAbsentFromResponse(response, token, body);
  }));

test("a reset link sets the new password once, signs this browser in and signs every other session out", () =>
  withFixture({}, async (f) => {
    const actor = await f.account(owner, "student");
    const others = [
      `buna_session=${await f.app.store.session(actor)}`,
      `buna_session=${await f.app.store.session(actor)}`,
    ];
    const bystander = `buna_session=${await f.app.store.session(
      await f.account(teacher, "teacher"),
    )}`;
    await f.call("/api/password/forgot", { email: owner });
    const token = tokenOf(f.sent[0] ?? "");
    const reset = await f.call("/api/password/reset", {
      token,
      password: "a-brand-new-password",
    });
    assert.equal(reset.status, 200);
    const body = await reset.text();
    assert.equal(body, neutral);
    assert.equal(body.includes(owner), false);
    assert.match(
      reset.headers.get("set-cookie") ?? "",
      /^buna_session=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Lax; Path=\/; Max-Age=1209600$/,
    );
    assertTokenAbsentFromResponse(reset, token, body);
    const cookie = cookieOf(reset);
    const session = await fetch(f.config.origin + "/api/session", {
      headers: { Cookie: cookie },
    });
    assert.equal(session.status, 200);
    for (const other of others)
      assert.equal(
        (
          await fetch(f.config.origin + "/api/session", {
            headers: { Cookie: other },
          })
        ).status,
        401,
      );
    assert.equal(
      (
        await fetch(f.config.origin + "/api/session", {
          headers: { Cookie: bystander },
        })
      ).status,
      200,
      "the other account stays signed in",
    );
    assert.equal((await f.login(owner, "a-brand-new-password")).status, 200);
    assert.equal((await f.login(owner, password)).status, 401);
    const again = await f.call("/api/password/reset", {
      token,
      password: "another-new-password",
    });
    assert.equal(again.status, 400);
    const againBody = await again.text();
    assert.equal(againBody, invalidLink);
    assertTokenAbsentFromResponse(again, token, againBody);
    assert.deepEqual(await f.rows(), []);
  }));

test("a sign-in that checked the old password just before a reset opens no session", (t: TestContext) =>
  withFixture({}, async (f) => {
    await f.account(owner, "student");
    await f.call("/api/password/forgot", { email: owner });
    const token = tokenOf(f.sent[0] ?? "");
    const db = f.app.store.db,
      prepare = db.prepare.bind(db);
    let resetDone = false;
    t.mock.method(db, "prepare", (sql: string) => {
      const statement = prepare(sql);
      if (resetDone || !sql.startsWith("INSERT INTO sessions"))
        return statement;
      return {
        ...statement,
        run: async (...values: unknown[]) => {
          resetDone = true;
          await f.app.store.resetPassword(token, "a-brand-new-password");
          return statement.run(...values);
        },
      };
    });
    const login = await f.login(owner, password);
    assert.equal(resetDone, true, "the reset ran inside the sign-in");
    assert.equal(login.status, 401);
    assert.equal(login.headers.get("set-cookie"), null);
    assert.deepEqual((await db.query("SELECT email FROM sessions")).rows, []);
  }));

test("in production the reset session cookie is Secure", () =>
  withFixture({ production: true }, async (f) => {
    await f.account(owner, "student");
    await f.call("/api/password/forgot", { email: owner });
    const reset = await f.call("/api/password/reset", {
      token: tokenOf(f.sent[0] ?? ""),
      password: "a-brand-new-password",
    });
    assert.equal(reset.status, 200);
    assert.match(
      reset.headers.get("set-cookie") ?? "",
      /^buna_session=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Lax; Path=\/; Max-Age=1209600; Secure$/,
    );
  }));

test("an expired, unknown or empty token is refused and the old password still works", () =>
  withFixture({}, async (f) => {
    await f.account(owner, "student");
    await f.call("/api/password/forgot", { email: owner });
    const token = tokenOf(f.sent[0] ?? "");
    await f.app.store.db
      .prepare("UPDATE password_resets SET expires=?")
      .run(Date.now() - 1000);
    for (const candidate of [
      token,
      "",
      "x",
      randomBytes(32).toString("base64url"),
    ]) {
      const response = await f.call("/api/password/reset", {
        token: candidate,
        password: "a-brand-new-password",
      });
      assert.equal(response.status, 400);
      const body = await response.text();
      assert.equal(body, invalidLink);
      if (candidate === token)
        assertTokenAbsentFromResponse(response, token, body);
    }
    assert.equal((await f.login(owner, password)).status, 200);
  }));

test("a second request replaces the first link", () =>
  withFixture({}, async (f) => {
    await f.account(owner, "student");
    await f.call("/api/password/forgot", { email: owner });
    await f.call("/api/password/forgot", { email: owner });
    assert.equal((await f.rows()).length, 1);
    const [first, second] = f.sent.map(tokenOf);
    const old = await f.call("/api/password/reset", {
      token: first,
      password: "a-brand-new-password",
    });
    assert.equal(old.status, 400);
    const current = await f.call("/api/password/reset", {
      token: second,
      password: "a-brand-new-password",
    });
    assert.equal(current.status, 200);
  }));

/** Records each Gmail send as it arrives, then answers once `answer` settles. */
function holdGmail(
  f: Fixture,
  answer: (signal: AbortSignal | null | undefined) => Promise<Response>,
) {
  const stub = f.app.calendar.fetch;
  f.app.calendar.fetch = async (url, init = {}) => {
    if (url !== gmailSend) return stub(url, init);
    const { raw } = z
      .object({ raw: z.string() })
      .parse(JSON.parse(String(init.body)));
    f.sent.push(Buffer.from(raw, "base64url").toString());
    return answer(init.signal);
  };
}
/** Never answers; rejects as fetch does once the deadline fires. */
function aborted(signal: AbortSignal | null | undefined) {
  assert.ok(signal, "the send has a deadline");
  return new Promise<never>((_, reject) =>
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    }),
  );
}

test("a link Gmail may already have keeps working, once", async (t: TestContext) => {
  const cases = [
    {
      name: "Gmail got the request, then the deadline fired",
      answer: aborted,
      line: "password_reset_request outcome=send_failed reason=timed_out stage=send cleanup=kept sender=o***@example.com",
    },
    {
      name: "Gmail answered 2xx without a message id",
      answer: async () => Response.json({ labelIds: ["SENT"] }),
      line: "password_reset_request outcome=send_failed reason=unconfirmed cleanup=kept sender=o***@example.com",
    },
  ];
  for (const item of cases)
    await t.test(item.name, (t) =>
      withFixture({ floor: 300 }, async (f) => {
        await f.account(owner, "student");
        const error = t.mock.method(console, "error", () => undefined);
        holdGmail(f, item.answer);
        const response = await f.call("/api/password/forgot", { email: owner });
        assert.equal(await response.text(), neutral);
        assert.deepEqual(
          error.mock.calls.map((call) => call.arguments.map(String).join(" ")),
          [item.line],
        );
        const token = tokenOf(f.sent[0] ?? "");
        const [row] = await f.rows();
        assert.equal(row?.hash, digest(token));
        const minutes = ((row?.expires ?? 0) - Date.now()) / 60000;
        assert.ok(minutes > 59 && minutes <= 60, `expires in ${minutes} min`);
        const first = await f.call("/api/password/reset", {
          token,
          password: "a-brand-new-password",
        });
        assert.equal(first.status, 200);
        const again = await f.call("/api/password/reset", {
          token,
          password: "another-new-password",
        });
        assert.equal(again.status, 400);
        assert.equal(
          (await f.login(owner, "a-brand-new-password")).status,
          200,
        );
      }),
    );
});

test("an older request's cleanup never removes a newer request's link", async (t: TestContext) => {
  const cases = [
    {
      name: "the older send is refused after the newer one went out",
      older: async () => Response.json({ error: "down" }, { status: 500 }),
      line: "password_reset_request outcome=send_failed reason=gmail_error status=500 cleanup=deleted sender=o***@example.com",
    },
    {
      name: "the older send is unconfirmed after the newer one went out",
      older: async () => Response.json({}),
      line: "password_reset_request outcome=send_failed reason=unconfirmed cleanup=kept sender=o***@example.com",
    },
  ];
  for (const item of cases)
    await t.test(item.name, (t) =>
      withFixture({}, async (f) => {
        await f.account(owner, "student");
        t.mock.method(console, "log", () => undefined);
        const error = t.mock.method(console, "error", () => undefined);
        let release = () => {};
        const held = new Promise<void>((resolve) => (release = resolve));
        let calls = 0;
        holdGmail(f, async () => {
          if (++calls > 1) return Response.json({ id: "newer" });
          await held;
          return item.older();
        });
        const older = f.call("/api/password/forgot", { email: owner });
        while (f.sent.length < 1) await delay(5);
        const newer = await f.call("/api/password/forgot", { email: owner });
        assert.equal(await newer.text(), neutral);
        release();
        assert.equal(await (await older).text(), neutral);
        assert.deepEqual(
          error.mock.calls.map((call) => call.arguments.map(String).join(" ")),
          [item.line],
        );
        const [olderToken, newerToken] = f.sent.map(tokenOf);
        assert.deepEqual(
          (await f.rows()).map((row) => row.hash),
          [digest(newerToken ?? "")],
          "exactly one link, the newer one",
        );
        const stale = await f.call("/api/password/reset", {
          token: olderToken,
          password: "a-brand-new-password",
        });
        assert.equal(stale.status, 400);
        const current = await f.call("/api/password/reset", {
          token: newerToken,
          password: "a-brand-new-password",
        });
        assert.equal(current.status, 200);
      }),
    );
});

test("two simultaneous submits of one link succeed exactly once", () =>
  withFixture({}, async (f) => {
    await f.account(owner, "student");
    await f.call("/api/password/forgot", { email: owner });
    const token = tokenOf(f.sent[0] ?? "");
    const passwords = ["first-new-password", "second-new-password"];
    const responses = await Promise.all(
      passwords.map((next) =>
        f.call("/api/password/reset", { token, password: next }),
      ),
    );
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, 400]);
    const logins = await Promise.all(
      passwords.map(async (next) => (await f.login(owner, next)).status),
    );
    assert.deepEqual(logins.sort(), [200, 401]);
  }));

test("a short password, a malformed body and a foreign origin are refused like other auth routes", () =>
  withFixture({}, async (f) => {
    await f.account(owner, "student");
    await f.call("/api/password/forgot", { email: owner });
    const token = tokenOf(f.sent[0] ?? "");
    for (const tooLong of ["x".repeat(11), "x".repeat(257)])
      assert.equal(
        (await f.call("/api/password/reset", { token, password: tooLong }))
          .status,
        400,
      );
    for (const [path, data] of [
      ["/api/password/forgot", { email: "not-an-email" }],
      ["/api/password/forgot", {}],
      ["/api/password/reset", { token }],
    ] as const)
      assert.equal((await f.call(path, data)).status, 400);
    for (const path of ["/api/password/forgot", "/api/password/reset"]) {
      const invalid = await f.call(path, null, { raw: "{" });
      assert.equal(invalid.status, 400);
      const form = await f.call(path, null, {
        raw: "email=x",
        contentType: "application/x-www-form-urlencoded",
      });
      assert.equal(form.status, 415);
      for (const origin of ["https://evil.example", null]) {
        const refused = await f.call(
          path,
          { email: owner, token, password: "a-brand-new-password" },
          { origin },
        );
        assert.equal(refused.status, 403);
        assert.equal(
          await refused.text(),
          JSON.stringify({
            error: "This request did not originate from Bună.",
          }),
        );
      }
    }
    assert.equal(f.sent.length, 1);
    const reset = await f.call("/api/password/reset", {
      token,
      password: "a-brand-new-password",
    });
    assert.equal(reset.status, 200);
  }));

test("the fourth request for one email in a window answers the same and sends nothing", () =>
  withFixture({}, async (f) => {
    await f.account(owner, "student");
    await f.account(teacher, "teacher");
    for (const email of [owner, "OWNER@example.com", owner])
      assert.equal(
        await (await f.call("/api/password/forgot", { email })).text(),
        neutral,
      );
    assert.equal(f.sent.length, 3);
    const over = await f.call("/api/password/forgot", {
      email: "Owner@Example.com",
    });
    assert.equal(over.status, 200);
    assert.equal(await over.text(), neutral);
    assert.equal(f.sent.length, 3);
    const third = await f.call("/api/password/reset", {
      token: tokenOf(f.sent[2] ?? ""),
      password: "a-brand-new-password",
    });
    assert.equal(third.status, 200);
    await f.call("/api/password/forgot", { email: teacher });
    assert.equal(f.sent.length, 4);
    assert.deepEqual(header(f.sent[3] ?? "", "To"), [`To: ${teacher}`]);
  }));

test("forgot and reset answer 429 once the address has spent login's limit", () =>
  withFixture({}, async (f) => {
    await f.account(owner, "student");
    for (let i = 0; i < 20; i++)
      assert.equal((await f.login(owner, "wrong-password-x")).status, 401);
    const tooMany = JSON.stringify({
      error: "Too many attempts. Try again in 15 minutes.",
    });
    const forgot = await f.call("/api/password/forgot", { email: owner });
    assert.equal(forgot.status, 429);
    assert.equal(await forgot.text(), tooMany);
    const reset = await f.call("/api/password/reset", {
      token: "x",
      password: "a-brand-new-password",
    });
    assert.equal(reset.status, 429);
    assert.equal(await reset.text(), tooMany);
    assert.deepEqual(f.sent, []);
  }));

test("using up an email's reset requests leaves sign-in working", () =>
  withFixture({}, async (f) => {
    await f.account(owner, "student");
    for (let i = 0; i < 4; i++)
      await f.call("/api/password/forgot", { email: owner });
    assert.equal(f.sent.length, 3);
    assert.equal((await f.login(owner, password)).status, 200);
  }));

const failures: {
  name: string;
  options: Options;
  google?: { tokenStatus?: number; gmailStatus?: number };
  logged: string;
}[] = [
  {
    name: "no stored mail token",
    options: { mail: "missing" },
    logged:
      "password_reset_request outcome=send_failed reason=no_mail_token cleanup=deleted sender=o***@example.com",
  },
  {
    name: "no Google client",
    options: { google: false },
    logged:
      "password_reset_request outcome=send_failed reason=not_configured cleanup=deleted sender=o***@example.com",
  },
  {
    name: "Gmail 500",
    options: {},
    google: { gmailStatus: 500 },
    logged:
      "password_reset_request outcome=send_failed reason=gmail_error status=500 cleanup=deleted sender=o***@example.com",
  },
  {
    name: "token endpoint 400",
    options: {},
    google: { tokenStatus: 400 },
    logged:
      "password_reset_request outcome=send_failed reason=token_refresh_failed status=400 code=invalid_grant cleanup=deleted sender=o***@example.com",
  },
];
test("a missing mail connection or a Gmail failure still answers neutrally, keeps no token and logs no account detail", async (t: TestContext) => {
  for (const failure of failures)
    await t.test(failure.name, (t) =>
      withFixture(failure.options, async (f) => {
        await f.account(owner, "student");
        Object.assign(f.google, failure.google);
        const error = t.mock.method(console, "error", () => undefined);
        const response = await f.call("/api/password/forgot", {
          email: owner,
        });
        assert.equal(response.status, 200);
        assert.equal(await response.text(), neutral);
        assert.deepEqual(await f.rows(), []);
        const logged = error.mock.calls.map((call) =>
          call.arguments.map(String).join(" "),
        );
        assert.deepEqual(logged, [failure.logged]);
        for (const line of logged) {
          assert.equal(line.includes(owner), false);
          assert.equal(line.includes("#/reset"), false);
        }
        if (failure.google?.gmailStatus) {
          assert.equal(f.sent.length, 1);
          const token = tokenOf(f.sent[0] ?? "");
          for (const line of logged) assert.equal(line.includes(token), false);
          const reset = await f.call("/api/password/reset", {
            token,
            password: "a-brand-new-password",
          });
          assert.equal(reset.status, 400);
        } else assert.deepEqual(f.sent, []);
      }),
    );
});

const sender = "o***@example.com";
const tooMany = JSON.stringify({
  error: "Too many attempts. Try again in 15 minutes.",
});
const forbidden = JSON.stringify({
  error: "This request did not originate from Bună.",
});
const invalidRequest = JSON.stringify({
  error: "Invalid request. Check the fields and try again.",
});
const gmailDenied = {
  error: {
    code: 403,
    message: "Request had insufficient authentication scopes.",
    errors: [
      {
        message: "Insufficient Permission",
        domain: "global",
        reason: "insufficientPermissions",
      },
    ],
    status: "PERMISSION_DENIED",
  },
};
type Outcome = {
  name: string;
  options?: Options;
  google?: Partial<Fixture["google"]>;
  before?: (f: Fixture, t: TestContext) => Promise<void> | void;
  email?: string;
  raw?: string;
  origin?: string | null;
  status: number;
  body: string;
  stream: "log" | "error";
  line: string;
  /** Gmail may have the mail, so its link stays valid. */
  kept?: true;
};
/** Secrets a hostile Google body could echo back as an error code. */
const credentialLeaks = [
  { name: "the requested email", value: () => "Owner@Example.COM" },
  { name: "its local part", value: () => "owner" },
  { name: "the refresh token", value: (f: Fixture) => f.refreshToken },
  { name: "the access token", value: (f: Fixture) => f.accessToken },
];
const mailLeaks = [
  { name: "the reset token", value: (mime: string) => tokenOf(mime) },
  { name: "its digest", value: (mime: string) => digest(tokenOf(mime)) },
  { name: "the reset link", value: (mime: string) => link(mime) },
];
/** Every secret, read once the reset mail has been sent. */
const leaks = [
  ...credentialLeaks.map((leak) => ({
    name: leak.name,
    value: (f: Fixture) => leak.value(f),
  })),
  ...mailLeaks.map((leak) => ({
    name: leak.name,
    value: (f: Fixture) => leak.value(f.sent.at(-1) ?? ""),
  })),
];
const outcomes: Outcome[] = [
  {
    name: "no_match",
    email: "nobody@example.com",
    status: 200,
    body: neutral,
    stream: "log",
    line: "password_reset_request outcome=no_match",
  },
  {
    name: "sent",
    status: 200,
    body: neutral,
    stream: "log",
    line: `password_reset_request outcome=sent sender=${sender}`,
  },
  {
    name: "rate_limited scope=email",
    async before(f) {
      for (let i = 0; i < 3; i++)
        await f.call("/api/password/forgot", { email: owner });
    },
    status: 200,
    body: neutral,
    stream: "log",
    line: "password_reset_request outcome=rate_limited scope=email",
  },
  {
    name: "rate_limited scope=ip",
    async before(f) {
      for (let i = 0; i < 20; i++) await f.login(owner, "wrong-password-x");
    },
    status: 429,
    body: tooMany,
    stream: "log",
    line: "password_reset_request outcome=rate_limited scope=ip",
  },
  {
    name: "forbidden_origin (a foreign origin)",
    origin: "https://evil.example",
    status: 403,
    body: forbidden,
    stream: "log",
    line: "password_reset_request outcome=forbidden_origin",
  },
  {
    name: "forbidden_origin (no origin)",
    origin: null,
    status: 403,
    body: forbidden,
    stream: "log",
    line: "password_reset_request outcome=forbidden_origin",
  },
  {
    name: "invalid_input (a malformed email)",
    email: "not-an-email",
    status: 400,
    body: invalidRequest,
    stream: "log",
    line: "password_reset_request outcome=invalid_input",
  },
  {
    name: "invalid_input (unparseable JSON)",
    raw: "{",
    status: 400,
    body: JSON.stringify({ error: "Invalid JSON." }),
    stream: "log",
    line: "password_reset_request outcome=invalid_input",
  },
  {
    name: "send_failed reason=no_mail_token",
    options: { mail: "missing" },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=no_mail_token cleanup=deleted sender=${sender}`,
  },
  {
    name: "send_failed reason=no_mail_token (undecryptable)",
    async before(f) {
      await f.app.store.setSecret(`google-mail-refresh:${owner}`, "garbage");
    },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=no_mail_token cleanup=deleted sender=${sender}`,
  },
  {
    name: "send_failed reason=not_configured",
    options: { google: false },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=not_configured cleanup=deleted sender=${sender}`,
  },
  {
    name: "send_failed reason=not_configured without OWNER_EMAIL",
    options: { ownerEmail: null },
    status: 200,
    body: neutral,
    stream: "error",
    line: "password_reset_request outcome=send_failed reason=not_configured cleanup=deleted",
  },
  {
    name: "send_failed reason=token_refresh_failed",
    google: {
      tokenStatus: 400,
      tokenBody: {
        error: "invalid_grant",
        error_description: "Token has been expired or revoked.",
      },
    },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=token_refresh_failed status=400 code=invalid_grant cleanup=deleted sender=${sender}`,
  },
  {
    name: "send_failed reason=gmail_error",
    google: { gmailStatus: 403, gmailBody: gmailDenied },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=gmail_error status=403 code=PERMISSION_DENIED gmail_reason=insufficientPermissions cleanup=deleted sender=${sender}`,
  },
  {
    name: "send_failed reason=gmail_error with only a numeric code",
    google: { gmailStatus: 429, gmailBody: { error: { code: 429 } } },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=gmail_error status=429 code=429 cleanup=deleted sender=${sender}`,
  },
  {
    name: "send_failed reason=unconfirmed",
    google: { gmailStatus: 200, gmailBody: { labelIds: ["SENT"] } },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=unconfirmed cleanup=kept sender=${sender}`,
    kept: true,
  },
  {
    name: "send_failed reason=unconfirmed (an empty message id)",
    google: { gmailStatus: 200, gmailBody: { id: "" } },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=unconfirmed cleanup=kept sender=${sender}`,
    kept: true,
  },
  {
    name: "send_failed reason=timed_out stage=send",
    options: { floor: 300 },
    google: { gmailDelayMs: 5000 },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=timed_out stage=send cleanup=kept sender=${sender}`,
    kept: true,
  },
  {
    name: "send_failed reason=timed_out stage=token",
    options: { floor: 300 },
    google: { tokenDelayMs: 5000 },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=timed_out stage=token cleanup=deleted sender=${sender}`,
  },
  {
    name: "send_failed reason=timed_out stage=token on a slow OAuth answer body",
    options: { floor: 300 },
    before(f) {
      const stub = f.app.calendar.fetch;
      f.app.calendar.fetch = async (url, init) => {
        if (url !== tokenEndpoint) return stub(url, init);
        const signal = init?.signal;
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode("{"));
              signal?.addEventListener("abort", () =>
                controller.error(signal.reason),
              );
            },
          }),
          { status: 200 },
        );
      };
    },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=timed_out stage=token cleanup=deleted sender=${sender}`,
  },
  {
    name: "send_failed reason=gmail_error on a stalled Gmail refusal body",
    options: { floor: 300 },
    google: { gmailStatus: 403, refusalBodyDelayMs: 3000 },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=gmail_error status=403 cleanup=deleted sender=${sender}`,
  },
  {
    name: "send_failed reason=token_refresh_failed on a stalled OAuth refusal body",
    options: { floor: 300 },
    google: { tokenStatus: 400, refusalBodyDelayMs: 3000 },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=token_refresh_failed status=400 cleanup=deleted sender=${sender}`,
  },
  {
    name: "send_failed reason=network",
    before(f, t) {
      // Drive the real Calendar.fetch wrapper; only Google hosts fail.
      Reflect.deleteProperty(f.app.calendar, "fetch");
      const real = globalThis.fetch;
      t.mock.method(
        globalThis,
        "fetch",
        (input: string | URL | Request, init?: RequestInit) =>
          String(input).includes("googleapis.com")
            ? Promise.reject(new TypeError("fetch failed"))
            : real(input, init),
      );
    },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=network stage=token cleanup=deleted sender=${sender}`,
  },
  {
    name: "send_failed reason=network stage=send",
    before(f, t) {
      // Drive the real Calendar.fetch wrapper; only the Gmail send fails.
      const stub = f.app.calendar.fetch;
      Reflect.deleteProperty(f.app.calendar, "fetch");
      const real = globalThis.fetch;
      t.mock.method(
        globalThis,
        "fetch",
        (input: string | URL | Request, init?: RequestInit) =>
          String(input) === gmailSend
            ? Promise.reject(new TypeError("fetch failed"))
            : String(input) === tokenEndpoint
              ? stub(String(input), init)
              : real(input, init),
      );
    },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=network stage=send cleanup=kept sender=${sender}`,
    kept: true,
  },
  {
    name: "send_failed drops Google values outside the known codes",
    google: {
      gmailStatus: 400,
      gmailBody: {
        error: {
          status: `BAD STATUS\nx=y bearer=${"z".repeat(80)}`,
          errors: [{ reason: "a b\r\nc" }],
        },
      },
    },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=gmail_error status=400 cleanup=deleted sender=${sender}`,
  },
  ...credentialLeaks.map((leak): Outcome => ({
    name: `send_failed drops ${leak.name} from an OAuth refusal`,
    before(f) {
      f.google.tokenStatus = 400;
      f.google.tokenBody = { error: leak.value(f) };
    },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=token_refresh_failed status=400 cleanup=deleted sender=${sender}`,
  })),
  ...leaks.map((leak): Outcome => ({
    name: `send_failed drops ${leak.name} from a Gmail refusal`,
    before(f) {
      const stub = f.app.calendar.fetch;
      f.app.calendar.fetch = async (url, init) => {
        const response = await stub(url, init);
        if (url !== gmailSend) return response;
        const value = leak.value(f);
        return Response.json(
          { error: { status: value, errors: [{ reason: value }] } },
          { status: 400 },
        );
      };
    },
    status: 200,
    body: neutral,
    stream: "error",
    line: `password_reset_request outcome=send_failed reason=gmail_error status=400 cleanup=deleted sender=${sender}`,
  })),
  {
    name: "error",
    before(f, t) {
      t.mock.method(f.app.store, "createPasswordReset", async () => {
        const failure = new Error(`no row for ${owner}`);
        failure.name = "DatabaseError";
        throw failure;
      });
    },
    status: 200,
    body: neutral,
    stream: "error",
    line: "password_reset_request outcome=error reason=DatabaseError",
  },
  {
    name: "error after the token was created",
    google: { tokenBody: { token_type: "Bearer" } },
    status: 200,
    body: neutral,
    stream: "error",
    line: "password_reset_request outcome=error reason=ZodError cleanup=deleted",
  },
  {
    name: "error drops an error name outside the known ones",
    before(f, t) {
      t.mock.method(f.app.store, "createPasswordReset", async () => {
        const failure = new Error("boom");
        failure.name = `Database Error\nx=y ${"z".repeat(80)}`;
        throw failure;
      });
    },
    status: 200,
    body: neutral,
    stream: "error",
    line: "password_reset_request outcome=error reason=unknown",
  },
  ...leaks.map((leak): Outcome => ({
    name: `error drops ${leak.name} from an error name`,
    before(f) {
      const stub = f.app.calendar.fetch;
      f.app.calendar.fetch = async (url, init) => {
        const response = await stub(url, init);
        if (url !== gmailSend) return response;
        const failure = new Error("boom");
        failure.name = leak.value(f);
        throw failure;
      };
    },
    status: 200,
    body: neutral,
    stream: "error",
    line: "password_reset_request outcome=error reason=unknown cleanup=deleted",
  })),
];
const answerHeaders = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "content-security-policy":
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "content-type": "application/json; charset=utf-8",
  connection: "keep-alive",
  "keep-alive": "timeout=5",
  "transfer-encoding": "chunked",
};
test("every forgot request logs exactly one outcome line and answers as before", async (t: TestContext) => {
  for (const outcome of outcomes)
    await t.test(outcome.name, (t) =>
      withFixture(outcome.options ?? {}, async (f) => {
        const actor = await f.account(owner, "student");
        Object.assign(f.google, outcome.google);
        await outcome.before?.(f, t);
        const log = t.mock.method(console, "log", () => undefined);
        const error = t.mock.method(console, "error", () => undefined);
        const email = outcome.email ?? "Owner@Example.COM";
        const started = performance.now();
        const response = await f.call(
          "/api/password/forgot",
          { email },
          { raw: outcome.raw, origin: outcome.origin },
        );
        assert.equal(response.status, outcome.status);
        assert.equal(await response.text(), outcome.body);
        const floor = outcome.options?.floor;
        if (floor) {
          const elapsed = performance.now() - started;
          assert.ok(elapsed >= floor, "answered before the floor");
          assert.ok(elapsed < floor + 200, `took ${Math.round(elapsed)} ms`);
        }
        const headers = Object.fromEntries(response.headers);
        delete headers.date;
        assert.deepEqual(headers, answerHeaders);
        const lines = (stream: typeof log) =>
          stream.mock.calls.map((call) => call.arguments.map(String).join(" "));
        const logged = { log: lines(log), error: lines(error) };
        log.mock.restore();
        error.mock.restore();
        assert.deepEqual(logged, {
          log: outcome.stream === "log" ? [outcome.line] : [],
          error: outcome.stream === "error" ? [outcome.line] : [],
        });
        if (outcome.stream === "error")
          assert.equal(
            (await f.rows()).length,
            outcome.kept ? 1 : 0,
            outcome.kept
              ? "a link Gmail may have is kept"
              : "an unsent link is kept",
          );

        const output = [...logged.log, ...logged.error].join("\n");
        // users is keyed by email, so the whole row covers the account id.
        const user = z
          .record(z.string(), z.string())
          .parse(
            (
              await f.app.store.db.query("SELECT * FROM users WHERE email=$1", [
                owner,
              ])
            ).rows[0],
          );
        const secrets = [
          email,
          email.split("@")[0],
          "owner",
          actor.name,
          ...Object.values(user),
          f.refreshToken,
          f.accessToken,
          f.storedRefresh,
          "#/reset",
          "token=",
          "Token has been expired",
          "insufficient authentication",
        ].filter(Boolean);
        for (const mime of f.sent) {
          const token = tokenOf(mime);
          secrets.push(token, digest(token), link(mime));
        }
        for (const secret of secrets)
          assert.equal(
            output.toLowerCase().includes(secret.toLowerCase()),
            false,
            `the log carries ${secret}`,
          );
      }),
    );
});
