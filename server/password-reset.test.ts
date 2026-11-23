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
};

async function fixture(options: Options = {}) {
  const dir = await mkdtemp(join(tmpdir(), "buna-reset-test-"));
  const config: Config = {
    origin: "http://127.0.0.1",
    allowedOrigins: ["http://127.0.0.1"],
    ownerEmail: owner,
    teacherEmail: teacher,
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
  if (options.mail !== "missing")
    await app.store.setSecret(
      `google-mail-refresh:${owner}`,
      app.calendar.encrypt("mail-refresh"),
    );
  const sent: string[] = [];
  const google = {
    tokenStatus: 200,
    gmailStatus: 200,
    tokenDelayMs: 0,
    gmailDelayMs: 0,
  };
  const wait = (ms: number, signal: AbortSignal | null | undefined) =>
    ms ? delay(ms, undefined, { signal: signal ?? undefined }) : undefined;
  app.calendar.fetch = async (url, init = {}) => {
    if (url === tokenEndpoint) await wait(google.tokenDelayMs, init.signal);
    if (url === gmailSend) await wait(google.gmailDelayMs, init.signal);
    if (url === tokenEndpoint)
      return Response.json(
        google.tokenStatus === 200
          ? { access_token: "access" }
          : { error: "invalid_grant" },
        { status: google.tokenStatus },
      );
    if (url === gmailSend) {
      const { raw } = z
        .object({ raw: z.string() })
        .parse(JSON.parse(String(init.body)));
      sent.push(Buffer.from(raw, "base64url").toString());
      return google.gmailStatus === 200
        ? Response.json({ id: `sent-${sent.length}` })
        : Response.json({ error: "down" }, { status: google.gmailStatus });
    }
    throw new Error(`Unexpected Google request ${url}`);
  };
  async function account(email: string, role: "student" | "teacher") {
    return app.store.claim(await app.store.invite(email, role), password);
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
    return (
      await app.store.db.query("SELECT hash,email,expires FROM password_resets")
    ).rows;
  }
  return {
    config,
    app,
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
        "password reset mail failed: timed-out",
        "password reset mail failed: timed-out",
        "password reset mail failed: send-failed",
      ],
    );
    assert.deepEqual(await f.rows(), [], "a timed-out send keeps no link");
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
    logged: "password reset mail failed: not-connected",
  },
  {
    name: "no Google client",
    options: { google: false },
    logged: "password reset mail failed: not-connected",
  },
  {
    name: "Gmail 500",
    options: {},
    google: { gmailStatus: 500 },
    logged: "password reset mail failed: send-failed",
  },
  {
    name: "token endpoint 400",
    options: {},
    google: { tokenStatus: 400 },
    logged: "password reset mail failed: send-failed",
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
