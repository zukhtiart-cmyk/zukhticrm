import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { meetingUser } from "../auth";

/** Gives the browser a one-time token to upload a recording straight to the file store (videos can be GBs). */
export async function POST(req: Request) {
  const user = await meetingUser();
  if (!user) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const body = (await req.json()) as HandleUploadBody;
  try {
    const json = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith("meetings/")) throw new Error("Bad path");
        return {
          allowedContentTypes: ["video/*", "audio/*", "image/*"],
          maximumSizeInBytes: 2 * 1024 * 1024 * 1024,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ userId: user.id }),
        };
      },
    });
    return NextResponse.json(json);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
