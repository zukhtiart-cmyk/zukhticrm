import { NextResponse } from "next/server";
import { callTurn, validCheckinKey } from "@/lib/checkins";
import { appBaseUrl } from "@/lib/portal";
import { forSpeech } from "@/lib/tts";

export const maxDuration = 60;

/** The caller passes on what the person said. Each call has its own key, valid for that check-in only. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { checkin_id?: string; message?: string };
  const id = String(body.checkin_id ?? "");
  if (!id || !validCheckinKey(id, req.headers.get("x-checkin-key"))) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const message = String(body.message ?? "").trim();
  if (!message) return NextResponse.json({ say: "I didn't catch that. Could you say it again?", needs_answer: true, saved: false });
  try {
    const out = await callTurn(id, message, await appBaseUrl());
    if (!out) return NextResponse.json({ say: "This check-in has already finished.", needs_answer: false, saved: false });
    const saved = out.kind === "saved" && out.lines.some((l) => l.startsWith("✓"));
    return NextResponse.json({ say: forSpeech(out.say), needs_answer: out.expectAnswer, saved });
  } catch (e) {
    console.error("check-in turn failed", id, e);
    return NextResponse.json({ say: "The CRM had a problem, so this isn't saved. Please send it on WhatsApp after the call.", needs_answer: false, saved: false });
  }
}
