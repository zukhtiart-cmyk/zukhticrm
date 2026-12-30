import { requireUser } from "@/lib/auth";
import { can, isDeskOnly, roleLabels } from "@/lib/permissions";
import { redirect } from "next/navigation";
import { Sidebar, type NavItem } from "@/components/nav";
import { logout } from "@/app/login/actions";
import { inboxAttentionCount } from "@/lib/wa-inbox";
import { pendingApprovals } from "@/lib/site-ops";
import { AssistantFab } from "@/components/assistant/assistant-fab";
import { SwRegister } from "@/components/sw";
import { after } from "next/server";
import { headers } from "next/headers";
import { kickMeetings, meetingsDue, needsClientCount } from "@/lib/meetings";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  // Site supervisors, procurement and accounts work only on the Voice Desk.
  if (isDeskOnly(user.role)) redirect("/desk");
  const items: NavItem[] = [
    { href: "/", label: "Today", icon: "home" },
    ...(can(user.role, "admin") ? [{ href: "/dashboard", label: "Dashboard", icon: "dashboard" } as NavItem] : []),
    ...(can(user.role, "leads") ? [{ href: "/leads", label: "Leads", icon: "leads" } as NavItem] : []),
    ...(can(user.role, "leads") ? [{ href: "/meetings", label: "Meetings", icon: "meetings", badge: await needsClientCount(user.id) } as NavItem] : []),
    { href: "/projects", label: "Projects", icon: "projects" },
    ...(can(user.role, "inbox") ? [{ href: "/inbox", label: "WhatsApp", icon: "inbox", badge: await inboxAttentionCount(user) } as NavItem] : []),
    ...(can(user.role, "orders") ? [{ href: "/desk/procurement", label: "Procurement", icon: "procurement" } as NavItem] : []),
    ...(can(user.role, "expenses") ? [{ href: "/desk/expenses", label: "Site expenses", icon: "expenses", badge: can(user.role, "approve") ? await pendingApprovals(user) : 0 } as NavItem] : []),
    ...(can(user.role, "contractors") ? [{ href: "/desk/contractors", label: "Contractors", icon: "contractors" } as NavItem] : []),
    ...(can(user.role, "payouts") ? [{ href: "/desk/payments", label: "Payments out", icon: "payouts" } as NavItem] : []),
    ...(can(user.role, "snags") ? [{ href: "/desk/snags", label: "Snags", icon: "snags" } as NavItem] : []),
    { href: "/desk", label: "Voice desk", icon: "voice" },
    ...(can(user.role, "rates") ? [{ href: "/rates", label: "Rates", icon: "rates" } as NavItem] : []),
    ...(can(user.role, "design") ? [{ href: "/library", label: "3D library", icon: "library" } as NavItem] : []),
    ...(can(user.role, "admin") ? [{ href: "/calls", label: "Daily calls", icon: "calls" } as NavItem] : []),
    ...(can(user.role, "admin") ? [{ href: "/admin", label: "Team", icon: "admin" } as NavItem] : []),
  ];
  // Recordings waiting, or the meetings Drive folder is due a check: start a background run.
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  after(async () => {
    if (await meetingsDue().catch(() => false)) await kickMeetings(origin);
  });
  return (
    <div className="min-h-screen">
      <SwRegister />
      <Sidebar items={items} userName={user.name} roleLabel={roleLabels[user.role]} office={user.office?.name ?? "All offices"} logout={logout} />
      {can(user.role, "voice") && <AssistantFab place="crm" />}
      <main className="px-4 pb-28 pt-5 sm:px-6 lg:ml-60 lg:px-10 lg:pb-12 lg:pt-10 print:ml-0 print:p-0">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
