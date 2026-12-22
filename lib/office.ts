import {
  decode,
  part,
  distinct,
  destination,
  table,
  type Destination,
  type Part,
} from "./documents";
type Archive = Record<string, Uint8Array>;
type Unzip = (
  bytes: Uint8Array,
  opts: { filter: (f: { name: string; originalSize: number }) => boolean },
) => Archive;
type Tree = Document | Element;
const all = (node: Tree, name: string) =>
  Array.from(node.getElementsByTagNameNS("*", name));
const attr = (node: Element, name: string) =>
  Array.from(node.attributes).find((a) => a.localName === name)?.value || "";
function getXml(bytes: Uint8Array) {
  const xml = decode(bytes);
  if (/<!DOCTYPE/i.test(xml)) throw Error("Unsupported XML declaration.");
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror"))
    throw Error("Could not read an Office document section.");
  return doc;
}
function words(node: Tree) {
  return all(node, "t")
    .map((n) => n.textContent)
    .join("");
}
function para(node: Element, open: boolean) {
  if (open) return node.textContent || "";
  return all(node, "*")
    .map((el) =>
      el.localName === "t"
        ? el.textContent
        : el.localName === "tab"
          ? "\t"
          : ["br", "cr"].includes(el.localName)
            ? "\n"
            : "",
    )
    .join("");
}
function column(ref: string) {
  const letters = ref.match(/^[A-Z]+/)?.[0] || "";
  let index = 0;
  for (const ch of letters) index = index * 26 + ch.charCodeAt(0) - 64;
  return index - 1;
}
function sheet(
  doc: Document,
  shared: string[],
  links: Destination[],
  targets: Map<string, string>,
) {
  const cells = new Map<string, string>();
  const rows = all(doc, "row").map((row) => {
    const values: string[] = [];
    for (const c of all(row, "c")) {
      const ref = attr(c, "r"),
        t = attr(c, "t");
      const val = all(c, "v")[0]?.textContent || "";
      const formula = all(c, "f")[0]?.textContent || "";
      const href = formula.match(
        /^(?:_xlfn\.)?HYPERLINK\s*\(\s*"([^"]+)"(?:\s*[,;]\s*"([^"]*)")?/i,
      );
      const text =
        t === "s"
          ? shared[Number(val)] || val
          : t === "inlineStr"
            ? words(c)
            : val || href?.[2] || formula;
      if (href) {
        const d = destination(href[1], text);
        if (d) links.push(d);
      }
      const idx = column(ref);
      if (idx >= 0 && idx < 500 && idx <= values.length + 25) {
        while (values.length < idx) values.push("");
        values[idx] = text;
      } else values.push(text);
      cells.set(ref, text);
    }
    return values;
  });
  for (const link of all(doc, "hyperlink")) {
    const d = destination(
      targets.get(attr(link, "id")) || "",
      cells.get(attr(link, "ref")) || attr(link, "display"),
    );
    if (d) links.push(d);
  }
  return table(rows);
}
function paragraphs(doc: Document, open: boolean) {
  const rows: string[] = [];
  const seen = new Set<Element>();
  for (const p of [...all(doc, "*")].filter(
    (el) => el.localName === "p" || (open && el.localName === "h"),
  )) {
    const tr = p.closest("tr") || ancestor(p, "tr") || ancestor(p, "table-row");
    if (tr) {
      if (seen.has(tr)) continue;
      seen.add(tr);
      const cells = all(tr, open ? "table-cell" : "tc").map((td) =>
        all(td, "p")
          .map((n) => para(n, open))
          .join(" ")
          .trim(),
      );
      if (cells.length) {
        rows.push(cells.length === 2 ? cells.join(": ") : cells.join("\t"));
        continue;
      }
    }
    if (ancestor(p, "p")) continue;
    rows.push(para(p, open));
  }
  for (const n of all(doc, "docPr"))
    if (attr(n, "descr")) rows.push(attr(n, "descr"));
  return rows.filter(Boolean).join("\n");
}
function ancestor(node: Element, name: string) {
  let current = node.parentElement;
  while (current) {
    if (current.localName === name) return current;
    current = current.parentElement;
  }
  return null;
}
export function office(bytes: Uint8Array, unzip: Unzip) {
  let total = 0,
    count = 0;
  const files = unzip(bytes, {
    filter: (f) => {
      if (
        !/^(?:content\.xml|(?:word|xl|ppt)\/.*\.(?:xml|rels)|(?:word|xl|ppt)\/media\/[^/]+\.(?:png|jpe?g|webp|bmp)|Pictures\/[^/]+\.(?:png|jpe?g|webp|bmp))$/i.test(
          f.name,
        )
      )
        return false;
      total += f.originalSize;
      if (total > 85e6 || f.originalSize > 32e6 || ++count > 3500)
        throw Error(
          "Expanded document is too large. Export smaller parts as PDFs.",
        );
      return true;
    },
  });
  const parts: Part[] = [],
    warnings: string[] = [];
  const shared = files["xl/sharedStrings.xml"]
    ? all(getXml(files["xl/sharedStrings.xml"]), "si").map(words)
    : [];
  const sheetNames = files["xl/workbook.xml"]
    ? all(getXml(files["xl/workbook.xml"]), "sheet").map((n) => attr(n, "name"))
    : [];
  const keys = Object.keys(files).sort((a, b) =>
    a.localeCompare(b, "en", { numeric: true }),
  );
  for (const file of keys) {
    if (
      !/^(content|word\/(?:document|footnotes|endnotes|header\d*|footer\d*|comments)|ppt\/(?:slides\/slide\d+|notesSlides\/notesSlide\d+)|xl\/worksheets\/sheet\d+)\.xml$/i.test(
        file,
      )
    )
      continue;
    const name = file.split("/").at(-1)!.replace(".xml", "");
    const label = name.startsWith("sheet")
      ? sheetNames[Number(name.slice(5)) - 1] || name
      : name.replace(/(\d+)$/, " $1").replace(/^./, (s) => s.toUpperCase());
    try {
      const doc = getXml(files[file]);
      const rel = files[file.replace(/([^/]+)$/, "_rels/$1.rels")];
      const links: Destination[] = [],
        targets = new Map<string, string>();
      if (rel)
        for (const r of all(getXml(rel), "Relationship")) {
          if (/\/hyperlink$/i.test(attr(r, "Type")))
            targets.set(attr(r, "Id"), attr(r, "Target"));
        }
      const text = file.startsWith("xl/")
        ? sheet(doc, shared, links, targets)
        : paragraphs(doc, file === "content.xml");
      if (!file.startsWith("xl/")) {
        for (const a of all(doc, "*")) {
          if (
            !["a", "hyperlink", "hlinkClick", "hlinkHover"].includes(
              a.localName,
            )
          )
            continue;
          const target = attr(a, "href") || targets.get(attr(a, "id")) || "";
          const d = destination(
            target,
            words(a) ||
              a.textContent ||
              words(ancestor(a, "r") || a) ||
              attr(a, "tooltip"),
          );
          if (d) links.push(d);
        }
        for (const code of [
          all(doc, "instrText")
            .map((n) => n.textContent)
            .join(" "),
          ...all(doc, "fldSimple").map((n) => attr(n, "instr")),
        ]) {
          for (const match of code.matchAll(
            /HYPERLINK\s+(?:"([^"]+)"|([^\s]+))/gi,
          )) {
            const d = destination(match[1] || match[2]);
            if (d) links.push(d);
          }
        }
      }
      for (const url of targets.values())
        if (!links.some((l) => l.url === url)) {
          const d = destination(url);
          if (d) links.push(d);
        }
      if (text.trim() || links.length)
        parts.push(part(label, text, distinct(links)));
    } catch {
      warnings.push(
        "Check " + label + " manually. Some content could not be read.",
      );
    }
  }
  const images = keys
    .filter((k) => /\.(?:png|jpe?g|webp|bmp)$/i.test(k))
    .map((k) => files[k]);
  return { parts, images, warnings };
}
