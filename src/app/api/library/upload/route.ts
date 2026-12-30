import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/permissions";

/** One-time token for the browser to upload a furniture model (GLB) straight to the file store. */
export async function POST(req: Request) {
  const session = await getSession();
  const user = session ? await db.query.users.findFirst({ where: eq(users.id, session.userId) }) : null;
  if (!user?.active || !can(user.role, "design")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const body = (await req.json()) as HandleUploadBody;
  try {
    const json = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (pathname !== "library/models/model.glb") throw new Error("Bad path");
        return { allowedContentTypes: ["model/gltf-binary"], maximumSizeInBytes: 80 * 1024 * 1024, addRandomSuffix: true };
      },
    });
    return NextResponse.json(json);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
