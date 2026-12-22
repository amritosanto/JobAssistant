// Keep account details and upstream error text on the server. A status check
// reads the daily counter only and never generates a model completion.
export type Quota = { remaining: number; limit: number; resetAt: number };
export type ProviderError = {
  code?: number | string;
  message?: string;
  metadata?: {
    headers?: Record<string, unknown>;
    provider_name?: string;
    provider_code?: unknown;
  };
};
const nextDay = (now: number) => (Math.floor(now / 86400000) + 1) * 86400000;
export async function readQuota(
  token: string,
  send: typeof fetch,
  signal: AbortSignal,
) {
  try {
    const res = await send("https://openrouter.ai/api/v1/key", {
      method: "GET",
      redirect: "error",
      signal:
        typeof AbortSignal.any === "function"
          ? AbortSignal.any([signal, AbortSignal.timeout(4500)])
          : AbortSignal.timeout(4500),
      headers: {
        Authorization: "Bearer " + token,
        "Cache-Control": "no-cache",
      },
    });
    if (!res.ok) return { status: res.status };
    const info = (await res.json()) as {
      data?: {
        free_model_daily_requests?: { limit: number; remaining: number };
      };
    };
    const q = info?.data?.free_model_daily_requests;
    if (
      q &&
      Number.isSafeInteger(q.limit) &&
      q.limit > 0 &&
      Number.isSafeInteger(q.remaining) &&
      q.remaining >= 0 &&
      q.remaining <= q.limit
    )
      return {
        status: 200,
        quota: {
          limit: q.limit,
          remaining: q.remaining,
          resetAt: nextDay(Date.now()),
        },
      };
  } catch {
    /* an unavailable quota API is not evidence of a depleted account */
  }
  return { status: 503 };
}
export function limits(
  code: number,
  headers: Headers,
  upstream: ProviderError | undefined,
  quota?: Quota,
  now = Date.now(),
) {
  const meta = upstream?.metadata;
  const get = (name: string) => {
    const value =
      headers.get(name) ??
      Object.entries(meta?.headers ?? {}).find(
        ([k]) => k.toLowerCase() === name.toLowerCase(),
      )?.[1];
    return typeof value === "string" || typeof value === "number"
      ? String(value).trim()
      : "";
  };
  const retry = get("retry-after");
  const until = /^\d+(\.\d+)?$/.test(retry)
    ? now + Math.ceil(Number(retry) * 1000)
    : Date.parse(retry);
  const raw = Number(get("x-ratelimit-reset"));
  const reset = raw < 1e11 ? raw * 1000 : raw;
  const expiry = [until, reset].filter(
    (t) => Number.isFinite(t) && t > now && t <= now + 7 * 86400000,
  );
  const cap = Number(get("x-ratelimit-limit"));
  const message = typeof upstream?.message === "string" ? upstream.message : "";
  const provider = !!(
    meta?.provider_code ||
    meta?.provider_name ||
    /\bupstream\b/i.test(message)
  );
  const daily =
    quota?.remaining === 0 ||
    (!quota &&
      !provider &&
      (cap === 50 ||
        cap === 1000 ||
        /free-models-per-day|free models per day|daily (?:free )?(?:request )?limit/i.test(
          message,
        )));
  const minute =
    !daily &&
    !provider &&
    (cap === 20 || /free-models-per-min|requests per minute/i.test(message));
  const kind = daily
    ? "daily"
    : minute
      ? "minute"
      : provider || code === 503
        ? "capacity"
        : "limited";
  const fallback = daily
    ? (quota?.resetAt ?? nextDay(now))
    : now + (minute ? 60000 : 20000);
  const retryAt = expiry.length
    ? Math.max(...expiry, daily && quota ? quota.resetAt : 0)
    : fallback;
  const retryAfter = Math.max(1, Math.ceil((retryAt - now) / 1000));
  const error = daily
    ? "OpenRouter’s daily free allowance is used up. All free models share this limit."
    : minute
      ? "OpenRouter’s per-minute limit was reached."
      : kind === "capacity"
        ? "The free providers are busy. Your next attempt will try other free models."
        : "OpenRouter temporarily limited this request. Your next attempt will try other free models.";
  return { kind, error, retryAfter, quota, alternate: !daily && !minute };
}
