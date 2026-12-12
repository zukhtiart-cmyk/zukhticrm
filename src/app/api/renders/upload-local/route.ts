import { NextResponse } from "next/server";
import { assertProjectAccess } from "@/app/(app)/projects/data";
import { saveFile } from "@/lib/storage";

/** Without a Blob store (local development) exported scenes come through here. */
export async function POST(req: Request) {
  if (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) return NextResponse.json({ error: "Use the direct upload" }, { status: 400 });
  const form = await req.formData();
  const { project } = await assertProjectAccess(String(form.get("projectId")), "design");
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file" }, { status: 400 });
  return NextResponse.json({ url: await saveFile(new File([file], "scene.glb", { type: "model/gltf-binary" }), `designs/${project.id}/scenes`) });
}
