import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, notInArray, or } from "drizzle-orm";
import { db, leadActivities, leads, meetings, projects, users, visits } from "@/db";
import { getSettings, setSetting } from "./settings";
import { readStoredFile, saveFile } from "./storage";
import { readMeeting, type Candidate } from "./meeting-ai";
import { mergeTaste, type MeetingInsights } from "./meeting-types";
import { transcribe } from "./voice-ai";
import { downloadDriveFile, driveConfigured, listMeetingMedia, recordedTime } from "./gdrive";
import { sendTemplate, sendText, templateConfigured, whatsappConfigured } from "./whatsapp";

type Meeting = typeof meetings.$inferSelect;

// ---------- Signed media links (so the transcription service can fetch a private recording) ----------

const secret = () => process.env.AUTH_SECRET ?? "";
export function signMedia(id: string, ttlSec = 3 * 3600) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const sig = createHmac("sha256", secret()).update(`meeting-media:${id}:${exp}`).digest("hex").slice(0, 40);
  return `exp=${exp}&sig=${sig}`;
}
export function checkMedia(id: string, exp: string | null, sig: string | null) {
  if (!exp || !sig || !secret() || Number(exp) < Date.now() / 1000) return false;
  const want = createHmac("sha256", secret()).update(`meeting-media:${id}:${exp}`).digest("hex").slice(0, 40);
  return want.length === sig.length && timingSafeEqual(Buffer.from(want), Buffer.from(sig));
}

export function appUrl() {
  const u = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  return u.replace(/\/$/, "");
}

/** The recording's bytes, from the file store or Google Drive (optionally a byte range). */
export async function openMedia(m: Pick<Meeting, "mediaUrl" | "driveFileId" | "mediaType">, range?: string | null): Promise<Response> {
  if (m.driveFileId) return downloadDriveFile(m.driveFileId, range);
  if (!m.mediaUrl) throw new Error("No recording stored.");
  if (m.mediaUrl.startsWith("/files/") && (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)) {
    const pathname = m.mediaUrl.slice("/files/".length);
    if (range && process.env.BLOB_READ_WRITE_TOKEN) {
      // Byte ranges (video seeking): read the private blob's URL directly with the store token.
      try {
        const { head } = await import("@vercel/blob");
        const info = await head(pathname);
        const r = await fetch(info.url, { headers: { authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}`, range } });
        if (r.ok || r.status === 206) return r;
      } catch {
        /* fall through to a full read */
      }
    }
    const { get } = await import("@vercel/blob");
    const r = await get(pathname, { access: "private" });
    if (!r || r.statusCode !== 200) throw new Error("Recording not found.");
    return new Response(r.stream, { headers: { "content-type": m.mediaType, ...(r.blob.size ? { "content-length": String(r.blob.size) } : {}) } });
  }
  if (m.mediaUrl.startsWith("/files/")) {
    const f = await readStoredFile(m.mediaUrl);
    return new Response(new Uint8Array(f.bytes), { headers: { "content-type": m.mediaType, "content-length": String(f.bytes.length) } });
  }
  const res = await fetch(m.mediaUrl, range ? { headers: { range } } : undefined);
  if (!res.ok && res.status !== 206) throw new Error("Recording not found.");
  return res;
}

// ---------- Transcription ----------

type Segment = { speaker: string; start: number; end: number; text: string };

function segmentsFromWords(words: { text: string; start?: number | null; end?: number | null; type?: string; speaker_id?: string | null }[]): Segment[] {
  const out: Segment[] = [];
  const names = new Map<string, string>();
  const label = (id: string | null | undefined) => {
    const k = id ?? "speaker_0";
    if (!names.has(k)) names.set(k, `Speaker ${names.size + 1}`);
    return names.get(k)!;
  };
  for (const w of words) {
    if (w.type === "audio_event") continue;
    const speaker = label(w.speaker_id);
    const last = out[out.length - 1];
    const start = w.start ?? last?.end ?? 0;
    const gap = last ? start - last.end : 0;
    if (!last || last.speaker !== speaker || (gap > 2.5 && w.type === "word") || last.text.length > 600) {
      if (w.type === "spacing") continue;
      out.push({ speaker, start, end: w.end ?? start, text: w.text });
    } else {
      last.text += w.text;
      last.end = w.end ?? last.end;
    }
  }
  return out.map((s) => ({ ...s, text: s.text.replace(/\s+/g, " ").trim() })).filter((s) => s.text);
}

async function transcribeMeeting(m: Meeting): Promise<{ text: string; segments: Segment[]; duration?: number }> {
  const el = process.env.ELEVENLABS_API_KEY;
  const base = appUrl();
  if (el && base) {
    const body = new FormData();
    body.append("model_id", process.env.ELEVENLABS_STT_MODEL || "scribe_v2");
    body.append("source_url", `${base}/api/meetings/media/${m.id}?${signMedia(m.id)}`);
    body.append("diarize", "true");
    body.append("tag_audio_events", "false");
    body.append("timestamps_granularity", "word");
    const res = await fetch(`${(process.env.ELEVENLABS_API_URL || "https://api.elevenlabs.io").replace(/\/$/, "")}/v1/speech-to-text`, {
      method: "POST",
      headers: { "xi-api-key": el },
      body,
      signal: AbortSignal.timeout(270_000),
    });
    if (!res.ok) {
      const msg = (await res.text().catch(() => "")).slice(0, 200);
      throw new Error(res.status === 401 ? "Speech-to-text key is not valid (ELEVENLABS_API_KEY)." : `Transcription failed (ElevenLabs ${res.status}${msg ? `: ${msg}` : ""}).`);
    }
    const j = (await res.json()) as { text?: string; words?: Parameters<typeof segmentsFromWords>[0]; audio_duration_secs?: number };
    const segments = segmentsFromWords(j.words ?? []);
    return { text: (j.text ?? "").trim(), segments: segments.length ? segments : j.text ? [{ speaker: "Speaker 1", start: 0, end: 0, text: j.text }] : [], duration: j.audio_duration_secs };
  }
  // OpenAI only takes files up to 25 MB, sent directly.
  if (process.env.OPENAI_API_KEY && (m.sizeBytes ?? 0) < 24 * 1024 * 1024) {
    const res = await openMedia(m);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const text = await transcribe(new File([bytes], m.fileName || "meeting.mp4", { type: m.mediaType }), "Interior design client meeting, Hindi / English.");
    return { text, segments: text ? [{ speaker: "Speaker 1", start: 0, end: 0, text }] : [] };
  }
  if (!el) throw new Error("Speech-to-text isn't set up: add ELEVENLABS_API_KEY in Vercel (needed for long recordings).");
  throw new Error("APP_URL isn't set, so the transcription service can't fetch the recording. Add APP_URL in Vercel.");
}

// ---------- Who was it with ----------

const HOUR = 3600_000;

async function candidatesFor(m: Meeting, officeId: string | null) {
  const from = new Date(+m.recordedAt - 4 * HOUR),
    to = new Date(+m.recordedAt + 4 * HOUR);
  const office = officeId ? eq(leads.officeId, officeId) : undefined;
  const [ls, ps, vs, acts] = await Promise.all([
    db.query.leads.findMany({
      where: and(notInArray(leads.status, ["LOST"]), office),
      orderBy: desc(leads.updatedAt),
      limit: 80,
      columns: { id: true, name: true, phone: true, city: true, propertyType: true, nextFollowUpAt: true, ownerId: true, notes: true },
    }),
    db.query.projects.findMany({
      where: and(ne(projects.status, "HANDED_OVER"), officeId ? eq(projects.officeId, officeId) : undefined),
      limit: 80,
      columns: { id: true, name: true, siteAddress: true, managerId: true },
      with: { client: { columns: { name: true, phone: true } } },
    }),
    db.select({ projectId: visits.projectId, title: visits.title, at: visits.at }).from(visits).where(and(gte(visits.at, from), lte(visits.at, to))),
    db
      .select({ leadId: leadActivities.leadId, type: leadActivities.type, summary: leadActivities.summary, at: leadActivities.at })
      .from(leadActivities)
      .where(and(gte(leadActivities.at, from), lte(leadActivities.at, to), inArray(leadActivities.type, ["MEETING", "CALL"]))),
  ]);
  // A visit logged at that time counts even for a handed-over project (e.g. a maintenance visit).
  const missing = [...new Set(vs.map((v) => v.projectId))].filter((pid) => !ps.some((p) => p.id === pid));
  if (missing.length)
    ps.push(
      ...(await db.query.projects.findMany({
        where: inArray(projects.id, missing),
        columns: { id: true, name: true, siteAddress: true, managerId: true },
        with: { client: { columns: { name: true, phone: true } } },
      })),
    );
  const t = (d: Date) => d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
  const near = (d: Date | null) => !!d && Math.abs(+d - +m.recordedAt) <= 3 * HOUR;
  const cands: (Candidate & { near: boolean; mine: boolean })[] = [];
  for (const l of ls) {
    const act = acts.find((a) => a.leadId === l.id);
    const hint = near(l.nextFollowUpAt) ? `follow-up booked ${t(l.nextFollowUpAt!)}` : act ? `${act.type.toLowerCase()} logged ${t(act.at)}: ${act.summary.slice(0, 60)}` : undefined;
    cands.push({ kind: "lead", id: l.id, name: l.name, detail: [l.phone, l.city, l.propertyType].filter(Boolean).join(", "), timeHint: hint, near: !!hint, mine: !!m.userId && l.ownerId === m.userId });
  }
  for (const p of ps) {
    const v = vs.find((x) => x.projectId === p.id);
    cands.push({
      kind: "project",
      id: p.id,
      name: `${p.name} (client ${p.client.name})`,
      detail: [p.client.phone, p.siteAddress].filter(Boolean).join(", "),
      timeHint: v ? `site visit "${v.title}" at ${t(v.at)}` : undefined,
      near: !!v,
      mine: !!m.userId && p.managerId === m.userId,
    });
  }
  return cands;
}

function pickByTime(cands: Awaited<ReturnType<typeof candidatesFor>>) {
  const near = cands.filter((c) => c.near);
  if (near.length === 1) return near[0];
  const mine = near.filter((c) => c.mine);
  return mine.length === 1 ? mine[0] : null;
}

// ---------- Taste profile ----------

/** Adds a meeting's taste to its lead / project (once) and logs it on the lead. */
export async function applyMeeting(meetingId: string) {
  const m = await db.query.meetings.findFirst({ where: eq(meetings.id, meetingId) });
  if (!m?.insights || (!m.leadId && !m.projectId)) return;
  const target = m.projectId ? `project:${m.projectId}` : `lead:${m.leadId}`;
  if (m.appliedTo === target) return;
  const ins = m.insights as unknown as MeetingInsights;
  await db.transaction(async (tx) => {
    if (m.projectId) {
      const p = await tx.query.projects.findFirst({ where: eq(projects.id, m.projectId), columns: { taste: true } });
      await tx.update(projects).set({ taste: mergeTaste(p?.taste, ins, m.id, m.recordedAt) as unknown as Record<string, unknown> }).where(eq(projects.id, m.projectId));
    }
    if (m.leadId) {
      const l = await tx.query.leads.findFirst({ where: eq(leads.id, m.leadId), columns: { taste: true } });
      await tx.update(leads).set({ taste: mergeTaste(l?.taste, ins, m.id, m.recordedAt) as unknown as Record<string, unknown> }).where(eq(leads.id, m.leadId));
      await tx.insert(leadActivities).values({ leadId: m.leadId, type: "RECORDING", summary: `Recorded meeting: ${ins.summary.slice(0, 400)}`, at: m.recordedAt, userId: m.userId });
    }
    await tx.update(meetings).set({ appliedTo: target }).where(eq(meetings.id, m.id));
  });
}

/** A project's lead (same client), so a project meeting also updates the lead's profile and vice versa. */
async function linkedLead(projectId: string) {
  const p = await db.query.projects.findFirst({ where: eq(projects.id, projectId), columns: { clientId: true } });
  if (!p) return null;
  const l = await db.query.leads.findFirst({ where: eq(leads.clientId, p.clientId), orderBy: desc(leads.updatedAt), columns: { id: true } });
  return l?.id ?? null;
}
async function linkedProject(leadId: string) {
  const l = await db.query.leads.findFirst({ where: eq(leads.id, leadId), columns: { clientId: true } });
  if (!l?.clientId) return null;
  const p = await db.query.projects.findFirst({ where: and(eq(projects.clientId, l.clientId), ne(projects.status, "HANDED_OVER")), orderBy: desc(projects.createdAt), columns: { id: true } });
  return p?.id ?? null;
}

/** Sets who the meeting was with (by hand or automatically) and applies its taste. */
export async function assignMeeting(meetingId: string, kind: "lead" | "project", id: string, method: string, note?: string) {
  const leadId = kind === "lead" ? id : await linkedLead(id);
  const projectId = kind === "project" ? id : await linkedProject(id);
  const m = await db.query.meetings.findFirst({ where: eq(meetings.id, meetingId) });
  if (!m) return;
  await db
    .update(meetings)
    .set({ leadId, projectId, matchMethod: method, matchNote: note ?? null, status: m.insights ? "done" : m.status, appliedTo: null })
    .where(eq(meetings.id, meetingId));
  if (m.insights) await applyMeeting(meetingId);
}

// ---------- Pipeline ----------

async function photoForAi(url: string) {
  try {
    const f = await readStoredFile(url);
    let bytes = f.bytes,
      type = f.type;
    if (bytes.length > 600_000) {
      try {
        const sharp = (await import("sharp")).default;
        bytes = await sharp(bytes).rotate().resize(1280, 1280, { fit: "inside" }).jpeg({ quality: 78 }).toBuffer();
        type = "image/jpeg";
      } catch {
        if (bytes.length > 4_500_000) return null;
      }
    }
    return { data: bytes.toString("base64"), type };
  } catch {
    return null;
  }
}

async function notifyNeedsClient(m: Meeting) {
  if (!m.userId || !whatsappConfigured()) return;
  const u = await db.query.users.findFirst({ where: eq(users.id, m.userId), columns: { name: true, phone: true } });
  if (!u?.phone) return;
  const when = m.recordedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const msg = `I couldn't tell which client your recording from ${when} was with. Pick the client here: ${appUrl()}/meetings/${m.id}`;
  try {
    if (templateConfigured()) await sendTemplate(u.phone, u.name.split(" ")[0], msg);
    else await sendText(u.phone, `Zuki: ${msg}`);
  } catch (e) {
    console.error("meeting notify failed", e);
  }
}

/** Transcribe → read with AI → match to a client → add to their taste profile. Safe to run again. */
export async function processMeeting(id: string) {
  // Claim it, so two runs never work on the same recording.
  const [claimed] = await db.update(meetings).set({ status: "thinking", error: null }).where(and(eq(meetings.id, id), eq(meetings.status, "queued"))).returning({ id: meetings.id });
  if (!claimed) return;
  const m = await db.query.meetings.findFirst({ where: eq(meetings.id, id), with: { user: { columns: { name: true, officeId: true } } } });
  if (!m) return;
  try {
    let transcript = m.transcript;
    const isAv = /^(video|audio)\//.test(m.mediaType);
    if (isAv && !transcript) {
      await db.update(meetings).set({ status: "transcribing", error: null }).where(eq(meetings.id, id));
      const t = await transcribeMeeting(m);
      transcript = { text: t.text, segments: t.segments };
      await db
        .update(meetings)
        .set({ transcript, ...(t.duration ? { durationSec: Math.round(t.duration) } : {}) })
        .where(eq(meetings.id, id));
    }
    await db.update(meetings).set({ status: "thinking", error: null }).where(eq(meetings.id, id));
    const cands = await candidatesFor(m, m.user?.officeId ?? null);
    const photos = (await Promise.all((m.photos ?? []).slice(0, 6).map(photoForAi))).filter((p): p is { data: string; type: string } => !!p);
    if (!transcript?.text && !photos.length) throw new Error("Nothing to read: the recording has no speech and no pictures.");
    const byTime = pickByTime(cands);
    const ai = await readMeeting({ segments: transcript?.segments ?? [], photos, recordedAt: m.recordedAt, recorder: m.user?.name ?? null, candidates: cands });
    await db
      .update(meetings)
      .set({ insights: ai.insights as unknown as Record<string, unknown> })
      .where(eq(meetings.id, id));

    if (m.leadId || m.projectId) {
      // Already assigned by hand: keep it.
      await db.update(meetings).set({ status: "done" }).where(eq(meetings.id, id));
      await applyMeeting(id);
      return;
    }
    const aiPick = ai.match && cands.find((c) => c.id === ai.match!.id);
    let chosen: { c: Candidate; method: string; note: string } | null = null;
    if (byTime && (!aiPick || aiPick.id === byTime.id || ai.match!.confidence !== "high")) chosen = { c: byTime, method: "time", note: `Matched by time: ${byTime.timeHint}` };
    else if (aiPick && ai.match!.confidence === "high") chosen = { c: aiPick, method: "name", note: `Matched from the conversation: ${ai.match!.why}` };
    if (chosen) {
      await db.update(meetings).set({ status: "done" }).where(eq(meetings.id, id));
      await assignMeeting(id, chosen.c.kind, chosen.c.id, chosen.method, chosen.note);
    } else {
      const note = aiPick ? `Maybe ${aiPick.name} (${ai.match!.confidence} confidence): ${ai.match!.why}` : "No lead or project matched by time or name.";
      await db.update(meetings).set({ status: "needs_client", matchNote: note, matchMethod: "none" }).where(eq(meetings.id, id));
      const fresh = await db.query.meetings.findFirst({ where: eq(meetings.id, id) });
      if (fresh) await notifyNeedsClient(fresh);
    }
  } catch (e) {
    console.error("meeting processing failed", id, e);
    await db
      .update(meetings)
      .set({ status: "failed", error: (e as Error).message.slice(0, 500) })
      .where(eq(meetings.id, id));
  }
}

/** Processes waiting meetings one by one within a time budget (the rest wait for the next run). */
export async function processQueued(budgetMs = 240_000) {
  const start = Date.now();
  const stale = new Date(Date.now() - 15 * 60_000);
  const waiting = await db
    .select({ id: meetings.id })
    .from(meetings)
    .where(or(eq(meetings.status, "queued"), and(inArray(meetings.status, ["transcribing", "thinking"]), lte(meetings.createdAt, stale))))
    .orderBy(asc(meetings.createdAt))
    .limit(10);
  let done = 0;
  for (const w of waiting) {
    if (Date.now() - start > budgetMs) break;
    // Stuck ones (function timed out mid-way) are put back in the queue first.
    await db.update(meetings).set({ status: "queued" }).where(and(eq(meetings.id, w.id), inArray(meetings.status, ["transcribing", "thinking"])));
    await processMeeting(w.id);
    done++;
  }
  return done;
}

// ---------- Google Drive sync ----------

export type DriveState = { folderId: string; lastCheckedAt: string | null; lastResult: string | null; lastError: string | null };

function userForFolder(folder: string | null, team: { id: string; name: string; email: string }[]) {
  if (!folder) return null;
  const f = folder.trim().toLowerCase();
  return (
    team.find((u) => u.email.toLowerCase() === f || u.email.toLowerCase().split("@")[0] === f) ??
    team.find((u) => u.name.toLowerCase() === f) ??
    team.find((u) => u.name.toLowerCase().split(" ")[0] === f.split(" ")[0]) ??
    null
  );
}

/** Looks for new recordings in the meetings Drive folder and queues them. */
export async function syncDrive(opts: { force?: boolean } = {}) {
  const { meetingsDrive } = await getSettings();
  const state = meetingsDrive;
  if (!state.folderId || !driveConfigured()) return { added: 0, note: "Drive not set up" };
  if (!opts.force && state.lastCheckedAt && Date.now() - +new Date(state.lastCheckedAt) < 4 * 60_000) return { added: 0, note: "checked recently" };
  const startedAt = new Date();
  await setSetting("meetingsDrive", { ...state, lastCheckedAt: startedAt.toISOString() });
  try {
    const since = state.lastCheckedAt ? new Date(+new Date(state.lastCheckedAt) - 2 * HOUR) : new Date(Date.now() - 7 * 24 * HOUR);
    const { media } = await listMeetingMedia(state.folderId, since);
    const known = media.length
      ? new Set((await db.select({ id: meetings.driveFileId }).from(meetings).where(inArray(meetings.driveFileId, media.map((f) => f.id)))).map((r) => r.id))
      : new Set<string>();
    const fresh = media.filter((f) => !known.has(f.id) && Number(f.size ?? 0) > 0);
    const team = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.active, true));
    let added = 0;
    // Recordings first, then photos (attached to the nearest recording of the same person).
    const av = fresh.filter((f) => /^(video|audio)\//.test(f.mimeType));
    const imgs = fresh.filter((f) => f.mimeType.startsWith("image/"));
    for (const f of av) {
      const u = userForFolder(f.folderName, team);
      await db
        .insert(meetings)
        .values({
          userId: u?.id ?? null,
          source: "drive",
          driveFileId: f.id,
          mediaType: f.mimeType,
          fileName: f.name,
          sizeBytes: f.size ? Math.min(2_000_000_000, Number(f.size)) : null,
          durationSec: f.videoMediaMetadata?.durationMillis ? Math.round(Number(f.videoMediaMetadata.durationMillis) / 1000) : null,
          recordedAt: recordedTime(f),
        })
        .onConflictDoNothing();
      added++;
    }
    for (const f of imgs) {
      const u = userForFolder(f.folderName, team);
      const at = recordedTime(f);
      const res = await downloadDriveFile(f.id);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const url = await saveFile(new File([bytes], f.name, { type: f.mimeType }), "meetings/photos");
      const near = await db.query.meetings.findFirst({
        where: and(u ? eq(meetings.userId, u.id) : isNull(meetings.userId), gte(meetings.recordedAt, new Date(+at - 3 * HOUR)), lte(meetings.recordedAt, new Date(+at + 3 * HOUR))),
        orderBy: asc(meetings.recordedAt),
      });
      if (near) {
        await db
          .update(meetings)
          .set({ photos: [...(near.photos ?? []), url].slice(0, 40) })
          .where(eq(meetings.id, near.id));
      } else {
        await db.insert(meetings).values({ userId: u?.id ?? null, source: "drive", driveFileId: f.id, mediaType: f.mimeType, fileName: f.name, mediaUrl: url, photos: [url], recordedAt: at }).onConflictDoNothing();
        added++;
      }
      // Remember the photo so it isn't downloaded again.
      if (near) await db.insert(meetings).values({ userId: u?.id ?? null, source: "drive-photo", driveFileId: f.id, mediaType: f.mimeType, fileName: f.name, mediaUrl: url, recordedAt: at, status: "done", matchMethod: "photo", matchNote: near.id }).onConflictDoNothing();
    }
    await setSetting("meetingsDrive", { ...state, lastCheckedAt: startedAt.toISOString(), lastResult: `${added} new · ${new Date().toISOString()}`, lastError: null });
    return { added, note: "ok" };
  } catch (e) {
    await setSetting("meetingsDrive", { ...state, lastCheckedAt: startedAt.toISOString(), lastError: (e as Error).message.slice(0, 300) });
    return { added: 0, note: (e as Error).message };
  }
}

export const VISIBLE_SOURCES = ["upload", "share", "drive"];

/** Leads and projects to pick from when assigning a meeting by hand. */
export async function assignOptions() {
  const [ls, ps] = await Promise.all([
    db.query.leads.findMany({ where: notInArray(leads.status, ["LOST"]), orderBy: desc(leads.updatedAt), limit: 200, columns: { id: true, name: true, city: true } }),
    db.query.projects.findMany({ where: ne(projects.status, "HANDED_OVER"), orderBy: desc(projects.createdAt), limit: 200, columns: { id: true, name: true, code: true }, with: { client: { columns: { name: true } } } }),
  ]);
  return [
    ...ps.map((p) => ({ value: `project:${p.id}`, label: `${p.name} · ${p.client.name} (${p.code})` })),
    ...ls.map((l) => ({ value: `lead:${l.id}`, label: `Lead: ${l.name}${l.city ? ` · ${l.city}` : ""}` })),
  ];
}


// ---------- Running the queue in the background ----------

export function runToken() {
  return createHmac("sha256", secret()).update("meetings-run").digest("hex").slice(0, 40);
}

/** Starts a background run (Drive check + queue) without waiting for it. */
export async function kickMeetings(origin: string) {
  if (!secret()) return;
  try {
    await fetch(`${origin.replace(/\/$/, "")}/api/meetings/run`, { method: "POST", headers: { "x-run-token": runToken() }, signal: AbortSignal.timeout(8000) });
  } catch {
    /* the next page load or the cron tries again */
  }
}

/** Is there anything for a background run to do? (cheap check on page loads) */
export async function meetingsDue() {
  const q = await db.select({ id: meetings.id }).from(meetings).where(eq(meetings.status, "queued")).limit(1);
  if (q.length) return true;
  const { meetingsDrive } = await getSettings();
  return !!meetingsDrive.folderId && driveConfigured() && (!meetingsDrive.lastCheckedAt || Date.now() - +new Date(meetingsDrive.lastCheckedAt) > 5 * 60_000);
}

/** Recordings this person (or anyone, for unassigned uploads) still needs to pick a client for. */
export async function needsClientCount(userId: string) {
  const r = await db.select({ id: meetings.id }).from(meetings).where(and(eq(meetings.status, "needs_client"), or(eq(meetings.userId, userId), isNull(meetings.userId)))).limit(20);
  return r.length;
}
