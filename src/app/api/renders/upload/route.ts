import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { and, eq } from "drizzle-orm";
import { db, projects, users } from "@/db";
import { getSession } from "@/lib/auth";
import { can, officeScope } from "@/lib/permissions";

/** One-time token for the browser to upload an exported 3D scene (GLB) straight to the file store. */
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
        const [kind, projectId, sub] = pathname.split("/");
        if (kind !== "designs" || sub !== "scenes" || !projectId) throw new Error("Bad path");
        const scope = officeScope(user);
        const p = await db.query.projects.findFirst({ where: scope ? and(eq(projects.id, projectId), eq(projects.officeId, scope)) : eq(projects.id, projectId), columns: { id: true } });
        if (!p) throw new Error("Not allowed");
        return { allowedContentTypes: ["model/gltf-binary", "application/octet-stream"], maximumSizeInBytes: 300 * 1024 * 1024, addRandomSuffix: true };
      },
    });
    return NextResponse.json(json);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
