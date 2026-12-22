// Neutral, transient representation shared by file readers and the review screen.
// Links and original line order are retained until the user approves specific values.
export type Destination = { url: string; title: string };
export type Part = {
  section: string;
  text: string;
  links: Destination[];
  ocr?: number;
};
export type Scanned = { name: string; parts: Part[]; warnings: string[] };
export type Progress = (s: string) => void;
export const part = (
  section: string,
  text = "",
  links: Destination[] = [],
): Part => ({ section, text, links });
export function destination(raw: string, title = ""): Destination | undefined {
  const input = raw.trim().replace(/[\u200B\uFEFF]/g, "");
  if (!input || /[\u0000-\u001f]/.test(input)) return;
  try {
    const address = /^\/\//.test(input)
      ? "https:" + input
      : /^(?:www\.|github\.com\/|linkedin\.com\/)/i.test(input)
        ? "https://" + input
        : input;
    const u = new URL(address);
    if (
      !["https:", "http:", "mailto:", "tel:"].includes(u.protocol) ||
      u.password ||
      u.username
    )
      return;
    if (u.protocol === "mailto:" && !u.pathname.includes("@")) return;
    if (u.protocol === "tel:" && !/\d/.test(u.pathname)) return;
    return {
      url: address,
      title: title.replace(/\s+/g, " ").trim().slice(0, 180),
    };
  } catch {
    return;
  }
}
export function distinct(links: Destination[]) {
  return [...new Map(links.map((l) => [l.url, l])).values()];
}
export function readHtml(input: string) {
  // The template has an inert owner document. Never attach imported markup to the page.
  const t = document.createElement("template");
  t.innerHTML = input;
  const root = t.content;
  root
    .querySelectorAll(
      "script,style,iframe,object,noscript,template,svg,head,meta,link",
    )
    .forEach((el) => el.remove());
  const links: Destination[] = [];
  for (const a of root.querySelectorAll("a[href],area[href]")) {
    const d = destination(
      a.getAttribute("href") || "",
      a.textContent || a.getAttribute("title") || "",
    );
    if (d) links.push(d);
  }
  for (const img of root.querySelectorAll("img[alt]"))
    img.replaceWith(" " + img.getAttribute("alt") + " ");
  for (const node of root.querySelectorAll(
    "p,br,h1,h2,h3,h4,h5,h6,div,li,tr,section,article,hr,header,footer,pre,dt,dd,blockquote",
  ))
    node.after("\n");
  for (const node of root.querySelectorAll("td,th")) node.after("\t");
  const text = (root.textContent || "")
    .replace(/[ \u00a0]+/g, " ")
    .replace(/ *\n[ \n]*/g, "\n")
    .trim();
  return part("Text", text, distinct(links));
}
export function decode(bytes: Uint8Array) {
  const fmt =
    bytes[0] === 255 && bytes[1] === 254
      ? "utf-16le"
      : bytes[0] === 254 && bytes[1] === 255
        ? "utf-16be"
        : "utf-8";
  const s = new TextDecoder(fmt).decode(bytes);
  if (fmt === "utf-8" && s.includes("\ufffd")) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return new TextDecoder("windows-1252").decode(bytes);
    }
  }
  return s;
}
export function table(rows: string[][]) {
  const data = rows.filter((r) => r.some((c) => c.trim()));
  const first = data[0] || [];
  const headers =
    data.length > 1 &&
    first.length >= 2 &&
    first.every((c) =>
      /^[\p{L}][\p{L}\p{N} ._&/#()-]{0,55}$/u.test(c.trim()),
    ) &&
    !first.some((c) => /\d/.test(c)) &&
    new Set(first).size === first.length &&
    data.slice(1).some((r) => r.length === first.length) &&
    !(
      first.length === 2 &&
      data
        .slice(1)
        .some((row) =>
          /^(?:name|email|degree|phone|address|university|location|mobile|country|course|date|city|cgpa|gender|institute)$/i.test(
            row[0] || "",
          ),
        )
    );
  if (headers)
    return data
      .slice(1)
      .map((r) =>
        r
          .map((v, i) =>
            v.trim()
              ? (first[i] || "Column " + (i + 1)).replace(/_/g, " ").trim() +
                ": " +
                v.trim()
              : "",
          )
          .filter(Boolean)
          .join("\n"),
      )
      .join("\n\n");
  return data
    .map((r) =>
      r.length === 2 && r[0]?.trim() && r[1]?.trim()
        ? r[0].trim() + ": " + r[1].trim()
        : r.join("\t"),
    )
    .join("\n");
}
function delimited(s: string, delimiter: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"' && (!cell || quoted)) {
      if (quoted && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (!quoted && ch === "\n") {
      row.push(cell);
      rows.push(row);
      cell = "";
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  rows.push(row);
  return table(rows);
}
function jsonText(s: string) {
  const lines: string[] = [];
  const walk = (v: unknown, k: string, depth: number) => {
    if (depth > 80) throw Error();
    if (Array.isArray(v)) {
      for (const item of v) walk(item, k, depth + 1);
    } else if (v && typeof v === "object") {
      for (const [key, value] of Object.entries(v))
        walk(
          value,
          key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2"),
          depth + 1,
        );
    } else if (v !== null) lines.push((k ? k + ": " : "") + String(v));
  };
  walk(JSON.parse(s), "", 0);
  return lines.join("\n");
}
export function plainPart(s: string, ext = "txt") {
  let text = s.replace(/\r\n?/g, "\n").replace(/\x00/g, "").trim();
  if (/^(?:html?|xhtml)$/.test(ext)) return readHtml(text);
  if (ext === "json" || (!ext && /^[\[{]/.test(text)))
    try {
      text = jsonText(text);
    } catch {
      /* Preserve malformed or incomplete JSON as plain text. */
    }
  if (ext === "csv" || ext === "tsv")
    text = delimited(
      text,
      ext === "tsv"
        ? "\t"
        : text.split("\n")[0].includes(";") &&
            !text.split("\n")[0].includes(",")
          ? ";"
          : ",",
    );
  const links: Destination[] = [];
  text = text.replace(
    /\[([^\]\n]+)\]\(\s*<?((?:https?:\/\/|mailto:|tel:)[^\s>]+?)>?(?:\s+"[^"]*")?\s*\)/gi,
    (all, label, url) => {
      const d = destination(url, label);
      if (!d) return all;
      links.push(d);
      return label;
    },
  );
  return part("Text", text, distinct(links));
}
export function readable(d: Scanned) {
  return d.parts.some((p) => p.text.trim() || p.links.length);
}
