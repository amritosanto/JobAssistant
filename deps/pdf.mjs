import { build } from "esbuild";
import { copyFileSync } from "node:fs";
await build({
  stdin: {
    contents:
      "import PDFDocument from 'pdfkit/js/pdfkit.standalone.js';export default PDFDocument",
    resolveDir: process.cwd(),
  },
  bundle: true,
  minify: true,
  platform: "browser",
  format: "esm",
  outfile: "../public/engine/export-pdf.mjs",
});
copyFileSync("node_modules/pdfkit/LICENSE", "../public/cv/pdfkit-LICENSE.txt");
