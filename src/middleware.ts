import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

const PUBLIC = ["/login", "/desk/login", "/setup", "/portal", "/files/", "/api/renders/src/", "/api/meetings/media/", "/api/renders/scene/", "/api/renders/library/", "/api/meetings/run", "/api/whatsapp/webhook", "/api/device/", "/api/checkins/", "/zuki-device/", "/esp-web-tools/", "/api/cron/", "/_next", "/favicon", "/uploads", "/api/version", "/sw.js", "/manifest.webmanifest", "/icon.svg"];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname.startsWith(p))) return NextResponse.next();

  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const url = req.nextUrl.clone();
    url.pathname = pathname.startsWith("/desk") ? "/desk/login" : "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
