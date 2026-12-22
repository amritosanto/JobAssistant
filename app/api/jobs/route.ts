import { boards } from "@/lib/core";
import { endpointFor, readBoard } from "@/lib/boards";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const board = new URL(req.url).searchParams.get("company") || "";
  if (!Object.hasOwn(boards, board))
    return Response.json({ error: "Unknown source" }, { status: 400 });
  const endpoint = endpointFor(board);
  try {
    const r = await fetch(endpoint, {
      signal: AbortSignal.timeout(14000),
      redirect: "error",
      headers: { Accept: "application/json" },
      cf: { cacheTtl: 2700, cacheEverything: true },
    } as RequestInit);
    if (!r.ok) throw Error();
    const jobs = await readBoard(r, board);
    return Response.json(
      { jobs },
      { headers: { "Cache-Control": "private, max-age=600" } },
    );
  } catch {
    return Response.json(
      { error: "Board temporarily unavailable" },
      { status: 502 },
    );
  }
}
