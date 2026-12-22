import { batch, readFeed } from "./store";
import { allBoards, batchSize } from "@/lib/discovery";
export const dynamic = "force-dynamic";
const response = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
// The private site gateway authenticates both the owner and its scheduled task.
// No caller-selected destinations or listing payloads are accepted.
export async function GET(req: Request) {
  return response(await readFeed(new URL(req.url).searchParams.has("summary")));
}
export async function POST(req: Request) {
  const url = new URL(req.url),
    n = url.searchParams.get("batch");
  if (
    req.headers.get("x-ja-refresh") !== "boards" ||
    (req.headers.has("origin") && req.headers.get("origin") !== url.origin)
  )
    return response({ error: "Restricted" }, 403);
  if (!n || !/^\d{1,3}$/.test(n) || Number(n) * batchSize >= allBoards.length)
    return response({ error: "Invalid batch" }, 400);
  return response({ results: await batch(Number(n)) });
}
