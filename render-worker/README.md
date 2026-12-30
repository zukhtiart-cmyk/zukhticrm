# Zukhti real-render worker

Renders the CRM's 3D homes with **Blender Cycles** (physically based light) on a rented GPU.
The CRM exports the exact scene from the 3D viewer (walls, furniture, materials), this worker upgrades the
materials (glass, wood grain, fabric sheen, stone coat…), adds real sky, sun and lamps for the shot's mood,
frames the camera like an architectural photographer (straight verticals) and returns a JPEG.

## Furniture and materials

`library.py` swaps the design's simple shapes for real furniture and textures:

1. the firm's own items, uploaded in the CRM under **3D library** and picked on a design's Photo-real page;
2. otherwise the starter set in `library.json` (Poly Haven, CC0: free for commercial use), downloaded while the image
   is built by `fetch_library.py`;
3. otherwise the original shape. Anything missing or unreadable is skipped, never a failed render.

Sofas and beds keep the shape chosen in the design and get soft cushions and real fabric. Colours always come from the
design. `render_job.py` also meters the light like a camera, so every picture is properly exposed.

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
python3 fetch_library.py library 1k
venv/bin/python render_job.py job.json scene.glb out.jpg
```
