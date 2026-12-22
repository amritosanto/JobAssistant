import widths from "./cv-widths.json";
import {
  lines,
  safeLink,
  type Resume,
  type Entry,
  type Section,
} from "./resume";

export const pageW = 595.276,
  pageH = 841.89;
const left = 35.5,
  right = 560.5,
  bottom = 810;
const purple = "#33004f",
  navy = "#0e0020";
type Face = keyof typeof widths;
export type Ink = {
  x: number;
  y: number;
  font: Face;
  size: number;
  color: string;
  text: string;
  url?: string;
  rule?: boolean;
  person?: boolean;
};
const measure = (s: string, f: Face = "regular", size = 10) => {
  const table = widths[f] as Record<string, number>;
  let units = 0;
  for (const c of s) units += table[c] ?? 0.55;
  return units * size;
};
function wrap(s: string, space: number, font: Face = "regular", size = 10) {
  const rows: string[] = [];
  for (const line of s.split("\n")) {
    let row = "";
    for (const word of line.trim().split(/\s+/).filter(Boolean)) {
      const next = row ? row + " " + word : word;
      if (measure(next, font, size) <= space) {
        row = next;
        continue;
      }
      if (row) {
        rows.push(row);
        row = "";
      }
      if (measure(word, font, size) <= space) {
        row = word;
        continue;
      }
      for (const ch of word) {
        if (measure(row + ch, font, size) > space) {
          rows.push(row);
          row = "";
        }
        row += ch;
      }
    }
    if (row) rows.push(row);
  }
  return rows;
}
export function layout(r: Resume) {
  const pages: Ink[][] = [[]];
  let y = 62.3;
  const add = (
    x: number,
    y: number,
    text: string,
    font: Face = "regular",
    size = 10,
    color = "#000000",
    url = "",
    flags: Partial<Ink> = {},
  ) => {
    if (text || flags.rule || flags.person)
      pages[pages.length - 1].push({
        x,
        y,
        text,
        font,
        size,
        color,
        url: safeLink(url),
        ...flags,
      });
  };
  function room(n = 0) {
    if (y + n > bottom) {
      pages.push([]);
      y = 46;
    }
  }
  const small = (text: string, font: Face, size: number, cap: number) => {
    let x = 0;
    return Array.from(text).map((letter, i) => {
      const sizeNow =
        !i || text[i - 1] === " " || letter !== letter.toLowerCase()
          ? size
          : cap;
      const c = letter.toUpperCase();
      const part = { x, c, size: sizeNow };
      x += measure(c, font, sizeNow);
      return part;
    });
  };
  function caps(
    text: string,
    font: Face,
    size: number,
    cap: number,
    at: number,
    center = false,
  ) {
    const chars = small(text, font, size, cap);
    const w = chars.reduce((n, c) => n + measure(c.c, font, c.size), 0);
    const offset = center ? (pageW - w - at) / 2 : at;
    let group = "",
      x = 0,
      h = 0;
    for (const c of chars) {
      if (h !== c.size) {
        if (group) add(offset + x, y, group, font, h, purple);
        group = "";
        x = c.x;
        h = c.size;
      }
      group += c.c;
    }
    if (group) add(offset + x, y, group, font, h, purple);
    return offset + w;
  }
  const titleW = measure(r.title, "regular", 15);
  const nameWidth = small(r.name, "regular", 29.4, 24.8).reduce(
    (n, c) => n + measure(c.c, "regular", c.size),
    0,
  );
  const stacked = titleW + nameWidth > 510;
  const mult = Math.min(1, 510 / (nameWidth || 1));
  const end = caps(
    r.name,
    "regular",
    29.4 * mult,
    24.8 * mult,
    stacked ? 0 : titleW + 7,
    true,
  );
  if (stacked) {
    for (const ln of wrap(r.title, 510, "regular", 15)) {
      y += 18;
      add((pageW - measure(ln, "regular", 15)) / 2, y, ln, "regular", 15);
    }
  } else add(end + 7, y, r.title, "regular", 15);
  y += 15.5;
  const contacts = r.contacts
    .filter((c) => c.text.trim())
    .flatMap((c) =>
      wrap(c.text, 497, "mono", 9).map((t) => ({ text: t, url: c.url })),
    );
  let first = 0;
  while (first < contacts.length) {
    let n = first,
      w = 0;
    for (; n < contacts.length; n++) {
      const m =
        measure(contacts[n].text, "mono", 9) +
        (n > first ? 14 : 0) +
        (/portfolio/i.test(contacts[n].text) ? 11 : 0);
      if (w + m > 513 && n > first) break;
      w += m;
    }
    room();
    let x = (pageW - w - (n < contacts.length ? 10 : 0)) / 2;
    for (let i = first; i < n; i++) {
      const c = contacts[i];
      if (/portfolio/i.test(c.text)) {
        add(x, y, "", "regular", 9, "#000", c.url, { person: true });
        x += 11;
      }
      add(x, y, c.text, "mono", 9, "#000", c.url);
      x += measure(c.text, "mono", 9);
      if (i < contacts.length - 1) {
        add(x + 6, y, "|", "semi", 10);
        x += 14;
      }
    }
    first = n;
    y += 12.8;
  }
  y += 4.6;
  if (r.summary.trim())
    for (const row of wrap(r.summary, 484)) {
      room();
      add(left, y, row);
      y += 13;
    }
  y -= 13;
  const forRow = (m: Entry, g: Section) => {
    const study = g.kind === "study",
      skill = g.kind === "skills";
    if (skill) {
      const a = wrap(m.heading, 70, "bold", 10),
        b = wrap(m.detail, 450);
      room(Math.min(30, (Math.max(1, a.length, b.length) - 1) * 14));
      for (let i = 0; i < Math.max(a.length, b.length, 1); i++) {
        if (i) y += 14;
        room();
        add(left, y, a[i] || "", "bold");
        add(108, y, b[i] || "");
      }
      return;
    }
    const link = safeLink(m.url);
    const badge = link ? (/github\.com\//i.test(link) ? "GitHub" : "Link") : "";
    const rhs = study
      ? m.place
      : [m.place, badge, m.dates].filter(Boolean).join("  |  ");
    const rhWidth = measure(rhs, "semi", 9);
    const titleSize = study ? 11.5 : 11;
    const separate = rhWidth > 230;
    const avail = right - left - (separate || !rhs ? 0 : rhWidth + 10);
    const names = wrap(m.heading, avail, "semi", titleSize);
    const bulletLines = lines(m.points);
    room(
      (names.length > 1 ? 14 : 0) +
        (study || bulletLines.length ? 15 : 0) +
        (separate ? 14 : 0),
    );
    if (!separate) add(right - rhWidth, y - 0.55, rhs, "semi", 9, navy, link);
    for (let i = 0; i < names.length; i++) {
      if (i) y += 14;
      room();
      add(left, y, names[i], "semi", titleSize, "#000", link);
    }
    if (separate)
      for (const ln of wrap(rhs, right - left, "semi", 9)) {
        y += 13;
        room();
        add(right - measure(ln, "semi", 9), y, ln, "semi", 9, navy, link);
      }
    if (study) {
      const date = wrap(m.dates, 216, "semi", 9);
      const max =
        right - left - (date.length ? measure(date[0], "semi", 9) + 10 : 0);
      const degree = wrap(m.detail, max, "italic");
      for (let i = 0; i < Math.max(degree.length, date.length, 1); i++) {
        y += 13;
        room();
        const ln = degree[i] || "";
        add(left, y, ln, "italic");
        if (date[i])
          add(
            right - measure(date[i], "semi", 9),
            y - 1.5,
            date[i],
            "semi",
            9,
            navy,
          );
      }
      if (m.extra) {
        let x = left + measure(degree.at(-1) || "", "italic") + 8;
        if (
          x + measure("|  " + m.extra, "mono", 8) >
          right - measure(date.at(-1) || "", "semi", 9) - 10
        ) {
          y += 13;
          room();
          x = left;
        }
        for (const [i, ln] of wrap(
          (x > left ? "|  " : "") + m.extra,
          right - x,
          "mono",
          8,
        ).entries()) {
          if (i) {
            y += 13;
            room();
          }
          add(x, y, ln, "mono", 8, "#444444");
        }
      }
    } else if (m.detail) {
      const x = left + measure(names.at(-1) || "", "semi", titleSize) + 5;
      if (
        x + measure("|  " + m.detail, "mono", 8.5) < left + avail &&
        !separate
      )
        add(x, y, "|  " + m.detail, "mono", 8.5);
      else
        for (const ln of wrap(m.detail, right - left, "mono", 8.5)) {
          y += 13;
          room();
          add(left, y, ln, "mono", 8.5);
        }
    }
    for (const [i, s] of bulletLines.entries()) {
      const chunks = wrap(s, right - left - 15);
      for (const [j, line] of chunks.entries()) {
        y += !i && !j ? 16 : 14;
        room(j === 0 && chunks.length > 1 ? 14 : 0);
        add(j === 0 ? 42.5 : 48.5, y, (j === 0 ? "- " : "") + line);
      }
    }
  };
  let previous = "";
  for (const g of r.sections) {
    const items = g.items.filter((m) => Object.values(m).some((x) => x.trim()));
    if (!items.length) continue;
    y +=
      g.kind === "skills"
        ? 23
        : previous === "skills"
          ? 24
          : previous === "work"
            ? 20
            : 19;
    room(44);
    for (const [i, t] of wrap(g.name, 510, "semi", 14).entries()) {
      if (i) y += 17;
      room(40);
      caps(t, "semi", 14, 10.6, 34);
    }
    add(34, y + 6.5, "", "regular", 10, "#074647", "", { rule: true });
    y += g.kind === "study" ? 20 : g.kind === "skills" ? 21 : 22;
    for (const [i, m] of items.entries()) {
      if (i) y += g.kind === "study" ? 19 : g.kind === "skills" ? 14 : 17;
      forRow(m, g);
    }
    previous = g.kind;
  }
  return pages;
}
export const faces = Object.keys(widths) as Face[];
export async function makePdf(
  r: Resume,
  load: (font: Face) => Promise<Uint8Array>,
  library?: { default: new (config: object) => PDF },
) {
  const file = "export-pdf";
  const Pdf = (
    library || (await import(/* @vite-ignore */ "/engine/" + file + ".mjs"))
  ).default;
  const pdf: PDF = new Pdf({
    autoFirstPage: false,
    margin: 0,
    info: { Title: r.name + " – CV", Author: r.name },
  });
  const fonts = await Promise.all(faces.map(load));
  faces.forEach((f, i) => pdf.registerFont(f, fonts[i]));
  const chunks: Uint8Array[] = [];
  const blob = new Promise<Blob>((yes, no) => {
    pdf.on("data", (chunk: Uint8Array) => chunks.push(chunk));
    pdf.on("error", no);
    pdf.on("end", () =>
      yes(
        new Blob(
          chunks.map((x) => new Uint8Array(x).buffer),
          { type: "application/pdf" },
        ),
      ),
    );
  });
  for (const page of layout(r)) {
    pdf.addPage({ size: [pageW, pageH], margin: 0 });
    for (const p of page) {
      const { x, y, size, font, color, text, url } = p;
      if (p.rule) {
        pdf.moveTo(x, y).lineTo(561, y).lineWidth(0.5).stroke(color);
        continue;
      }
      if (p.person) {
        pdf
          .circle(x + 3, y - 4.8, 1.3)
          .lineWidth(0.65)
          .stroke("#111");
        pdf
          .moveTo(x + 0.5, y)
          .quadraticCurveTo(x + 3, y - 6, x + 5.5, y)
          .stroke("#111");
        continue;
      }
      if (url)
        pdf.link(x, y - size, measure(text, font, size), size * 1.27, url);
      pdf
        .font(font)
        .fontSize(size)
        .fillColor(color)
        .text(text, x, y, {
          lineBreak: false,
          baseline: "alphabetic",
          features: { liga: false, kern: false },
        });
    }
  }
  pdf.end();
  return blob;
}
interface PDF {
  link: (x: number, y: number, w: number, h: number, url: string) => void;
  registerFont: (s: string, b: Uint8Array) => void;
  addPage: (o: object) => void;
  end: () => void;
  on: (name: string, cb: (v: Uint8Array) => void) => void;
  moveTo: (x: number, y: number) => PDF;
  lineTo: (x: number, y: number) => PDF;
  lineWidth: (x: number) => PDF;
  stroke: (s: string) => PDF;
  circle: (x: number, y: number, r: number) => PDF;
  quadraticCurveTo: (x: number, y: number, a: number, b: number) => PDF;
  font: (s: string) => PDF;
  fontSize: (n: number) => PDF;
  fillColor: (s: string) => PDF;
  text: (s: string, x: number, y: number, o: object) => void;
}
export async function exportPdf(r: Resume) {
  const blob = await makePdf(r, async (f) => {
    const res = await fetch("/cv/" + f + ".ttf");
    if (!res.ok) throw Error("Please reconnect to download the CV fonts.");
    return new Uint8Array(await res.arrayBuffer());
  });
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(blob);
  anchor.download =
    (r.name.replace(/[^a-zA-Z0-9-]+/g, "_") || "General") + "_CV.pdf";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 30000);
}
