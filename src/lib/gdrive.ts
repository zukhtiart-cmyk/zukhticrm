import "server-only";
import { createSign } from "node:crypto";

/**
 * Read-only Google Drive access with a service account (GOOGLE_SERVICE_ACCOUNT_JSON).
 * The team shares the "meetings" folder with the service account's email; phones sync glasses
 * recordings into it (one sub-folder per team member).
 */

type Key = { client_email: string; private_key: string; token_uri?: string };

function key(): Key | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const json = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const k = JSON.parse(json) as Key;
    if (!k.client_email || !k.private_key) return null;
    return { ...k, private_key: k.private_key.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

export function driveConfigured() {
  return !!key();
}
export function serviceAccountEmail() {
  return key()?.client_email ?? null;
}

const API = () => (process.env.GOOGLE_API_BASE || "https://www.googleapis.com").replace(/\/$/, "");
let cached: { token: string; exp: number } | null = null;

async function token() {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const k = key();
  if (!k) throw new Error("Google Drive isn't connected (GOOGLE_SERVICE_ACCOUNT_JSON).");
  const tokenUrl = process.env.GOOGLE_TOKEN_URL || k.token_uri || "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: k.client_email, scope: "https://www.googleapis.com/auth/drive.readonly", aud: tokenUrl, iat: now, exp: now + 3600 })}`;
  const sig = createSign("RSA-SHA256").update(unsigned).sign(k.private_key).toString("base64url");
  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string; error?: string };
  if (!res.ok || !json.access_token) throw new Error(`Google sign-in failed: ${json.error_description || json.error || res.status}`);
  cached = { token: json.access_token, exp: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return cached.token;
}

async function api<T>(path: string, params: Record<string, string>) {
  const url = `${API()}/drive/v3/${path}?${new URLSearchParams({ supportsAllDrives: "true", includeItemsFromAllDrives: "true", ...params })}`;
  const res = await fetch(url, { headers: { authorization: `Bearer ${await token()}` }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    if (res.status === 404) throw new Error("Drive folder not found — share it with the service account email and check the folder ID.");
    throw new Error(`Google Drive ${res.status}: ${j?.error?.message ?? res.statusText}`);
  }
  return (await res.json()) as T;
}

export type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  createdTime?: string;
  modifiedTime?: string;
  parents?: string[];
  imageMediaMetadata?: { time?: string };
  videoMediaMetadata?: { durationMillis?: string };
};

const FIELDS = "nextPageToken,files(id,name,mimeType,size,createdTime,modifiedTime,parents,imageMediaMetadata/time,videoMediaMetadata/durationMillis)";

async function listAll(q: string) {
  const out: DriveFile[] = [];
  let pageToken: string | undefined;
  for (let i = 0; i < 20; i++) {
    const r = await api<{ files: DriveFile[]; nextPageToken?: string }>("files", { q, fields: FIELDS, pageSize: "200", orderBy: "modifiedTime", ...(pageToken ? { pageToken } : {}) });
    out.push(...r.files);
    if (!r.nextPageToken) break;
    pageToken = r.nextPageToken;
  }
  return out;
}

export async function folderInfo(folderId: string) {
  return api<{ id: string; name: string }>(`files/${encodeURIComponent(folderId)}`, { fields: "id,name" });
}

/** Sub-folders (one per team member) and the media files in the folder and its sub-folders changed since `since`. */
export async function listMeetingMedia(folderId: string, since: Date | null) {
  const safe = (s: string) => s.replace(/['\\]/g, "");
  const subs = await listAll(`'${safe(folderId)}' in parents and trashed = false and mimeType = 'application/vnd.google-apps.folder'`);
  const media: (DriveFile & { folderName: string | null })[] = [];
  const time = since ? ` and modifiedTime > '${since.toISOString()}'` : "";
  const isMedia = " and (mimeType contains 'video/' or mimeType contains 'audio/' or mimeType contains 'image/')";
  for (const f of [{ id: folderId, name: null as string | null }, ...subs.map((s) => ({ id: s.id, name: s.name }))]) {
    const files = await listAll(`'${safe(f.id)}' in parents and trashed = false${isMedia}${time}`);
    media.push(...files.map((x) => ({ ...x, folderName: f.name })));
  }
  return { subfolders: subs.map((s) => s.name), media };
}

/** Streams a Drive file's bytes (optionally a byte range). */
export async function downloadDriveFile(fileId: string, range?: string | null) {
  const res = await fetch(`${API()}/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {
    headers: { authorization: `Bearer ${await token()}`, ...(range ? { range } : {}) },
  });
  if (!res.ok && res.status !== 206) throw new Error(`Couldn't download from Google Drive (${res.status}).`);
  return res;
}

/** When a file was recorded: photo EXIF time, else the file's own times. */
export function recordedTime(f: DriveFile) {
  const exif = f.imageMediaMetadata?.time; // "2026:12:05 15:04:12" (camera local time)
  if (exif && /^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/.test(exif)) {
    const [d, t] = exif.split(" ");
    // Glasses use the phone's clock; the team works in India / UAE — treat EXIF time as IST unless told otherwise.
    const tz = process.env.MEETINGS_TZ_OFFSET || "+05:30";
    const parsed = new Date(`${d.replace(/:/g, "-")}T${t}${tz}`);
    if (!Number.isNaN(+parsed)) return parsed;
  }
  const times = [f.createdTime, f.modifiedTime].filter(Boolean).map((x) => new Date(x!));
  return times.length ? new Date(Math.min(...times.map(Number))) : new Date();
}
