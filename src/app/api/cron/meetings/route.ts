import { NextResponse } from "next/server";
import { processQueued, syncDrive } from "@/lib/meetings";

export const maxDuration = 300;

/**
 * Checks the meetings Drive folder and processes new recordings. Runs daily on Vercel Cron; for checks every
 * few minutes point a free scheduler (e.g. cron-job.org) at /api/cron/meetings?secret=CRON_SECRET.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "") || new URL(req.url).searchParams.get("secret");
  if (!secret || given !== secret) return new Response("Unauthorized", { status: 401 });
  const sync = await syncDrive({ force: true });
  const processed = await processQueued(240_000);
  return NextResponse.json({ sync, processed });
}
