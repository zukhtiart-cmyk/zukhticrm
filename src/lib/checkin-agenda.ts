import "server-only";
import { and, asc, desc, eq, gte, inArray, isNotNull, lte, ne } from "drizzle-orm";
import { db, orders, siteUpdates, stages, visits } from "@/db";
import type { Role } from "@/db/schema";
import { approvalsPending, collectionsDue, followUpsDue, openSnags } from "./assistant-data";
import type { CheckinAgenda } from "./checkin-types";
import { can } from "./permissions";
import { scopedProjects } from "./site-ops";

type U = { id: string; name: string; role: Role; officeId: string | null };
const DAY = 86400000;
/** A call covers this many projects; the rest come first on the next call. */
const MAX_PROJECTS = 6;
const MAX_PENDING = 6;

export const shortProject = (s: string) => s.split(/[,(·:]/)[0].trim();

/** "a, b, c and 4 more" for long lists, so nothing is silently dropped. */
const some = (xs: string[], n: number) => (xs.length > n ? `${xs.slice(0, n).join("; ")}; and ${xs.length - n} more` : xs.join("; "));

/**
 * What to ask this person today — only what their role and office may see.
 * People who manage projects are asked about those; everyone else about all live projects in their office.
 */
export async function buildAgenda(user: U, now = new Date()): Promise<CheckinAgenda> {
  const all = (await scopedProjects(user)).filter((p) => p.status === "ACTIVE" || p.status === "DESIGN");
  const mine = all.filter((p) => p.managerId === user.id);
  const list = mine.length ? mine : all;
  const ids = list.map((p) => p.id);
  const pending: string[] = [];
  if (!ids.length && !can(user.role, "approve") && !can(user.role, "leads")) return { projects: [], more: 0, pending };

  const [last, late, openOrders, today] = ids.length
    ? await Promise.all([
        db
          .selectDistinctOn([siteUpdates.projectId], { projectId: siteUpdates.projectId, at: siteUpdates.createdAt, summary: siteUpdates.summary })
          .from(siteUpdates)
          .where(inArray(siteUpdates.projectId, ids))
          .orderBy(siteUpdates.projectId, desc(siteUpdates.createdAt)),
        db
          .select({ projectId: stages.projectId, name: stages.name })
          .from(stages)
          .where(and(inArray(stages.projectId, ids), ne(stages.status, "DONE"), lte(stages.plannedEnd, now)))
          .orderBy(asc(stages.order)),
        can(user.role, "orders")
          ? db
              .select({ projectId: orders.projectId, item: orders.item, eta: orders.eta })
              .from(orders)
              .where(and(inArray(orders.projectId, ids), ne(orders.status, "DELIVERED"), isNotNull(orders.eta), lte(orders.eta, new Date(now.getTime() + 2 * DAY))))
              .orderBy(asc(orders.eta))
          : Promise.resolve([]),
        can(user.role, "visits")
          ? db
              .select({ projectId: visits.projectId, title: visits.title })
              .from(visits)
              .where(and(inArray(visits.projectId, ids), gte(visits.at, new Date(now.getTime() - DAY / 2)), lte(visits.at, new Date(now.getTime() + DAY / 2))))
          : Promise.resolve([]),
      ])
    : [[], [], [], []];

  const lastBy = new Map(last.map((l) => [l.projectId, l]));
  // Quietest projects first, so a long list rotates through everyone.
  const ordered = [...list].sort((a, b) => (lastBy.get(a.id)?.at.getTime() ?? 0) - (lastBy.get(b.id)?.at.getTime() ?? 0));
  const name = new Map(list.map((p) => [p.id, shortProject(p.name)]));
  const projects = ordered.slice(0, MAX_PROJECTS).map((p) => {
    const l = lastBy.get(p.id);
    const age = l ? (now.getTime() - l.at.getTime()) / DAY : null;
    const notes = [
      age === null ? "no update recorded yet" : age < 0.5 ? `already updated today: ${l!.summary.slice(0, 140)}` : age < 1.5 ? "last update yesterday" : `no update for ${Math.round(age)} days`,
    ];
    if (can(user.role, "stages")) {
      const behind = late.filter((s) => s.projectId === p.id).map((s) => s.name);
      if (behind.length) notes.push(`behind plan: ${some(behind, 3)}`);
    }
    return { id: p.id, name: shortProject(p.name), note: notes.join("; ") };
  });

  for (const o of openOrders)
    pending.push(`${o.item} for ${name.get(o.projectId)} ${o.eta! < now ? "is past its delivery date" : "is due within two days"} — where is it?`);
  for (const v of today) pending.push(`Visit today at ${name.get(v.projectId)}: ${v.title}`);
  if (can(user.role, "approve")) {
    const r = await approvalsPending(user);
    if ("expensesToApprove" in r) {
      if (r.expensesToApprove?.length) pending.push(`Expenses waiting for approval: ${some(r.expensesToApprove, 3)}`);
      if (r.billsToApprove?.length) pending.push(`Contractor bills waiting for approval: ${some(r.billsToApprove, 3)}`);
      if (can(user.role, "payouts") && r.billsApprovedNotPaid?.length) pending.push(`Approved bills not paid yet: ${some(r.billsApprovedNotPaid, 3)}`);
    }
  }
  if (can(user.role, "payments")) {
    const r = await collectionsDue(user);
    if ("dueNow" in r && r.dueNow?.length) pending.push(`Client payments due: ${some(r.dueNow, 3)}`);
  }
  if (can(user.role, "snags")) {
    const r = await openSnags(user);
    const open = r.snags.filter((s) => s.includes("(open"));
    if (open.length) pending.push(`Open snags: ${some(open, 3)}`);
  }
  if (can(user.role, "leads")) {
    const r = await followUpsDue(user);
    if ("followUps" in r && r.followUps?.length) pending.push(`Leads to follow up: ${some(r.followUps, 3)}`);
  }
  if (pending.length > MAX_PENDING) pending.splice(MAX_PENDING - 1, pending.length, `and ${pending.length - MAX_PENDING + 1} more items in the CRM`);
  return { projects, more: Math.max(0, list.length - projects.length), pending };
}

/** The agenda as the caller reads it. */
export function agendaText(a: CheckinAgenda) {
  return [
    a.projects.length ? `PROJECTS TO ASK ABOUT\n${a.projects.map((p) => `- ${p.name} (${p.note})`).join("\n")}` : "PROJECTS TO ASK ABOUT\nNone.",
    a.more ? `${a.more} more projects are left for the next call. Ask at the end if anything changed on other projects.` : "",
    a.pending.length ? `PENDING ITEMS\n${a.pending.map((p) => `- ${p}`).join("\n")}` : "PENDING ITEMS\nNone.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The same questions in one short piece of text, for WhatsApp and the desk device. */
export function agendaQuestion(a: CheckinAgenda, max = 3) {
  const names = a.projects.slice(0, max).map((p) => p.name);
  const rest = a.projects.length - names.length + a.more;
  const list = rest ? `${names.join(", ")} and ${rest} more` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
  return names.length ? `What's new at ${list}?` : "";
}
