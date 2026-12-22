import { boards, extractSkills, urlOK, type Job } from "./core";
function plain(html: string) {
  const entities: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    nbsp: " ",
    quot: '"',
    apos: "'",
    "#39": "'",
  };
  return html
    .replace(/&amp;/g, "&")
    .replace(
      /&(#?\w+);/g,
      (_, k: string) =>
        entities[k] ||
        (/^#\d+$/.test(k) ? String.fromCharCode(Number(k.slice(1))) : " "),
    )
    .replace(/<\/(?:p|li|h\d)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n\s*/g, "\n")
    .trim();
}
type Row = Record<string, any>;
export function endpointFor(board: string, term = "intern") {
  if (!Object.hasOwn(boards, board)) throw Error("Unknown employer");
  const [kind, token] = boards[board].split(":");
  const slug = encodeURIComponent(token),
    q = encodeURIComponent(term);
  switch (kind) {
    case "g":
      return (
        "https://boards-api.greenhouse.io/v1/boards/" +
        slug +
        "/jobs?content=true"
      );
    case "a":
      return "https://api.ashbyhq.com/posting-api/job-board/" + slug;
    case "l":
      return "https://api.lever.co/v0/postings/" + slug + "?mode=json";
    case "s":
      return (
        "https://www.google.com/about/careers/applications/jobs/results/?q=" + q
      );
    case "m":
      return (
        "https://apply.careers.microsoft.com/api/pcsx/search?domain=microsoft.com&query=" +
        q +
        "&location=&start=0"
      );
    case "z":
      return (
        "https://www.amazon.jobs/en/search.json?offset=0&result_limit=50&sort=recent&base_query=" +
        q
      );
    case "j":
      return "https://jobicy.com/api/v2/remote-jobs?count=50";
    case "r":
      return "https://www.arbeitnow.com/api/job-board-api";
    default:
      throw Error("Unknown board");
  }
}
export function day(value: unknown) {
  if (!value) return "";
  const n =
    typeof value === "number"
      ? value < 1e11
        ? value * 1000
        : value
      : Date.parse(String(value));
  if (!Number.isFinite(n) || n < 946684800000 || n > 4102444800000) return "";
  return new Date(n).toISOString().slice(0, 10);
}
export function closing(text: string) {
  const m = text.match(
    /\b(?:applications? (?:must be (?:submitted|received) by|close[sd]? (?:on )?|deadline(?: is)?|will be accepted (?:until|through))|apply (?:by|before)|closing date)\s*[:\-]?\s*((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?,? 20\d\d|\d{1,2} [a-z]{3,10} 20\d\d|20\d\d-\d\d-\d\d)/i,
  );
  return m ? day(m[1].replace(/(\d)(st|nd|rd|th)\b/gi, "$1")) : "";
}
export function parseGoogle(html: string): Row[] {
  const block =
    /AF_initDataCallback\(\{key:\s*'ds:1',\s*hash:\s*'[^']+',\s*data:([\s\S]*?),\s*sideChannel:/.exec(
      html,
    );
  const links = new Map(
    [
      ...html.matchAll(
        /href="jobs\/results\/((\d+)[^"?]*)[^"]*"\s+aria-label="Learn more about ([^"]+)"/g,
      ),
    ].map((m) => [
      m[2],
      {
        id: m[2],
        jobUrl:
          "https://www.google.com/about/careers/applications/jobs/results/" +
          m[1],
        title: plain(m[3]),
      },
    ]),
  );
  if (block)
    try {
      const list = JSON.parse(block[1])[0];
      const jobs = list
        .filter((x: unknown[]) => Array.isArray(x) && links.has(String(x[0])))
        .map((x: any[]) => ({
          ...links.get(String(x[0])),
          title: x[1],
          location: x[9]?.map((r: string[]) => r[0]).join(" · "),
          content: [15, 4, 10, 3].map((i) => x[i]?.[1]).join("\n"),
          publishedAt: day(x[13]?.[0]),
        }));
      if (jobs.length) return jobs;
    } catch {
      /* fall back to the public job anchors */
    }
  if (!links.size) throw Error("Google returned no recognized posting links");
  return [...links.values()];
}
function normalize(row: Row, k: string): Row {
  switch (k) {
    case "l":
      return {
        id: row.id,
        title: row.text,
        location: row.categories?.location,
        jobUrl: row.hostedUrl,
        employmentType: row.categories?.commitment,
        workplaceType: row.workplaceType,
        publishedAt: day(row.createdAt),
        content: [
          row.descriptionPlain,
          ...(row.lists ?? []).map((a: Row) => a.content),
          row.additionalPlain,
        ].join("\n"),
      };
    case "m":
      return {
        id: row.id,
        title: row.name,
        jobUrl: new URL(
          row.positionUrl || "/careers/job/" + row.id,
          "https://apply.careers.microsoft.com",
        ).href,
        location: row.locations?.join(" · "),
        workplaceType: row.workLocationOption,
        publishedAt: day(row.postedTs),
        content: row.description || row.department || "",
      };
    case "z":
      return {
        id: row.id_icims || row.id,
        title: row.title,
        jobUrl: new URL(row.job_path, "https://www.amazon.jobs").href,
        location: row.normalized_location || row.location,
        publishedAt: day(row.posted_date),
        content: [
          row.basic_qualifications,
          row.preferred_qualifications,
          row.description,
        ].join("\n"),
      };
    case "j":
      return {
        id: row.id,
        title: row.jobTitle,
        company: row.companyName,
        location: row.jobGeo,
        jobUrl: row.url,
        content: row.jobDescription,
        isRemote: true,
        publishedAt: row.pubDate,
        deadline: row.expiryDate,
        employmentType: row.jobType?.[0],
      };
    case "r":
      return {
        id: row.slug,
        title: row.title,
        company: row.company_name,
        location: row.location,
        jobUrl: row.url,
        content: row.description,
        isRemote: row.remote,
        publishedAt: day(row.created_at),
      };
    default:
      return row;
  }
}
export async function readBoard(
  r: Response,
  board: string,
  now = day(Date.now()),
): Promise<Job[]> {
  const kind = boards[board].split(":")[0];
  const data =
    kind === "s" ? parseGoogle(await r.text()) : ((await r.json()) as Row);
  const rows = Array.isArray(data)
    ? data
    : kind === "m"
      ? data?.data?.positions
      : kind === "r"
        ? data?.data
        : data?.jobs;
  if (!Array.isArray(rows)) throw Error("Not a job list");
  const result: Job[] = [];
  const source: Record<string, string> = {
    g: "Greenhouse",
    a: "Ashby",
    l: "Lever",
    m: "Microsoft Careers",
    s: "Google Careers",
    z: "Amazon Jobs",
    j: "Jobicy",
    r: "Arbeitnow",
  };
  const sorted = rows
    .map((r) => normalize(r, kind))
    .filter(
      (r) =>
        r?.isListed !== false &&
        r?.title &&
        r.id &&
        urlOK(r.jobUrl || r.absolute_url),
    )
    .sort(
      (a, b) =>
        rank(b.title) - rank(a.title) ||
        String(b.publishedAt || b.updated_at || "").localeCompare(
          String(a.publishedAt || a.updated_at || ""),
        ),
    );
  if (rows.length && !sorted.length && rows.some((r) => r.isListed !== false))
    throw Error("Unsupported posting data");
  for (const row of sorted) {
    const title = plain(String(row.title)).slice(0, 250);
    const location = String(
      (typeof row.location === "string" ? row.location : row.location?.name) ||
        "See posting",
    ).slice(0, 380);
    const description = plain(
      String(row.descriptionPlain || row.content || "").slice(0, 46000),
    ).slice(0, 10500);
    const deadline =
      day(row.deadline || row.expiresAt || row.expires_at) ||
      closing(description);
    if (deadline && deadline < now) continue;
    const mode = row.workplaceType
      ? String(row.workplaceType)
          .replace(/on.?site/i, "On-site")
          .replace(/remote/i, "Remote")
      : row.isRemote || /remote/i.test(location)
        ? "Remote"
        : /hybrid/i.test(location)
          ? "Hybrid"
          : "";
    const type =
      /intern(ship)?\b/i.test(title) || /intern/i.test(row.employmentType || "")
        ? "Internship"
        : /contract/i.test(title)
          ? "Contract"
          : (
              { FullTime: "Full-time", PartTime: "Part-time" } as Record<
                string,
                string
              >
            )[row.employmentType] || String(row.employmentType || "Job");
    const url = row.jobUrl || row.absolute_url;
    if (url.length > 2600) continue;
    result.push({
      id: (["g", "a"].includes(kind) ? "" : kind + "-") + String(row.id),
      company:
        kind === "j" || kind === "r"
          ? String(row.company || board).slice(0, 100)
          : board,
      board,
      title,
      location,
      mode,
      type,
      source: source[kind],
      url,
      description: description.slice(0, 2900),
      skills: extractSkills(title + " " + description).slice(0, 18),
      date: day(row.publishedAt || row.first_published || row.updated_at),
      deadline: deadline || undefined,
    });
    if (result.length >= 75) break;
  }
  return result;
}
export function aiRole(j: Job) {
  return /machine learning|artificial intelligence|deep learning|research scien|applied scien|\b(?:ML|AI|NLP|LLM|LLMs|GenAI|MLOps)\b|data scien|computer vision|inference/i.test(
    j.title + " " + j.skills.join(" "),
  );
}
export const student = (j: Job) =>
  j.type === "Internship" ||
  /\b(?:intern(ship)?|co.op|student researcher|university graduate)\b/i.test(
    j.title,
  );
export const track2028 = (j: Job) => student(j) && aiRole(j);
export const classHint = (j: Job) =>
  /\b2028\b/.test(j.title + " " + j.description)
    ? "2028 mentioned"
    : "Check graduation window";
export function highlights(jobs: Job[]) {
  const score = (j: Job) =>
    Number(track2028(j)) * 15 +
    Number(aiRole(j)) * 4 +
    Number(student(j)) * 7 +
    Number(/india|bengaluru|hyderabad/i.test(j.location)) * 3 +
    Number(/\b2028\b/.test(j.description)) * 3;
  return jobs
    .filter(
      (j) => student(j) || aiRole(j) || /new grad|entry.level/i.test(j.title),
    )
    .sort((a, b) => score(b) - score(a) || b.date.localeCompare(a.date))
    .slice(0, 4)
    .map((j) => ({ ...j, description: j.description.slice(0, 900) }));
}
export async function fetchJobs(board: string, term = "intern") {
  const r = await fetch(endpointFor(board, term), {
    redirect: "follow",
    signal: AbortSignal.timeout(20000),
    headers: {
      Accept: board === "Google" ? "text/html" : "application/json",
      "Accept-Language": "en-US,en;q=0.9",
    },
    cache: "no-store",
  });
  if (!r.ok) throw Error("HTTP " + r.status);
  return readBoard(r, board);
}
function rank(t: string) {
  return (
    (/intern(ship)?\b|new grad|early career|emerging talent|graduate|entry.level/i.test(
      t,
    )
      ? 40
      : 0) +
    (/machine learning|research|applied scien|\bML\b|\bAI\b|data scien|inference/i.test(
      t,
    )
      ? 10
      : 0) +
    (/engineer/i.test(t) ? 4 : 0) -
    (/director|manager|staff|senior|principal|lead/i.test(t) ? 8 : 0)
  );
}
