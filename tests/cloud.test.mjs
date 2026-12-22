import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { cloudService } from "../app/api/cloud/service.ts";
import { blank } from "../lib/core.ts";
import { cloudPrompt } from "../lib/assistant.ts";
import { classifyBatch, cloudEligible } from "../lib/extraction.ts";
import { analyze, plan } from "../lib/form-plan.ts";
import {
  refreshCloud,
  checkQuota,
  cloudSnapshot,
  currentModel,
  loadModel,
  infer,
  disconnectCloud,
  stopCloud,
  connecting,
} from "../lib/engine.ts";
const origin = "https://jobs.example.org";
const key = randomBytes(32).toString("base64url"),
  token = "fixture-" + randomBytes(24).toString("hex");
const request = (op, cookie = "", post = false, body, site = origin) =>
  new Request(origin + "/api/cloud?op=" + op, {
    method: post ? "POST" : "GET",
    headers: { origin: site, cookie, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
const handle = (req, send) => cloudService(req, "owner", key, send);
const cookie = (r) => r.headers.get("Set-Cookie").split(";")[0];
const start = async () => {
  const r = await handle(request("connect", "", true));
  assert.equal(r.status, 303);
  const url = new URL(r.headers.get("Location"));
  assert.equal(url.origin, "https://openrouter.ai");
  assert.equal(url.searchParams.get("callback_url"), origin + "/api/cloud");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.match(
    r.headers.get("Set-Cookie"),
    /HttpOnly; Secure; SameSite=Lax; Max-Age=600/,
  );
  return {
    pending: cookie(r),
    state: url.searchParams.get("state"),
    challenge: url.searchParams.get("code_challenge"),
  };
};
async function connected() {
  const { pending, state, challenge } = await start();
  let exchange;
  const r = await handle(
    new Request(origin + "/api/cloud?code=abc&state=" + state, {
      headers: { cookie: pending },
    }),
    async (url, opts) => {
      exchange = [url, JSON.parse(opts.body)];
      return Response.json({ key: token });
    },
  );
  assert.equal(r.headers.get("Location"), origin + "/api/cloud?op=connected");
  assert.equal(exchange[0], "https://openrouter.ai/api/v1/auth/keys");
  assert.equal(exchange[1].code, "abc");
  assert.equal(
    createHash("sha256").update(exchange[1].code_verifier).digest("base64url"),
    challenge,
  );
  assert.ok(!cookie(r).includes(token));
  assert.match(r.headers.get("Set-Cookie"), /HttpOnly; Secure; SameSite=Lax/);
  return cookie(r);
}
test("Only a signed-in same-origin requester can connect, and missing config fails closed", async () => {
  const r = request("connect", "", true);
  assert.equal((await cloudService(r, undefined, key)).status, 401);
  assert.equal((await cloudService(r, "owner", undefined)).status, 503);
  assert.equal(
    (await handle(request("connect", "", true, null, "https://other.example")))
      .status,
    403,
  );
  assert.equal((await handle(request("answer", "", true))).status, 401);
  const { pending } = await start();
  let sent = false;
  const bad = await handle(
    request("return&code=a&state=bad", pending),
    async () => {
      sent = true;
    },
  );
  assert.equal(sent, false);
  assert.match(bad.headers.get("Location"), /failed$/);
});
test("OAuth session uses PKCE, is bound to this user and rejects modified or expired cookies", async (t) => {
  const session = await connected();
  const check = async (c, user = "owner") =>
    (await cloudService(request("status", c), user, key)).json();
  assert.deepEqual(await check(session), { linked: true });
  assert.deepEqual(await check(session, "another-user"), { linked: false });
  assert.deepEqual(await check(session.slice(0, -4) + "XXXX"), {
    linked: false,
  });
  const done = await handle(request("connected", session));
  assert.match(await done.text(), /Cloud AI connected/);
  assert.match(done.headers.get("Set-Cookie"), /__Host-ja-connect=.*Max-Age=0/);
  const out = await handle(request("disconnect", session, true));
  assert.match(out.headers.get("Set-Cookie"), /__Host-ja-cloud=.*Max-Age=0/);
  const then = Date.now() + 91 * 86400000;
  t.mock.method(Date, "now", () => then);
  assert.deepEqual(await check(session), { linked: false });
});
const payload = {
  input: "Draft a reply",
  system: "Help",
  limit: 320,
  model: "paid-model",
  provider: { max_price: { prompt: 5 } },
  url: "https://example.org",
};
test("A single request can use only the server free list with zero pricing and returns the actual model", async () => {
  const session = await connected();
  let details;
  const r = await handle(
    request("answer", session, true, payload),
    async (url, opts) => {
      details = { url, opts, body: JSON.parse(opts.body) };
      return Response.json({
        model: "test-provider",
        choices: [{ message: { content: " A draft. " } }],
      });
    },
  );
  assert.equal(details.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(details.opts.headers.Authorization, "Bearer " + token);
  assert.deepEqual(details.body.provider.max_price, {
    prompt: 0,
    completion: 0,
    request: 0,
  });
  assert.equal(details.body.models[0], "google/gemma-4-31b-it:free");
  assert.ok(details.body.models.every((m) => m.endsWith(":free")));
  assert.equal(details.body.model, undefined);
  assert.match(r.headers.get("Cache-Control"), /no-store/);
  assert.deepEqual(await r.json(), {
    answer: "A draft.",
    model: "test-provider",
    truncated: false,
  });
});
test("Quota, authorization, malformed batches and invalid requests never trigger paid retries or echo provider errors", async () => {
  const session = await connected();
  let count = 0;
  const ask = (body, res) =>
    handle(request("answer", session, true, body), async (url) => {
      if (url.endsWith("/key")) return Response.json({ data: {} });
      count++;
      return res;
    });
  for (const code of [401, 402, 429, 503]) {
    const r = await ask(payload, new Response(token, { status: code }));
    assert.equal(r.status, code);
    assert.ok(!(await r.text()).includes(token));
  }
  assert.equal(
    (
      await ask(
        { ...payload, type: "batch" },
        Response.json({
          choices: [{ message: { content: "[" }, finish_reason: "length" }],
        }),
      )
    ).status,
    502,
  );
  assert.equal((await ask({ ...payload, limit: 90000 })).status, 400);
  assert.equal(
    (await ask({ ...payload, input: "x".repeat(32001) })).status,
    400,
  );
  assert.equal(count, 5);
});
test("Chat sends the current question only by default, with explicit career context and no earlier chat or contact details", () => {
  const v = blank();
  v.master =
    "Name Private\nperson@example.org\nDeveloped a Python package for analytics.";
  v.chat = [{ q: "past chat", a: "private answer" }];
  v.facts = [
    { label: "Email", value: "person@example.org" },
    { label: "Passport", value: "AB0123456" },
  ];
  const job = {
    id: "a",
    title: "Intern",
    company: "Example",
    skills: ["Python"],
  };
  const c = { v, all: [job], ordered: [job], page: 0, queue: [], due: [] };
  assert.equal(cloudPrompt("Advice?", c, "a"), "User task\nAdvice?");
  const ctx = cloudPrompt("Advice?", c, "a", true);
  assert.match(ctx, /Python package/);
  assert.doesNotMatch(ctx, /Name Private|@|past chat|private answer|AB0123456/);
});
test("Document batches refuse sensitive rows and misaligned results, and cannot change source values", async () => {
  const row = {
    value: "Built a team project",
    label: "Unsorted",
    tag: "Unsorted",
    uncertain: true,
  };
  for (const value of [
    "user@example.org",
    "Passport ID",
    "https://example.org",
    "+91 11111 11111",
  ])
    assert.equal(cloudEligible({ ...row, value }), false);
  let calls = 0;
  const labels = await classifyBatch([row, row], async (sys, input) => {
    calls++;
    assert.deepEqual(JSON.parse(input), [row.value, row.value]);
    return '["Projects","Fake category"]';
  });
  assert.deepEqual(labels, ["Projects", "Other"]);
  assert.equal(calls, 1);
  await assert.rejects(classifyBatch([row, row], async () => '["Education"]'));
  await assert.rejects(
    classifyBatch([{ ...row, label: "Email" }], async () => ""),
  );
  assert.equal(row.value, "Built a team project");
});
test("A single form request combines matching and evidence ranking while preserving manual review", async () => {
  const profile = {
    facts: [
      { label: "Email", value: "student@example.org" },
      { label: "University", value: "Sample college" },
      { label: "Projects", value: "Developed a Python library." },
    ],
    skills: [],
  };
  const job = { title: "Intern", skills: ["Python"], company: "Example" };
  const rows = plan(
    ["Where do you study?", "Describe your project", "Unrecognized field"].map(
      (label, i) => ({
        label,
        id: "q" + i,
        type: i === 1 ? "textarea" : "text",
        options: [],
        limit: 1000,
      }),
    ),
    profile,
  );
  let calls = 0;
  const out = await analyze(
    rows,
    profile,
    job,
    "Contact\nstudent@example.org",
    async (sys, input) => {
      calls++;
      assert.doesNotMatch(input, /student@example|Sample college/);
      assert.equal(JSON.parse(input).length, 3);
      return '["University","Invented","1"]';
    },
    () => {},
    () => true,
    true,
  );
  assert.equal(calls, 1);
  assert.deepEqual(
    out.map((x) => x.value),
    ["Sample college", "I developed a Python library.", ""],
  );
  assert.ok(out.every((x) => !x.selected));
});
test("Connected chat uses the site endpoint without a local worker and supports stopping or disconnecting", async (t) => {
  const previous = globalThis.window;
  globalThis.window = globalThis;
  t.after(() => {
    globalThis.window = previous;
  });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, options) => {
    calls.push(path);
    if (path.endsWith("status")) return Response.json({ linked: true });
    if (path.endsWith("disconnect")) return Response.json({ linked: false });
    if (JSON.parse(options.body).input === "stop")
      return new Promise((_, reject) =>
        options.signal.addEventListener("abort", () =>
          reject(new Error("stop")),
        ),
      );
    return Response.json({ answer: "Try this", model: "model name" });
  });
  connecting();
  await refreshCloud();
  assert.equal(currentModel(), "cloud");
  await loadModel(() => {}, "cloud");
  assert.equal(await infer("help", "write", 200), "Try this");
  assert.equal(cloudSnapshot().model, "model name");
  const pending = infer("help", "stop", 200);
  stopCloud();
  await assert.rejects(pending, /stopped/);
  await disconnectCloud();
  assert.equal(currentModel(), undefined);
  assert.ok(!cloudSnapshot().linked);
  assert.ok(calls.every((c) => c.startsWith("/api/cloud?op=")));
});

import { limits } from "../app/api/cloud/limits.ts";
const quotaReply = (remaining) =>
  Response.json({
    data: {
      label: token,
      limit_remaining: 0,
      free_model_daily_requests: { used: 50 - remaining, remaining, limit: 50 },
    },
  });
test("Daily counter uses only the authenticated key endpoint, hides billing and ignores a missing counter", async () => {
  const session = await connected();
  let calls = 0;
  const get = async (auth, reply) =>
    handle(request("quota", auth), async (url, opts) => {
      calls++;
      assert.equal(url, "https://openrouter.ai/api/v1/key");
      assert.equal(opts.headers.Authorization, "Bearer " + token);
      assert.equal(opts.body, undefined);
      return reply;
    });
  assert.equal((await get("", quotaReply(47))).status, 401);
  const r = await get(session, quotaReply(47));
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.quota.remaining, 47);
  assert.equal(body.quota.limit, 50);
  assert.equal(new Date(body.quota.resetAt).getUTCHours(), 0);
  assert.ok(!JSON.stringify(body).includes(token));
  assert.equal(
    (await get(session, Response.json({ data: { limit_remaining: 0 } })))
      .status,
    503,
  );
  assert.equal(calls, 2);
});
test("OpenRouter throttles respect actual reset headers and account-wide quota without replaying the prompt", async () => {
  const session = await connected();
  let completions = 0,
    checks = 0;
  const ask = async (remaining, headers, meta = {}) =>
    handle(request("answer", session, true, payload), async (url) => {
      if (url.endsWith("/key")) {
        checks++;
        return quotaReply(remaining);
      }
      completions++;
      return Response.json(
        { error: { code: 429, message: token, metadata: meta } },
        { status: 429, headers },
      );
    });
  const daily = await (await ask(0, {})).json();
  assert.equal(daily.kind, "daily");
  assert.equal(daily.alternate, false);
  assert.equal(daily.quota.remaining, 0);
  assert.ok(daily.retryAfter > 0 && daily.retryAfter <= 86400);
  const minute = await ask(37, {
    "x-ratelimit-limit": "20",
    "x-ratelimit-reset": String(Date.now() + 44000),
  });
  assert.ok(Number(minute.headers.get("Retry-After")) >= 43);
  assert.equal((await minute.json()).kind, "minute");
  const busy = await ask(
    36,
    { "retry-after": "90" },
    { provider_code: 429, raw: token },
  );
  const data = await busy.json();
  assert.equal(data.kind, "capacity");
  assert.equal(data.retryAfter, 90);
  assert.equal(data.alternate, true);
  assert.ok(!JSON.stringify(data).includes(token));
  assert.equal(completions, 3);
  assert.equal(checks, 3);
});
test("Rate limits in a 200 body respect metadata headers even if quota reporting is unavailable", async () => {
  const session = await connected();
  const reset = Date.now() + 120000;
  const r = await handle(
    request("answer", session, true, payload),
    async (url) =>
      url.endsWith("/key")
        ? new Response(null, { status: 503 })
        : Response.json({
            error: {
              code: 429,
              metadata: {
                headers: {
                  "X-RateLimit-Limit": "50",
                  "X-RateLimit-Reset": String(reset),
                },
              },
            },
          }),
  );
  assert.equal(r.status, 429);
  const result = await r.json();
  assert.equal(result.kind, "daily");
  assert.ok(result.retryAfter >= 119);
  assert.equal(result.quota, undefined);
  assert.equal(limits(429, new Headers(), null).kind, "limited");
  assert.equal(
    limits(503, new Headers({ "Retry-After": "45" }), null).retryAfter,
    45,
  );
});
test("A second user-requested attempt uses a disjoint zero-cost model pool and cannot override pricing", async () => {
  const session = await connected(),
    bodies = [];
  for (const alternate of [false, true]) {
    const r = await handle(
      request("answer", session, true, { ...payload, alternate }),
      async (url, options) => {
        bodies.push(JSON.parse(options.body));
        return Response.json({ choices: [{ message: { content: "OK" } }] });
      },
    );
    assert.equal(r.status, 200);
  }
  assert.equal(bodies.length, 2);
  assert.equal(new Set(bodies.flatMap((b) => b.models)).size, 6);
  assert.ok(
    bodies.every(
      (b) =>
        b.models.every((m) => m.endsWith(":free")) &&
        Object.values(b.provider.max_price).every((n) => n === 0),
    ),
  );
});
test("Client pauses across tools, keeps the connection and changes pools only on the next explicit request", async (t) => {
  const previous = globalThis.window;
  globalThis.window = globalThis;
  t.after(async () => {
    await disconnectCloud();
    globalThis.window = previous;
  });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (path.endsWith("status")) return Response.json({ linked: true });
    if (path.endsWith("disconnect")) return Response.json({ linked: false });
    if (path.endsWith("quota"))
      return Response.json({
        quota: { remaining: 18, limit: 50, resetAt: Date.now() + 90000 },
      });
    calls.push(JSON.parse(options.body));
    if (calls.length === 1)
      return Response.json(
        { error: "Free providers busy.", retryAfter: 1, alternate: true },
        { status: 429 },
      );
    return Response.json({ answer: "Recovered", model: "Free alternate" });
  });
  connecting();
  await refreshCloud();
  await checkQuota();
  assert.equal(cloudSnapshot().quota.remaining, 18);
  await assert.rejects(infer("help", "one", 200), /Retry after/);
  assert.ok(cloudSnapshot().alternate);
  assert.equal(currentModel(), "cloud");
  await assert.rejects(infer("help", "two", 200), /Retry after/);
  assert.equal(calls.length, 1);
  await new Promise((resolve) => setTimeout(resolve, 1050));
  assert.equal(calls.length, 1);
  assert.equal(await infer("help", "one", 200), "Recovered");
  assert.equal(calls[1].alternate, true);
  assert.equal(cloudSnapshot().alternate, false);
});
