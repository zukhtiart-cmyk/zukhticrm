"use client";

import { useState } from "react";
import Link from "next/link";
import { MODEL_FOR, SURFACES, type LibraryPicks } from "@/lib/library";
import { saveLibraryPicks } from "../../../../render-actions";

type Item = { id: string; kind: string; category: string; name: string; code: string | null; supplier: string | null; thumbUrl: string };

/** Which of the firm's own materials and furniture this design's real renders use. */
export function LibraryPicker({ projectId, designId, picks: first, items }: { projectId: string; designId: string; picks: LibraryPicks; items: Item[] }) {
  const [picks, setPicks] = useState(first);
  const [state, setState] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = [
    ...Object.entries(SURFACES).map(([key, s]) => ({ group: "materials" as const, key, label: s.label, options: items.filter((i) => i.kind === "material" && s.types.includes(i.category)) })),
    ...Object.entries(MODEL_FOR).map(([key, m]) => ({ group: "models" as const, key, label: m.label, options: items.filter((i) => i.kind === "model" && i.category === key) })),
  ].filter((r) => r.options.length);
  const chosen = rows.filter((r) => r.options.some((o) => o.id === picks[r.group][r.key])).length;

  const choose = async (group: "materials" | "models", key: string, id: string) => {
    const before = picks;
    const next = { ...picks, [group]: { ...picks[group], [key]: id } };
    if (!id) delete next[group][key];
    setPicks(next);
    setBusy(true);
    setState(null);
    try {
      const res = await saveLibraryPicks(projectId, designId, next);
      if (res.error) throw new Error(res.error);
      setState({ text: "Saved. The next real render uses it." });
    } catch (e) {
      setPicks(before);
      setState({ text: (e as Error).message || "Couldn't save that.", bad: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="rounded-2xl border border-line bg-paper p-3">
      <summary className="cursor-pointer text-sm font-semibold">
        Your materials and furniture <span className="font-normal text-muted">· {chosen ? `${chosen} picked` : "using the standard set"}</span>
      </summary>
      <div className="mt-3 grid gap-3">
        <p className="text-xs text-muted">
          For real renders only: the 3D view on screen doesn&apos;t show these.{" "}
          <Link href="/library" className="underline">
            Open the 3D library
          </Link>{" "}
          to add more.
        </p>
        {!rows.length && <p className="text-sm text-muted">Nothing in the library yet. Add a laminate, tile or piece of furniture and it can be picked here.</p>}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((r) => {
            const id = picks[r.group][r.key];
            const item = r.options.find((o) => o.id === id);
            return (
              <label key={`${r.group}-${r.key}`} className="flex items-center gap-2 text-xs">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {item ? <img src={item.thumbUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" /> : <span className="h-10 w-10 shrink-0 rounded-lg border border-dashed border-line" />}
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="font-semibold">{r.label}</span>
                  <select disabled={busy} value={item ? id : ""} onChange={(e) => choose(r.group, r.key, e.target.value)} className="input py-1 text-xs">
                    <option value="">Standard</option>
                    {r.options.map((o) => (
                      <option key={o.id} value={o.id}>
                        {[o.name, o.code, o.supplier].filter(Boolean).join(" · ")}
                      </option>
                    ))}
                  </select>
                </span>
              </label>
            );
          })}
        </div>
        {state && (
          <p role="status" className={`text-xs ${state.bad ? "text-clay" : "text-olive"}`}>
            {state.text}
          </p>
        )}
      </div>
    </details>
  );
}
