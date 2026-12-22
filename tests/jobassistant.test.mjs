import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  blank,
  parseJobs,
  parseVault,
  extractSkills,
  extractFacts,
  cv,
  fit,
  dedup,
  lifecycle,
  inferStatus,
  tailor,
  urlOK,
} from "../lib/core.ts";
import { readBoard } from "../lib/boards.ts";
import { backup, restore } from "../lib/vault.ts";
const jobs = parseJobs(JSON.parse(readFileSync("lib/listings.json", "utf-8")));
const j = jobs[0];
const candidate = blank();
candidate.facts = extractFacts(
  "Full name: First Last\nEmail: first@example.org\nPassport: ABCD-123\nEducation: Masters",
  "document",
);
candidate.skills = [
  { name: "Python", level: "Intermediate", evidence: "Project" },
  { name: "NLP", level: "Learning", evidence: "" },
];
test("Empty state", () => assert.deepEqual(parseVault(blank()), blank()));
test("Job URLs are HTTPS", () => {
  assert.ok(!urlOK("javascript:void(0)"));
  assert.throws(() => parseJobs([{ ...j, url: "file:///etc" }]));
});
test("Detects CV keywords and maps related terms", () =>
  assert.deepEqual(extractSkills("Python ML SQL C++ LLM").slice(0, 5), [
    "Python",
    "SQL",
    "Machine Learning",
    "LLMs",
    "C++",
  ]));
test("Keeps custom identifiers out of a refreshed CV", () => {
  assert.equal(candidate.facts.length, 4);
  assert.ok(!cv(candidate).includes("ABCD"));
  assert.ok(cv(candidate).includes("first@example.org"));
});
test("Skills marked as learning do not affect fit", () =>
  assert.deepEqual(fit(j, candidate.skills).hit, ["Python"]));
test("Tailoring preserves the original", () => {
  const x = { ...candidate, master: "First Last\nSKILLS\nSQL, Python" };
  assert.ok(tailor(x, j).includes("Python, SQL"));
  assert.ok(x.master.endsWith("SQL, Python"));
});
test("Job IDs in query strings are distinct and identical postings collapse", () => {
  const a = { ...j, url: "https://example.com/role?id=1" };
  assert.equal(
    dedup([
      a,
      { ...a, id: "3", url: a.url + "&utm_campaign=launch" },
      { ...a, id: "2", url: "https://example.com/role?id=2" },
    ]).length,
    2,
  );
});
test("Pending becomes inferred, not employer-confirmed, then drops after seven days", () => {
  const a = { stage: "Pending", start: "2027-02-01", history: [] };
  const r = lifecycle([a], "2027-02-01");
  assert.equal(r[0].stage, "Rejected (inferred)");
  assert.equal(lifecycle(r, "2027-02-07").length, 1);
  assert.equal(lifecycle(r, "2027-02-08").length, 0);
  assert.equal(lifecycle([{ ...a, stage: "Offer" }], "2027-02-20").length, 1);
});
test("Email signals are suggestions", () => {
  assert.equal(inferStatus("We are pleased to offer you a role"), "Offer");
  assert.equal(
    inferStatus("We regret to inform you after the interview"),
    "Rejected",
  );
  assert.equal(inferStatus("how are you?"), "");
});
test("Encrypted backup round trip and wrong password rejection", async () => {
  const saved = await backup(candidate, "correct test passphrase");
  assert.ok(!saved.includes("First Last"));
  assert.deepEqual(await restore(saved, "correct test passphrase"), candidate);
  await assert.rejects(restore(saved, "different thing"));
});
test("Board parsing drops unsafe and unlisted roles", async () => {
  const t = {
    title: "Python Intern",
    id: 4,
    location: { name: "London" },
    absolute_url: "https://example.com/4",
    content: "&lt;p&gt;SQL&lt;/p&gt;",
  };
  const resp = await readBoard(
    Response.json({
      jobs: [
        t,
        { ...t, isListed: false },
        { ...t, absolute_url: "javascript:bad" },
      ],
    }),
    "Stripe",
  );
  assert.equal(resp.length, 1);
  assert.equal(resp[0].location, "London");
  assert.equal(resp[0].type, "Internship");
  assert.ok(resp[0].skills.includes("SQL"));
});
test("Ashby mapping", async () => {
  const r = await readBoard(
    Response.json({
      jobs: [
        {
          id: "xyz",
          title: "Engineer",
          jobUrl: "https://example.org/test",
          location: "US",
          descriptionPlain: "Python",
          employmentType: "FullTime",
        },
      ],
    }),
    "OpenAI",
  );
  assert.equal(r[0].type, "Full-time");
});
