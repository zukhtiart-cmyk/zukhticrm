"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createMeetings, type NewMeeting } from "./actions";

type Option = { value: string; label: string };
type Row = { file: File; state: string; pct: number; error?: string };

/** Still pictures from a video (what was being shown), taken in the browser so nothing heavy runs on the server. */
async function framesOf(file: File, count = 6): Promise<Blob[]> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = url;
  const out: Blob[] = [];
  try {
    await new Promise<void>((ok, bad) => {
      v.onloadedmetadata = () => ok();
      v.onerror = () => bad(new Error("can't read video"));
      setTimeout(() => bad(new Error("timeout")), 15000);
    });
    const d = v.duration;
    if (!Number.isFinite(d) || d <= 0) return out;
    const c = document.createElement("canvas");
    for (let i = 1; i <= count; i++) {
      const t = (d * i) / (count + 1);
      await new Promise<void>((ok) => {
        const done = () => ok();
        v.onseeked = done;
        setTimeout(done, 6000);
        v.currentTime = t;
      });
      if (!v.videoWidth) continue;
      const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
      c.width = Math.round(v.videoWidth * k);
      c.height = Math.round(v.videoHeight * k);
      c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
      const b = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.8));
      if (b && b.size > 8000) out.push(b);
    }
  } catch {
    /* pictures are a bonus */
  } finally {
    URL.revokeObjectURL(url);
  }
  return out;
}

function postLocal(file: File | Blob, name: string, onPct: (p: number) => void) {
  return new Promise<string>((ok, bad) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/meetings/upload-local");
    xhr.upload.onprogress = (e) => e.lengthComputable && onPct(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      try {
        const j = JSON.parse(xhr.responseText) as { url?: string; error?: string };
        if (xhr.status === 200 && j.url) ok(j.url);
        else bad(new Error(j.error || `Upload failed (${xhr.status})`));
      } catch {
        bad(new Error(`Upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => bad(new Error("Upload failed — check the connection"));
    const fd = new FormData();
    fd.append("file", file, name);
    xhr.send(fd);
  });
}

async function uploadBig(file: File, direct: boolean, onPct: (p: number) => void) {
  if (!direct) return postLocal(file, file.name, onPct);
  const { upload } = await import("@vercel/blob/client");
  const name = `meetings/${file.name.replace(/[^\w.-]+/g, "_") || "recording.mp4"}`;
  const opts = { handleUploadUrl: "/api/meetings/upload", multipart: file.size > 50 * 1024 * 1024, contentType: file.type, onUploadProgress: (e: { percentage: number }) => onPct(Math.round(e.percentage)) };
  try {
    const b = await upload(name, file, { ...opts, access: "private" });
    return `/files/${b.pathname}`;
  } catch (e) {
    if (!/public|access/i.test((e as Error).message)) throw e;
    const b = await upload(name, file, { ...opts, access: "public" });
    return b.url;
  }
}

export function MeetingUploader({ options, direct, initialTarget, initialFiles, source = "upload" }: { options: Option[]; direct: boolean; initialTarget?: string; initialFiles?: File[]; source?: "upload" | "share" }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [target, setTarget] = useState(initialTarget ?? "");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialFiles?.length) setRows(initialFiles.map((file) => ({ file, state: "Ready", pct: 0 })));
  }, [initialFiles]);

  const set = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));

  const start = async () => {
    setBusy(true);
    setDone(null);
    const items: NewMeeting[] = [];
    const looseImages: string[] = [];
    // Pictures picked with a recording go with it; pictures alone become one "photos" meeting.
    const avIndex = rows.findIndex((r) => /^(video|audio)\//.test(r.file.type));
    for (let i = 0; i < rows.length; i++) {
      const f = rows[i].file;
      try {
        if (f.type.startsWith("image/")) {
          set(i, { state: "Uploading picture" });
          looseImages.push(await uploadBig(f, direct, (pct) => set(i, { pct })));
          set(i, { state: "Uploaded", pct: 100 });
          continue;
        }
        const photos: string[] = [];
        if (f.type.startsWith("video/")) {
          set(i, { state: "Taking still pictures" });
          for (const b of await framesOf(f)) photos.push(await postLocal(b, "frame.jpg", () => {}));
        }
        set(i, { state: "Uploading", pct: 0 });
        const url = await uploadBig(f, direct, (pct) => set(i, { pct }));
        items.push({ mediaUrl: url, mediaType: f.type || "video/mp4", fileName: f.name, sizeBytes: f.size, recordedAt: new Date(f.lastModified || Date.now()).toISOString(), photos, target: target || undefined, source });
        set(i, { state: "Uploaded", pct: 100 });
      } catch (e) {
        set(i, { state: "Failed", error: (e as Error).message });
      }
    }
    if (looseImages.length) {
      if (avIndex >= 0 && items.length) items[0].photos.push(...looseImages);
      else {
        const first = rows.find((r) => r.file.type.startsWith("image/"))!.file;
        items.push({ mediaUrl: looseImages[0], mediaType: first.type, fileName: first.name, sizeBytes: first.size, recordedAt: new Date(first.lastModified || Date.now()).toISOString(), photos: looseImages, target: target || undefined, source });
      }
    }
    if (items.length) {
      const r = await createMeetings(items);
      setDone(`Saved ${r.ids.length} meeting${r.ids.length === 1 ? "" : "s"}. Zuki is reading ${r.ids.length === 1 ? "it" : "them"} now — this takes a minute or two.`);
      setRows([]);
      if (r.ids.length === 1) router.push(`/meetings/${r.ids[0]}`);
      else router.refresh();
    }
    setBusy(false);
  };

  return (
    <div className="grid gap-3">
      <label
        className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-line bg-paper p-6 text-center transition hover:border-brass"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const fs = [...e.dataTransfer.files].filter((f) => /^(video|audio|image)\//.test(f.type));
          setRows((r) => [...r, ...fs.map((file) => ({ file, state: "Ready", pct: 0 }))]);
        }}
      >
        <span className="text-3xl">🕶️</span>
        <span className="mt-1 font-semibold">Add recordings from the glasses or phone</span>
        <span className="text-xs text-muted">Videos, voice recordings and photos · several at once is fine · big videos are OK</span>
        <input
          ref={input}
          type="file"
          multiple
          accept="video/*,audio/*,image/*"
          className="hidden"
          onChange={(e) => {
            const fs = [...(e.target.files ?? [])];
            setRows((r) => [...r, ...fs.map((file) => ({ file, state: "Ready", pct: 0 }))]);
            e.target.value = "";
          }}
        />
      </label>

      {rows.length > 0 && (
        <>
          <ul className="grid gap-1.5">
            {rows.map((r, i) => (
              <li key={i} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2 text-sm">
                <span>{r.file.type.startsWith("video/") ? "🎥" : r.file.type.startsWith("audio/") ? "🎙️" : "🖼️"}</span>
                <span className="min-w-0 flex-1 truncate">
                  {r.file.name}
                  <span className="ml-2 text-xs text-muted">
                    {(r.file.size / 1024 / 1024).toFixed(1)} MB · {new Date(r.file.lastModified).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                  </span>
                  {r.error && <span className="block text-xs text-clay">{r.error}</span>}
                </span>
                <span className="w-36 text-right text-xs text-muted">
                  {r.state}
                  {r.state === "Uploading" ? ` ${r.pct}%` : ""}
                </span>
                {!busy && r.state === "Ready" && (
                  <button type="button" className="text-xs text-clay" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} aria-label="Remove">
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <label className="label">Client (optional — Zuki finds it from the time and the conversation)</label>
              <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">Let Zuki work it out</option>
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <button type="button" className="btn-primary" disabled={busy} onClick={start}>
              {busy ? "Uploading…" : `Upload ${rows.length} file${rows.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </>
      )}
      {done && <p className="text-sm text-olive">{done}</p>}
    </div>
  );
}
