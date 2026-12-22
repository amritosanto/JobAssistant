import { build } from "esbuild";
import { copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const source = "node_modules/@huggingface/transformers/dist/";
for (const name of [
  "transformers.min.js",
  "ort-wasm-simd-threaded.jsep.wasm",
  "ort-wasm-simd-threaded.jsep.mjs",
])
  copyFileSync(source + name, "../public/engine/" + name);
await build({
  entryPoints: ["../lib/form-reader.ts"],
  bundle: true,
  platform: "browser",
  format: "iife",
  footer: { js: "globalThis.JAReader = JAReader; void 0;" },
  globalName: "JAReader",
  outfile: "../companion/reader.js",
  target: "chrome116",
});
execFileSync(
  "zip",
  [
    "-q",
    "-X",
    "../public/JobAssistant-Helper.zip",
    "manifest.json",
    "LICENSE",
    "background.js",
    "popup.html",
    "popup.js",
    "reader.js",
    "bridge.js",
  ],
  { cwd: "../companion" },
);
