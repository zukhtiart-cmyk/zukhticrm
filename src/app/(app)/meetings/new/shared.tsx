"use client";

import { useEffect, useState } from "react";
import { MeetingUploader } from "../uploader";

/** Picks up files shared to the app from the phone's share menu. */
export function SharedFiles({ options, direct }: { options: { value: string; label: string }[]; direct: boolean }) {
  const [files, setFiles] = useState<File[] | null>(null);
  useEffect(() => {
    (async () => {
      try {
        const cache = await caches.open("zukhti-share");
        const keys = await cache.keys();
        const out: File[] = [];
        for (const k of keys) {
          const r = await cache.match(k);
          if (!r) continue;
          const blob = await r.blob();
          out.push(new File([blob], decodeURIComponent(r.headers.get("x-name") || "recording"), { type: r.headers.get("content-type") || blob.type, lastModified: Number(r.headers.get("x-modified")) || Date.now() }));
          await cache.delete(k);
        }
        setFiles(out);
      } catch {
        setFiles([]);
      }
    })();
  }, []);
  if (files === null) return <p className="text-sm text-muted">Opening the shared files…</p>;
  return (
    <>
      {!files.length && <p className="mb-3 text-sm text-clay">The shared files didn&apos;t come through. Pick them below instead (or share again after opening the Zukhti app once).</p>}
      <MeetingUploader options={options} direct={direct} initialFiles={files} source="share" />
    </>
  );
}
