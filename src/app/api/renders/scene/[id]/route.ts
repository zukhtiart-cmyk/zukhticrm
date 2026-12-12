import { eq } from "drizzle-orm";
import { db, designRenders } from "@/db";
import { checkSource } from "@/lib/render-sign";
import { readStoredFile } from "@/lib/storage";

export const maxDuration = 120;

/** The exported 3D scene of a real render, for the render worker to download. Only with a valid signature. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = new URL(req.url);
  if (!checkSource(`scene:${id}`, u.searchParams.get("exp"), u.searchParams.get("sig"))) return new Response("Not found", { status: 404 });
  const r = await db.query.designRenders.findFirst({ where: eq(designRenders.id, id), columns: { sceneUrl: true } });
  if (!r?.sceneUrl) return new Response("Not found", { status: 404 });
  const f = await readStoredFile(r.sceneUrl);
  return new Response(new Uint8Array(f.bytes), { headers: { "Content-Type": "model/gltf-binary", "Content-Length": String(f.bytes.length), "Cache-Control": "private, max-age=600" } });
}
