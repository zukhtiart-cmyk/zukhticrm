import { NextResponse } from "next/server";
import { runDueCheckins, settleOpen, watchCalls } from "@/lib/checkins";

export const maxDuration = 300;

/**
 * Starts the check-ins that are due and finishes earlier ones. vercel.json lists one run per possible hour
 * (each once a day, which every Vercel plan allows); the slot in the address only makes each entry unique.
 * Protected by CRON_SECRET.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const url = new URL(req.url);
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "") || url.searchParams.get("secret");
  if (!secret || given !== secret) return new Response("Unauthorized", { status: 401 });
  const appUrl = (process.env.APP_URL || url.origin).replace(/\/$/, "");
  const settled = await settleOpen(appUrl);
  const run = await runDueCheckins();
  if (run.started.length) await watchCalls(run.started, appUrl, 200);
  return NextResponse.json({ settled, ...run, started: run.started.length });
}
