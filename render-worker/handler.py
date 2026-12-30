"""RunPod serverless entry point for Zukhti real renders: download the scene, run Blender, return the picture."""

import base64
import concurrent.futures
import json
import os
import subprocess
import tempfile
import time
import urllib.request

import runpod

BLENDER = os.environ.get("BLENDER_BIN", "/opt/blender/blender")
HERE = os.path.dirname(os.path.abspath(__file__))


def download(url, path):
    req = urllib.request.Request(url, headers={"User-Agent": "zukhti-render-worker"})
    with urllib.request.urlopen(req, timeout=180) as r, open(path, "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)


def fetch_library(lib, folder):
    """Downloads the firm's own picks. One that fails is left out, so the render still goes ahead."""
    out = {"models": {}, "materials": {}}
    jobs = []
    for group, ext in (("models", "glb"), ("materials", "jpg")):
        for i, (name, spec) in enumerate(((lib or {}).get(group) or {}).items()):
            if isinstance(spec, dict) and spec.get("url"):
                jobs.append((group, name, spec, os.path.join(folder, f"{group}-{i}.{ext}")))

    def one(j):
        group, name, spec, path = j
        try:
            download(spec["url"], path)
            return group, name, {**{k: v for k, v in spec.items() if k != "url"}, "file": path}
        except Exception as e:  # noqa: BLE001
            print(f"library item {name} skipped: {e}", flush=True)
            return None

    with concurrent.futures.ThreadPoolExecutor(6) as ex:
        for r in ex.map(one, jobs):
            if r:
                out[r[0]][r[1]] = r[2]
    return out


def handler(job):
    inp = job.get("input") or {}
    url = inp.get("scene_url")
    if not url:
        return {"error": "No scene_url in the job."}
    with tempfile.TemporaryDirectory() as d:
        glb = os.path.join(d, "scene.glb")
        try:
            download(url, glb)
        except Exception as e:  # noqa: BLE001
            return {"error": f"Couldn't download the 3D scene: {e}"}
        job_path = os.path.join(d, "job.json")
        with open(job_path, "w") as f:
            json.dump({**inp, "library": fetch_library(inp.get("library"), d)}, f)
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
