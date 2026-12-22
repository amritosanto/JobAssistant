// Inference runs here. The app never gives the model access to the browser or form controls.
let engine, pipe;
const report = (text) => self.postMessage({ status: text });
self.onmessage = async ({ data }) => {
  const { id, kind, model, messages, limit } = data;
  try {
    if (kind === "load") {
      if (model === "cpu") {
        const { env, pipeline } = await import("./transformers.min.js");
        env.allowLocalModels = false;
        env.backends.onnx.wasm.numThreads = 1;
        env.backends.onnx.wasm.wasmPaths = new URL(
          "./",
          self.location.href,
        ).href;
        const status = (ev) => {
          if (ev.status === "progress" && ev.total > 1e6)
            report("Loading Qwen on CPU · " + Math.round(ev.progress) + "%");
        };
        pipe = await pipeline(
          "text-generation",
          "onnx-community/Qwen2.5-0.5B-Instruct",
          { device: "wasm", dtype: "q8", progress_callback: status },
        );
      } else {
        if (!navigator.gpu || !(await navigator.gpu.requestAdapter()))
          throw Error("WebGPU unavailable");
        const web = await import("./llm.mjs");
        engine = await web.CreateMLCEngine(model, {
          initProgressCallback: (p) => report(p.text),
        });
      }
      self.postMessage({ id, answer: "ready" });
    } else if (kind === "answer") {
      let answer = "";
      if (engine) {
        const reply = await engine.chat.completions.create({
          messages,
          temperature: 0,
          max_tokens: limit,
        });
        answer = reply.choices[0].message.content;
      } else if (pipe) {
        const result = await pipe(messages, {
          max_new_tokens: limit,
          do_sample: false,
          return_full_text: false,
        });
        const generated = result[0].generated_text;
        answer =
          typeof generated === "string" ? generated : generated.at(-1)?.content;
      }
      if (!answer) throw Error("No model response");
      self.postMessage({ id, answer });
    }
  } catch (e) {
    self.postMessage({
      id,
      error: String(e?.message || "Failed").slice(0, 220),
    });
  }
};
