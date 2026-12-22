import { build } from "esbuild";
import fs from "node:fs";
const engine = "../public/engine/";
fs.mkdirSync(engine, { recursive: true });
for (const [from, to] of Object.entries({
  "pdfjs-dist/build/pdf.min.mjs": "pdf.mjs",
  "pdfjs-dist/build/pdf.worker.min.mjs": "pdf.worker.min.mjs",
  "fflate/esm/browser.js": "unzip.mjs",
  "tesseract.js/dist/worker.min.js": "worker.min.js",
  "tesseract.js-core/tesseract-core-lstm.wasm.js": "core.wasm.js",
  "tesseract.js/dist/tesseract.esm.min.js": "ocr.mjs",
}))
  fs.copyFileSync("node_modules/" + from, engine + to);
await build({
  entryPoints: ["node_modules/@mlc-ai/web-llm/lib/index.js"],
  outfile: engine + "llm.mjs",
  minify: true,
  platform: "browser",
  format: "esm",
});
for (const [name, color] of Object.entries({
  amazon: "111827",
  openai: "171717",
  anthropic: "242424",
  cloudflare: "F48120",
  stripe: "635BFF",
  gofundme: "02a95c",
  databricks: "FF3621",
  airbnb: "ff385c",
  reddit: "ff4500",
  vercel: "111111",
  notion: "151515",
  linear: "5959c7",
  discord: "5865f2",
  coinbase: "0052ff",
  dropbox: "0061ff",
  spotify: "1DB954",
  duolingo: "58cc02",
  pinterest: "bd081c",
  huggingface: "FFB51B",
})) {
  const path = "node_modules/simple-icons/icons/" + name + ".svg";
  if (fs.existsSync(path))
    fs.writeFileSync(
      "../public/brands/" + name + ".svg",
      fs
        .readFileSync(path, "utf8")
        .replace("<svg ", '<svg fill="#' + color + '" '),
    );
}
for (const code of ["eng", "ben", "hin"]) {
  fs.copyFileSync(
    "node_modules/@tesseract.js-data/" +
      code +
      "/4.0.0_best_int/" +
      code +
      ".traineddata.gz",
    engine + code + ".traineddata.gz",
  );
}
