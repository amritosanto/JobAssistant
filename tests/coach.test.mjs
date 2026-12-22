import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync as read } from "node:fs";
import { gzipSync } from "node:zlib";
import { blank, parseVault, matchingSkills, fit, tailor } from "../lib/core.ts";
import {
  emptyResume,
  entry,
  updates,
  applyUpdates,
  saveResume,
  asText,
  safeLink,
  loadReference,
} from "../lib/resume.ts";
import { layout, makePdf } from "../lib/cv-layout.ts";
import { referenceResponse } from "../app/api/general-cv/reference.ts";
import { coach, coachPrompt, matchesFilter } from "../lib/assistant.ts";
const doc = () => {
  const d = emptyResume();
  d.name = "Jin Test";
  d.title = "Engineer";
  d.summary = "Builds search systems.";
  d.contacts = [{ text: "Profile", url: "https://example.org/profile" }];
  d.sections[2].items.push({
    ...entry("Retrieval baseline", "Python"),
    url: "https://example.org/project",
    points: "Built a demo.\nImproved test coverage.",
  });
  d.sections[3].items.push(entry("Tools", "Python, SQL"));
  return d;
};
function context(page = 0) {
  const v = blank();
  v.general = doc();
  v.master = asText(v.general);
  const j = {
    id: "j1",
    title: "AI intern",
    company: "Example",
    url: "",
    mode: "Remote",
    location: "India",
    type: "Internship",
    skills: ["Python", "SQL", "Pandas"],
    description: "Build a model",
    date: "",
    source: "Test",
  };
  const other = {
    ...j,
    id: "j2",
    company: "Lab",
    title: "Engineer",
    skills: ["Pandas", "R"],
    type: "Full-time",
    mode: "Hybrid",
  };
  const all = [j, other];
  return { v, page, all, ordered: all, queue: [], due: [] };
}
test("all 18 assistant shortcuts work without a model", () => {
  const hints = [
    ["Best matches", "Find remote internships", "Compare first two roles"],
    ["Summarize applications", "Show follow-ups", "Draft a follow-up"],
    ["Review my CV", "Review updates", "Download PDF"],
    ["Summarize my facts", "Show embedded links", "Import document"],
    ["Review my skills", "Check missing evidence", "Add a skill"],
    ["Show top gaps", "Weekly learning plan", "Show required skills"],
  ];
  hints.forEach((group, p) =>
    group.forEach((q) => assert.ok(coach(q, context(p)).answer, q)),
  );
});
test("comparison respects displayed order and follow-ups identify a single role", () => {
  const c = context();
  c.ordered = [...c.ordered].reverse();
  const a = coach("Compare the first two roles", c);
  assert.match(a.answer, /Engineer · Lab[\s\S]*AI intern · Example/);
  assert.equal(a.actions[0].value, "j2");
  assert.equal(coach("Explain the first job match", c).focus, "j2");
  assert.equal(
    coach("Queue that role", { ...c, focus: "j1" }).effect.value,
    "j1",
  );
  assert.equal(coach("Queue the second job", c).effect.value, "j1");
  assert.ok(!coach("Remove the first role from my queue", c).effect);
});
test("search and filter use the same requirements, unrelated questions never mutate jobs", () => {
  const c = context(),
    f = coach("Find me remote AI internships in India", c).effect.filter;
  assert.deepEqual(
    c.all.filter((j) => matchesFilter(j, f)).map((j) => j.id),
    ["j1"],
  );
  for (const s of [
    "Write a cover letter for this job",
    "How should I prepare for my interview?",
    "What is the best way to find remote jobs?",
    "How can I learn Python for a new job?",
    "Why was my application rejected?",
    "Rewrite the first CV bullet",
    "Should I apply for this job?",
  ]) {
    const a = coach(s, c);
    assert.ok(!a.effect, s);
    assert.ok(a.reason, s);
  }
  c.all.push({ ...c.all[0], id: "j3" });
  assert.equal(coach("Apply at Example", c).actions.length, 2);
  assert.ok(!coach("Queue Example", c).effect);
  assert.ok(!coach("Queue Unknown Employer", c).effect);
});
test("applied answers use actual tracked dates, including a draft with no send action", () => {
  const c = context(1),
    a = {
      job: c.all[1],
      submitted: "2026-04-07",
      stage: "Interview",
      follow: "2026-04-11",
    };
  c.due = [a];
  c.v.applied = [a];
  assert.match(coach("Show follow-ups", c).answer, /2026-04-11/);
  assert.match(coach("Show me my applications", c).answer, /Interview/);
  const d = coach("Draft a follow-up", c);
  assert.match(d.answer, /Engineer position submitted on 2026-04-07/);
  assert.equal(d.effect, undefined);
});
test("CV, files, skills and required skills reflect real data", () => {
  const c = context(2);
  assert.match(coach("Review my CV", c).answer, /Retrieval baseline/);
  assert.equal(coach("Update my CV", c).effect.value, "refresh");
  assert.equal(coach("Add a project to my CV", c).effect.value, "cvAdd:2");
  assert.equal(coach("Edit my education", c).effect.value, "cvSection:0");
  assert.match(
    coach("Which roles fit my skills?", c).answer,
    /ranked by skill overlap/,
  );
  assert.match(
    coach("Explain the first match", c).answer,
    /Retrieval baseline/,
  );
  assert.equal(coach("Download PDF", c).effect.kind, "pdf");
  assert.match(coach("Show embedded links", c).answer, /example.org\/project/);
  assert.equal(coach("Add Python", c).effect.value, "Python");
  assert.match(coach("Show my skills", c).answer, /Python/);
  assert.match(coach("What skills am I missing?", c).answer, /Pandas \(2\)/);
  assert.match(coach("Weekly learning plan", c).answer, /This week · Pandas/);
  c.queue = [c.all[0]];
  assert.match(coach("Show gaps", c).answer, /Pandas \(1\)/);
  assert.equal(fit(c.all[0], matchingSkills(c.v)).score, 67);
  c.v.skills.push({ name: "SQL", level: "Learning", evidence: "" });
  assert.equal(fit(c.all[0], matchingSkills(c.v)).score, 33);
  assert.match(tailor(c.v, c.all[0]), /Tools \| Python, SQL/);
});
test("local prompt includes the selected job, past turns and CV, omitting private facts", () => {
  const c = context();
  c.v.facts = [
    { id: "a", source: "test", label: "Passport number", value: "ID-ZZZ-999" },
  ];
  c.v.chat = [{ q: "Why?", a: "Relevant search experience" }];
  const input = coachPrompt("Explain this role", c, "j2");
  assert.match(input, /Relevant search experience/);
  assert.match(input, /Engineer/);
  assert.match(input, /Retrieval baseline/);
  assert.doesNotMatch(input, /ID-ZZZ/);
});
test("CV suggestions require approval, preserve a previous master and survive backup parsing", () => {
  const v = context().v;
  v.master = "Original master";
  v.facts = ["Passport number", "Projects", "Full name", "Awards"].map(
    (label, i) => ({
      id: String(i),
      source: "Profile",
      label,
      value: ["secret", "New work", v.general.name, "Research prize"][i],
    }),
  );
  const available = updates(v.general, v);
  assert.deepEqual(
    available.map((x) => x.label),
    ["Projects", "Awards"],
  );
  const copy = applyUpdates(v.general, available.slice(0, 1));
  const out = parseVault({ ...v, ...saveResume(v, copy) });
  assert.equal(out.cvHistory[0], "Original master");
  assert.deepEqual(out.generalHistory[0], v.general);
  assert.match(out.master, /New work/);
  assert.doesNotMatch(out.master, /Research prize|secret/);
  assert.doesNotMatch(asText(v.general), /New work/);
  assert.equal(safeLink("javascript:alert(1)"), "");
});
test("only the signed-in owner can retrieve the private starting document, decoded by the client", async () => {
  const owner = { userId: "example", email: "owner@example.org" },
    r = doc();
  const seed =
    owner.email + "|" + gzipSync(JSON.stringify(r)).toString("base64");
  for (const user of [
    null,
    { ...owner, userId: "" },
    { ...owner, email: "another@example.org" },
  ])
    assert.equal(referenceResponse(user, seed).status, 404);
  const res = referenceResponse(owner, seed);
  assert.match(res.headers.get("Cache-Control"), /no-store/);
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => res;
    assert.deepEqual(await loadReference(), r);
  } finally {
    globalThis.fetch = original;
  }
});
test("long edits reflow to new pages, preserve every bullet, and stay inside the page margins", () => {
  const r = doc();
  r.sections[2].items[0].points = Array.from(
    { length: 175 },
    (_, i) => "Line " + i + " · " + "analysis ".repeat(28),
  ).join("\n");
  const pages = layout(r);
  assert.ok(pages.length > 2);
  assert.equal(
    pages.flat().filter((x) => x.text.startsWith("- Line ")).length,
    175,
  );
  assert.ok(pages.flat().every((x) => x.x > 0 && x.y > 0 && x.y <= 811));
});
test("browser PDF export produces selectable A4 text and clickable project links", async () => {
  const library = await import("../public/engine/export-pdf.mjs");
  const blob = await makePdf(
    doc(),
    (f) => read("public/cv/" + f + ".ttf"),
    library,
  );
  const pdfjs = await import(
    "../deps/node_modules/pdfjs-dist/legacy/build/pdf.mjs"
  );
  const t = pdfjs.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    useSystemFonts: false,
  });
  const d = await t.promise,
    p = await d.getPage(1);
  assert.equal(d.numPages, 1);
  assert.equal(Math.round(p.view[3]), 842);
  assert.ok(
    (await p.getTextContent()).items.some((i) =>
      i.str?.includes("Retrieval baseline"),
    ),
  );
  assert.ok(
    (await p.getAnnotations()).some(
      (a) => a.url === "https://example.org/project",
    ),
  );
  await t.destroy();
});
