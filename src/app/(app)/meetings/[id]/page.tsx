import Link from "next/link";
import { notFound } from "next/navigation";
import { eq, isNotNull, and } from "drizzle-orm";
import { db, designs, meetings } from "@/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { Badge, PageHeader, Section } from "@/components/ui";
import { assignOptions } from "@/lib/meetings";
import { MEETING_STATUS_LABELS, type MeetingInsights } from "@/lib/meeting-types";
import { THEMES, MOODS, type MoodId } from "@/lib/themes";
import { applyMeetingTheme, assignClient, deleteMeeting, retryMeeting } from "../actions";
import { AutoRefresh } from "../auto-refresh";

export const maxDuration = 300;

const when = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const ts = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const List = ({ title, items, tone }: { title: string; items: string[]; tone?: "olive" | "clay" }) =>
  items.length ? (
    <div>
      <p className="label">{title}</p>
      <div className="flex flex-wrap gap-1.5">
        {items.map((x, i) => (
          <span key={i} className={`rounded-full border px-2.5 py-0.5 text-xs ${tone === "olive" ? "border-olive/30 bg-olive-soft text-olive" : tone === "clay" ? "border-clay/30 bg-clay-soft text-clay" : "border-line bg-ivory"}`}>
            {x}
          </span>
        ))}
      </div>
    </div>
  ) : null;

export default async function MeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser("leads");
  const m = await db.query.meetings.findFirst({
    where: eq(meetings.id, id),
    with: { user: { columns: { name: true } }, lead: { columns: { id: true, name: true } }, project: { columns: { id: true, name: true } } },
  });
  if (!m) notFound();
  const ins = m.insights as unknown as MeetingInsights | null;
  const working = ["queued", "transcribing", "thinking"].includes(m.status);
  const options = await assignOptions();
  const plans = m.projectId ? await db.query.designs.findMany({ where: and(eq(designs.projectId, m.projectId), isNotNull(designs.scene)), columns: { id: true, title: true, room: true, version: true } }) : [];
  const theme = ins?.theme ? THEMES[ins.theme.id] : null;
  const isAv = /^(video|audio)\//.test(m.mediaType);
  const current = m.projectId ? `project:${m.projectId}` : m.leadId ? `lead:${m.leadId}` : "";

  return (
    <>
      <PageHeader
        title={m.project?.name ?? m.lead?.name ?? "Meeting"}
        back={{ href: "/meetings", label: "Meetings" }}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={m.status === "done" ? "olive" : m.status === "failed" ? "clay" : "brass"}>{MEETING_STATUS_LABELS[m.status] ?? m.status}</Badge>
            {when(m.recordedAt)} · {m.user?.name ?? "Unknown"} · {m.source === "drive" ? "from Google Drive" : m.source === "share" ? "shared from phone" : "uploaded"}
          </span>
        }
        actions={
          <>
            {m.project && (
              <Link href={`/projects/${m.project.id}`} className="btn-ghost">
                Open project
              </Link>
            )}
            {m.lead && !m.project && (
              <Link href={`/leads/${m.lead.id}`} className="btn-ghost">
                Open lead
              </Link>
            )}
          </>
        }
      />
      {working && <AutoRefresh seconds={6} />}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid content-start gap-5">
          {isAv && (
            <div className="card overflow-hidden">
              {m.mediaType.startsWith("video/") ? (
                <video src={`/api/meetings/media/${m.id}`} controls preload="metadata" playsInline className="max-h-[60vh] w-full bg-black" />
              ) : (
                <audio src={`/api/meetings/media/${m.id}`} controls className="w-full p-3" />
              )}
            </div>
          )}

          {working && (
            <div className="card flex items-center gap-3 p-4 text-sm">
              <span className="h-3 w-3 animate-pulse rounded-full bg-brass" />
              {m.status === "transcribing" ? "Turning the conversation into text…" : m.status === "thinking" ? "Reading what the client liked and didn't…" : "Waiting to start…"} This page updates by itself.
            </div>
          )}
          {m.status === "failed" && (
            <div className="card grid gap-2 border-clay/40 p-4 text-sm">
              <p className="text-clay">{m.error}</p>
              <form action={retryMeeting}>
                <input type="hidden" name="id" value={m.id} />
                <button className="btn-primary py-1.5">Try again</button>
              </form>
            </div>
          )}

          {ins && (
            <Section title="What the client wants">
              <div className="grid gap-4 text-sm">
                <p className="leading-relaxed">{ins.summary}</p>
                <List title="Liked" items={ins.likes.map((x) => (x.room ? `${x.what} (${x.room})` : x.what))} tone="olive" />
                <List title="Doesn't want" items={ins.dislikes.map((x) => (x.room ? `${x.what} (${x.room})` : x.what))} tone="clay" />
                <List title="Colours liked" items={ins.colours.liked} />
                <List title="Colours not" items={ins.colours.disliked} tone="clay" />
                <List title="Materials liked" items={ins.materials.liked} />
                <List title="Materials not" items={ins.materials.disliked} tone="clay" />
                <List title="Style" items={ins.styles} />
                {ins.rooms.length > 0 && (
                  <div>
                    <p className="label">Room by room</p>
                    <ul className="grid gap-1">
                      {ins.rooms.map((r) => (
                        <li key={r.room}>
                          <b>{r.room}:</b> {r.wishes.join("; ")}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {ins.people.length > 0 && (
                  <div>
                    <p className="label">Family</p>
                    <ul className="grid gap-0.5">
                      {ins.people.map((p, i) => (
                        <li key={i}>
                          <b>{p.who}:</b> {p.wants}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {(ins.budget || ins.timeline) && (
                  <p className="text-muted">
                    {ins.budget && <>Budget: {ins.budget}. </>}
                    {ins.timeline && <>Timeline: {ins.timeline}.</>}
                  </p>
                )}
                {ins.actions.length > 0 && (
                  <div>
                    <p className="label">Follow-ups</p>
                    <ul className="grid gap-1">
                      {ins.actions.map((a, i) => (
                        <li key={i} className="flex gap-2">
                          <span>☐</span>
                          <span>
                            {a.task} <span className="text-xs text-muted">· {a.owner}{a.due ? ` · ${a.due}` : ""}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </Section>
          )}

          {(m.photos?.length ?? 0) > 0 && (
            <Section title="Pictures">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {m.photos!.map((p, i) => (
                  <a key={i} href={p} target="_blank" rel="noopener" className="overflow-hidden rounded-xl border border-line">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p} alt={`Picture ${i + 1}`} className="aspect-video w-full object-cover" loading="lazy" />
                  </a>
                ))}
              </div>
            </Section>
          )}

          {m.transcript && m.transcript.segments.length > 0 && (
            <Section title="Conversation">
              <details>
                <summary className="cursor-pointer text-sm font-semibold text-brass">Show the full transcript ({m.transcript.segments.length} parts)</summary>
                <ol className="mt-3 grid gap-2 text-sm">
                  {m.transcript.segments.map((s, i) => (
                    <li key={i} className="grid grid-cols-[52px_1fr] gap-2">
                      <span className="text-xs text-muted">{ts(s.start)}</span>
                      <span>
                        <b className={s.speaker === "Speaker 1" ? "text-brass" : "text-olive"}>{s.speaker}:</b> {s.text}
                      </span>
                    </li>
                  ))}
                </ol>
              </details>
            </Section>
          )}
        </div>

        <div className="grid content-start gap-5">
          <Section title="Client">
            <form action={assignClient} className="grid gap-2">
              <input type="hidden" name="id" value={m.id} />
              <select name="target" className="input" defaultValue={current} required>
                <option value="" disabled>
                  Pick the lead or project…
                </option>
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button className="btn-primary py-1.5">{current ? "Change client" : "Save client"}</button>
              {m.matchNote && <p className="text-xs text-muted">{m.matchNote}</p>}
              {m.appliedTo && <p className="text-xs text-olive">Added to the client&apos;s taste profile.</p>}
            </form>
          </Section>

          {theme && (
            <Section title="Suggested look">
              <div className="grid gap-3 text-sm">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 overflow-hidden rounded-full border border-line">
                    <span className="h-full w-1/2" style={{ background: theme.floor.base }} />
                    <span className="h-full w-1/2" style={{ background: theme.fabric }} />
                  </span>
                  <span>
                    <b>{theme.label}</b>
                    {ins?.mood && <span className="text-muted"> · {MOODS[ins.mood as MoodId]?.label}</span>}
                    <span className="block text-xs text-muted">{ins!.theme!.why}</span>
                  </span>
                </div>
                {plans.length > 0 && can(user.role, "design") ? (
                  <form action={applyMeetingTheme} className="grid gap-2">
                    <input type="hidden" name="id" value={m.id} />
                    <select name="designId" className="input">
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                          {p.room ? ` · ${p.room}` : ""} (v{p.version})
                        </option>
                      ))}
                    </select>
                    <button className="btn-brass py-1.5">Use this look on the 3D home</button>
                  </form>
                ) : (
                  <p className="text-xs text-muted">{m.projectId ? "Read the floor plan in Designs to try this look in 3D." : "Once this client becomes a project, the look can go straight onto their 3D home."}</p>
                )}
              </div>
            </Section>
          )}

          <Section title="More">
            <div className="flex flex-wrap gap-2">
              {m.status !== "failed" && !working && (
                <form action={retryMeeting}>
                  <input type="hidden" name="id" value={m.id} />
                  <input type="hidden" name="fresh" value="1" />
                  <button className="btn-ghost px-3 py-1.5 text-xs">Read again</button>
                </form>
              )}
              {isAv && (
                <a href={`/api/meetings/media/${m.id}`} download={m.fileName ?? "meeting.mp4"} className="btn-ghost px-3 py-1.5 text-xs">
                  Download recording
                </a>
              )}
              <form action={deleteMeeting}>
                <input type="hidden" name="id" value={m.id} />
                <button className="btn-ghost px-3 py-1.5 text-xs text-clay">Delete</button>
              </form>
            </div>
            <p className="mt-2 text-xs text-muted">Deleting removes the recording and transcript. What was already added to the client&apos;s taste profile stays.</p>
          </Section>
        </div>
      </div>
    </>
  );
}
