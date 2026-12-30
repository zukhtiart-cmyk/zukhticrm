import { eq } from "drizzle-orm";
import { db, libraryItems } from "@/db";
import { checkSource } from "@/lib/render-sign";
import { streamStoredFile } from "@/lib/storage";

export const maxDuration = 120;

/** A library model or material photo, for the render worker to download. Only with a valid signature. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = new URL(req.url);
  if (!checkSource(`lib:${id}`, u.searchParams.get("exp"), u.searchParams.get("sig"))) return new Response("Not found", { status: 404 });
  const r = await db.query.libraryItems.findFirst({ where: eq(libraryItems.id, id), columns: { fileUrl: true, kind: true } });
  if (!r) return new Response("Not found", { status: 404 });
  const f = await streamStoredFile(r.fileUrl);
  return new Response(f.body, { headers: { "Content-Type": r.kind === "model" ? "model/gltf-binary" : f.type, "Cache-Control": "private, max-age=600" } });
}
