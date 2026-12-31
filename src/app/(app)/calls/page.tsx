import { after } from "next/server";
import { asc, desc, eq, gte } from "drizzle-orm";
import { checkins, db, users } from "@/db";
import { Badge, PageHeader, Section } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { missingForCalls } from "@/lib/caller";
import { MAX_MISSED, settleOpen, slotLabel } from "@/lib/checkins";
import { can, roleLabels } from "@/lib/permissions";
import { appBaseUrl } from "@/lib/portal";
import { getSetting } from "@/lib/settings";
import { officeTimeZone } from "@/lib/voice-context";
import { whatsappConfigured } from "@/lib/whatsapp";
import { resumeCalls, setIncluded } from "./actions";
import { CallNow, SettingsForm, SetUpCaller } from "./forms";

export const metadata = { title: "Daily calls" };
export const maxDuration = 60;

const STATUS: Record<string, [string, "neutral" | "brass" | "olive" | "clay" | "sky"]> = {
  placing: ["Starting", "sky"],
  calling: ["On call", "sky"],
  waiting: ["Waiting for permission", "brass"],
  done: ["Answered", "olive"],
  missed: ["Missed", "clay"],
  declined: ["Declined calls", "clay"],
  failed: ["Didn't go through", "clay"],
  messaged: ["Messaged", "brass"],
};

export default async function CallsPage() {
  await requireUser("admin");
  const appUrl = await appBaseUrl();
  const [s, team, recent] = await Promise.all([
    getSetting("checkins"),
    db.query.users.findMany({ where: eq(users.active, true), with: { office: true }, orderBy: asc(users.name) }),
    db.query.checkins.findMany({
      where: gte(checkins.createdAt, new Date(Date.now() - 7 * 86400000)),
      with: { user: { with: { office: true } } },
      orderBy: desc(checkins.createdAt),
      limit: 100,
    }),
  ]);
  // Bring open calls up to date in the background; the result shows on the next look.
  after(() => settleOpen(appUrl).catch((e) => console.error("check-in refresh failed", e)));
  const missing = missingForCalls(s);
  const people = team.filter((u) => can(u.role, "voice"));
  const days = [...new Set(recent.map((r) => r.day))].sort().reverse();

  return (
    <>
      <PageHeader title="Daily calls" subtitle="Zuki phones the team on WhatsApp, asks about their projects and pending items, and updates the CRM. Money is saved only after a yes." />
      <div className="grid gap-5">
        <Section title="Settings">
          <SettingsForm s={s} ownNumber={!!process.env.WHATSAPP_PHONE_NUMBER_ID} />
          <div className="mt-5 grid gap-3 border-t border-line pt-4 text-sm">
            {missing.length ? (
              <p>
                <span className="font-semibold text-clay">Calls can&apos;t start yet.</span> Still needed: {missing.join(", ")}.
                {whatsappConfigured() ? " Until then, check-ins go out as WhatsApp messages." : ""}
              </p>
            ) : (
              <p className="font-semibold text-olive">Calls are set up.</p>
            )}
            <SetUpCaller done={!!s.agentId} />
            <details className="text-muted">
              <summary className="cursor-pointer font-semibold text-brass">How to connect WhatsApp calls</summary>
              <ol className="mt-2 grid list-decimal gap-1.5 pl-5">
                <li>In WhatsApp Manager, open the number&apos;s Call settings and allow voice calls. Add a payment method. WhatsApp asks for a daily messaging limit of at least 2,000 people.</li>
                <li>In WhatsApp Manager, make a message template with a “call permission request” and wait for approval. Put its name above.</li>
                <li>
                  In ElevenLabs, open Channels → WhatsApp → Import account and choose the number. If it is the number the CRM already uses, switch <b>Enable messaging</b> off there, so the CRM keeps handling messages. If ElevenLabs
                  can&apos;t import that number, use a separate number for calls.
                </li>
                <li>Copy that number&apos;s phone number ID above, save, and press “Set up the caller”.</li>
                <li>Try “Call now” on yourself. WhatsApp asks you to allow calls first; choose the permanent option.</li>
              </ol>
            </details>
          </div>
        </Section>

        <Section title="Team">
          <div className="overflow-x-auto">
            <table className="table-clean">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Included</th>
                  <th>Calls</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {people.map((u) => {
                  const paused = u.callState === "declined" || u.missedCalls >= MAX_MISSED - 1;
                  return (
                    <tr key={u.id}>
                      <td>
                        <p className="font-semibold">{u.name}</p>
                        <p className="text-xs text-muted">
                          {roleLabels[u.role]} · {u.phone || <span className="text-clay">no WhatsApp number (add it on the Team page)</span>}
                        </p>
                      </td>
                      <td>
                        <form action={setIncluded}>
                          <input type="hidden" name="id" value={u.id} />
                          <input type="hidden" name="on" value={u.checkinCalls ? "0" : "1"} />
                          <button className="btn-ghost px-2.5 py-1.5 text-xs" aria-label={`${u.checkinCalls ? "Leave out" : "Include"} ${u.name}`}>
                            {u.checkinCalls ? "Yes" : "No"}
                          </button>
                        </form>
                      </td>
                      <td className="text-sm">
                        {u.callState === "declined"
                          ? "Declined; gets messages"
                          : u.callState === "waiting"
                            ? "Waiting for them to allow calls"
                            : u.missedCalls >= MAX_MISSED
                              ? `${u.missedCalls} missed in a row; gets messages`
                              : u.missedCalls
                                ? `${u.missedCalls} missed in a row`
                                : u.callState === "ok"
                                  ? "Allowed"
                                  : "Not asked yet"}
                      </td>
                      <td>
                        <div className="flex flex-wrap items-start justify-end gap-2">
                          {paused && (
                            <form action={resumeCalls}>
                              <input type="hidden" name="id" value={u.id} />
                              <button className="btn-ghost px-2.5 py-1.5 text-xs">Start calling again</button>
                            </form>
                          )}
                          <CallNow id={u.id} name={u.name} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="Last 7 days">
          {!recent.length && <p className="text-sm text-muted">No check-ins yet.</p>}
          <div className="grid gap-5">
            {days.map((day) => (
              <div key={day}>
                <h3 className="mb-2 text-sm font-semibold text-muted">{new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}</h3>
                <ul className="grid gap-2">
                  {recent
                    .filter((r) => r.day === day)
                    .map((r) => {
                      const [label, tone] = STATUS[r.status] ?? [r.status, "neutral"];
                      const at = r.createdAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: officeTimeZone(r.user.office?.currency ?? "INR") });
                      return (
                        <li key={r.id} className="rounded-xl border border-line px-3 py-2.5 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p>
                              <span className="font-semibold">{r.user.name}</span>{" "}
                              <span className="text-muted">
                                · {slotLabel(r.slot)} · {at}
                                {r.durationSec ? ` · ${Math.max(1, Math.round(r.durationSec / 60))} min` : ""}
                              </span>
                            </p>
                            <Badge tone={tone}>{label}</Badge>
                          </div>
                          {r.note && <p className="mt-1 text-muted">{r.note}</p>}
                          {!!r.saved.length && (
                            <ul className="mt-1.5 grid gap-0.5">
                              {r.saved.map((x, i) => (
                                <li key={i} className="text-olive">
                                  ✓ {x}
                                </li>
                              ))}
                            </ul>
                          )}
                          {!!r.unconfirmed.length && (
                            <div className="mt-1.5 text-clay">
                              <p className="font-semibold">Said but not confirmed, so not saved:</p>
                              {r.unconfirmed.map((x, i) => (
                                <p key={i} className="whitespace-pre-line">
                                  {x}
                                </p>
                              ))}
                            </div>
                          )}
                          {!!r.transcript?.length && (
                            <details className="mt-1.5">
                              <summary className="cursor-pointer font-semibold text-brass">Read the call</summary>
                              {r.summary && <p className="mt-1.5 text-muted">{r.summary}</p>}
                              <div className="mt-1.5 grid gap-1">
                                {r.transcript.map((t, i) => (
                                  <p key={i}>
                                    <b>{t.who === "zuki" ? "Zuki" : r.user.name.split(" ")[0]}:</b> {t.text}
                                  </p>
                                ))}
                              </div>
                            </details>
                          )}
                        </li>
                      );
                    })}
                </ul>
              </div>
            ))}
          </div>
        </Section>
      </div>
    </>
  );
}
