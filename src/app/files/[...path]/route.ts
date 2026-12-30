import { get } from "@vercel/blob";
import { and, eq } from "drizzle-orm";
import { clients, db, projects, users } from "@/db";
import { getSession } from "@/lib/auth";
import { can, officeScope } from "@/lib/permissions";

/**
 * Serves files from a private Blob store.
 * Paths look like photos/<projectId>/…, designs/<projectId>/…, voice/<projectId>/…, bills/<projectId>/…, handover/<projectId>/….
 * Allowed for signed-in staff who can see that project, or a client portal link (?t=) for the same project.
 * meetings/… (recorded client meetings) is for staff who work with leads; brand/… (logo) and library/… (furniture and materials) for any signed-in staff.
 */
export async function GET(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const pathname = path.map(decodeURIComponent).join("/");
  const [kind, projectId] = path;
  if (!["photos", "designs", "voice", "bills", "handover", "meetings", "brand", "library"].includes(kind) || !projectId || pathname.includes("..")) return new Response("Not found", { status: 404 });

  let allowed = false;
  const session = await getSession();
  if (session && (kind === "meetings" || kind === "brand" || kind === "library")) {
    const user = await db.query.users.findFirst({ where: eq(users.id, session.userId) });
    allowed = !!user?.active && (kind !== "meetings" || can(user.role, "leads"));
  } else if (session) {
    const user = await db.query.users.findFirst({ where: eq(users.id, session.userId) });
    if (user?.active) {
      const scope = officeScope(user);
      allowed = !!(await db.query.projects.findFirst({ where: scope ? and(eq(projects.id, projectId), eq(projects.officeId, scope)) : eq(projects.id, projectId), columns: { id: true } }));
    }
  }
  const token = new URL(req.url).searchParams.get("t");
  // Voice notes and bills are staff-only; never reachable with a portal link.
  if (!allowed && token && kind !== "voice" && kind !== "bills" && kind !== "meetings" && kind !== "brand" && kind !== "library") {
    const client = await db.query.clients.findFirst({ where: eq(clients.portalToken, token), columns: { id: true } });
    if (client) allowed = !!(await db.query.projects.findFirst({ where: and(eq(projects.id, projectId), eq(projects.clientId, client.id)), columns: { id: true } }));
  }
  if (!allowed) return new Response("Not found", { status: 404 });

  // Local development without Blob: files saved to public/uploads.
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID && !process.env.VERCEL) {
    const { readFile } = await import("node:fs/promises");
    const nodePath = await import("node:path");
    try {
      const buf = await readFile(nodePath.join(process.cwd(), "public", "uploads", pathname));
      const ext = pathname.split(".").pop()?.toLowerCase() ?? "";
      const type = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf", webm: kind === "meetings" ? "video/webm" : "audio/webm", mp4: "video/mp4", m4a: "audio/mp4", mp3: "audio/mpeg", glb: "model/gltf-binary" }[ext] ?? "application/octet-stream";
      return new Response(new Uint8Array(buf), { headers: { "Content-Type": type, "Cache-Control": "private, max-age=3600" } });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  }

  let result: Awaited<ReturnType<typeof get>>;
  try {
    result = await get(pathname, { access: "private" });
  } catch (e) {
    console.error("files: blob read failed", pathname, e);
    return new Response("File unavailable", { status: 502 });
  }
  if (!result || result.statusCode !== 200) return new Response("Not found", { status: 404 });
  return new Response(result.stream, {
    headers: {
      "Content-Type": result.blob.contentType || "application/octet-stream",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
