"use server";

import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, designs, meetings } from "@/db";
import { requireUser } from "@/lib/auth";
import { applyMeeting, assignMeeting, kickMeetings, syncDrive } from "@/lib/meetings";
import { getSettings, setSetting } from "@/lib/settings";
import { normaliseLook } from "@/lib/themes";
import { folderInfo } from "@/lib/gdrive";
import type { MeetingInsights } from "@/lib/meeting-types";

async function origin() {
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
}

const okUrl = (u: string) => u.startsWith("/files/meetings/") || /^https:\/\/[a-z0-9.-]+\.blob\.vercel-storage\.com\/meetings\//.test(u);

export type NewMeeting = {
  mediaUrl: string;
  mediaType: string;
  fileName: string;
  sizeBytes: number;
  recordedAt: string;
  photos: string[];
  /** "lead:<id>" | "project:<id>" — when the person said who it was with. */
  target?: string;
  source?: "upload" | "share";
};

/** Saves uploaded recordings and starts reading them in the background. */
export async function createMeetings(items: NewMeeting[]) {
  const user = await requireUser("leads");
  const ids: string[] = [];
  for (const it of items.slice(0, 20)) {
    if (!okUrl(it.mediaUrl) || !/^(video|audio|image)\//.test(it.mediaType)) continue;
    const photos = (it.photos ?? []).filter(okUrl).slice(0, 40);
    const at = new Date(it.recordedAt);
    const [m] = await db
      .insert(meetings)
      .values({
        userId: user.id,
        source: it.source === "share" ? "share" : "upload",
        mediaUrl: it.mediaUrl,
        mediaType: it.mediaType.slice(0, 60),
        fileName: String(it.fileName ?? "").slice(0, 200) || null,
        sizeBytes: Math.min(2_000_000_000, Math.max(0, Math.round(Number(it.sizeBytes) || 0))),
        recordedAt: Number.isNaN(+at) ? new Date() : at,
        photos,
      })
      .returning({ id: meetings.id });
    ids.push(m.id);
    const [kind, id] = String(it.target ?? "").split(":");
    if ((kind === "lead" || kind === "project") && id) await assignMeeting(m.id, kind, id, "manual", "Chosen when uploading");
  }
  await kickMeetings(await origin());
  revalidatePath("/meetings");
  return { ids };
}

export async function assignClient(form: FormData) {
  await requireUser("leads");
  const id = String(form.get("id"));
  const [kind, target] = String(form.get("target") ?? "").split(":");
  if ((kind !== "lead" && kind !== "project") || !target) return;
  await assignMeeting(id, kind, target, "manual", "Chosen by the team");
  revalidatePath("/meetings");
  revalidatePath(`/meetings/${id}`);
}

export async function retryMeeting(form: FormData) {
  await requireUser("leads");
  const id = String(form.get("id"));
  const fresh = form.get("fresh") === "1";
  await db
    .update(meetings)
    .set({ status: "queued", error: null, ...(fresh ? { transcript: null, insights: null } : {}) })
    .where(eq(meetings.id, id));
  await kickMeetings(await origin());
  revalidatePath(`/meetings/${id}`);
}

export async function deleteMeeting(form: FormData) {
  await requireUser("leads");
  const id = String(form.get("id"));
  const m = await db.query.meetings.findFirst({ where: eq(meetings.id, id) });
  if (!m) return;
  await db.delete(meetings).where(eq(meetings.id, id));
  if (m.mediaUrl?.startsWith("/files/") && process.env.BLOB_READ_WRITE_TOKEN) {
    const { del } = await import("@vercel/blob");
    await del([m.mediaUrl.slice("/files/".length), ...(m.photos ?? []).filter((p) => p.startsWith("/files/")).map((p) => p.slice(7))]).catch(() => {});
  }
  revalidatePath("/meetings");
  redirect("/meetings");
}

/** Use the theme the meeting suggested on a design's 3D home. */
export async function applyMeetingTheme(form: FormData) {
  await requireUser("design");
  const m = await db.query.meetings.findFirst({ where: eq(meetings.id, String(form.get("id"))) });
  const ins = m?.insights as unknown as MeetingInsights | null;
  const d = await db.query.designs.findFirst({ where: and(eq(designs.id, String(form.get("designId"))), m?.projectId ? eq(designs.projectId, m.projectId) : undefined) });
  if (!m || !ins?.theme || !d) return;
  const look = normaliseLook(d.look);
  await db
    .update(designs)
    .set({ look: { ...look, theme: ins.theme.id, ...(ins.mood ? { mood: ins.mood } : {}) } as typeof d.look })
    .where(eq(designs.id, d.id));
  redirect(`/projects/${d.projectId}/designs/${d.id}/3d`);
}

/** Re-adds a meeting's taste (e.g. after the profile was edited). */
export async function reapplyMeeting(form: FormData) {
  await requireUser("leads");
  const id = String(form.get("id"));
  await db.update(meetings).set({ appliedTo: null }).where(eq(meetings.id, id));
  await applyMeeting(id);
  revalidatePath(`/meetings/${id}`);
}

// ---------- Google Drive ----------

export async function saveDriveFolder(form: FormData) {
  await requireUser("admin");
  const raw = String(form.get("folder") ?? "").trim();
  // Accept a full Drive link or just the ID.
  const folderId = raw.match(/folders\/([\w-]{10,})/)?.[1] ?? raw.match(/[?&]id=([\w-]{10,})/)?.[1] ?? raw;
  const { meetingsDrive } = await getSettings();
  let lastError: string | null = null;
  if (folderId) {
    try {
      await folderInfo(folderId);
    } catch (e) {
      lastError = (e as Error).message;
    }
  }
  await setSetting("meetingsDrive", { ...meetingsDrive, folderId, lastError, lastCheckedAt: folderId === meetingsDrive.folderId ? meetingsDrive.lastCheckedAt : null });
  revalidatePath("/admin");
  revalidatePath("/meetings");
}

export async function checkDriveNow() {
  await requireUser("leads");
  await syncDrive({ force: true });
  await kickMeetings(await origin());
  revalidatePath("/meetings");
  revalidatePath("/admin");
}
