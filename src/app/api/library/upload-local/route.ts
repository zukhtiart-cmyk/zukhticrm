import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { saveFile } from "@/lib/storage";

/** Without a Blob store (local development) furniture models come through here. */
export async function POST(req: Request) {
  if (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) return NextResponse.json({ error: "Use the direct upload" }, { status: 400 });
  const user = await requireUser();
  if (!can(user.role, "design")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const file = (await req.formData()).get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file" }, { status: 400 });
  return NextResponse.json({ url: await saveFile(new File([file], "model.glb", { type: "model/gltf-binary" }), "library/models") });
}
