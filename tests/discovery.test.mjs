import { test } from "node:test";
import assert from "node:assert/strict";
import { blank, boards } from "../lib/core.ts";
import {
  track2028,
  readBoard,
  endpointFor,
  highlights,
  classHint,
  closing,
} from "../lib/boards.ts";
import { reconcile, allBoards } from "../lib/discovery.ts";
const day = "2026-12-22";
const now = Date.parse(day + "T12:00Z");
const role = {
  id: "a",
  board: "OpenAI",
  company: "OpenAI",
  source: "Ashby",
  title: "Machine Learning Intern",
  type: "Internship",
  location: "India",
  skills: ["Python"],
  description: "Students graduating in 2028",
  date: day,
  url: "https://jobs.ashbyhq.com/example/a",
  checked: new Date(now).toISOString(),
};
const sample = (k) => ({ ...role, id: k, url: role.url + k });
const vault = () => ({ ...blank(), discovery: false, sources: ["OpenAI"] });
test("directory has distinct names and only configured HTTPS endpoints", () => {
  assert.equal(new Set(allBoards).size, allBoards.length);
  assert.ok(allBoards.length > 200);
  for (const name of allBoards)
    assert.equal(new URL(endpointFor(name)).protocol, "https:");
  assert.throws(() => endpointFor("__proto__"));
  assert.throws(() => endpointFor("external.example"));
  assert.equal(boards["Squarepoint Capital"], "g:squarepointcapital");
});
test("first-party searches and aggregator feeds parse public links, timestamps and employer names", async () => {
  const anchor =
    '<a href="jobs/results/987-test" aria-label="Learn more about AI Intern">Google</a>';
  const sources = [
    [
      "Microsoft",
      {
        data: {
          positions: [
            {
              id: "123",
              name: "AI Intern",
              locations: ["India"],
              postedTs: now / 1000,
            },
          ],
        },
      },
    ],
    [
      "Amazon",
      {
        jobs: [
          {
            id: "123",
            title: "AI Intern",
            job_path: "/en/jobs/123",
            posted_date: day,
          },
        ],
      },
    ],
    ["Google", anchor],
    [
      "Arbeitnow",
      {
        data: [
          {
            slug: "123",
            company_name: "Demo",
            title: "AI Intern",
            url: "https://example.org/role",
            created_at: now / 1000,
          },
        ],
      },
    ],
    [
      "Jobicy",
      {
        jobs: [
          {
            id: "123",
            companyName: "Demo",
            jobTitle: "AI Intern",
            url: "https://example.org/role",
            pubDate: day,
          },
        ],
      },
    ],
    [
      allBoards.find((name) => boards[name].startsWith("l:")),
      [
        {
          id: "123",
          text: "AI Intern",
          hostedUrl: "https://jobs.lever.co/example/123",
          createdAt: now,
        },
      ],
    ],
  ];
  for (const [name, body] of sources) {
    const [j] = await readBoard(
      typeof body === "string" ? new Response(body) : Response.json(body),
      name,
      day,
    );
    assert.equal(j.board, name);
    assert.ok(track2028(j));
    assert.equal(classHint(j), "Check graduation window");
    if (name !== "Google") assert.equal(j.date, day);
    if (name === "Arbeitnow" || name === "Jobicy")
      assert.equal(j.company, "Demo");
  }
  await assert.rejects(readBoard(new Response("blocked"), "Google", day));
});
test("known deadlines exclude closed postings and a cohort label is not a determination", async () => {
  assert.equal(closing("Apply by December 31st, 2026"), "2026-12-31");
  const jobs = await readBoard(
    Response.json({
      jobs: [
        {
          id: "123",
          jobUrl: role.url,
          title: role.title,
          descriptionPlain: "Application deadline: Dec 21, 2026",
        },
      ],
    }),
    "OpenAI",
    day,
  );
  assert.deepEqual(jobs, []);
  assert.equal(classHint(role), "2028 mentioned");
  assert.equal(
    highlights(Array.from({ length: 12 }, (_, i) => sample(String(i)))).length,
    4,
  );
});
test("only new strong matches alert, older highlights and expired results are removed, pins and manual work survive", () => {
  const v = vault();
  v.jobs = [
    sample("old"),
    sample("saved"),
    sample("draft"),
    { ...sample("manual"), source: "Manual" },
  ];
  v.queue = ["saved"];
  v.drafts = { draft: "Draft" };
  const scan = reconcile(
    v,
    { OpenAI: [role, role, { ...sample("expired"), deadline: "2026-12-01" }] },
    undefined,
    now,
  );
  assert.deepEqual(
    scan.jobs.map((j) => j.id),
    ["a", "saved", "draft", "manual"],
  );
  assert.deepEqual(scan.unseen, ["a"]);
  assert.ok(scan.jobs.filter((j) => j.unconfirmed).length === 2);
  assert.deepEqual(
    reconcile(
      { ...v, ...scan, unseen: [] },
      { OpenAI: [role] },
      undefined,
      now + 10000,
    ).unseen,
    [],
  );
});
test("failed sources retain earlier listings for at most 48 hours with a warning", () => {
  const v = { ...vault(), jobs: [role] };
  assert.equal(reconcile(v, {}, undefined, now + 7200000).jobs[0].stale, true);
  assert.equal(reconcile(v, {}, undefined, now + 49 * 3600000).jobs.length, 0);
  assert.deepEqual(reconcile(v, { OpenAI: [] }, undefined, now).jobs, []);
});
