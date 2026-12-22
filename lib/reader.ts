import {
  decode,
  part,
  destination,
  distinct,
  plainPart,
  readable,
  type Part,
  type Scanned,
  type Destination,
  type Progress,
} from "./documents";
import { office } from "./office";

const library = (name: string) =>
  import(/* @vite-ignore */ "/engine/" + name + ".mjs");
export type ScanOptions = {
  language: string;
  mode: "auto" | "deep" | "digital";
  signal?: AbortSignal;
};
type Word = {
  str: string;
  transform: number[];
  height: number;
  width: number;
  hasEOL?: boolean;
};
type Annotation = {
  url?: string;
  unsafeUrl?: string;
  rect?: number[];
  title?: string;
  alternativeText?: string;
  contentsObj?: { str?: string };
  subtype?: string;
  fieldName?: string;
  fieldValue?: string | string[];
  password?: boolean;
};
type OCR = { text: string; confidence: number };
type TextWorker = {
  recognize: (
    el: HTMLCanvasElement,
    settings: object,
  ) => Promise<{ data: OCR }>;
  setParameters: (s: object) => Promise<void>;
  terminate: () => Promise<void>;
};
type Recognize = (canvas: HTMLCanvasElement, section: string) => Promise<Part>;
export const accepted =
  ".pdf,.docx,.odt,.pptx,.xlsx,.ods,.odp,.txt,.md,.csv,.json,.tsv,.html,.htm,.eml,.log,.yaml,.yml,.xml,.tex,.vcf,.ics,.srt,image/*,text/*";
export function pdfLayer(items: Word[], annotations: Annotation[]) {
  let text = "",
    prev: Word | undefined;
  for (const word of items) {
    if (typeof word.str !== "string") continue;
    if (prev && word.str) {
      const dx = word.transform[4] - prev.transform[4] - prev.width;
      const h = Math.max(2, Math.min(word.height || 10, prev.height || 10));
      if (
        prev.hasEOL ||
        Math.abs(word.transform[5] - prev.transform[5]) > h * 0.55 ||
        dx < -h * 2
      )
        text += "\n";
      else if (dx > h * 1.6) text += "\t";
      else if (dx > h * 0.16 && !/\s$/.test(text) && !/^\s/.test(word.str))
        text += " ";
    }
    text += word.str;
    if (word.str) prev = word;
    else if (word.hasEOL) {
      text += "\n";
      prev = undefined;
    }
  }
  const links: Destination[] = [];
  for (const a of annotations) {
    if (a.url || a.unsafeUrl) {
      const r = a.rect;
      const label = r
        ? items
            .filter((t) => {
              if (!t.str) return false;
              const x = t.transform[4] + t.width / 2,
                y = t.transform[5] + t.height * 0.34;
              return (
                x >= r[0] - 1 && x <= r[2] + 1 && y >= r[1] - 2 && y <= r[3] + 2
              );
            })
            .map(
              (w, i, ws) =>
                (i > 0 &&
                w.transform[4] - ws[i - 1].transform[4] - ws[i - 1].width >
                  w.height * 0.16
                  ? " "
                  : "") + w.str,
            )
            .join("")
        : "";
      const d = destination(
        a.url || a.unsafeUrl || "",
        label || a.contentsObj?.str || a.title || "",
      );
      if (d) links.push(d);
    }
    if (
      a.subtype === "Widget" &&
      !a.password &&
      a.fieldName &&
      a.fieldValue &&
      a.fieldValue !== "Off"
    ) {
      const value = Array.isArray(a.fieldValue)
        ? a.fieldValue.join(", ")
        : a.fieldValue;
      text += "\n" + (a.alternativeText || a.fieldName) + ": " + value;
    } else if (
      ["Text", "FreeText"].includes(a.subtype || "") &&
      a.contentsObj?.str
    )
      text += "\n" + a.contentsObj.str;
  }
  return { text: text.trim(), links: distinct(links) };
}
function surface(width: number, height: number, scale: number) {
  const canvas = document.createElement("canvas");
  const ratio = Math.min(
    scale,
    3500 / Math.max(width, height),
    Math.sqrt(8200000 / (width * height)),
  );
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, ctx, ratio };
}
function improve(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")!,
    frame = ctx.getImageData(0, 0, canvas.width, canvas.height),
    data = frame.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.round(
      0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2],
    );
    hist[v]++;
    data[i] = v;
  }
  const target = (data.length / 4) * 0.015;
  let lo = 0,
    hi = 255,
    left = hist[0],
    right = hist[255];
  while (left < target && lo < 255) left += hist[++lo];
  while (right < target && hi > 0) right += hist[--hi];
  const invert = hi < 130;
  for (let i = 0; i < data.length; i += 4) {
    const v = ((data[i] - lo) * 255) / Math.max(55, hi - lo);
    data[i] = data[i + 1] = data[i + 2] = invert ? 255 - v : v;
  }
  ctx.putImageData(frame, 0, 0);
}
function localOCR(options: ScanOptions, progress: Progress) {
  let worker: TextWorker | undefined;
  async function close() {
    const w = worker;
    worker = undefined;
    await w?.terminate();
  }
  const recognize: Recognize = async (canvas, section) => {
    options.signal?.throwIfAborted();
    if (!worker) {
      progress("Preparing text recognition…");
      const tess = (await library("ocr")).default;
      worker = (await tess.createWorker(options.language, 1, {
        workerPath: location.origin + "/engine/worker.min.js",
        corePath: location.origin + "/engine/core.wasm.js",
        langPath: location.origin + "/engine",
        workerBlobURL: false,
        errorHandler: () => {},
      })) as TextWorker;
    }
    options.signal?.throwIfAborted();
    progress("Reading " + section + " with OCR…");
    await worker.setParameters({
      tessedit_pageseg_mode: "3",
      preserve_interword_spaces: "1",
      user_defined_dpi: "300",
    });
    const first = (await worker.recognize(canvas, { rotateAuto: true })).data;
    let pick = first;
    if (
      first.text.trim().length < 20 ||
      first.confidence < 76 ||
      options.mode === "deep"
    ) {
      options.signal?.throwIfAborted();
      progress("Checking contrast and spacing on " + section + "…");
      improve(canvas);
      await worker.setParameters({
        tessedit_pageseg_mode: first.text.trim().length < 20 ? "11" : "6",
      });
      const next = (await worker.recognize(canvas, { rotateAuto: true })).data;
      const score = (r: OCR) =>
        r.confidence * Math.log(1 + r.text.replace(/\s/g, "").length);
      if (score(next) > score(first)) pick = next;
    }
    return {
      ...part(section, pick.text.trim()),
      ocr: Math.round(pick.confidence),
    };
  };
  return { recognize, close };
}
async function picture(blob: Blob, section: string, recognize: Recognize) {
  const bitmap = await createImageBitmap(blob, {
    imageOrientation: "from-image",
  });
  const { canvas, ctx } = surface(
    bitmap.width,
    bitmap.height,
    Math.min(3, Math.max(1, 2100 / Math.max(bitmap.width, bitmap.height))),
  );
  try {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await recognize(canvas, section);
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}
type PdfEngine = {
  getDocument: (cfg: object) => { promise: Promise<PDFDoc> };
  OPS: Record<string, number>;
};
type PDFDoc = {
  numPages: number;
  getPage: (i: number) => Promise<{
    getTextContent: () => Promise<{ items: Word[] }>;
    getAnnotations: () => Promise<Annotation[]>;
    getOperatorList: () => Promise<{
      fnArray: number[];
      argsArray: unknown[][];
    }>;
    getViewport: (v: { scale: number }) => { width: number; height: number };
    render: (v: object) => { promise: Promise<void> };
    cleanup: () => void;
  }>;
  destroy: () => Promise<void>;
};
export async function pdfParts(
  pdf: PdfEngine,
  bytes: Uint8Array,
  options: ScanOptions,
  progress: Progress,
  recognize: Recognize,
  warnings: string[],
) {
  const doc = await pdf.getDocument({
    data: bytes,
    isEvalSupported: false,
    disableFontFace: false,
    useSystemFonts: true,
    stopAtErrors: false,
  }).promise;
  const parts: Part[] = [];
  try {
    if (doc.numPages > 350)
      throw Error("Split PDFs longer than 350 pages into smaller parts.");
    for (let i = 1; i <= doc.numPages; i++) {
      options.signal?.throwIfAborted();
      const section = "Page " + i;
      progress("Reading page " + i + " of " + doc.numPages + "…");
      const page = await doc.getPage(i).catch(() => undefined);
      if (!page) {
        warnings.push(section + " could not be opened.");
        continue;
      }
      try {
        const items = (await page.getTextContent().catch(() => ({ items: [] })))
          .items;
        const annotations = await page.getAnnotations().catch(() => {
          warnings.push(section + " · Link annotations could not be checked.");
          return [];
        });
        const { text, links } = pdfLayer(items, annotations);
        if (text || links.length) parts.push(part(section, text, links));
        let needOCR =
          text.replace(/\s/g, "").length < 36 ||
          /[\ufffd\u0000-\u0008]/.test(text) ||
          options.mode === "deep";
        if (!needOCR && options.mode === "auto") {
          const ops = await page.getOperatorList().catch(() => undefined);
          needOCR = !!ops?.fnArray.some((op, j) => {
            if (op === pdf.OPS.paintInlineImageXObject) return true;
            if (op !== pdf.OPS.paintImageXObject) return false;
            const args = ops.argsArray[j];
            return Number(args?.[1]) * Number(args?.[2]) > 180000;
          });
        }
        if (needOCR && options.mode !== "digital") {
          const vp = page.getViewport({ scale: 1 });
          const { canvas, ctx, ratio } = surface(vp.width, vp.height, 3.1);
          try {
            const viewport = page.getViewport({ scale: ratio });
            await page.render({ canvas, canvasContext: ctx, viewport }).promise;
            const result = await recognize(canvas, section + " · OCR");
            if (result.text) parts.push(result);
            else if (!text) warnings.push(section + " · No text recognized.");
          } catch {
            options.signal?.throwIfAborted();
            warnings.push(
              section + " · OCR failed. Check the page or try an image export.",
            );
          } finally {
            canvas.width = canvas.height = 0;
          }
        } else if (!text && !links.length)
          warnings.push(section + " has no text layer. Try deep OCR.");
      } finally {
        page.cleanup();
      }
    }
  } finally {
    await doc.destroy();
  }
  return parts;
}
export async function readDocument(
  file: File,
  options: ScanOptions,
  progress: Progress,
): Promise<Scanned> {
  if (file.size > 40e6) throw Error("Choose files under 40 MB each.");
  if (!file.size) throw Error("This file is empty.");
  const ext = file.name.toLowerCase().split(".").at(-1) || "";
  const warnings: string[] = [],
    parts: Part[] = [];
  const { recognize, close } = localOCR(options, progress);
  try {
    progress("Opening " + file.name + "…");
    if (ext === "pdf" || file.type === "application/pdf") {
      const pdf = await library("pdf");
      pdf.GlobalWorkerOptions.workerSrc = "/engine/pdf.worker.min.mjs";
      parts.push(
        ...(await pdfParts(
          pdf as PdfEngine,
          new Uint8Array(await file.arrayBuffer()),
          options,
          progress,
          recognize,
          warnings,
        )),
      );
    } else if (/^(docx|pptx|xlsx|odt|ods|odp)$/.test(ext)) {
      const { unzipSync } = await library("unzip");
      const parsed = office(
        new Uint8Array(await file.arrayBuffer()),
        unzipSync,
      );
      parts.push(...parsed.parts);
      warnings.push(...parsed.warnings);
      if (
        options.mode === "deep" ||
        (options.mode === "auto" && !parts.some((p) => p.text.trim()))
      ) {
        for (const [idx, bytes] of parsed.images.entries()) {
          options.signal?.throwIfAborted();
          try {
            const result = await picture(
              new Blob([bytes.slice().buffer]),
              "Image " + (idx + 1),
              recognize,
            );
            if (result.text) parts.push(result);
          } catch {
            options.signal?.throwIfAborted();
            warnings.push("Image " + (idx + 1) + " could not be read.");
          }
        }
      } else if (parsed.images.length)
        warnings.push(
          "This document has embedded images. Use deep OCR to check them for extra text.",
        );
    } else if (
      file.type.startsWith("image/") ||
      /^(png|jpe?g|gif|bmp|webp|avif)$/.test(ext)
    ) {
      try {
        parts.push(await picture(file, "Photo", recognize));
      } catch {
        options.signal?.throwIfAborted();
        throw Error(
          "Could not read this image. Try a sharp upright JPG or PNG.",
        );
      }
    } else if (
      file.type.startsWith("text/") ||
      /^(txt|md|csv|tsv|log|json|html?|xml|yaml|yml|tex|vcf|ics|srt|eml)$/.test(
        ext,
      )
    ) {
      parts.push(
        plainPart(decode(new Uint8Array(await file.arrayBuffer())), ext),
      );
    } else
      throw Error(
        "Unsupported format. Export a PDF, text file or PNG and try again.",
      );
  } catch (e) {
    if ((e as Error).name === "PasswordException")
      throw Error("Unlock this PDF on your device before importing it.");
    throw e;
  } finally {
    await close();
  }
  options.signal?.throwIfAborted();
  const doc = { name: file.name, parts, warnings };
  if (!readable(doc))
    throw Error(
      warnings[0] ||
        "No readable text or links found. Try deep OCR or paste the text.",
    );
  if (parts.some((p) => p.ocr !== undefined && p.ocr < 75))
    warnings.push(
      "Some OCR results have low confidence. Check names, numbers and URLs carefully.",
    );
  return doc;
}
