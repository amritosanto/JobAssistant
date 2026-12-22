import { boards } from "@/lib/core";
import { getBoard, collect } from "../feed/store";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const url = new URL(req.url),
    board = url.searchParams.get("company") || "";
  if (!Object.hasOwn(boards, board))
    return Response.json({ error: "Unknown source" }, { status: 400 });
  const cached = await getBoard(board).catch(() => null);
  const headers = { "Cache-Control": "private, no-store" };
  if (cached && !url.searchParams.has("live") && !cached.stale)
    return Response.json(cached, { headers });
  try {
    const jobs = await collect(board);
    return Response.json(
      { jobs, updated: new Date().toISOString(), stale: false },
      { headers },
    );
  } catch {
    return cached
      ? Response.json({ ...cached, stale: true }, { headers })
      : Response.json(
          { error: "Board temporarily unavailable" },
          { status: 502 },
        );
  }
}
