"use client";

import { useActionState } from "react";
import { CHECKIN_HOURS, hourLabel } from "@/lib/checkin-types";
import type { CheckinSettings } from "@/lib/settings";
import { callNowAction, saveCallSettings, setUpCallerAction, type FormResult } from "./actions";

function Result({ r }: { r: FormResult }) {
  if (!r) return null;
  return (
    <p role={r.error ? "alert" : "status"} className={`text-sm ${r.error ? "text-clay" : "text-olive"}`}>
      {r.error ?? r.ok}
    </p>
  );
}

export function SettingsForm({ s, ownNumber }: { s: CheckinSettings; ownNumber: boolean }) {
  const [res, action, busy] = useActionState(saveCallSettings, null);
  // The key remounts the fields after a save, so they always show what is stored.
  return (
    <form action={action} key={JSON.stringify(s)} className="grid gap-4">
      <label className="flex items-center gap-2 font-semibold">
        <input type="checkbox" name="enabled" defaultChecked={s.enabled} className="h-4 w-4" />
        Check in with the team three times a day
      </label>
      <div className="grid gap-3 sm:grid-cols-4">
        {["First", "Second", "Third"].map((n, i) => (
          <div key={n}>
            <label className="label" htmlFor={`time-${i}`}>
              {n} call
            </label>
            <select id={`time-${i}`} name="time" defaultValue={s.times[i]} className="input">
              {CHECKIN_HOURS.map((t) => (
                <option key={t} value={t}>
                  {hourLabel(t)}
                </option>
              ))}
            </select>
          </div>
        ))}
        <div>
          <label className="label" htmlFor="call-language">
            Language
          </label>
          <select id="call-language" name="language" defaultValue={s.language} className="input">
            <option value="hinglish">Hinglish</option>
            <option value="english">English</option>
          </select>
        </div>
      </div>
      <p className="text-xs text-muted">Times are each person&apos;s local time (Mumbai or Dubai). Zuki switches language if the person does.</p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="sundays" defaultChecked={s.sundays} className="h-4 w-4" />
        Also on Sundays
      </label>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_7rem]">
        <div>
          <label className="label" htmlFor="call-number">
            WhatsApp phone number ID for calls
          </label>
          <input id="call-number" name="phoneNumberId" defaultValue={s.phoneNumberId} inputMode="numeric" className="input" placeholder={ownNumber ? "Blank = the CRM's own number" : "From WhatsApp Manager"} />
        </div>
        <div>
          <label className="label" htmlFor="call-template">
            Call permission template name
          </label>
          <input id="call-template" name="templateName" defaultValue={s.templateName} className="input" placeholder="e.g. team_call_permission" />
        </div>
        <div>
          <label className="label" htmlFor="call-template-lang">
            Its language
          </label>
          <input id="call-template-lang" name="templateLang" defaultValue={s.templateLang} className="input" placeholder="en" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
        <Result r={res} />
      </div>
    </form>
  );
}

export function SetUpCaller({ done }: { done: boolean }) {
  const [res, action, busy] = useActionState(setUpCallerAction, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button className={done ? "btn-ghost" : "btn-primary"} disabled={busy}>
        {busy ? "Setting up…" : done ? "Set up the caller again" : "Set up the caller"}
      </button>
      <Result r={res} />
    </form>
  );
}

export function CallNow({ id, name }: { id: string; name: string }) {
  const [res, action, busy] = useActionState(callNowAction, null);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="id" value={id} />
      <button className="btn-ghost px-2.5 py-1.5 text-xs" disabled={busy} aria-label={`Call ${name} now`}>
        {busy ? "Calling…" : "Call now"}
      </button>
      <Result r={res} />
    </form>
  );
}
