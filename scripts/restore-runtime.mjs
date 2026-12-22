import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

// The local AI worker requires the uncompressed ONNX runtime in public/engine.
const name = "ort-wasm-simd-threaded.jsep.wasm";
const output = new URL("../public/engine/" + name, import.meta.url);
const archive = new URL("../vendor/" + name + ".gz", import.meta.url);

if (!existsSync(output)) {
  const runtime = gunzipSync(readFileSync(archive));
  const hash = createHash("sha256").update(runtime).digest("hex");
  if (hash !== "c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39") {
    throw new Error("The bundled ONNX runtime failed its integrity check.");
  }
  writeFileSync(output, runtime, { flag: "wx" });
}
