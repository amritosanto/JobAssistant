import {
  boards,
  dedup,
  fit,
  matchingSkills,
  parseJobs,
  type Vault,
  type Job,
} from "./core";
import { day, track2028, student } from "./boards";

export const priorityBoards = [
  "Microsoft",
  "Google",
  "Amazon",
  "Jobicy",
  "Arbeitnow",
];
export const allBoards = [
  ...priorityBoards,
  ...Object.keys(boards).filter((b) => !priorityBoards.includes(b)),
];
export const batchSize = 4;
export const cycle = 6 * 3600000;
export type BoardReport = {
  board: string;
  attempt: string;
  updated: string | null;
  issue: string | null;
  total: number;
  arrivals?: string[];
};
export type Radar = { reports: BoardReport[]; jobs: Job[]; latest: string };
export const boardKey = (j: Job) => j.board || j.company;
export function isExpired(j: Job, today = day(Date.now())) {
  return !!j.deadline && j.deadline < today;
}
export function strongMatch(j: Job, v: Vault) {
  const match = fit(j, matchingSkills(v));
  return (
    track2028(j) ||
    ((student(j) || /new grad|entry.level/i.test(j.title)) &&
      match.hit.length >= 2 &&
      match.score >= 45)
  );
}
export function reconcile(
  v: Vault,
  fetched: Record<string, Job[]>,
  radar: Radar | undefined,
  now = Date.now(),
) {
  const wide = v.discovery !== false,
    today = day(now);
  const selected = [
    ...new Set([...v.sources, ...(wide ? priorityBoards : [])]),
  ];
  const reports = new Map((radar?.reports || []).map((r) => [r.board, r]));
  const fresh = selected.flatMap((n) => fetched[n] || []);
  const featured = wide
    ? (radar?.jobs || []).filter((j) => !fetched[boardKey(j)])
    : [];
  const confirmed = dedup([...fresh, ...featured]).filter(
    (j) => !isExpired(j, today) && !v.hidden.includes(j.id),
  );
  const retained = v.jobs.flatMap((j) => {
    if (j.source === "Manual") return [j];
    const board = boardKey(j),
      record = reports.get(board),
      pinned = v.queue.includes(j.id) || !!v.drafts[j.id];
    const missing = selected.includes(board)
      ? !fetched[board] && (!record?.updated || !!record.issue)
      : wide && (!record?.updated || !!record.issue);
    if (!pinned && (!missing || isExpired(j, today))) return [];
    if (!pinned && j.checked && now - Date.parse(j.checked) > 2 * 86400000)
      return [];
    if (
      !pinned &&
      !j.checked &&
      v.lastScan &&
      now - Date.parse(v.lastScan) > 2 * 86400000
    )
      return [];
    return [
      {
        ...j,
        stale: true,
        unconfirmed: !missing || isExpired(j, today),
        checked: j.checked || v.lastScan || undefined,
      },
    ];
  });
  const jobs = dedup([...confirmed, ...retained]);
  const known = new Set([
    ...v.jobs.map((j) => j.id),
    ...v.applied.map((a) => a.job.id),
    ...v.hidden,
  ]);
  const newIds = confirmed
    .filter((j) => !j.stale && !known.has(j.id) && strongMatch(j, v))
    .map((j) => j.id);
  const unseen = [...new Set([...(v.unseen || []), ...newIds])]
    .filter((id) => jobs.some((j) => j.id === id && !j.stale))
    .slice(-200);
  const failed = selected.filter(
    (n) => !fetched[n] || fetched[n].some((j) => j.stale),
  );
  const good =
    radar?.reports.filter(
      (r) => r.updated && !r.issue && now - Date.parse(r.updated) < cycle * 2,
    ).length || 0;
  const scanInfo =
    selected.length -
    failed.length +
    " of " +
    selected.length +
    " selected sources checked. " +
    confirmed.length +
    " listings after deduplication." +
    (failed.length ? " Unavailable or stale: " + failed.join(", ") + "." : "") +
    (wide
      ? radar
        ? " Cloud directory · " +
          good +
          " of " +
          allBoards.length +
          " sources checked within 12 hours."
        : " Cloud directory unavailable. Earlier results may appear."
      : "");
  return {
    jobs,
    unseen,
    lastScan: new Date(now).toISOString(),
    cloudScan: radar?.latest || v.cloudScan,
    scanInfo,
  };
}
export async function readRadar() {
  const res = await fetch("/api/feed", {
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw Error("Directory unavailable.");
  const data = (await res.json()) as Radar;
  return { ...data, jobs: parseJobs(data.jobs) };
}
