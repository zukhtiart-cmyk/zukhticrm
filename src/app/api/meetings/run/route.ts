import { after } from "next/server";
import { processQueued, runToken, syncDrive } from "@/lib/meetings";

export const maxDuration = 300;

/** Background run: check the Drive folder, then work through waiting recordings. Started by page loads and uploads. */
export async function POST(req: Request) {
  if (req.headers.get("x-run-token") !== runToken()) return new Response("Unauthorized", { status: 401 });
  after(async () => {
    await syncDrive().catch((e) => console.error("drive sync", e));
    await processQueued(250_000);
  });
  return new Response(null, { status: 202 });
}
