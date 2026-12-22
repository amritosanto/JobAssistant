// Server only. OpenRouter credentials never enter the app's local profile or page JS.
import { limits, readQuota, type ProviderError } from "./limits";
const models = [
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "z-ai/glm-5.3:free",
];
// A bounded second pool for the user's next attempt. No automatic resubmission.
const alternateModels = [
  "nvidia/nemotron-3.5-lightning:free",
  "google/gemma-4-26b-a4b-it:free",
  "prime-intellect/intellect-4:free",
];
const provider = "https://openrouter.ai";
const session = "__Host-ja-cloud";
const pending = "__Host-ja-connect";
const encoder = new TextEncoder();
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};
const cookies = (req: Request, name: string) =>
  req.headers
    .get("Cookie")
    ?.split(/;\s*/)
    .find((s) => s.startsWith(name + "="))
    ?.slice(name.length + 1);
const cookie = (name: string, s: string, seconds: number) =>
  name +
  "=" +
  s +
  "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" +
  seconds;
const respond = (
  obj: object,
  status = 200,
  extra: Record<string, string> = {},
) => Response.json(obj, { status, headers: { ...headers, ...extra } });
const fail = (error: string, status = 400) => respond({ error }, status);
const random = (count: number) => crypto.getRandomValues(new Uint8Array(count));
const base64url = (a: Uint8Array) =>
  btoa(Array.from(a, (n) => String.fromCharCode(n)).join(""))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const bytes = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );
async function seal(
  key: CryptoKey,
  scope: string,
  value: string,
  lifetime: number,
) {
  const iv = random(12);
  const data = encoder.encode(
    JSON.stringify([Date.now() + lifetime * 1000, value]),
  );
  const buf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(scope) },
    key,
    data,
  );
  return base64url(iv) + "." + base64url(new Uint8Array(buf));
}
async function unseal(key: CryptoKey, scope: string, token?: string) {
  if (!token || token.length > 3800) return "";
  try {
    const [iv, data] = token.split(".");
    const out = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes(iv), additionalData: encoder.encode(scope) },
      key,
      bytes(data),
    );
    const [expires, s] = JSON.parse(new TextDecoder().decode(out));
    return expires > Date.now() && typeof s === "string" ? s : "";
  } catch {
    return "";
  }
}
function finished(ok: boolean) {
  const text = ok ? "Cloud AI connected" : "Connection incomplete";
  const detail = ok
    ? "Return to the JobAssistant tab to continue. This tab can be closed."
    : "No new connection was saved. Return to JobAssistant and try connecting again. Allow cookies and finish authorization in the same browser.";
  return new Response(
    '<!doctype html><html lang="en"><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><title>JobAssistant</title><style>body{font:16px/1.55 system-ui;color:#212137;background:#f6f5fc;margin:12vh auto;padding:20px;max-width:460px}main{background:white;padding:32px;border:1px solid #e4dff4;border-radius:20px}b,a{color:#6442d9}h1{font-size:24px}</style><main><b>JobAssistant</b><h1>' +
      text +
      "</h1><p>" +
      detail +
      '</p><a href="/">Open JobAssistant</a></main></html>',
    {
      headers: {
        ...headers,
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      },
    },
  );
}
const redirect = (location: string, setCookie: string) =>
  new Response(null, {
    status: 303,
    headers: { ...headers, Location: location, "Set-Cookie": setCookie },
  });
function friendly(code: number) {
  if (code === 401)
    return fail(
      "Reconnect OpenRouter to continue. Your connection expired or was revoked.",
      401,
    );
  if (code === 402)
    return fail(
      "OpenRouter declined this request because of an account or key restriction. Check your account or use local AI. Paid models are disabled.",
      402,
    );
  if (code === 403 || code === 404)
    return fail(
      "No free endpoint accepted this request. Check OpenRouter’s privacy settings or try local AI.",
      503,
    );
  if (code === 400 || code === 413)
    return fail(
      "The free model could not process this request. Try a shorter question.",
      400,
    );
  return fail(
    "Free providers are busy or unavailable. Retry later or choose a local model.",
    503,
  );
}
async function inference(req: Request, token: string, send: typeof fetch) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return fail("Expected JSON.", 415);
  if (Number(req.headers.get("content-length")) > 76000)
    return fail("Request too large.", 413);
  const raw = await req.text();
  if (raw.length > 47500) return fail("Request too large.", 413);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail("Invalid request.");
  }
  if (
    !body ||
    typeof body.system !== "string" ||
    typeof body.input !== "string" ||
    !body.input.trim() ||
    !body.system.trim() ||
    body.system.length > 2400 ||
    body.input.length > 32000 ||
    !Number.isInteger(body.limit) ||
    body.limit < 1 ||
    body.limit > 1600
  )
    return fail("Invalid or oversized AI request.");
  const fields = body.type === "batch";
  const request = {
    models: body.alternate === true ? alternateModels : models,
    provider: { max_price: { prompt: 0, completion: 0, request: 0 } },
    temperature: fields ? 0 : 0.25,
    reasoning: { effort: "none", exclude: true },
    max_tokens: Math.min(1600, Math.max(128, body.limit)),
    messages: [
      { role: "system", content: body.system },
      { role: "user", content: body.input },
    ],
    stream: false,
  };
  const res = await send(provider + "/api/v1/chat/completions", {
    method: "POST",
    redirect: "error",
    signal:
      typeof AbortSignal.any === "function"
        ? AbortSignal.any([req.signal, AbortSignal.timeout(50000)])
        : AbortSignal.timeout(50000),
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      "X-OpenRouter-Title": "JobAssistant",
    },
    body: JSON.stringify(request),
  });
  const result = (await res.json().catch(() => null)) as null | {
    model?: string;
    error?: ProviderError;
    choices?: { message?: { content?: unknown }; finish_reason?: string }[];
  };
  const code = res.ok ? Number(result?.error?.code) : res.status;
  if (code === 429 || code === 503) {
    const { quota } =
      code === 429
        ? await readQuota(token, send, req.signal)
        : { quota: undefined };
    const details = limits(code, res.headers, result?.error, quota);
    return respond(details, code, {
      "Retry-After": String(details.retryAfter),
    });
  }
  if (!res.ok || result?.error || !result) return friendly(code);

  const choice = result.choices?.[0],
    answer = choice?.message?.content;
  if (typeof answer !== "string" || !answer.trim())
    return fail(
      "The model returned no answer. Try again with a shorter question.",
      502,
    );
  if (fields && choice?.finish_reason === "length")
    return fail("Incomplete response. Try a smaller batch.", 502);
  return respond({
    answer: answer.trim().slice(0, 15000),
    model:
      typeof result.model === "string"
        ? result.model.slice(0, 120)
        : "Free cloud model",
    truncated: choice?.finish_reason === "length",
  });
}
export async function cloudService(
  req: Request,
  userId: string | undefined,
  secret: string | undefined,
  send: typeof fetch = fetch,
) {
  if (!userId) return fail("Sign in to JobAssistant first.", 401);
  const url = new URL(req.url),
    op = url.searchParams.get("op") || "status";
  const post = req.method === "POST";
  if (post && req.headers.get("origin") !== url.origin)
    return fail("This action must start in JobAssistant.", 403);
  if (post && op === "disconnect")
    return respond({ linked: false }, 200, {
      "Set-Cookie": cookie(session, "", 0),
    });
  if (!secret || !url.origin.startsWith("https://"))
    return fail(
      "Cloud AI is unavailable in this environment. You can still use local AI.",
      503,
    );
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      bytes(secret),
      "AES-GCM",
      false,
      ["encrypt", "decrypt"],
    );
    const scope = userId + "|" + url.origin;
    const connectScope = scope + "|authorization";
    if (post && op === "connect") {
      const state = base64url(random(24)),
        verifier = base64url(random(48));
      const challenge = base64url(
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", encoder.encode(verifier)),
        ),
      );
      const auth = new URL(provider + "/auth");
      auth.search = new URLSearchParams({
        callback_url: url.origin + "/api/cloud",
        state,
        code_challenge_method: "S256",
        code_challenge: challenge,
        key_label: "JobAssistant",
        expiration: "90-days",
      }).toString();
      return redirect(
        auth.href,
        cookie(
          pending,
          await seal(key, connectScope, state + ":" + verifier, 600),
          600,
        ),
      );
    }
    if (!post && (op === "return" || url.searchParams.has("code"))) {
      const finish = (ok: boolean, value = "") =>
        redirect(
          url.origin + "/api/cloud?op=" + (ok ? "connected" : "failed"),
          ok ? cookie(session, value, 90 * 86400) : cookie(pending, "", 0),
        );
      const [state, verifier] = (
        await unseal(key, connectScope, cookies(req, pending))
      ).split(":");
      const code = url.searchParams.get("code");
      if (
        !verifier ||
        !state ||
        state !== url.searchParams.get("state") ||
        !code ||
        code.length > 1800
      )
        return finish(false);
      try {
        const res = await send(provider + "/api/v1/auth/keys", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(15000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code,
            code_verifier: verifier,
            code_challenge_method: "S256",
          }),
        });
        if (!res.ok) return finish(false);
        const data = (await res.json()) as { key?: string };
        if (
          typeof data.key !== "string" ||
          data.key.length < 16 ||
          data.key.length > 512 ||
          /\s/.test(data.key)
        )
          return finish(false);
        return finish(true, await seal(key, scope, data.key, 90 * 86400));
      } catch {
        return finish(false);
      }
    }
    const token = await unseal(key, scope, cookies(req, session));
    if (!post && ["connected", "failed"].includes(op)) {
      const response = finished(op === "connected" && !!token);
      response.headers.set("Set-Cookie", cookie(pending, "", 0));
      return response;
    }
    if (!post && op === "status") return respond({ linked: !!token });
    if (!post && op === "quota") {
      if (!token)
        return fail("Connect OpenRouter before checking your allowance.", 401);
      const { quota, status } = await readQuota(token, send, req.signal);
      if (quota) return respond({ quota });
      if (status === 401) return friendly(401);
      return fail(
        "OpenRouter did not report a daily counter. You can still try cloud AI.",
        503,
      );
    }
    if (!post || op !== "answer") return fail("Unknown operation.", 404);
    if (!token) return fail("Connect OpenRouter before using cloud AI.", 401);
    return await inference(req, token, send);
  } catch (e) {
    return fail(
      e instanceof Error && e.name === "TimeoutError"
        ? "The provider took too long. Try again or switch to local AI."
        : "Could not reach the cloud model. Retry or choose a local model.",
      503,
    );
  }
}
