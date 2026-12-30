"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Empty, Section } from "@/components/ui";
import { GLOSS, MATERIAL_TYPES, MODEL_FOR, type Gloss, type LibraryMeta } from "@/lib/library";
import { addLibraryItem, setLibraryActive } from "./actions";
import type { ReadModel } from "./read-model";

type Item = { id: string; kind: string; category: string; name: string; code: string | null; supplier: string | null; thumbUrl: string; meta: LibraryMeta; active: boolean };
const cm = (m?: number) => Math.round((m ?? 0) * 100);

/** Straight to the file store in production, through the app locally. */
async function uploadModel(file: File, direct: boolean) {
  if (!direct) {
    const f = new FormData();
    f.set("file", file);
    const j = (await (await fetch("/api/library/upload-local", { method: "POST", body: f })).json()) as { url?: string; error?: string };
    if (!j.url) throw new Error(j.error || "Upload failed");
    return j.url;
  }
  const { upload } = await import("@vercel/blob/client");
  const opts = { handleUploadUrl: "/api/library/upload", contentType: "model/gltf-binary" };
  try {
    return `/files/${(await upload("library/models/model.glb", file, { ...opts, access: "private" })).pathname}`;
  } catch (e) {
    if (!/public|access/i.test((e as Error).message)) throw e;
    return (await upload("library/models/model.glb", file, { ...opts, access: "public" })).url;
  }
}

function Common({ code }: { code: string }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <input name="name" required maxLength={80} placeholder="Name" aria-label="Name" className="input" />
      <input name="code" maxLength={60} placeholder={code} aria-label="Code" className="input" />
      <input name="supplier" maxLength={80} placeholder="Supplier (optional)" aria-label="Supplier" className="input" />
    </div>
  );
}

type Save = (form: HTMLFormElement, build: (fd: FormData) => Promise<void>) => Promise<boolean>;

function AddMaterial({ save, busy }: { save: Save; busy: boolean }) {
  const [type, setType] = useState("laminate");
  const [size, setSize] = useState({ w: "122", h: "244" });
  const [gloss, setGloss] = useState<Gloss>("matt");
  const [turn, setTurn] = useState(false);
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo]);
  return (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const ok = await save(form, async (fd) => {
          if (!photo) throw new Error("Choose the photo first.");
          const { shrink } = await import("./read-model");
          fd.set("kind", "material");
          fd.set("category", type);
          fd.set("file", await shrink(photo.file, 2048));
          fd.set("thumb", await shrink(photo.file, 480));
          fd.set("meta", JSON.stringify({ w: +size.w / 100, h: +size.h / 100, gloss, turn }));
        });
        if (ok) {
          form.reset();
          setPhoto(null);
        }
      }}
    >
      <div className="flex flex-wrap gap-3">
        <label className="grid h-32 w-32 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-xl border border-dashed border-line bg-paper text-center text-xs text-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photo ? <img src={photo.url} alt="" className="h-full w-full object-cover" /> : "Choose a photo"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            aria-label="Material photo"
            onChange={(e) => {
              const f = e.target.files?.[0];
              setPhoto(f ? { file: f, url: URL.createObjectURL(f) } : null);
            }}
          />
        </label>
        <div className="grid min-w-0 flex-1 content-start gap-2">
          <Common code="Code, e.g. laminate no." />
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <select
              value={type}
              aria-label="Type"
              className="input w-auto"
              onChange={(e) => {
                const t = MATERIAL_TYPES[e.target.value];
                setType(e.target.value);
                setSize({ w: String(t.w), h: String(t.h) });
                setGloss(t.gloss);
              }}
            >
              {Object.entries(MATERIAL_TYPES).map(([k, t]) => (
                <option key={k} value={k}>
                  {t.label}
                </option>
              ))}
            </select>
            <select value={gloss} onChange={(e) => setGloss(e.target.value as Gloss)} aria-label="Finish" className="input w-auto">
              {Object.entries(GLOSS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={turn} onChange={(e) => setTurn(e.target.checked)} /> Turn sideways
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>The photo shows</span>
            <input type="number" min={2} max={1000} step="any" required value={size.w} onChange={(e) => setSize({ ...size, w: e.target.value })} aria-label="Width in cm" className="input w-20" />×
            <input type="number" min={2} max={1000} step="any" required value={size.h} onChange={(e) => setSize({ ...size, h: e.target.value })} aria-label="Height in cm" className="input w-20" />
            <span>cm (width × height)</span>
          </div>
        </div>
      </div>
      <p className="text-xs text-muted">Use the supplier&apos;s flat, straight-on picture of the sheet or tile. The size matters: it decides how big the grain looks in the room.</p>
      <button disabled={busy} className="btn-primary w-fit">
        {busy ? "Saving…" : "Add material"}
      </button>
    </form>
  );
}

function AddModel({ save, busy, direct, onError }: { save: Save; busy: boolean; direct: boolean; onError: (m: string) => void }) {
  const [category, setCategory] = useState("sofa");
  const [file, setFile] = useState<File | null>(null);
  const [yaw, setYaw] = useState(0);
  const [width, setWidth] = useState("");
  const [pic, setPic] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const model = useRef<ReadModel | null>(null);
  const picks = useRef(0);
  const wide = (r: ReadModel, y: number) => (y % 180 ? r.size.z : r.size.x);
  const show = async (r: ReadModel, y: number) => {
    const url = URL.createObjectURL(await r.picture(y));
    setPic((old) => {
      if (old) URL.revokeObjectURL(old);
      return url;
    });
  };
  const clear = () => {
    model.current?.close();
    model.current = null;
    setFile(null);
    setPic(null);
    setWidth("");
    setYaw(0);
  };
  useEffect(() => () => model.current?.close(), []);
  const r = model.current;
  const scale = r && +width > 0 ? +width / 100 / wide(r, yaw) : 0;
  const size = r && { w: wide(r, yaw) * scale, h: r.size.y * scale, d: (yaw % 180 ? r.size.x : r.size.z) * scale };
  return (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const ok = await save(form, async (fd) => {
          const m = model.current;
          if (!file || !m || !size) throw new Error("Choose the 3D file first.");
          fd.set("kind", "model");
          fd.set("category", category);
          fd.set("thumb", new File([await m.picture(yaw)], "thumb.jpg", { type: "image/jpeg" }));
          fd.set("meta", JSON.stringify({ ...size, yaw, scale }));
          fd.set("fileUrl", await uploadModel(new File([file], "model.glb", { type: "model/gltf-binary" }), direct));
        });
        if (ok) {
          form.reset();
          clear();
        }
      }}
    >
      <div className="flex flex-wrap gap-3">
        <label className="grid h-32 w-32 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-xl border border-dashed border-line bg-paper text-center text-xs text-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {pic ? <img src={pic} alt="Front of the model" className="h-full w-full object-cover" /> : reading ? "Opening…" : "Choose a GLB file"}
          <input
            type="file"
            accept=".glb,model/gltf-binary"
            className="sr-only"
            aria-label="3D model file"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              const turn = ++picks.current;
              clear();
              onError("");
              if (!f) return;
              if (f.size > 80 * 1024 * 1024) return onError("That file is too large (max 80 MB). Ask for a lighter version.");
              setReading(true);
              try {
                const m = await (await import("./read-model")).readModel(f);
                if (turn !== picks.current) return m.close();
                model.current = m;
                // Files over 12 "metres" were almost certainly drawn in cm or mm.
                const big = Math.max(m.size.x, m.size.y, m.size.z);
                const unit = big > 600 ? 0.001 : big > 12 ? 0.01 : 1;
                setWidth(String(Math.round(m.size.x * unit * 1000) / 10));
                setFile(f);
                await show(m, 0);
              } catch (err) {
                onError((err as Error).message);
              } finally {
                setReading(false);
              }
            }}
          />
        </label>
        <div className="grid min-w-0 flex-1 content-start gap-2">
          <Common code="Model no. (optional)" />
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="What it is" className="input w-auto">
              {Object.entries(MODEL_FOR).map(([k, m]) => (
                <option key={k} value={k}>
                  {m.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!file}
              className="btn-ghost"
              onClick={() => {
                const m = model.current;
                if (!m) return;
                const y = (yaw + 90) % 360;
                setWidth(String(Math.round(wide(m, y) * scale * 1000) / 10));
                setYaw(y);
                void show(m, y);
              }}
            >
              ↻ Turn
            </button>
            <span className="text-xs text-muted">Turn it until its front faces you.</span>
          </div>
          {size && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span>Real width</span>
              <input type="number" min={2} max={1200} step="any" required value={width} onChange={(e) => setWidth(e.target.value)} aria-label="Real width in cm" className="input w-24" />
              <span>
                cm · {cm(size.d)} deep · {cm(size.h)} high
              </span>
            </div>
          )}
        </div>
      </div>
      <p className="text-xs text-muted">Many brands and sites offer GLB files. Check the width: the piece is shown at this real size in the room.</p>
      <button disabled={busy || reading} className="btn-primary w-fit">
        {busy ? "Saving…" : "Add furniture"}
      </button>
    </form>
  );
}

export function LibraryView({ items, direct }: { items: Item[]; direct: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<"material" | "model">("material");
  const [q, setQ] = useState("");
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const save: Save = async (form, build) => {
    setBusy(true);
    setMsg(null);
    try {
      const fd = new FormData(form);
      await build(fd);
      const res = await addLibraryItem(fd);
      if (res.error) throw new Error(res.error);
      setMsg({ text: "Added to the library." });
      router.refresh();
      return true;
    } catch (e) {
      setMsg({ text: (e as Error).message || "Something went wrong.", bad: true });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const names: Record<string, { label: string }> = tab === "model" ? MODEL_FOR : MATERIAL_TYPES;
  const find = q.trim().toLowerCase();
  const shown = items.filter((i) => i.kind === tab && i.active !== hidden && (!find || [i.name, i.code, i.supplier, names[i.category]?.label].some((t) => t?.toLowerCase().includes(find))));
  const hiddenCount = items.filter((i) => i.kind === tab && !i.active).length;
  return (
    <div className="grid gap-5">
      <div className="flex gap-2">
        {(["material", "model"] as const).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => (setTab(t), setHidden(false), setMsg(null))} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${tab === t ? "bg-ink text-paper" : "border border-line bg-paper"}`}>
            {t === "material" ? "Materials" : "Furniture"} ({items.filter((i) => i.kind === t && i.active).length})
          </button>
        ))}
      </div>
      {msg && (
        <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.bad ? "bg-clay-soft text-clay" : "bg-olive-soft text-olive"}`}>
          {msg.text}
        </p>
      )}
      <Section title={tab === "material" ? "Add a laminate, tile, marble or fabric" : "Add furniture"}>
        {tab === "material" ? <AddMaterial save={save} busy={busy} /> : <AddModel save={save} busy={busy} direct={direct} onError={(text) => setMsg(text ? { text, bad: true } : null)} />}
      </Section>
      <div className="flex flex-wrap items-center gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, code or supplier" aria-label="Search the library" className="input max-w-xs" />
        {(hiddenCount > 0 || hidden) && (
          <button type="button" onClick={() => setHidden(!hidden)} className="text-sm underline">
            {hidden ? "Back to the library" : `Hidden items (${hiddenCount})`}
          </button>
        )}
      </div>
      {!shown.length && <Empty>{find ? "Nothing matches." : tab === "material" ? "No materials yet. Real renders use the standard oak, marble and fabric until you add your own." : "No furniture yet. Real renders use the starter furniture until you add your own."}</Empty>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {shown.map((i) => (
          <div key={i.id} className="grid content-start gap-1 rounded-xl border border-line bg-paper p-2 text-sm">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={i.thumbUrl} alt={i.name} loading="lazy" className="aspect-square w-full rounded-lg object-cover" />
            <p className="truncate font-semibold" title={i.name}>
              {i.name}
            </p>
            {(i.code || i.supplier) && <p className="truncate text-xs text-muted">{[i.code, i.supplier].filter(Boolean).join(" · ")}</p>}
            <div className="flex items-center justify-between gap-2">
              <Badge>{names[i.category]?.label ?? i.category}</Badge>
              <button
                type="button"
                className="text-xs underline"
                onClick={async () => {
                  const res = await setLibraryActive(i.id, !i.active);
                  if (res.error) setMsg({ text: res.error, bad: true });
                  router.refresh();
                }}
              >
                {i.active ? "Hide" : "Bring back"}
              </button>
            </div>
            <p className="text-xs text-muted">
              {cm(i.meta.w)} × {i.meta.d ? `${cm(i.meta.d)} × ` : ""}
              {cm(i.meta.h)} cm
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
