import Link from "next/link";
import { desc, inArray } from "drizzle-orm";
import { db, meetings } from "@/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { Badge, Empty, PageHeader, Section } from "@/components/ui";
import { assignOptions, VISIBLE_SOURCES } from "@/lib/meetings";
import { MEETING_STATUS_LABELS, type MeetingInsights } from "@/lib/meeting-types";
import { driveConfigured } from "@/lib/gdrive";
import { getSettings } from "@/lib/settings";
import { assignClient, checkDriveNow } from "./actions";
import { MeetingUploader } from "./uploader";
import { AutoRefresh } from "./auto-refresh";

export const maxDuration = 300;

const tone = (s: string) => (s === "done" ? "olive" : s === "failed" ? "clay" : s === "needs_client" ? "brass" : "sky");
const when = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const dur = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : null);

export default async function MeetingsPage({ searchParams }: { searchParams: Promise<{ for?: string }> }) {
  const user = await requireUser("leads");
  const { for: target } = await searchParams;
  const [list, options, { meetingsDrive }] = await Promise.all([
    db.query.meetings.findMany({
      where: inArray(meetings.source, VISIBLE_SOURCES),
      orderBy: desc(meetings.recordedAt),
      limit: 100,
      with: { user: { columns: { name: true } }, lead: { columns: { id: true, name: true } }, project: { columns: { id: true, name: true } } },
    }),
    assignOptions(),
    getSettings(),
  ]);
  const needs = list.filter((m) => m.status === "needs_client");
  const working = list.some((m) => ["queued", "transcribing", "thinking"].includes(m.status));
  const direct = !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
  const drive = driveConfigured() && !!meetingsDrive.folderId;

  return (
    <>
      <PageHeader title="Meetings" subtitle="Client meetings and site walks recorded on the smart glasses or a phone. Zuki notes what each client likes and doesn't." />
      {working && <AutoRefresh seconds={8} />}
      <div className="grid gap-5">
        <Section title="Add recordings">
          <MeetingUploader options={options} direct={direct} initialTarget={target} />
          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3 text-xs text-muted">
            {drive ? (
              <>
                <span>
                  🔄 Recordings synced to Google Drive come in by themselves.
                  {meetingsDrive.lastCheckedAt ? ` Last checked ${when(new Date(meetingsDrive.lastCheckedAt))}.` : ""}
                  {meetingsDrive.lastError ? <span className="text-clay"> {meetingsDrive.lastError}</span> : null}
                </span>
                <form action={checkDriveNow}>
                  <button className="btn-ghost px-3 py-1 text-xs">Check Drive now</button>
                </form>
              </>
            ) : (
              <span>
                On Android, recordings can come in by themselves from Google Drive —{" "}
                {can(user.role, "admin") ? (
                  <Link href="/admin#meetings-drive" className="font-semibold text-brass">
                    set it up in Team
                  </Link>
                ) : (
                  "ask the owner to set it up"
                )}
                . On a phone you can also share a video straight to the Zukhti app.
              </span>
            )}
          </div>
        </Section>

        {needs.length > 0 && (
          <Section title="Which client?">
            <div className="grid gap-2">
              {needs.map((m) => (
                <form key={m.id} action={assignClient} className="grid gap-2 rounded-xl border border-brass/40 bg-brass-soft/30 p-3 sm:grid-cols-[1fr_minmax(0,1.2fr)_auto] sm:items-center">
                  <input type="hidden" name="id" value={m.id} />
                  <Link href={`/meetings/${m.id}`} className="text-sm">
                    <b>{when(m.recordedAt)}</b> · {m.user?.name ?? "Unknown"}
                    <span className="block text-xs text-muted">{m.matchNote}</span>
                  </Link>
                  <select name="target" className="input py-1.5" required defaultValue="">
                    <option value="" disabled>
                      Pick the lead or project…
                    </option>
                    {options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <button className="btn-primary py-1.5">Save</button>
                </form>
              ))}
            </div>
          </Section>
        )}

        <Section title="All meetings">
          {!list.length ? (
            <Empty>No meetings yet. Upload a recording above.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {list.map((m) => {
                const ins = m.insights as unknown as MeetingInsights | null;
                const who = m.project ?? m.lead;
                return (
                  <li key={m.id}>
                    <Link href={`/meetings/${m.id}`} className="grid gap-1 py-3 hover:bg-paper sm:grid-cols-[150px_1fr_auto] sm:items-start sm:gap-4 sm:px-2">
                      <span className="text-sm">
                        <b>{when(m.recordedAt)}</b>
                        <span className="block text-xs text-muted">
                          {m.mediaType.startsWith("video/") ? "🎥" : m.mediaType.startsWith("audio/") ? "🎙️" : "🖼️"} {dur(m.durationSec) ?? ""} · {m.user?.name ?? "—"}
                        </span>
                      </span>
                      <span className="min-w-0 text-sm">
                        <b>{who ? `${m.project ? "" : "Lead: "}${who.name}` : "Client not set"}</b>
                        <span className="line-clamp-2 block text-xs text-muted">{ins?.summary || m.error || (m.status === "done" ? "" : "Zuki is reading this meeting…")}</span>
                      </span>
                      <span>
                        <Badge tone={tone(m.status)}>{MEETING_STATUS_LABELS[m.status] ?? m.status}</Badge>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}
