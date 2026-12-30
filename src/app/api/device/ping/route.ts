import { NextResponse } from "next/server";
import { greetingFor } from "@/lib/assistant-greeting";
import { deviceCheckin } from "@/lib/checkins";
import { deviceFromRequest } from "@/lib/devices";
import { cloudVoiceReady } from "@/lib/tts";
import { canTranscribe } from "@/lib/voice-ai";

/**
 * A quiet check-in every few minutes: shows the device as online, and tells it when Zuki has a daily
 * check-in to ask (firmware 0.3 and later says it out loud; older ones ignore it).
 */
export async function GET(req: Request) {
  const d = await deviceFromRequest(req);
  if (!d) return NextResponse.json({ error: "Not paired" }, { status: 401 });
  const fw = (req.headers.get("x-firmware") ?? "").split(".").map(Number);
  const canCheckIn = fw.length >= 2 && (fw[0] > 0 || fw[1] >= 3);
  const c = canCheckIn ? await deviceCheckin(d.user) : null;
  if (!c) return NextResponse.json({ ok: true });
  return NextResponse.json({
    ok: true,
    kind: "checkin",
    say: c.say,
    lines: c.lines,
    mood: "idle",
    expectAnswer: true,
    user: d.user.name,
    canListen: canTranscribe(),
    canSpeak: cloudVoiceReady(),
    tzMinutes: (await greetingFor(d.user)).tzMinutes,
  });
}
