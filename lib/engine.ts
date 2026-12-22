import { helpPrompt } from "./core";
export const models = {
  cloud: "cloud",
  standard: "Qwen2.5-1.5B-Instruct-q4f32_1-MLC",
  plus: "Qwen2.5-3B-Instruct-q4f32_1-MLC",
  large: "Qwen2.5-7B-Instruct-q4f16_1-MLC",
  lite: "Qwen2.5-0.5B-Instruct-q4f32_1-MLC",
  cpu: "cpu",
};
export type ModelSize = keyof typeof models;
export const modelNames: Record<ModelSize, string> = {
  cloud: "Cloud AI · Gemma 4",
  standard: "Qwen2.5 1.5B · Balanced GPU",
  plus: "Qwen2.5 3B · Enhanced GPU",
  large: "Qwen2.5 7B · High-memory GPU",
  lite: "Qwen2.5 0.5B · Light GPU",
  cpu: "Qwen2.5 0.5B · CPU",
};
export const storageNotes: Record<ModelSize, string> = {
  cloud: "Runs online without a download or a local GPU.",
  standard:
    "About 1 GB to download. Requires WebGPU. Recommended for most laptops.",
  plus: "About 2 GB to download. Requires WebGPU. Useful for writing and analysis.",
  large:
    "Several GB to download. Use a dedicated GPU with at least 8 GB of memory and shader-f16.",
  lite: "Several hundred MB to download. For lower-memory WebGPU devices.",
  cpu: "About 512 MB to download. Slower, works without WebGPU.",
};
let worker: Worker | undefined, selected: ModelSize | undefined;
let loading: Promise<void> | undefined;
let progress: (msg: string) => void = () => {};
let seq = 0;
const calls = new Map<
  number,
  { resolve: (s: string) => void; reject: (e: Error) => void; timer: number }
>();
export const currentModel = () => selected;
export function resetModel(reason: string) {
  stopCloud();
  worker?.terminate();
  worker = undefined;
  selected = undefined;
  for (const item of calls.values()) {
    clearTimeout(item.timer);
    item.reject(new Error(reason));
  }
  calls.clear();
  updateCloud({});
}
function rpc(args: Record<string, unknown>, timeout: number) {
  return new Promise<string>((resolve, reject) => {
    if (!worker) {
      reject(Error("Start a local model first."));
      return;
    }
    const id = ++seq;
    const timer = window.setTimeout(
      () => resetModel("Local model timed out. Retry with a smaller model."),
      timeout,
    );
    calls.set(id, { resolve, reject, timer });
    worker.postMessage({ ...args, id });
  });
}
export async function loadModel(
  status: (msg: string) => void,
  size: ModelSize = "standard",
) {
  if (selected === size && (worker || (size === "cloud" && state.linked)))
    return;
  if (loading) throw Error("Another model is loading. Wait for it to finish.");
  if (size === "cloud") {
    if (!state.linked) await refreshCloud();
    if (!state.linked) throw Error(state.notice || "Connect OpenRouter first.");
    activateCloud();
    return;
  }
  window.clearInterval(poll);
  updateCloud({ connecting: false });
  remember("local");
  resetModel("Switching model.");
  progress = status;
  status("Preparing local model…");
  const active = new Worker("/engine/assistant-worker.js", { type: "module" });
  worker = active;
  active.onmessage = ({ data }) => {
    if (data.status) {
      progress(data.status);
      return;
    }
    const item = calls.get(data.id);
    if (!item) return;
    calls.delete(data.id);
    clearTimeout(item.timer);
    if (data.error) item.reject(Error(data.error));
    else item.resolve(data.answer);
  };
  active.onerror = () => resetModel("Model worker unavailable.");
  loading = rpc({ kind: "load", model: models[size] }, 900000).then(() => {
    selected = size;
    updateCloud({});
  });
  try {
    await loading;
  } catch {
    resetModel("Model load failed.");
    throw Error(
      size === "cpu"
        ? "Could not load the CPU model. Check the network and available memory. You can still use profile matching."
        : "GPU model unavailable. Try CPU mode, or check your connection and available graphics memory.",
    );
  } finally {
    loading = undefined;
    progress = () => {};
  }
}
let serial = Promise.resolve();
export function infer(system: string, input: string, limit = 280) {
  if (selected === "cloud") return cloudRequest(system, input, limit);
  const instance = worker;
  const result = serial.then(() => {
    if (!selected || !instance || instance !== worker)
      throw Error("Load a local model first.");
    return rpc(
      {
        kind: "answer",
        messages: [
          { role: "system", content: system },
          { role: "user", content: input },
        ],
        limit,
      },
      180000,
    );
  });
  serial = result.then(
    () => {},
    () => {},
  );
  return result;
}
export async function generate(q: string, context: string) {
  return infer(
    helpPrompt,
    context.slice(0, 3700) + "\nTask: " + q.slice(0, 1200),
    400,
  );
}

type DailyQuota = { remaining: number; limit: number; resetAt: number };
const initial = {
  linked: false,
  connecting: false,
  notice: "",
  model: "",
  quota: undefined as DailyQuota | undefined,
  checking: false,
  quotaNotice: "",
  retryAt: 0,
  limited: "",
  alternate: false,
};
let pauseTimer: number | undefined,
  quotaVersion = 0;

let state = initial,
  poll: number | undefined,
  version = 0;
const listeners = new Set<() => void>();
const inFlight = new Set<AbortController>();
export const cloudSnapshot = () => state;
export const serverSnapshot = () => initial;
export function subscribeAI(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
function updateCloud(next: Partial<typeof initial>) {
  state = { ...state, ...next };
  listeners.forEach((fn) => fn());
}
function remember(s: string) {
  try {
    localStorage.setItem("ja.ai", s);
  } catch {
    /* optional preference */
  }
}
function activateCloud() {
  if (selected !== "cloud") {
    resetModel("Switched to cloud AI.");
    selected = "cloud";
  }
  remember("cloud");
  updateCloud({ notice: "" });
}
export function stopCloud() {
  for (const c of inFlight) c.abort();
  inFlight.clear();
}
function clearConnection(notice = "") {
  version++;
  quotaVersion++;
  window.clearTimeout(pauseTimer);
  window.clearInterval(poll);
  if (selected === "cloud") resetModel("Cloud disconnected.");
  updateCloud({ ...initial, notice });
}
export function connecting() {
  const end = Date.now() + 600000;
  window.clearInterval(poll);
  updateCloud({ connecting: true, notice: "" });
  poll = window.setInterval(() => {
    if (Date.now() > end) {
      window.clearInterval(poll);
      updateCloud({
        connecting: false,
        notice: "Approval timed out. Please reconnect.",
      });
    } else if (document.visibilityState === "visible") void refreshCloud();
  }, 3500);
}
export async function refreshCloud() {
  const id = ++version;
  try {
    const r = await fetch("/api/cloud?op=status", {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const data = (await r.json()) as { linked?: boolean; error?: string };
    if (id !== version) return;
    if (r.status === 401) {
      clearConnection("Open the signed-in JobAssistant site to use cloud AI.");
      return;
    }
    if (!r.ok) throw Error(data.error);
    if (!data.linked) {
      if (state.linked)
        clearConnection("Cloud connection ended. Reconnect to continue.");
      return;
    }
    const requested = state.connecting;
    window.clearInterval(poll);
    updateCloud({ linked: true, connecting: false, notice: "" });
    let restore = false;
    try {
      restore = localStorage.getItem("ja.ai") === "cloud";
    } catch {
      /* session only */
    }
    if (!loading && (requested || (!selected && restore))) activateCloud();
  } catch (e) {
    if (id === version)
      updateCloud({
        notice:
          e instanceof Error && e.message.startsWith("Cloud AI is unavailable")
            ? e.message
            : "Connection check failed. Retry when online.",
      });
  }
}
export async function disconnectCloud() {
  version++;
  stopCloud();
  try {
    const r = await fetch("/api/cloud?op=disconnect", { method: "POST" });
    if (!r.ok) throw Error();
    remember("local");
    clearConnection(
      "Disconnected in this browser. Revoke the key on OpenRouter to remove access there too.",
    );
  } catch {
    updateCloud({ notice: "Could not disconnect. Try again when online." });
  }
}
function pauseCloud(until: number, message: string) {
  window.clearTimeout(pauseTimer);
  updateCloud({ retryAt: until, limited: message });
  pauseTimer = window.setTimeout(
    () => {
      updateCloud({
        retryAt: 0,
        limited: "",
        quota:
          state.quota && state.quota.resetAt > Date.now()
            ? state.quota
            : undefined,
      });
    },
    Math.max(0, until - Date.now()),
  );
}
export function retryTime(ms: number) {
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}
export async function checkQuota() {
  if (!state.linked || state.checking) return;
  const id = ++quotaVersion;
  updateCloud({ checking: true, quotaNotice: "" });
  try {
    const res = await fetch("/api/cloud?op=quota", {
      cache: "no-store",
      signal: AbortSignal.timeout(8500),
    });
    const data = (await res.json()) as { quota?: DailyQuota; error?: string };
    if (id !== quotaVersion) return;
    if (res.status === 401) {
      clearConnection("Reconnect OpenRouter to resume.");
      return;
    }
    if (!res.ok || !data.quota)
      throw Error(data.error || "Could not check the daily allowance.");
    const prior = state.quota;
    updateCloud({ quota: data.quota });
    if (data.quota.remaining === 0)
      pauseCloud(
        Math.max(state.retryAt, data.quota.resetAt),
        "The daily free allowance is used up.",
      );
    else if (prior?.remaining === 0 && state.retryAt <= prior.resetAt)
      pauseCloud(0, "");
  } catch (e) {
    if (id === quotaVersion)
      updateCloud({
        quotaNotice:
          e instanceof Error
            ? e.message
            : "Could not check the daily allowance.",
      });
  } finally {
    if (id === quotaVersion) updateCloud({ checking: false });
  }
}
async function cloudRequest(
  system: string,
  input: string,
  limit: number,
  batch = false,
) {
  if (!state.linked || selected !== "cloud")
    throw Error("Connect and choose cloud AI first.");
  if (state.retryAt > Date.now())
    throw Error(
      state.limited + " Retry after " + retryTime(state.retryAt) + ".",
    );
  if (inFlight.size)
    throw Error("A cloud request is already running. Wait for it to finish.");
  const c = new AbortController();
  inFlight.add(c);
  const timer = window.setTimeout(() => c.abort(), 65000);
  try {
    const r = await fetch("/api/cloud?op=answer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system,
        input,
        limit,
        type: batch ? "batch" : "text",
        alternate: state.alternate,
      }),
      signal: c.signal,
    }).catch(() => {
      throw Error(
        c.signal.aborted
          ? "Cloud request stopped or timed out."
          : "Could not reach JobAssistant. Check your connection.",
      );
    });
    const body = (await r.json().catch(() => ({}))) as {
      error?: string;
      answer?: string;
      model?: string;
      truncated?: boolean;
      retryAfter?: number;
      alternate?: boolean;
      quota?: DailyQuota;
    };
    if (c.signal.aborted) throw Error("Cloud request stopped.");
    if (r.status === 401) clearConnection("Reconnect OpenRouter to resume.");
    if ((r.status === 429 || r.status === 503) && body.retryAfter) {
      quotaVersion++;
      const msg = body.error || "Free models are busy.";
      const until = Date.now() + body.retryAfter * 1000;
      updateCloud({
        checking: false,
        quota: body.quota,
        quotaNotice: "",
        alternate: body.alternate ? !state.alternate : state.alternate,
      });
      pauseCloud(until, msg);
      throw Error(msg + " Retry after " + retryTime(until) + ".");
    }
    if (!r.ok || typeof body.answer !== "string")
      throw Error(body.error || "Cloud AI unavailable. Try again later.");
    updateCloud({
      model: body.model || "Free cloud AI",
      notice: "",
      alternate: false,
      quota: undefined,
      quotaNotice: "",
    });
    return (
      body.answer +
      (body.truncated
        ? "\n\n[Response shortened. Try asking for a smaller section.]"
        : "")
    );
  } finally {
    window.clearTimeout(timer);
    inFlight.delete(c);
  }
}
export const cloudBatch = (system: string, input: string, limit: number) =>
  cloudRequest(system, input, limit, true);
