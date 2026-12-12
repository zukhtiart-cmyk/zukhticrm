# Zukhti real-render worker

Renders the CRM's 3D homes with **Blender Cycles** (physically based light) on a rented GPU.
The CRM exports the exact scene from the 3D viewer (walls, furniture, materials), this worker upgrades the
materials (glass, wood grain, fabric sheen, stone coat…), adds real sky, sun and lamps for the shot's mood,
frames the camera like an architectural photographer (straight verticals) and returns a JPEG.

## Set up (once)

1. **Image.** Every push that changes `render-worker/` builds the image with GitHub Actions and publishes it as
   `ghcr.io/zukhtiart-cmyk/zukhti-render:latest`. In GitHub → your profile → Packages → `zukhti-render` →
   Package settings, set visibility to **Public** (or give RunPod a registry login).
2. **RunPod.** runpod.io → Serverless → New Endpoint → Custom image `ghcr.io/zukhtiart-cmyk/zukhti-render:latest`.
   - GPU: 24 GB class (RTX 4090 / L4 / A5000) is plenty.
   - Workers: min 0 (pay only while rendering), max 2–3. Idle timeout ~60 s. Execution timeout 30 min.
   - Container disk 15 GB.
3. **Vercel → Environment Variables:** `RUNPOD_API_KEY` (RunPod → Settings → API Keys) and
   `RUNPOD_ENDPOINT_ID` (shown on the endpoint page). Also make sure `APP_URL` is set. Redeploy.

## Use

Designs → a 3D home → Photo-real → each saved shot has **Real render** with Preview (720p), Final (2K) or Ultra (4K).
The first render after a quiet spell takes ~1 minute longer while a GPU starts.

## Test locally (no GPU)

```
python -m venv venv && venv/bin/pip install bpy==5.1.2
venv/bin/python render_job.py job.json scene.glb out.jpg
```
