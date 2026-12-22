import { z } from "zod";
import type { Vault, Fact } from "./core";
import { isSensitive } from "./extraction";

const text = z.string().max(60000);
export const itemSchema = z.object({
  heading: text,
  detail: text,
  place: text,
  dates: text,
  extra: text,
  url: text,
  points: text,
});
export const resumeSchema = z.object({
  name: text,
  title: text,
  summary: text,
  contacts: z.array(z.object({ text, url: text })),
  sections: z.array(
    z.object({
      name: text,
      kind: z.enum(["work", "study", "skills"]),
      items: z.array(itemSchema),
    }),
  ),
});
export type Resume = z.infer<typeof resumeSchema>;
export type Entry = z.infer<typeof itemSchema>;
export type Section = Resume["sections"][number];
export function entry(heading = "", detail = ""): Entry {
  return {
    heading,
    detail,
    place: "",
    dates: "",
    extra: "",
    url: "",
    points: "",
  };
}
export function emptyResume(): Resume {
  return {
    name: "",
    title: "",
    summary: "",
    contacts: [],
    sections: [
      "Education",
      "Experience",
      "Projects",
      "Skills",
      "Positions of Responsibility",
    ].map((name) => ({
      name,
      kind:
        name === "Skills" ? "skills" : name === "Education" ? "study" : "work",
      items: [],
    })),
  };
}
export const lines = (s: string) =>
  s
    .split(/\n+/)
    .map((x) => x.replace(/^\s*[-•]\s*/, "").trim())
    .filter(Boolean);
export function safeLink(s: string) {
  try {
    const u = new URL(s.trim());
    if (
      ["https:", "http:", "mailto:", "tel:"].includes(u.protocol) &&
      !u.password &&
      !u.username
    )
      return u.href;
  } catch {}
  return "";
}
export function asText(r: Resume) {
  const rows = [
    r.name,
    r.title,
    r.contacts
      .map((c) =>
        [
          c.text,
          c.url && !c.text.includes(c.url) && /^https?:/i.test(c.url)
            ? c.url
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      )
      .join(" | "),
    r.summary,
  ];
  for (const g of r.sections) {
    if (!g.items.length) continue;
    rows.push("\n" + g.name.toUpperCase());
    for (const m of g.items) {
      rows.push(
        [m.heading, m.detail, m.extra, m.place, m.dates, m.url]
          .filter(Boolean)
          .join(" | "),
        ...lines(m.points).map((t) => "- " + t),
      );
    }
  }
  return rows.filter(Boolean).join("\n").trim();
}
export async function loadReference() {
  const res = await fetch("/api/general-cv", { cache: "no-store" });
  if (!res.ok)
    throw Error(
      "The private starting CV is unavailable. Retry while signed in.",
    );
  const stream = new Blob([await res.arrayBuffer()])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return resumeSchema.parse(await new Response(stream).json());
}
export function saveResume(v: Vault, r: Resume): Partial<Vault> {
  const master = asText(r);
  if (master.length > 79000)
    throw Error("This CV is too long. Shorten a section before saving.");
  const changed = v.master !== master;
  return {
    master,
    general: r,
    generalHistory:
      v.general && JSON.stringify(v.general) !== JSON.stringify(r)
        ? [v.general, ...(v.generalHistory || [])].slice(0, 6)
        : v.generalHistory || [],
    cvHistory:
      changed && v.master && (!v.general || asText(v.general) !== v.master)
        ? [v.master, ...v.cvHistory].slice(0, 6)
        : v.cvHistory,
  };
}
const map: Record<string, string> = {
  Degree: "Education",
  Education: "Education",
  University: "Education",
  Coursework: "Education",
  Major: "Education",
  CGPA: "Education",
  GPA: "Education",
  "Graduation year": "Education",
  "Graduation date": "Education",
  Experience: "Experience",
  "Current company": "Experience",
  "Job title": "Experience",
  Projects: "Projects",
  Research: "Research",
  Publications: "Publications",
  Skills: "Skills",
  Certifications: "Certifications",
  Awards: "Awards",
  Languages: "Skills",
  Leadership: "Positions of Responsibility",
  Volunteering: "Positions of Responsibility",
  "Project URL": "Projects",
  "GitHub repository": "Projects",
  "Credential URL": "Certifications",
  "Publication URL": "Publications",
  "Repository URL": "Projects",
};
const contactKeys = [
  "Email",
  "Phone",
  "LinkedIn",
  "GitHub",
  "Portfolio",
  "Website URL",
  "Google Scholar",
  "ORCID",
  "Kaggle",
  "Location",
];
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
export type Update = Pick<Fact, "id" | "label" | "value" | "source"> & {
  target: string;
};
export function updates(r: Resume, v: Vault): Update[] {
  const content = norm(asText(r));
  const seen = new Set<string>();
  const result: Update[] = [];
  const all = [
    ...v.facts,
    ...v.skills
      .filter((s) => s.level !== "Learning")
      .map((s, i) => ({
        label: "Skills",
        value: s.name,
        source: "Available skills",
        id: "skill-" + i,
      })),
  ];
  for (const f of all) {
    const target = ["Summary", "Full name"].includes(f.label)
      ? f.label
      : contactKeys.includes(f.label)
        ? "Contact"
        : map[f.label];
    const t = norm(f.value);
    if (
      !target ||
      typeof target !== "string" ||
      !t ||
      isSensitive(f.label) ||
      /passport|national id|birth date|date of birth|bank account|social security|api key|password/i.test(
        t,
      ) ||
      seen.has(t)
    )
      continue;
    const exists =
      f.label === "Skills"
        ? r.sections.some(
            (g) =>
              g.kind === "skills" &&
              g.items.some((i) =>
                i.detail.split(/[,;]/).some((s) => norm(s) === t),
              ),
          )
        : content.includes(t);
    if (exists) continue;
    seen.add(t);
    result.push({ ...f, target });
  }
  return result;
}
export function applyUpdates(r: Resume, picks: Update[]) {
  const copy = structuredClone(r);
  for (const f of picks) {
    const val = f.value.trim();
    if (!val) continue;
    if (f.target === "Full name") {
      copy.name = val;
      continue;
    }
    if (f.target === "Summary") {
      copy.summary = val;
      continue;
    }
    if (f.target === "Contact") {
      const url = safeLink(
        f.label === "Phone"
          ? "tel:" + val.replace(/[^\d+]/g, "")
          : f.label === "Email"
            ? "mailto:" + val
            : val,
      );
      const index = copy.contacts.findIndex((c) =>
        f.label === "Email"
          ? c.url.startsWith("mailto:")
          : f.label === "Phone"
            ? c.url.startsWith("tel:")
            : false,
      );
      const contact = { text: val, url };
      if (index >= 0) copy.contacts[index] = contact;
      else copy.contacts.push(contact);
      continue;
    }
    let g = copy.sections.find((s) => norm(s.name) === norm(f.target));
    if (!g) {
      g = {
        name: f.target,
        kind:
          f.target === "Skills"
            ? "skills"
            : f.target === "Education"
              ? "study"
              : "work",
        items: [],
      };
      copy.sections.push(g);
    }
    if (g.kind === "skills") {
      const heading = f.label === "Languages" ? "Spoken" : "Additional";
      const prev = g.items.find((i) => i.heading === heading);
      if (prev) prev.detail += ", " + val;
      else g.items.push(entry(heading, val));
    } else if (safeLink(val)) {
      g.items.push({ ...entry(f.label), url: val });
    } else if (
      [
        "GPA",
        "CGPA",
        "Graduation year",
        "Graduation date",
        "Major",
        "Coursework",
      ].includes(f.label)
    ) {
      g.items.push(entry(f.label, val));
    } else {
      const [head, ...rest] = lines(val);
      if (head) g.items.push({ ...entry(head), points: rest.join("\n") });
    }
  }
  return copy;
}
export function referenceSkills(r?: Resume) {
  return (
    r?.sections
      .filter((s) => s.kind === "skills")
      .flatMap((s) =>
        s.items
          .filter((i) => !/spoken/i.test(i.heading))
          .flatMap((i) =>
            i.detail
              .split(/[,;]/)
              .map((s) => s.trim())
              .filter(Boolean),
          ),
      ) || []
  );
}
