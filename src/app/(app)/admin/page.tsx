import { asc } from "drizzle-orm";
import { db, devices, offices, users } from "@/db";
import { requireUser } from "@/lib/auth";
import { can, roleLabels } from "@/lib/permissions";
import {
  addDevice,
  clearDeviceChat,
  newDeviceCode,
  removeDevice,
} from "./device-actions";
import { dateTime } from "@/lib/format";
import { Badge, PageHeader, Section } from "@/components/ui";
import { AddUserForm } from "./add-user-form";
import {
  resetPassword,
  setUserPhone,
  toggleUserActive,
  updateOffice,
} from "./actions";
import { CompanyForm } from "./company-form";
import { CopyButton } from "@/components/copy-button";
import { driveConfigured, serviceAccountEmail } from "@/lib/gdrive";
import { checkDriveNow, saveDriveFolder } from "../meetings/actions";
import { saveWhatsappSettings } from "../inbox/actions";
import { getSettings } from "@/lib/settings";
import { appBaseUrl } from "@/lib/portal";
import { AiCheck } from "./ai-check";
import { templateConfigured, whatsappConfigured } from "@/lib/whatsapp";

export const metadata = { title: "Team" };
export const maxDuration = 300;

export default async function AdminPage() {
  const me = await requireUser("admin");
  const [allOffices, team] = await Promise.all([
    db.select().from(offices).orderBy(asc(offices.createdAt)),
    db.query.users.findMany({
      with: { office: true },
      orderBy: asc(users.name),
    }),
  ]);
  const zukiDevices = await db.query.devices.findMany({
    with: { user: true },
    orderBy: asc(devices.createdAt),
  });
  const now = Date.now();

  const wa = await getSettings();
  const base = await appBaseUrl();
  const checks: [string, boolean, string][] = [
    [
      "WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID",
      whatsappConfigured(),
      "Sending messages",
    ],
    [
      "WHATSAPP_VERIFY_TOKEN",
      !!process.env.WHATSAPP_VERIFY_TOKEN,
      "Connecting the webhook",
    ],
    [
      "WHATSAPP_APP_SECRET",
      !!process.env.WHATSAPP_APP_SECRET,
      "Receiving messages securely",
    ],
    [
      "WHATSAPP_TEMPLATE_NAME",
      templateConfigured(),
      "Updates when the client hasn't messaged in 24h",
    ],
    [
      "ANTHROPIC_API_KEY",
      !!process.env.ANTHROPIC_API_KEY,
      "Smart replies (otherwise rule-based), and floor plan → 3D homes",
    ],
    ["MELTFLEX_API_KEY", !!process.env.MELTFLEX_API_KEY, "Photo-real pictures, videos and walk-throughs from 3D homes"],
    ["CRON_SECRET", !!process.env.CRON_SECRET, "Saturday weekly summaries"],
    [
      "ELEVENLABS_API_KEY",
      !!process.env.ELEVENLABS_API_KEY,
      "Zuki's natural voice, listening on desk devices, and transcribing recorded meetings",
    ],
    ["RUNPOD_API_KEY", !!(process.env.RUNPOD_API_KEY && process.env.RUNPOD_ENDPOINT_ID), "Real renders: Blender on a cloud GPU (also needs RUNPOD_ENDPOINT_ID)"],
    ["APP_URL", !!process.env.APP_URL, "The CRM's own web address (https://…), so meeting recordings can be transcribed"],
    ["GOOGLE_SERVICE_ACCOUNT_JSON", driveConfigured(), "Meeting recordings come in by themselves from a Google Drive folder"],
  ];
  return (
    <>
      <PageHeader
        title="Team & offices"
        subtitle="Who can sign in, what they can do, and office tax settings. Save a team member's WhatsApp number and they can message the business number to talk to Zuki."
      />
      <div className="grid gap-5">
        <Section title="Add a team member">
          <AddUserForm offices={allOffices} canAddOwner={me.role === "OWNER"} />
        </Section>

        <Section title={`Team (${team.length})`}>
          <div className="overflow-x-auto">
            <table className="table-clean">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Office</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {team.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <p className="font-semibold">{u.name}</p>
                      <p className="text-xs text-muted">{u.email}</p>
                      <form action={setUserPhone} className="mt-1 flex gap-1">
                        <input type="hidden" name="id" value={u.id} />
                        <input
                          name="phone"
                          defaultValue={u.phone ?? ""}
                          placeholder="WhatsApp +91…"
                          title="With a WhatsApp number saved, this person can message the business number to talk to Zuki"
                          className="input w-36 py-1 text-xs"
                          aria-label="Phone"
                        />
                        <button className="btn-ghost px-2 py-1 text-xs">
                          Save
                        </button>
                      </form>
                    </td>
                    <td>{roleLabels[u.role]}</td>
                    <td>{u.office?.name ?? "—"}</td>
                    <td>
                      {u.active ? (
                        <Badge tone="olive">Active</Badge>
                      ) : (
                        <Badge>Disabled</Badge>
                      )}
                    </td>
                    <td>
                      {u.id !== me.id && (
                        <div className="flex flex-wrap justify-end gap-2">
                          <form action={resetPassword} className="flex gap-1">
                            <input type="hidden" name="id" value={u.id} />
                            <input
                              name="password"
                              placeholder="New password"
                              minLength={8}
                              className="input w-36 py-1.5"
                            />
                            <button className="btn-ghost py-1.5">Reset</button>
                          </form>
                          <form action={toggleUserActive}>
                            <input type="hidden" name="id" value={u.id} />
                            <button className="btn-ghost py-1.5">
                              {u.active ? "Disable" : "Enable"}
                            </button>
                          </form>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="Zuki desk devices">
          <p className="mb-3 text-sm text-muted">
            A small Zuki screen on someone&apos;s desk or site table. Add one
            for a team member, then type the 6-digit code on the device once —
            it then talks to Zuki as that person, with the same permissions.
            Codes last 30 minutes.
          </p>
          <form
            action={addDevice}
            className="mb-4 flex flex-wrap items-end gap-2"
          >
            <div className="min-w-48 flex-1">
              <label className="label" htmlFor="dev-user">
                For
              </label>
              <select id="dev-user" name="userId" className="input" required>
                {team
                  .filter((u) => u.active && can(u.role, "voice"))
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} — {roleLabels[u.role]}
                    </option>
                  ))}
              </select>
            </div>
            <div className="min-w-40 flex-1">
              <label className="label" htmlFor="dev-name">
                Device name (optional)
              </label>
              <input
                id="dev-name"
                name="name"
                className="input"
                placeholder="e.g. Shah site table"
                maxLength={40}
              />
            </div>
            <button className="btn-primary">Add device</button>
            <a href="/admin/device-install" className="btn-ghost">
              Install Zuki on a new board
            </a>
          </form>
          {!zukiDevices.length ? (
            <p className="text-sm text-muted">No devices yet.</p>
          ) : (
            <ul className="grid gap-2">
              {zukiDevices.map((d) => {
                const waiting =
                  !!d.pairingCode &&
                  !!d.pairingExpiresAt &&
                  d.pairingExpiresAt.getTime() > now;
                const online =
                  !!d.lastSeenAt &&
                  now - d.lastSeenAt.getTime() < 10 * 60 * 1000;
                return (
                  <li
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {d.name}{" "}
                        <span className="font-normal text-muted">
                          · {d.user.name}
                        </span>
                      </p>
                      <p className="text-xs text-muted">
                        {d.tokenHash
                          ? `${online ? "Online" : "Last seen"} ${d.lastSeenAt ? dateTime(d.lastSeenAt) : "—"}${d.battery !== null ? ` · battery ${d.battery}%` : ""}${d.firmware ? ` · v${d.firmware}` : ""}`
                          : waiting
                            ? `Waiting to pair — code expires ${dateTime(d.pairingExpiresAt!)}`
                            : "Not paired — make a new code"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {waiting && (
                        <span
                          className="zk-pop rounded-xl bg-brass-soft px-3 py-1.5 font-mono text-xl font-bold tracking-[0.3em] text-brass"
                          aria-label={`Pairing code ${d.pairingCode}`}
                        >
                          {d.pairingCode}
                        </span>
                      )}
                      {d.tokenHash && (
                        <Badge tone={online ? "olive" : "neutral"}>
                          {online ? "Online" : "Paired"}
                        </Badge>
                      )}
                      <form action={newDeviceCode}>
                        <input type="hidden" name="id" value={d.id} />
                        <button className="btn-ghost px-2.5 py-1.5 text-xs">
                          {d.tokenHash ? "Re-pair" : "New code"}
                        </button>
                      </form>
                      {d.tokenHash && (
                        <form action={clearDeviceChat}>
                          <input type="hidden" name="id" value={d.id} />
                          <button className="btn-ghost px-2.5 py-1.5 text-xs">
                            Clear chat
                          </button>
                        </form>
                      )}
                      <form action={removeDevice}>
                        <input type="hidden" name="id" value={d.id} />
                        <button className="btn-danger px-2.5 py-1.5 text-xs">
                          Remove
                        </button>
                      </form>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <Section title="WhatsApp assistant">
          <form action={saveWhatsappSettings} className="grid gap-4">
            <div className="grid gap-2 sm:grid-cols-2">
              <label
                className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${wa.whatsappMode === "approve" ? "border-ink" : "border-line"}`}
              >
                <input
                  type="radio"
                  name="whatsappMode"
                  value="approve"
                  defaultChecked={wa.whatsappMode === "approve"}
                  className="mt-1"
                />
                <span>
                  <span className="block font-semibold">
                    Approve before sending
                  </span>
                  <span className="text-xs text-muted">
                    The assistant drafts replies; a person checks and sends them
                    from the WhatsApp inbox. Recommended for the first weeks.
                  </span>
                </span>
              </label>
              <label
                className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${wa.whatsappMode === "auto" ? "border-ink" : "border-line"}`}
              >
                <input
                  type="radio"
                  name="whatsappMode"
                  value="auto"
                  defaultChecked={wa.whatsappMode === "auto"}
                  className="mt-1"
                />
                <span>
                  <span className="block font-semibold">
                    Reply automatically
                  </span>
                  <span className="text-xs text-muted">
                    Clients get instant answers. Complaints and requests for a
                    person are always handed to your team.
                  </span>
                </span>
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="weeklySummary"
                defaultChecked={wa.weeklySummary}
                className="h-4 w-4"
              />
              Send every client a weekly project summary on Saturday morning
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="dailySummary"
                defaultChecked={wa.dailySummary}
                className="h-4 w-4"
              />
              Send owners and admins (with a phone number on their profile) the
              evening site summary at 7 pm IST
            </label>
            <div>
              <button className="btn-primary">Save WhatsApp settings</button>
            </div>
          </form>
          <div className="mt-5 border-t border-line pt-4">
            <p className="label">
              Setup checklist (Vercel → Settings → Environment Variables)
            </p>
            <ul className="grid gap-1.5 text-sm">
              {checks.map(([name, ok, what]) => (
                <li key={name} className="flex items-start gap-2">
                  <span className={ok ? "text-olive" : "text-clay"}>
                    {ok ? "✓" : "✗"}
                  </span>
                  <span>
                    <code className="text-xs">{name}</code>{" "}
                    <span className="text-muted">— {what}</span>
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-3">
              <AiCheck />
            </div>
            <p className="mt-3 text-xs text-muted">
              Webhook URL for Meta:{" "}
              <code className="break-all">{base}/api/whatsapp/webhook</code> ·
              subscribe to the <code>messages</code> field.
            </p>
          </div>
        </Section>

        <section id="meetings-drive" className="scroll-mt-6">
          <Section title="Meeting recordings from Google Drive">
            <div className="grid gap-4 text-sm">
              {!driveConfigured() ? (
                <ol className="grid list-decimal gap-1.5 pl-5 text-muted">
                  <li>
                    In <b>Google Cloud console</b> make a project, turn on the <b>Google Drive API</b>, then create a <b>service account</b> and a JSON key for it.
                  </li>
                  <li>
                    In Vercel → Settings → Environment Variables add <code className="rounded bg-ivory px-1">GOOGLE_SERVICE_ACCOUNT_JSON</code> with the whole JSON key file, and redeploy.
                  </li>
                  <li>Come back here: you&apos;ll see the email to share the folder with.</li>
                </ol>
              ) : (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-paper p-3">
                  <span>Share the Drive folder (as Viewer) with</span>
                  <code className="rounded bg-white px-1.5 py-0.5 text-xs">{serviceAccountEmail()}</code>
                  <CopyButton text={serviceAccountEmail() ?? ""} label="Copy email" />
                </div>
              )}
              <form action={saveDriveFolder} className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                <div>
                  <label className="label">Drive folder link or ID</label>
                  <input name="folder" defaultValue={wa.meetingsDrive.folderId} placeholder="https://drive.google.com/drive/folders/…" className="input" />
                </div>
                <button className="btn-primary">Save folder</button>
              </form>
              {wa.meetingsDrive.folderId && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
                  <span>
                    {wa.meetingsDrive.lastCheckedAt ? `Last checked ${new Date(wa.meetingsDrive.lastCheckedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}` : "Not checked yet"}
                    {wa.meetingsDrive.lastResult ? ` · ${wa.meetingsDrive.lastResult.split(" · ")[0]}` : ""}
                  </span>
                  {wa.meetingsDrive.lastError && <span className="text-clay">{wa.meetingsDrive.lastError}</span>}
                  <form action={checkDriveNow}>
                    <button className="btn-ghost px-3 py-1 text-xs">Check now</button>
                  </form>
                </div>
              )}
              <details className="text-muted">
                <summary className="cursor-pointer font-semibold text-brass">How each person&apos;s phone sends recordings</summary>
                <ol className="mt-2 grid list-decimal gap-1.5 pl-5">
                  <li>
                    Inside the folder make one sub-folder per person, named with their CRM email (or first name) — e.g. <i>{team.find((u) => u.role === "DESIGNER")?.email ?? "designer@zukhti.com"}</i>. Recordings in it are filed as theirs.
                  </li>
                  <li>In the Meta AI app, turn on automatic import so glasses photos and videos save to the phone.</li>
                  <li>
                    <b>Android:</b> install <b>FolderSync</b> (or Autosync for Google Drive), sign in to the Google account that owns the folder, and sync the phone&apos;s Meta AI folder (usually <i>DCIM/Meta AI</i>) one way <i>to</i> their sub-folder, on Wi-Fi.
                  </li>
                  <li>
                    <b>iPhone:</b> background folder sync isn&apos;t possible — open the video and tap <b>Share → Zukhti</b> (add the CRM to the home screen first), or upload on the Meetings page.
                  </li>
                  <li>
                    The CRM checks the folder whenever someone uses it, and once a day. For checks every few minutes, set a free scheduler (e.g. cron-job.org) to open <code className="rounded bg-ivory px-1">/api/cron/meetings?secret=CRON_SECRET</code> every 10 minutes.
                  </li>
                </ol>
              </details>
              <p className="text-xs text-muted">Tell clients meetings are recorded to capture their preferences, and switch the glasses off if they&apos;d rather not.</p>
            </div>
          </Section>
        </section>

        <Section title="Company letterhead">
          <CompanyForm company={wa.company} />
        </Section>

        <Section title="Offices">
          <p className="mb-3 text-xs text-muted">Address, phone, email and GSTIN / TRN print on quotes and invoices from that office.</p>
          <div className="grid gap-3">
            {allOffices.map((o) => (
              <form key={o.id} action={updateOffice} className="grid items-end gap-2 rounded-xl border border-line p-3 sm:grid-cols-4">
                <input type="hidden" name="id" value={o.id} />
                <div className="sm:col-span-2">
                  <label className="label">Office</label>
                  <input name="name" defaultValue={o.name} className="input" />
                </div>
                <div>
                  <label className="label">Currency</label>
                  <input name="currency" defaultValue={o.currency} className="input" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="label">Tax</label>
                    <input name="taxLabel" defaultValue={o.taxLabel} className="input" />
                  </div>
                  <div>
                    <label className="label">Tax %</label>
                    <input name="taxRate" type="number" step="0.01" defaultValue={o.taxRate} className="input" />
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="label">Address</label>
                  <input name="address" defaultValue={o.address ?? ""} placeholder="Office address" className="input" />
                </div>
                <div>
                  <label className="label">Phone</label>
                  <input name="phone" defaultValue={o.phone ?? ""} placeholder="+91 …" className="input" />
                </div>
                <div>
                  <label className="label">Email</label>
                  <input name="email" defaultValue={o.email ?? ""} placeholder="mumbai@zukhti.com" className="input" />
                </div>
                <div>
                  <label className="label">{o.taxLabel === "GST" ? "GSTIN" : "Tax number"}</label>
                  <input name="taxId" defaultValue={o.taxId ?? ""} className="input" />
                </div>
                <div className="sm:col-span-3 sm:text-right">
                  <button className="btn-ghost">Save</button>
                </div>
              </form>
            ))}
          </div>
        </Section>
      </div>
    </>
  );
}
