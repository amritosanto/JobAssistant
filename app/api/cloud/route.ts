import { env } from "cloudflare:workers";
import { getChatGPTUser } from "../../chatgpt-auth";
import { cloudService } from "./service";
export const dynamic = "force-dynamic";
async function serve(req: Request) {
  const user = await getChatGPTUser();
  return cloudService(
    req,
    user?.userId,
    (env as unknown as { JA_CLOUD_SESSION_KEY?: string }).JA_CLOUD_SESSION_KEY,
  );
}
export async function GET(req: Request) {
  return serve(req);
}
export async function POST(req: Request) {
  return serve(req);
}
