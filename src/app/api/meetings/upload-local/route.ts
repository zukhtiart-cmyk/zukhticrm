import { NextResponse } from "next/server";
import { saveFile } from "@/lib/storage";
import { meetingUser } from "../auth";

/** Without a Blob store (local development) files come through here; also used for small pictures. */
export async function POST(req: Request) {
  const user = await meetingUser();
  if (!user) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const big = !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || !/^(video|audio|image)\//.test(file.type)) return NextResponse.json({ error: "Only videos, audio or pictures" }, { status: 400 });
  if (big && (!file.type.startsWith("image/") || file.size > 4 * 1024 * 1024)) return NextResponse.json({ error: "Use the direct upload for recordings" }, { status: 400 });
  try {
    return NextResponse.json({ url: await saveFile(file, file.type.startsWith("image/") ? "meetings/photos" : "meetings") });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
