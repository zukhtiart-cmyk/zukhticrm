import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { assistantSessions, checkins, db, offices, users } from "@/db";
import { callInfo, missingForCalls, placeCall, type CallInfo } from "./caller";
import { agendaQuestion, agendaText, buildAgenda } from "./checkin-agenda";
import { hourLabel, type CheckinAgenda } from "./checkin-types";
import type { HistoryTurn } from "./assistant-types";
import { can, deskGuide, roleLabels } from "./permissions";
import { getSetting, type CheckinSettings } from "./settings";
import { EMPTY_CONV, staffTurn, type Conv, type ConvState, type TurnResult } from "./staff-conversation";
import { officeTimeZone } from "./voice-context";
import { normalizePhone, sendTemplate, sendText, templateConfigured, whatsappConfigured } from "./whatsapp";

/**
 * Zuki's daily check-ins: three times a day it phones each team member on WhatsApp, asks about their
 * projects and pending items, and saves what they report. Missed calls turn into a WhatsApp message,
 * and the desk device asks the same questions.
 */
type Row = typeof checkins.$inferSelect;
type Person = typeof users.$inferSelect;

/** WhatsApp withdraws permission after 4 unanswered calls in a row, so stop after 3. */
export const MAX_MISSED = 3;
/** Runs may start up to 29 minutes early (some Vercel plans start jobs any time within the hour) and catch up for 90. */
const EARLY_MIN = 29;
const LATE_MIN = 90;
const HOUR = 3600_000;

// ---------- Small helpers ----------

export function checkinKey(id: string) {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`checkin:${id}`).digest("hex");
}
export function validCheckinKey(id: string, given: string | null) {
  if (!process.env.AUTH_SECRET || !given) return false;
  const want = Buffer.from(checkinKey(id));
  const got = Buffer.from(given);
  return want.length === got.length && timingSafeEqual(want, got);
}

export function localNow(tz: string, now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute), sunday: p.weekday === "Sun" };
}

/** The slot to run at this moment, or null. */
export function dueSlot(times: string[], minutes: number) {
  return [...times].sort().reverse().find((t) => {
    const at = Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    return minutes >= at - EARLY_MIN && minutes < at + LATE_MIN;
  }) ?? null;
}

/** Number with country code; ten-digit numbers get the office's code. */
export function dialNumber(phone: string, tz: string) {
  const d = normalizePhone(phone).replace(/^00/, "");
  if (tz === "Asia/Dubai" && /^0?5\d{8}$/.test(d)) return `971${d.replace(/^0/, "")}`;
  if (tz !== "Asia/Dubai" && /^0?[6-9]\d{9}$/.test(d)) return `91${d.replace(/^0/, "")}`;
  return d;
}

const firstName = (n: string) => n.split(" ")[0].replace(/[()]/g, "");
const partOfDay = (minutes: number) => (minutes < 720 ? "morning" : minutes < 1020 ? "afternoon" : "evening");

async function zones() {
  const rows = await db.select().from(offices);
  const byId = new Map(rows.map((o) => [o.id, officeTimeZone(o.currency)]));
  return (u: { officeId: string | null }) => (u.officeId && byId.get(u.officeId)) || "Asia/Kolkata";
}

const loadConv = (r: Row): Conv => ({ state: { ...EMPTY_CONV, ...(r.state as Partial<ConvState>) }, awaiting: r.awaitingConfirm });
/** What was saved, in words: a project update lists what changed instead of just "saved". */
function savedLines(out: Pick<TurnResult, "lines">, before: ConvState, agenda: CheckinAgenda) {
  const ok = out.lines.filter((l) => l.startsWith("✓")).map((l) => l.replace(/^✓\s*/, ""));
  const updates = Object.entries(before.proposals ?? {}).map(([i, p]) => {
    const a = before.actions[Number(i)];
    const name = agenda.projects.find((x) => x.id === a?.projectId)?.name;
    return `${name ? `${name}: ` : ""}${p.lines.length ? p.lines.join(", ") : (a?.text ?? "project update")}`;
  });
  return ok.map((l) => (l === "Project update saved" ? (updates.shift() ?? l) : l));
}

// ---------- Starting check-ins ----------

/** Why this person can't be phoned right now, or null when they can. */
function cannotCall(u: Person, s: CheckinSettings, firstSlot: boolean) {
  const missing = missingForCalls(s);
  if (missing.length) return "Calls aren't set up yet, so Zuki sent a message.";
  if (u.callState === "declined") return "They declined calls, so Zuki sent a message.";
  if (u.callState === "waiting" && u.callStateAt && Date.now() - u.callStateAt.getTime() < 7 * 24 * HOUR) return "Waiting for them to allow calls on WhatsApp.";
  if (u.missedCalls >= MAX_MISSED) return `${u.missedCalls} calls missed in a row, so Zuki is messaging instead.`;
  // Two missed already: try only once a day, so permission isn't lost.
  if (u.missedCalls === MAX_MISSED - 1 && !firstSlot) return "Two calls missed in a row. Zuki tries again at the first call tomorrow.";
  return null;
}

async function startFor(u: Person, s: CheckinSettings, tz: string, slot: string, now: Date) {
  const { day, minutes } = localNow(tz, now);
  const manual = slot.startsWith("now-");
  const agenda = await buildAgenda(u, now);
  if (!manual && !agenda.projects.length && !agenda.pending.length) return null;
  // Claim the slot first: a second run at the same time finds it taken and does nothing.
  const [row] = await db.insert(checkins).values({ userId: u.id, day, slot, agenda }).onConflictDoNothing().returning();
  if (!row) return null;

  const first = [...s.times].sort()[0] === slot;
  const to = u.phone ? dialNumber(u.phone, tz) : "";
  const blocked = to.length < 11 ? "No WhatsApp number with country code on the Team page." : manual && !missingForCalls(s).length ? null : cannotCall(u, s, first);
  if (blocked) {
    await setStatus(row.id, "messaged", blocked);
    if (to.length >= 11) await sendQuestions(row, u, tz, "none");
    else await db.update(checkins).set({ status: "failed", settledAt: new Date() }).where(eq(checkins.id, row.id));
    return row.id;
  }
  const part = partOfDay(minutes);
  const name = firstName(u.name);
  try {
    const conversationId = await placeCall(s, to, {
      first_name: name,
      role: roleLabels[u.role],
      slot_label: part,
      language_rule:
        s.language === "hinglish"
          ? "Speak natural Hinglish, the way people talk at work in Mumbai: simple Hindi mixed with English work words. If they speak only English or another language, switch to it."
          : "Speak simple, clear English. If they speak Hindi or another language, switch to it.",
      agenda: agendaText(agenda),
      focus: deskGuide[u.role].focus,
      opening:
        s.language === "hinglish"
          ? `Namaste ${name}, main Zuki bol rahi hoon, Zukhti Home se. Do minute hain? ${part === "morning" ? "Aaj ka" : "Projects ka"} quick update lena tha.`
          : `Hi ${name}, this is Zuki from Zukhti Home. Do you have two minutes for a quick ${part} update?`,
      checkin_id: row.id,
      secret__checkin_key: checkinKey(row.id),
    });
    await db.update(checkins).set({ conversationId, status: "calling" }).where(eq(checkins.id, row.id));
  } catch (e) {
    await setStatus(row.id, "failed", `The call couldn't be placed: ${(e as Error).message}`.slice(0, 300), true);
    await sendQuestions(row, u, tz, "none");
  }
  return row.id;
}

function setStatus(id: string, status: string, note: string | null, settled = false) {
  return db.update(checkins).set({ status, note, ...(settled ? { settledAt: new Date() } : {}) }).where(eq(checkins.id, id));
}

/** Starts every check-in due at this moment. Safe to run as often as you like. */
export async function runDueCheckins(now = new Date()) {
  const s = await getSetting("checkins");
  if (!s.enabled) return { skipped: "Daily calls are switched off", started: [] as string[] };
  const zone = await zones();
  const people = await db.select().from(users).where(and(eq(users.active, true), eq(users.checkinCalls, true)));
  const due = people.flatMap((u) => {
    if (!can(u.role, "voice")) return [];
    const tz = zone(u);
    const l = localNow(tz, now);
    const slot = l.sunday && !s.sundays ? null : dueSlot(s.times, l.minutes);
    return slot ? [{ u, tz, slot }] : [];
  });
  const started: string[] = [];
  // A few at a time, so a large team doesn't hit rate limits.
  for (let i = 0; i < due.length; i += 4) {
    const out = await Promise.allSettled(due.slice(i, i + 4).map((d) => startFor(d.u, s, d.tz, d.slot, now)));
    for (const r of out) {
      if (r.status === "fulfilled" && r.value) started.push(r.value);
      else if (r.status === "rejected") console.error("check-in failed to start", r.reason);
    }
  }
  return { started };
}

/** "Call now" on the Daily calls page. */
export async function callNow(userId: string) {
  const u = await db.query.users.findFirst({ where: and(eq(users.id, userId), eq(users.active, true)) });
  if (!u || !can(u.role, "voice")) return { error: "That person can't take check-ins." };
  const s = await getSetting("checkins");
  const missing = missingForCalls(s);
  if (missing.length) return { error: `Still needed before calls can work: ${missing.join(", ")}.` };
  if (!u.phone) return { error: "Save their WhatsApp number on the Team page first." };
  const open = await db.query.checkins.findFirst({
    where: and(eq(checkins.userId, u.id), isNull(checkins.settledAt), inArray(checkins.status, ["placing", "calling", "waiting"])),
  });
  if (open) return { error: open.status === "waiting" ? "WhatsApp is still waiting for them to allow calls." : "A call to them is already in progress." };
  const id = await startFor(u, s, (await zones())(u), `now-${Date.now()}`, new Date());
  const row = id ? await db.query.checkins.findFirst({ where: eq(checkins.id, id) }) : null;
  return row?.status === "failed" ? { error: row.note ?? "The call couldn't be placed." } : { ok: `Calling ${firstName(u.name)}…` };
}

// ---------- During the call ----------

/** One thing the person said on the call. Everyday updates are saved at once; money waits for a yes. */
export async function callTurn(id: string, message: string, appUrl: string) {
  const row = await db.query.checkins.findFirst({ where: eq(checkins.id, id), with: { user: true } });
  if (!row || row.settledAt) return null;
  if (!row.user.active || !can(row.user.role, "voice")) return null;
  const out = await staffTurn(row.user, loadConv(row), { text: message.slice(0, 2000), channel: "call", appUrl });
  await db
    .update(checkins)
    .set({
      status: "calling",
      state: out.next.state,
      awaitingConfirm: out.next.awaiting,
      turns: sql`${checkins.turns} + 1`,
      ...(out.kind === "saved" ? { saved: [...row.saved, ...savedLines(out, loadConv(row).state, row.agenda)] } : {}),
    })
    .where(eq(checkins.id, id));
  return out;
}

// ---------- After the call ----------

async function say(u: Person, tz: string, text: string) {
  if (!u.phone) return "no WhatsApp number";
  if (!whatsappConfigured()) return "WhatsApp isn't connected";
  const to = dialNumber(u.phone, tz);
  try {
    // A template works any time; plain text only reaches people who wrote to the business in the last 24 hours.
    if (templateConfigured()) await sendTemplate(to, firstName(u.name), text);
    else await sendText(to, text);
    return null;
  } catch (e) {
    return (e as Error).message.slice(0, 160);
  }
}

async function addNote(id: string, extra: string) {
  await db.update(checkins).set({ note: sql`concat_ws(' ', ${checkins.note}, ${extra}::text)` }).where(eq(checkins.id, id));
}

/** The check-in as a WhatsApp message: after a missed call, or when calls aren't possible. */
async function sendQuestions(row: Row, u: Person, tz: string, why: "missed" | "waiting" | "none") {
  const a = row.agenda;
  const intro = why === "missed" ? "I tried calling for your check-in." : why === "waiting" ? "Tap Allow on the call request above and I'll phone you for check-ins." : "Time for your check-in.";
  const text = [intro, agendaQuestion(a), a.pending.length ? `Pending: ${a.pending.slice(0, 3).join(". ")}` : "", "Reply here by text or voice note and I'll update the CRM. — Zuki"].filter(Boolean).join("\n");
  const problem = await say(u, tz, text);
  if (problem) await addNote(row.id, `Message not sent: ${problem}.`);
  else await db.update(checkins).set({ messagedAt: new Date() }).where(eq(checkins.id, row.id));
}

/** Things said on the call but not saved (money without a yes, or something unclear): ask for a YES on WhatsApp instead of saving or losing them. */
async function askToConfirm(row: Row, u: Person, tz: string, next: Conv, lines: string[]) {
  const session = await db.query.assistantSessions.findFirst({ where: eq(assistantSessions.userId, u.id) });
  const busy = !!session && Date.now() - session.updatedAt.getTime() < 3 * HOUR && ((session.state as Partial<ConvState>).actions?.length ?? 0) > 0;
  await db.update(checkins).set({ unconfirmed: lines }).where(eq(checkins.id, row.id));
  if (busy) return addNote(row.id, "Some of what they said wasn't confirmed; see below.");
  const values = { userId: u.id, state: next.state, awaitingConfirm: next.awaiting, updatedAt: new Date() };
  await db.insert(assistantSessions).values(values).onConflictDoUpdate({ target: assistantSessions.userId, set: values });
  const problem = await say(u, tz, `From our call I noted:\n${lines.map((l) => `• ${l}`).join("\n")}\n${next.awaiting ? "Reply YES to save it, or tell me what to change." : "One detail is missing, so nothing is saved yet. Reply here to finish it."}`);
  if (problem) await addNote(row.id, `Couldn't ask them to confirm: ${problem}.`);
}

async function settle(row: Row & { user: Person }, info: CallInfo, tz: string, appUrl: string) {
  const wa = info.metadata?.whatsapp;
  const permission = wa?.call_permission_request?.state;
  const result = wa?.call_result;
  const spoke = info.transcript.some((t) => t.role === "user" && t.message?.trim());
  const declined = permission === "declined" || /declined the call permission/i.test(info.metadata?.termination_reason ?? "");
  const over = info.status === "done" || info.status === "failed" || (!!result && result !== "answered") || declined || permission === "blocked";

  if (!over) {
    // Asked for permission and not answered yet: the call follows by itself once they tap Allow.
    if (permission === "sent" && row.status !== "waiting") {
      await setStatus(row.id, "waiting", "WhatsApp asked them to allow calls. Zuki rings as soon as they accept.");
      await db.update(users).set({ callState: "waiting", callStateAt: new Date() }).where(eq(users.id, row.userId));
      if (!row.messagedAt) await sendQuestions(row, row.user, tz, "waiting");
    } else if (permission === "accepted" && row.user.callState !== "ok") {
      await db.update(users).set({ callState: "ok", callStateAt: new Date() }).where(eq(users.id, row.userId));
    }
    return;
  }
  // Only one run may finish a call.
  const [mine] = await db.update(checkins).set({ settledAt: new Date() }).where(and(eq(checkins.id, row.id), isNull(checkins.settledAt))).returning();
  if (!mine) return;

  if (spoke || mine.turns > 0) return finishAnswered(mine, row.user, info, tz, appUrl);
  if (declined) {
    await setStatus(row.id, "declined", "They declined calls on WhatsApp.");
    await db.update(users).set({ callState: "declined", callStateAt: new Date() }).where(eq(users.id, row.userId));
  } else if (permission === "blocked") {
    await setStatus(row.id, "failed", "WhatsApp won't let us ask for permission again yet (once a day, twice a week).");
  } else if (result === "failed" || (info.status === "failed" && !result)) {
    await setStatus(row.id, "failed", `The call didn't go through${info.metadata?.termination_reason ? `: ${info.metadata.termination_reason.slice(0, 160)}` : "."}`);
  } else {
    await setStatus(row.id, "missed", result === "busy" ? "Busy." : result === "voicemail" ? "Went to voicemail." : result === "answered" || !result ? "Picked up but didn't speak." : "No answer.");
    await db.update(users).set({ callState: "ok", callStateAt: new Date(), missedCalls: sql`${users.missedCalls} + 1` }).where(eq(users.id, row.userId));
  }
  if (!mine.messagedAt) await sendQuestions(mine, row.user, tz, declined || permission === "blocked" ? "none" : "missed");
}

async function finishAnswered(row: Row, u: Person, info: CallInfo, tz: string, appUrl: string) {
  const transcript = info.transcript.filter((t) => t.message?.trim()).map((t) => ({ who: t.role === "user" ? ("person" as const) : ("zuki" as const), text: t.message!.trim() }));
  await db
    .update(checkins)
    .set({ status: "done", note: null, transcript, summary: info.analysis?.transcript_summary ?? null, durationSec: info.metadata?.call_duration_secs ?? null })
    .where(eq(checkins.id, row.id));
  await db.update(users).set({ callState: "ok", callStateAt: new Date(), missedCalls: 0 }).where(eq(users.id, u.id));

  let conv = loadConv(row);
  let lines: string[] = [];
  const heard = transcript.filter((t) => t.who === "person").map((t) => t.text).join(". ");
  if (conv.state.actions.length) {
    // The call ended before they said yes. Ask the conversation to describe what it holds.
    const again = await staffTurn(u, { ...conv, awaiting: false }, { text: "", channel: "whatsapp", appUrl });
    conv = again.next;
    lines = again.lines;
  } else if (!row.turns && heard.split(/\s+/).length >= 6) {
    // The caller never passed anything on: read the whole call once, so an update isn't lost.
    const out = await staffTurn(u, { state: { ...EMPTY_CONV }, awaiting: false }, { text: heard, channel: "whatsapp", appUrl, history: transcript.slice(-12).map((t) => ({ who: t.who === "person" ? "me" : "zuki", text: t.text })) });
    if (out.next.state.actions.length) {
      conv = out.next;
      lines = out.lines;
    }
  }
  if (conv.state.actions.length && lines.length) await askToConfirm(row, u, tz, conv, lines);
}

/** Looks up how open calls went. `ids` limits it to some check-ins. */
export async function settleOpen(appUrl: string, ids?: string[]) {
  if (ids && !ids.length) return 0;
  const open = await db.query.checkins.findMany({
    where: and(isNull(checkins.settledAt), inArray(checkins.status, ["placing", "calling", "waiting"]), ids ? inArray(checkins.id, ids) : undefined),
    with: { user: true },
    limit: 60,
  });
  if (!open.length) return 0;
  const zone = await zones();
  await Promise.all(
    open.map(async (row) => {
      const age = Date.now() - row.createdAt.getTime();
      try {
        if (row.conversationId) await settle(row, await callInfo(row.conversationId), zone(row.user), appUrl);
        else if (age > 10 * 60_000) await setStatus(row.id, "failed", "The call was never placed.", true);
      } catch (e) {
        console.error("check-in lookup failed", row.id, e);
      }
      // Permission requests end after 7 days; anything older is over.
      if (age > 8 * 24 * HOUR) {
        await db.update(checkins).set({ status: "failed", note: "No reply to the call request.", settledAt: new Date() }).where(and(eq(checkins.id, row.id), isNull(checkins.settledAt)));
      }
    }),
  );
  return open.length;
}

/** Watches the calls just placed, so a missed call turns into a message within minutes. */
export async function watchCalls(ids: string[], appUrl: string, seconds: number) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, 10_000));
    await settleOpen(appUrl, ids);
    const left = await db.select({ id: checkins.id }).from(checkins).where(and(inArray(checkins.id, ids), isNull(checkins.settledAt), inArray(checkins.status, ["placing", "calling"])));
    if (!left.length) return;
  }
}

/** ElevenLabs says a conversation ended. The details are always fetched from ElevenLabs, never taken from the message. */
export async function conversationEnded(conversationId: string, appUrl: string) {
  const row = await db.query.checkins.findFirst({ where: eq(checkins.conversationId, conversationId) });
  if (row && !row.settledAt) await settleOpen(appUrl, [row.id]);
}

// ---------- WhatsApp replies and the desk device ----------

/** The person's latest check-in from the last 12 hours. */
function recentCheckin(userId: string) {
  return db.query.checkins.findFirst({
    where: and(eq(checkins.userId, userId), gte(checkins.createdAt, new Date(Date.now() - 12 * HOUR))),
    orderBy: desc(checkins.createdAt),
  });
}

/** What Zuki last asked in a check-in, so a short WhatsApp or desk answer is understood. */
export async function checkinHistory(userId: string): Promise<HistoryTurn[]> {
  const row = await recentCheckin(userId);
  if (!row || (!row.messagedAt && !row.deviceAskedAt)) return [];
  const text = [agendaQuestion(row.agenda, 6), ...row.agenda.pending.slice(0, 3)].filter(Boolean).join(" ");
  return text ? [{ who: "zuki", text }] : [];
}

/** Something was saved by WhatsApp or desk device: record it on today's check-in. */
export async function noteCheckinReply(userId: string, out: Pick<TurnResult, "kind" | "lines">, before: ConvState) {
  if (out.kind !== "saved" && out.kind !== "cleared") return;
  const row = await recentCheckin(userId);
  if (!row) return;
  if (!row.unconfirmed.length && !row.messagedAt && !row.deviceAskedAt) return;
  const lines = out.kind === "saved" ? savedLines(out, before, row.agenda) : [];
  if (out.kind === "saved" && !lines.length) return;
  await db.update(checkins).set({ saved: [...row.saved, ...lines], unconfirmed: [] }).where(eq(checkins.id, row.id));
}

const DEVICE_ASKS = 2;
/** The desk device asks when the call was missed or couldn't be made, at most twice, 20 minutes apart. */
export async function deviceCheckin(user: Person) {
  const s = await getSetting("checkins");
  if (!s.enabled || !user.checkinCalls) return null;
  const row = await recentCheckin(user.id);
  if (!row || row.saved.length || Date.now() - row.createdAt.getTime() > 3 * HOUR) return null;
  if (!["missed", "messaged", "failed", "declined", "waiting"].includes(row.status) || row.deviceAsks >= DEVICE_ASKS) return null;
  if (row.deviceAskedAt && Date.now() - row.deviceAskedAt.getTime() < 20 * 60_000) return null;
  const q = agendaQuestion(row.agenda);
  if (!q && !row.agenda.pending.length) return null;
  await db.update(checkins).set({ deviceAsks: row.deviceAsks + 1, deviceAskedAt: new Date() }).where(eq(checkins.id, row.id));
  return { say: `Hi ${firstName(user.name)}, quick check-in. ${q || `${row.agenda.pending[0].replace(/[.?!]$/, "")}. Any news?`}`, lines: row.agenda.pending.slice(0, 4) };
}

export const slotLabel = (slot: string) => (slot.startsWith("now-") ? "Call now" : hourLabel(slot));
