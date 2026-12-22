import { helpPrompt } from "./core";
export const models = {
  standard: "Qwen2.5-1.5B-Instruct-q4f32_1-MLC",
  plus: "Qwen2.5-3B-Instruct-q4f32_1-MLC",
  large: "Qwen2.5-7B-Instruct-q4f16_1-MLC",
  lite: "Qwen2.5-0.5B-Instruct-q4f32_1-MLC",
  cpu: "cpu",
};
export type ModelSize = keyof typeof models;
export const modelNames: Record<ModelSize, string> = {
  standard: "Qwen2.5 1.5B · Balanced GPU",
  plus: "Qwen2.5 3B · Enhanced GPU",
  large: "Qwen2.5 7B · High-memory GPU",
  lite: "Qwen2.5 0.5B · Light GPU",
  cpu: "Qwen2.5 0.5B · CPU",
};
export const storageNotes: Record<ModelSize, string> = {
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
  worker?.terminate();
  worker = undefined;
  selected = undefined;
  for (const item of calls.values()) {
    clearTimeout(item.timer);
    item.reject(new Error(reason));
  }
  calls.clear();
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
  if (selected === size && worker) return;
  if (loading) throw Error("Another model is loading. Wait for it to finish.");
  resetModel("Switching local model.");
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
