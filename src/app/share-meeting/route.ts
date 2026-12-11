import { NextResponse } from "next/server";

/**
 * Shared files normally never reach the server: the app's service worker catches the share and hands the files
 * to /meetings/new. If the worker isn't installed yet (app not opened since installing), ask to try again.
 */
export async function POST(req: Request) {
  return NextResponse.redirect(new URL("/meetings/new?shared=none", req.url), 303);
}
