import { env } from "cloudflare:workers";
import { boards, dedup, type Job } from "@/lib/core";
import { fetchJobs, highlights, track2028 } from "@/lib/boards";
import { allBoards, batchSize, cycle, type BoardReport } from "@/lib/discovery";

type RecordRow = Omit<BoardReport, "arrivals"> & {
  items: string;
  highlights: string;
  arrivals: string;
};
const db = () => env.DB!;
const freshFor = cycle - 30 * 60000;
export async function collect(board: string) {
  const special = ["Microsoft", "Amazon", "Google"].includes(board);
  if (!special) return fetchJobs(board);
  const result: Job[] = [];
  let complete = 0;
  for (const q of ["intern", "machine learning", "research intern India"]) {
    try {
      result.push(...(await fetchJobs(board, q)));
      complete++;
    } catch {}
  }
  if (!complete || !result.length) throw Error("No results");
  return dedup(result)
    .sort(
      (a, b) => +track2028(b) - +track2028(a) || b.date.localeCompare(a.date),
    )
    .slice(0, 75);
}
const ready = (row: { updated?: string | null }, age: number) =>
  row.updated && Date.now() - Date.parse(row.updated) < age;
export async function syncBoard(board: string) {
  const old = await db()
    .prepare(
      "SELECT updated,attempt,total,issue,highlights,arrivals FROM feeds WHERE board=?",
    )
    .bind(board)
    .first<RecordRow>();
  if (
    old &&
    ((ready(old, freshFor) && !old.issue) ||
      Date.now() - Date.parse(old.attempt) < 120000)
  )
    return { board, ok: !old.issue, kept: true };
  const now = new Date().toISOString();
  let records: Job[];
  try {
    records = await collect(board);
  } catch (e) {
    const issue =
      e instanceof Error && /^HTTP \d+$/.test(e.message)
        ? e.message
        : "Source unavailable";
    await db()
      .prepare(
        "INSERT INTO feeds(board,attempt,issue) VALUES (?,?,?) ON CONFLICT(board) DO UPDATE SET attempt=excluded.attempt,issue=excluded.issue WHERE feeds.attempt<excluded.attempt",
      )
      .bind(board, now, issue)
      .run();
    return { board, ok: false, issue };
  }
  const jobs = records.map((j) => ({ ...j, checked: now })),
    pick = highlights(jobs);
  const known = new Set<string>(
    JSON.parse(old?.highlights || "[]").map((j: Job) => j.id),
  );
  const arrivals = old?.updated
    ? pick.filter((j) => track2028(j) && !known.has(j.id)).map((j) => j.id)
    : [];
  await db()
    .prepare(
      "INSERT INTO feeds(board,attempt,updated,total,items,highlights,arrivals) VALUES (?,?,?,?,?,?,?) ON CONFLICT(board) DO UPDATE SET attempt=excluded.attempt,updated=excluded.updated,issue=NULL,total=excluded.total,items=excluded.items,highlights=excluded.highlights,arrivals=excluded.arrivals WHERE feeds.attempt<excluded.attempt",
    )
    .bind(
      board,
      now,
      now,
      jobs.length,
      JSON.stringify(jobs),
      JSON.stringify(pick),
      JSON.stringify(arrivals),
    )
    .run();
  return { board, ok: true, count: jobs.length, arrivals: arrivals.length };
}
export async function batch(index: number) {
  const names = allBoards.slice(
    index * batchSize,
    index * batchSize + batchSize,
  );
  const results = [];
  for (let i = 0; i < names.length; i += 2)
    results.push(...(await Promise.all(names.slice(i, i + 2).map(syncBoard))));
  return results;
}
export async function getBoard(board: string) {
  if (!Object.hasOwn(boards, board)) return null;
  const row = await db()
    .prepare("SELECT updated,items,issue FROM feeds WHERE board=?")
    .bind(board)
    .first<RecordRow>();
  if (!row || !ready(row, 2 * 86400000)) return null;
  return {
    jobs: JSON.parse(row.items) as Job[],
    stale: !!row.issue || !ready(row, 2 * cycle),
    updated: row.updated,
  };
}
export async function readFeed(summary = false) {
  const { results } = await db()
    .prepare(
      "SELECT board,updated,attempt,issue,total,highlights,arrivals FROM feeds ORDER BY board",
    )
    .all<RecordRow>();
  const reports: BoardReport[] = [],
    jobs: Job[] = [],
    arrivals: Job[] = [];
  let latest = "",
    count = 0,
    ok = 0;
  for (const row of results) {
    if (!Object.hasOwn(boards, row.board)) continue;
    const { board, attempt, updated, issue, total } = row;
    reports.push({ board, attempt, updated, issue, total });
    if (!updated || !ready(row, 2 * 86400000)) continue;
    if (updated > latest) latest = updated;
    const stale = !!issue || !ready(row, 2 * cycle);
    if (!stale) {
      ok++;
      count += total;
    }
    const ids: string[] = JSON.parse(row.arrivals);
    for (const j of JSON.parse(row.highlights) as Job[]) {
      if (!summary) jobs.push({ ...j, stale });
      if (!stale && ready(row, cycle) && ids.includes(j.id)) arrivals.push(j);
    }
  }
  const status = {
    sources: allBoards.length,
    batches: Math.ceil(allBoards.length / batchSize),
    attempted: reports.length,
    ok,
    count,
    latest,
    failed: reports.filter((r) => r.issue).map((r) => r.board),
    newMatches: arrivals.length,
  };
  if (summary)
    return {
      ...status,
      links: arrivals
        .slice(0, 8)
        .map((j) => ({ title: j.title, company: j.company, url: j.url })),
    };
  return { ...status, reports, jobs };
}
