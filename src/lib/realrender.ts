import "server-only";

/**
 * Real renders: our 3D scene rendered by Blender Cycles (physically based light) on a rented GPU.
 * The worker lives in render-worker/ and runs as a RunPod serverless endpoint.
 */

export const QUALITY = {
  preview: { label: "Preview", width: 1280, height: 720, samples: 128, minutes: "1–3" },
  final: { label: "Final 2K", width: 2560, height: 1440, samples: 640, minutes: "3–8" },
  ultra: { label: "Ultra 4K", width: 3840, height: 2160, samples: 1024, minutes: "8–15" },
} as const;
export type Quality = keyof typeof QUALITY;

const base = () => (process.env.RUNPOD_API_URL || "https://api.runpod.ai/v2").replace(/\/$/, "");
export function realRenderReady() {
  return !!(process.env.RUNPOD_API_KEY && process.env.RUNPOD_ENDPOINT_ID);
}

async function call<T>(path: string, init?: RequestInit) {
  const res = await fetch(`${base()}/${process.env.RUNPOD_ENDPOINT_ID}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${process.env.RUNPOD_API_KEY}`, "content-type": "application/json", ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    if (res.status === 401) throw new Error("The render service key isn't valid (RUNPOD_API_KEY).");
    if (res.status === 404) throw new Error("Render endpoint not found (RUNPOD_ENDPOINT_ID).");
    throw new Error(`Render service error ${res.status}: ${text.slice(0, 200)}`);
  }
  return json as T;
}

export async function startRealRender(input: Record<string, unknown>) {
  const r = await call<{ id?: string; status?: string }>("/run", { method: "POST", body: JSON.stringify({ input, policy: { executionTimeout: 30 * 60 * 1000, ttl: 2 * 3600 * 1000 } }) });
  if (!r?.id) throw new Error("The render service didn't accept the job.");
  return r.id;
}

export type RealResult = { status: "working" } | { status: "ready"; image: string; seconds?: number } | { status: "failed"; error: string };

export async function pollRealRender(jobId: string): Promise<RealResult> {
  const r = await call<{ status: string; output?: { image?: string; error?: string; seconds?: number }; error?: string }>(`/status/${encodeURIComponent(jobId)}`);
  if (r.status === "COMPLETED") {
    if (r.output?.image) return { status: "ready", image: r.output.image, seconds: r.output.seconds };
    return { status: "failed", error: r.output?.error || "The renderer finished without a picture." };
  }
  if (["FAILED", "CANCELLED", "TIMED_OUT"].includes(r.status)) {
    const why = r.output?.error || r.error || r.status.toLowerCase().replace("_", " ");
    return { status: "failed", error: `Render ${why}`.slice(0, 300) };
  }
  return { status: "working" };
}
