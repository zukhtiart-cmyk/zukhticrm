import { eq } from "drizzle-orm";
import { db, meetings } from "@/db";
import { checkMedia, openMedia } from "@/lib/meetings";
import { meetingUser } from "../../auth";

export const maxDuration = 300;

/** A meeting recording: for the team (signed in) or the transcription service (signed link). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(req.url);
  const ok = checkMedia(id, url.searchParams.get("exp"), url.searchParams.get("sig")) || !!(await meetingUser());
  if (!ok) return new Response("Not allowed", { status: 403 });
  const m = await db.query.meetings.findFirst({ where: eq(meetings.id, id), columns: { mediaUrl: true, driveFileId: true, mediaType: true, fileName: true } });
  if (!m) return new Response("Not found", { status: 404 });
  try {
    const res = await openMedia(m, req.headers.get("range"));
    const headers = new Headers();
    for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
      const v = res.headers.get(h);
      if (v) headers.set(h, v);
    }
    if (!headers.get("content-type") || headers.get("content-type") === "application/octet-stream") headers.set("content-type", m.mediaType);
    headers.set("cache-control", "private, max-age=3600");
    if (m.fileName) headers.set("content-disposition", `inline; filename="${m.fileName.replace(/[^\w.-]+/g, "_")}"`);
    return new Response(res.body, { status: res.status === 206 ? 206 : 200, headers });
  } catch (e) {
    return new Response((e as Error).message, { status: 404 });
  }
}
