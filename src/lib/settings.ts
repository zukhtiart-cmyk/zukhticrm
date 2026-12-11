import "server-only";
import { eq } from "drizzle-orm";
import { db, settings } from "@/db";
import { DEFAULT_NOTES, type QuoteNotes } from "./quote-setup";

/** 1 unit of each currency = this many INR. Edited by the owner on the Rates page. */
export type FxRates = { asOf: string; perINR: Record<string, number> };

export type AppSettings = {
  fxRates: FxRates;
  /** auto = assistant replies straight away; approve = replies wait in the inbox for a person to send */
  whatsappMode: "auto" | "approve";
  /** Saturday summary to every client with an active project */
  weeklySummary: boolean;
  /** Evening operations summary to owners/admins on WhatsApp */
  dailySummary: boolean;
  /** Company default notes printed after a quote's total (material rates, brands, exclusions, packages). */
  quoteNotes: QuoteNotes;
  /** Letterhead on quotes and PDFs. Logo is a PNG saved with saveFile. */
  company: CompanyProfile;
  /** Google Drive folder the team's phones sync glasses recordings into. */
  meetingsDrive: { folderId: string; lastCheckedAt: string | null; lastResult: string | null; lastError: string | null };
};

export type CompanyProfile = { name: string; tagline: string; logoUrl: string | null; website: string; email: string };

const DEFAULTS: AppSettings = {
  whatsappMode: "approve",
  weeklySummary: true,
  dailySummary: true,
  quoteNotes: DEFAULT_NOTES,
  meetingsDrive: { folderId: "", lastCheckedAt: null, lastResult: null, lastError: null },
  company: { name: "Zukhti Home", tagline: "Turnkey interiors", logoUrl: null, website: "zukhti.com", email: "hello@zukhti.com" },
  // Starting values only — check and update them on the Rates page.
  fxRates: { asOf: "not set", perINR: { INR: 1, AED: 23, CNY: 12, USD: 85, EUR: 92 } },
};

export async function getSettings(): Promise<AppSettings> {
  const rows = await db.select().from(settings);
  const out: Record<string, unknown> = { ...DEFAULTS };
  for (const r of rows) out[r.key] = r.value;
  return out as AppSettings;
}

export async function setSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

export async function getSetting<K extends keyof AppSettings>(key: K): Promise<AppSettings[K]> {
  const row = await db.query.settings.findFirst({ where: eq(settings.key, key) });
  return (row?.value as AppSettings[K]) ?? DEFAULTS[key];
}
