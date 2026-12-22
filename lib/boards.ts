import { boards, extractSkills, urlOK, type Job } from "./core";
function plain(html: string) {
  const entities: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    nbsp: " ",
    quot: '"',
    apos: "'",
    " #39": "'",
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
type Row = {
  id: string;
  title: string;
  location: string | { name: string };
  absolute_url: string;
  jobUrl: string;
  employmentType: string;
  isRemote: boolean;
  isListed?: boolean;
  workplaceType: string;
  descriptionPlain: string;
  content: string;
  publishedAt: string;
  first_published: string;
  updated_at: string;
};

export function endpointFor(board: string) {
  const [kind, slug] = boards[board].split(":");
  return kind === "a"
    ? "https://api.ashbyhq.com/posting-api/job-board/" + slug
    : "https://boards-api.greenhouse.io/v1/boards/" +
        slug +
        "/jobs?content=true";
}
export async function readBoard(r: Response, board: string) {
  const kind = boards[board].split(":")[0];
  const result = (await r.json()) as { jobs: Row[] };
  if (!Array.isArray(result.jobs)) throw Error();
  const jobs: Job[] = result.jobs
    .filter(
      (row) =>
        row.isListed !== false &&
        row.title &&
        row.id &&
        urlOK(row.jobUrl || row.absolute_url),
    )
    .sort(
      (a, b) =>
        rank(b.title) - rank(a.title) ||
        (b.publishedAt || b.updated_at || "").localeCompare(
          a.publishedAt || a.updated_at || "",
        ),
    )
    .slice(0, 75)
    .map((row) => {
      const location =
        typeof row.location === "string"
          ? row.location
          : row.location?.name || "See posting";
      const mode = row.workplaceType
        ? row.workplaceType.replace("OnSite", "On-site")
        : row.isRemote || /remote/i.test(location)
          ? "Remote"
          : /hybrid/i.test(location)
            ? "Hybrid"
            : "";
      const contents = plain(
        (row.descriptionPlain || row.content || "").slice(0, 40000),
      ).slice(0, 9000);
      const type =
        /intern(ship)?\b/i.test(row.title) || row.employmentType === "Intern"
          ? "Internship"
          : /contract/i.test(row.title)
            ? "Contract"
            : (
                { FullTime: "Full-time", PartTime: "Part-time" } as Record<
                  string,
                  string
                >
              )[row.employmentType] ||
              row.employmentType ||
              "Job";
      return {
        id: String(row.id),
        company: board,
        title: row.title,
        location,
        type,
        mode,
        description: contents.slice(0, 4800),
        skills: extractSkills(row.title + " " + contents).slice(0, 18),
        url: row.jobUrl || row.absolute_url,
        source: kind === "a" ? "Ashby" : "Greenhouse",
        date: (
          row.publishedAt ||
          row.first_published ||
          row.updated_at ||
          ""
        ).slice(0, 10),
      };
    });
  return jobs;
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
