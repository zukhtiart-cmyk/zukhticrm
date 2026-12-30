import { after, NextResponse } from "next/server";
import { conversationEnded } from "@/lib/checkins";
import { appBaseUrl } from "@/lib/portal";

export const maxDuration = 120;

/**
 * ElevenLabs calls this when a call ends. It is only a nudge: the CRM looks the call up in ElevenLabs itself,
 * so nothing in the message is trusted, and unknown conversations are ignored.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { data?: { conversation_id?: string } } | null;
  const id = body?.data?.conversation_id;
  const appUrl = await appBaseUrl();
  if (typeof id === "string" && id.length < 100)
    after(() => conversationEnded(id, appUrl).catch((e) => console.error("finishing a check-in failed", e)));
  return NextResponse.json({ ok: true });
}
