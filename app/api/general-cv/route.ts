import { referenceResponse } from "./reference";
import { env } from "cloudflare:workers";
import { getChatGPTUser } from "../../chatgpt-auth";
export const dynamic = "force-dynamic";
export async function GET() {
  return referenceResponse(
    await getChatGPTUser(),
    (env as unknown as { JA_GENERAL_CV?: string }).JA_GENERAL_CV,
  );
}
