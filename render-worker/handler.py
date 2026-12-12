"""RunPod serverless entry point for Zukhti real renders: download the scene, run Blender, return the picture."""

import base64
import json
import os
import subprocess
import tempfile
import time
import urllib.request

import runpod

BLENDER = os.environ.get("BLENDER_BIN", "/opt/blender/blender")
HERE = os.path.dirname(os.path.abspath(__file__))


def handler(job):
    inp = job.get("input") or {}
    url = inp.get("scene_url")
    if not url:
        return {"error": "No scene_url in the job."}
    with tempfile.TemporaryDirectory() as d:
        glb = os.path.join(d, "scene.glb")
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "zukhti-render-worker"})
            with urllib.request.urlopen(req, timeout=180) as r, open(glb, "wb") as f:
                f.write(r.read())
        except Exception as e:  # noqa: BLE001
            return {"error": f"Couldn't download the 3D scene: {e}"}
        job_path = os.path.join(d, "job.json")
        with open(job_path, "w") as f:
            json.dump(inp, f)
        out = os.path.join(d, "out.jpg")
        t0 = time.time()
        p = subprocess.run(
            [BLENDER, "-b", "--factory-startup", "-noaudio", "-P", os.path.join(HERE, "render_job.py"), "--", job_path, glb, out],
            capture_output=True,
            text=True,
            timeout=int(os.environ.get("RENDER_TIMEOUT", "1700")),
        )
        if p.returncode != 0 or not os.path.exists(out):
            tail = (p.stderr or p.stdout or "")[-600:]
            return {"error": f"Blender failed: {tail}"}
        with open(out, "rb") as f:
            image = base64.b64encode(f.read()).decode("ascii")
        gpu = next((line.split("gpu=")[-1] for line in p.stdout.splitlines() if line.startswith("ZK_DONE")), None)
        return {"image": image, "seconds": round(time.time() - t0), "gpu": gpu}


if __name__ == "__main__":
    runpod.serverless.start({"handler": handler})
