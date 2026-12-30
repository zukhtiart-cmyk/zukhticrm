"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, users } from "@/db";
import { requireUser } from "@/lib/auth";
import { setUpCaller } from "@/lib/caller";
import { CHECKIN_HOURS } from "@/lib/checkin-types";
import { callNow } from "@/lib/checkins";
import { appBaseUrl } from "@/lib/portal";
import { getSetting, setSetting } from "@/lib/settings";

export type FormResult = { ok?: string; error?: string } | null;

export async function saveCallSettings(_: FormResult, form: FormData): Promise<FormResult> {
  await requireUser("admin");
  const times = [...new Set(form.getAll("time").map(String))].filter((t) => CHECKIN_HOURS.includes(t)).sort();
  if (times.length !== 3) return { error: "Choose three different times." };
  const phoneNumberId = String(form.get("phoneNumberId") ?? "").trim();
  if (phoneNumberId && !/^\d{8,20}$/.test(phoneNumberId)) return { error: "The phone number ID is a long number from WhatsApp Manager, not the phone number itself." };
  const templateName = String(form.get("templateName") ?? "").trim();
  if (templateName && !/^[a-z0-9_]{1,512}$/.test(templateName)) return { error: "Template names use only small letters, numbers and underscores." };
  const old = await getSetting("checkins");
  const language = form.get("language") === "english" ? ("english" as const) : ("hinglish" as const);
  await setSetting("checkins", {
    ...old,
    enabled: form.get("enabled") === "on",
    sundays: form.get("sundays") === "on",
    times,
    language,
    phoneNumberId,
    templateName,
    templateLang: String(form.get("templateLang") ?? "en").trim() || "en",
  });
  revalidatePath("/calls");
  return { ok: language !== old.language && old.agentId ? "Saved. Press “Set up the caller” again so it uses the new language." : "Saved." };
}

export async function setUpCallerAction(): Promise<FormResult> {
  await requireUser("admin");
  try {
    const ids = await setUpCaller(await getSetting("checkins"), await appBaseUrl());
    await setSetting("checkins", { ...(await getSetting("checkins")), ...ids });
    revalidatePath("/calls");
    return { ok: "The caller is ready." };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function callNowAction(_: FormResult, form: FormData): Promise<FormResult> {
  await requireUser("admin");
  const res = await callNow(String(form.get("id")));
  revalidatePath("/calls");
  return res;
}

export async function setIncluded(form: FormData) {
  await requireUser("admin");
  await db.update(users).set({ checkinCalls: form.get("on") === "1" }).where(eq(users.id, String(form.get("id"))));
  revalidatePath("/calls");
}

/** Start calling someone again after missed or declined calls. */
export async function resumeCalls(form: FormData) {
  await requireUser("admin");
  await db.update(users).set({ missedCalls: 0, callState: null, callStateAt: null }).where(eq(users.id, String(form.get("id"))));
  revalidatePath("/calls");
}
