"""Downloads the starter furniture and materials listed in library.json from Poly Haven (CC0) into a folder.

Runs once while the worker image is built:  python3 fetch_library.py <folder> [1k|2k|4k]
"""

import concurrent.futures as cf
import hashlib
import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
API = "https://api.polyhaven.com/files/"
MAPS = {"diff": "Diffuse", "rough": "Rough", "disp": "Displacement"}


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "interior-render-worker/1.0"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception:
            if attempt == 2:
                raise


def save(entry, path):
    if os.path.exists(path) and os.path.getsize(path) == entry["size"]:
        return entry["size"]
    data = get(entry["url"])
    if hashlib.md5(data).hexdigest() != entry["md5"]:
        raise RuntimeError(f"Damaged download: {entry['url']}")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    return entry["size"]


def main(dest, res):
    with open(os.path.join(HERE, "library.json")) as f:
        lib = json.load(f)
    root = os.path.abspath(dest)
    jobs = []
    names = [("models", k, v["asset"]) for k, v in lib["models"].items()] + [("textures", k, v["asset"]) for k, v in lib["textures"].items()]
    with cf.ThreadPoolExecutor(8) as ex:
        infos = list(ex.map(lambda n: json.loads(get(API + n[2])), names))
        for (group, key, asset), info in zip(names, infos):
            folder = os.path.join(root, group, key)
            if group == "models":
                g = info["gltf"][res]["gltf"]
                jobs.append((g, os.path.join(folder, "model.gltf")))
                for rel, e in g["include"].items():
                    p = os.path.abspath(os.path.join(folder, rel))
                    if not p.startswith(folder + os.sep):
                        raise RuntimeError(f"Unexpected path in {asset}: {rel}")
                    jobs.append((e, p))
            else:
                for short, name in MAPS.items():
                    if name in info:
                        jobs.append((info[name][res]["jpg"], os.path.join(folder, f"{short}.jpg")))
        total = sum(ex.map(lambda j: save(*j), jobs))
    print(f"Library ready: {len(names)} items, {len(jobs)} files, {total / 1e6:.0f} MB in {root}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "2k")
