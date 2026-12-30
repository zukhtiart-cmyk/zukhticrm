"""
The furniture and material library, applied inside Blender after the CRM's scene is loaded.

- swaps simple shapes for real 3D models (the firm's own picks first, then the starter set from library.json)
- turns the remaining sofa, bed and chair blocks into soft cushions, and curtains and fluted panels into real folds
- gives wood, fabric, floors and stone real textures, kept in the colours chosen in the design
- puts the firm's own laminate, tile and fabric photos on the surfaces they were picked for

Everything is optional: a missing file leaves the original shape or finish, never a failed render.
"""

import json
import math
import os
import re

import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

HERE = os.path.dirname(os.path.abspath(__file__))
SOFT_KINDS = {"sofa", "armchair", "bed", "dining_chair", "office_chair", "lounge_set"}
SOFT_KEYS = {"fabric", "fabricAlt", "velvet", "linen", "accent"}


def log(msg):
    print(f"ZK_LIB {msg}", flush=True)


def key_of(mat):
    n = re.sub(r"\.\d{3}$", "", mat.name) if mat else ""
    return n[3:] if n.startswith("zk_") else ""


def hex_lin(h):
    h = (h or "#ffffff").lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    s = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in s)


def prop(o, name, default=None):
    v = o.get(name, default)
    return v.to_dict() if hasattr(v, "to_dict") else v


def descendants(o, stop_at_parts=False):
    out = []
    for c in o.children:
        if stop_at_parts and c.get("kind"):
            continue
        out.append(c)
        out.extend(descendants(c, stop_at_parts))
    return out


def owner(o, kinds=None):
    """The nearest named piece an object belongs to."""
    while o:
        if o.get("kind") and (kinds is None or o["kind"] in kinds):
            return o
        o = o.parent
    return None


def bounds(objs, inv):
    pts = [inv @ (o.matrix_world @ Vector(c)) for o in objs if o.type == "MESH" for c in o.bound_box]
    if not pts:
        return None
    return Vector([min(p[i] for p in pts) for i in range(3)]), Vector([max(p[i] for p in pts) for i in range(3)])


# ---------------------------------------------------------------- textures


class Library:
    def __init__(self, job):
        self.root = os.environ.get("LIBRARY_DIR", os.path.join(HERE, "library"))
        with open(os.path.join(HERE, "library.json")) as f:
            self.spec = json.load(f)
        own = job.get("library") or {}
        self.own_models = own.get("models") or {}
        self.own_materials = own.get("materials") or {}
        self.models = {}
        self.means = {}
        self.lamps = float(job.get("mood", {}).get("lamps", 0))

    def texture(self, key):
        folder = os.path.join(self.root, "textures", key)
        t = self.spec["textures"].get(key)
        if not t or not os.path.exists(os.path.join(folder, "diff.jpg")):
            return None
        return {"metres": t["metres"], **{k: os.path.join(folder, f"{k}.jpg") for k in ("diff", "rough", "disp") if os.path.exists(os.path.join(folder, f"{k}.jpg"))}}

    def mean_luminance(self, img):
        if img.name not in self.means:
            px = np.empty(len(img.pixels), dtype=np.float32)
            img.pixels.foreach_get(px)
            px = px.reshape(-1, img.channels)[::7, :3]
            lin = np.where(px <= 0.04045, px / 12.92, ((px + 0.055) / 1.055) ** 2.4)
            self.means[img.name] = max(0.02, float((lin @ np.array([0.2126, 0.7152, 0.0722])).mean()))
        return self.means[img.name]

    # ------------------------------------------------------------ models

    def load(self, ident, path, yaw, scale=1.0):
        """Imports a model once, into a collection that placements then share."""
        if ident in self.models:
            return self.models[ident]
        self.models[ident] = None
        if not path or not os.path.exists(path):
            return None
        before = set(bpy.data.objects)
        try:
            bpy.ops.import_scene.gltf(filepath=path)
        except Exception as e:  # noqa: BLE001
            log(f"couldn't read model {ident}: {e}")
            for o in set(bpy.data.objects) - before:
                bpy.data.objects.remove(o, do_unlink=True)
            return None
        new = [o for o in bpy.data.objects if o not in before]
        col = bpy.data.collections.new(f"lib_{ident}")
        turn = bpy.data.objects.new(f"lib_{ident}_front", None)
        col.objects.link(turn)
        turn.rotation_euler = (0, 0, math.radians(yaw))
        turn.scale = (scale, scale, scale)
        for o in new:
            for c in list(o.users_collection):
                c.objects.unlink(o)
            if o.type in ("LIGHT", "CAMERA"):
                bpy.data.objects.remove(o, do_unlink=True)
                continue
            col.objects.link(o)
        kept = list(col.objects)
        for o in kept:
            if o is not turn and o.parent is None:
                o.parent = turn
        # Matrices only update for objects in the scene, so link it while measuring.
        root = bpy.context.scene.collection
        root.children.link(col)
        bpy.context.view_layer.update()
        b = bounds(kept, Matrix.Identity(4))
        root.children.unlink(col)
        if not b:
            return None
        self.models[ident] = {"col": col, "lo": b[0], "hi": b[1]}
        return self.models[ident]

    def starter(self, name):
        spec = self.spec["models"].get(name)
        return spec and self.load(name, os.path.join(self.root, "models", name, "model.gltf"), spec.get("yaw", 0))

    def own(self, kind):
        spec = self.own_models.get(kind)
        return spec and self.load(f"own_{kind}", spec.get("file"), float(spec.get("yaw", 0)), float(spec.get("scale") or 1))

    def tinted(self, model, ident, color, only=None):
        """A copy of a model with its upholstery in the design's colour, keeping the photographed detail."""
        name = f"{ident}_{color}"
        if name in self.models:
            return self.models[name]
        col = bpy.data.collections.new(f"lib_{name}")
        copies = {}
        for o in model["col"].objects:
            c = o.copy()
            if o.type == "MESH":
                c.data = o.data.copy()
                for i, m in enumerate(c.data.materials):
                    if m and (only is None or only in m.name):
                        c.data.materials[i] = self.tint_material(m, color)
            copies[o] = c
            col.objects.link(c)
        for o, c in copies.items():
            if o.parent in copies:
                c.parent = copies[o.parent]
                c.matrix_parent_inverse = o.matrix_parent_inverse.copy()
        self.models[name] = {**model, "col": col}
        return self.models[name]

    def tint_material(self, mat, color):
        m = mat.copy()
        bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        links = bsdf.inputs["Base Color"].links if bsdf else None
        img = next((n for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image and "diff" in n.image.name.lower()), None)
        if links and img:
            src = links[0].from_socket
            m.node_tree.links.remove(links[0])
            self.color_over(m.node_tree, src, hex_lin(color), self.mean_luminance(img.image), bsdf.inputs["Base Color"])
        return m

    @staticmethod
    def color_over(nt, src, color, mean, target):
        """target = colour x (texture brightness / its average): the chosen colour, with the real surface's variation."""
        bw = nt.nodes.new("ShaderNodeRGBToBW")
        nt.links.new(src, bw.inputs[0])
        ratio = nt.nodes.new("ShaderNodeMath")
        ratio.operation = "DIVIDE"
        ratio.inputs[1].default_value = mean
        nt.links.new(bw.outputs[0], ratio.inputs[0])
        soft = nt.nodes.new("ShaderNodeClamp")
        soft.inputs["Min"].default_value = 0.15
        soft.inputs["Max"].default_value = 2.2
        nt.links.new(ratio.outputs[0], soft.inputs["Value"])
        mul = nt.nodes.new("ShaderNodeVectorMath")
        mul.operation = "SCALE"
        mul.inputs[0].default_value = color
        nt.links.new(soft.outputs[0], mul.inputs["Scale"])
        nt.links.new(mul.outputs[0], target)


def box_image(nt, path, w, h, turn=0, data=False, flat=False):
    """An image laid on every face at its real size in metres."""
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(path, check_existing=True)
    if data:
        tex.image.colorspace_settings.name = "Non-Color"
    tex.projection = "BOX"
    tex.projection_blend = 0.08
    coord = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    if turn % 180:
        w, h = h, w
        # Box projection has no per-face turn: swap the picture's own axes instead.
        tex.image = turned(tex.image)
    # Object space: x and y run across, z runs up. Faces read (x|y, z); floors read (x, y).
    mp.inputs["Scale"].default_value = (1 / w, 1 / h, 1) if flat else (1 / w, 1 / w, 1 / h)
    nt.links.new(coord.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], tex.inputs["Vector"])
    return tex, mp


def turned(img):
    name = f"{img.name}_turned"
    if name in bpy.data.images:
        return bpy.data.images[name]
    w, h = img.size
    px = np.empty(w * h * img.channels, dtype=np.float32)
    img.pixels.foreach_get(px)
    out = np.rot90(px.reshape(h, w, img.channels)).copy()
    new = bpy.data.images.new(name, h, w, alpha=img.channels == 4)
    if img.channels != 4:
        out = np.concatenate([out, np.ones((*out.shape[:2], 4 - img.channels), dtype=np.float32)], axis=2)
    new.colorspace_settings.name = img.colorspace_settings.name
    new.pixels.foreach_set(out.ravel())
    new.update()
    new.pack()
    return new


def principled(mat):
    return next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if mat and mat.node_tree else None


def unlink(bsdf, *names):
    for n in names:
        for l in list(bsdf.inputs[n].links):
            bsdf.id_data.links.remove(l)


def surface(lib, mat, tex, color, rough=(0.0, 1.0), bump=0.3, depth=0.002):
    """Real texture on one of the design's materials, in the design's colour."""
    bsdf = principled(mat)
    if not tex or not bsdf:
        return False
    nt = mat.node_tree
    unlink(bsdf, "Base Color", "Roughness", "Normal")
    m = tex["metres"]
    d, _ = box_image(nt, tex["diff"], m, m)
    lib.color_over(nt, d.outputs["Color"], color, lib.mean_luminance(d.image), bsdf.inputs["Base Color"])
    if "rough" in tex:
        r, _ = box_image(nt, tex["rough"], m, m, data=True)
        rng = nt.nodes.new("ShaderNodeMapRange")
        rng.inputs["To Min"].default_value, rng.inputs["To Max"].default_value = rough
        nt.links.new(r.outputs["Color"], rng.inputs["Value"])
        nt.links.new(rng.outputs["Result"], bsdf.inputs["Roughness"])
    if "disp" in tex and bump:
        h, _ = box_image(nt, tex["disp"], m, m, data=True)
        b = nt.nodes.new("ShaderNodeBump")
        b.inputs["Strength"].default_value = bump
        b.inputs["Distance"].default_value = depth
        nt.links.new(h.outputs["Color"], b.inputs["Height"])
        nt.links.new(b.outputs["Normal"], bsdf.inputs["Normal"])
    return True


FINISH_TEX = {"wood": "floor_wood", "herringbone": "floor_herringbone", "marble": "marble", "terrazzo": "terrazzo", "concrete": "concrete"}
GLOSS = {"matt": (0.6, 0.0), "satin": (0.35, 0.1), "gloss": (0.12, 0.6)}


def texture_materials(lib):
    done = 0
    for mat in bpy.data.materials:
        k, bsdf = key_of(mat), principled(mat)
        if not k or not bsdf:
            continue
        base = mat.get("base")
        plain = tuple(bsdf.inputs["Base Color"].default_value)[:3]
        color = hex_lin(base) if base else plain
        finish = mat.get("finish")
        T = lib.texture
        if k in ("floor", "wetFloor") or (k == "feature" and finish == "marble"):
            stone = finish == "marble"
            done += surface(lib, mat, T(FINISH_TEX.get(finish, "")), color, (0.04, 0.22) if stone else (0.2, 0.75), 0.0 if stone else 0.25)
        elif k == "feature" and finish in ("fluted", "slats"):
            done += surface(lib, mat, T("woodDark"), color, (0.3, 0.7), 0.1, 0.001)
        elif k in ("wood", "door"):
            done += surface(lib, mat, T("wood"), color, (0.3, 0.7), 0.1, 0.001)
        elif k in ("woodDark", "frame", "legs") and bsdf.inputs["Metallic"].default_value < 0.5:
            done += surface(lib, mat, T("woodDark"), color, (0.3, 0.65), 0.1, 0.001)
        elif k in ("fabric", "linen", "curtain", "accent"):
            done += surface(lib, mat, T("linen"), color, (0.75, 1.0), 0.5, 0.0015)
        elif k == "fabricAlt":
            done += surface(lib, mat, T("wool"), color, (0.8, 1.0), 0.5, 0.002)
        elif k == "velvet":
            done += surface(lib, mat, T("velvet"), color, (0.5, 0.9), 0.35, 0.001)
    return done


# Which surfaces a picked material covers: (material keys, only on these pieces)
SURFACES = {
    "floor": ({"floor"}, None),
    "wetFloor": ({"wetFloor"}, None),
    "wardrobe": ({"cabinet"}, {"wardrobe", "shoe_cabinet"}),
    "kitchen": ({"cabinet"}, {"counter"}),
    "counter": ({"counter"}, None),
    "feature": ({"feature"}, None),
    "wood": ({"wood"}, None),
    "door": ({"door"}, None),
    "sofa": ({"fabric", "velvet"}, {"sofa"}),
    "curtain": ({"curtain"}, None),
}


def tile_joints(nt, mp, tex, bsdf, w, h, gap=0.002):
    """A thin grey grout line where one tile meets the next."""
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(mp.outputs["Vector"], sep.inputs[0])

    def math_node(op, a, b=None):
        n = nt.nodes.new("ShaderNodeMath")
        n.operation = op
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                nt.links.new(v, n.inputs[i])
        return n.outputs[0]

    lines = [math_node("LESS_THAN", math_node("FLOORED_MODULO", sep.outputs[i], 1.0), gap / s) for i, s in ((0, w), (1, h))]
    mask = math_node("MAXIMUM", lines[0], lines[1])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    nt.links.new(mask, mix.inputs["Factor"])
    cols = [s for s in mix.inputs if s.type == "RGBA"]
    nt.links.new(tex.outputs["Color"], cols[0])
    cols[1].default_value = (0.35, 0.34, 0.32, 1)
    nt.links.new(next(s for s in mix.outputs if s.type == "RGBA"), bsdf.inputs["Base Color"])


def own_materials(lib):
    used = 0
    for name, spec in lib.own_materials.items():
        if name not in SURFACES or not os.path.exists(spec.get("file") or ""):
            continue
        keys, kinds = SURFACES[name]
        mat = bpy.data.materials.new(f"own_{name}")
        mat.use_nodes = True
        nt, bsdf = mat.node_tree, principled(mat)
        rough, coat = GLOSS.get(spec.get("gloss"), GLOSS["satin"])
        w, h = max(0.02, float(spec.get("w") or 1)), max(0.02, float(spec.get("h") or 1))
        try:
            t, mp = box_image(nt, spec["file"], w, h, int(spec.get("turn") or 0), flat=name in ("floor", "wetFloor", "counter"))
        except Exception as e:  # noqa: BLE001
            log(f"couldn't read material {name}: {e}")
            continue
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if spec.get("joint") and name in ("floor", "wetFloor"):
            tile_joints(nt, mp, t, bsdf, *((h, w) if int(spec.get("turn") or 0) % 180 else (w, h)))
        fabric = name in ("sofa", "curtain")
        bsdf.inputs["Roughness"].default_value = 0.92 if fabric else rough
        bsdf.inputs["Coat Weight"].default_value = 0 if fabric else coat
        bsdf.inputs["Sheen Weight"].default_value = 0.35 if fabric else 0
        for o in bpy.context.scene.objects:
            if o.type != "MESH" or (kinds and not owner(o, kinds)):
                continue
            for slot in o.material_slots:
                if key_of(slot.material) in keys:
                    slot.link = "OBJECT"
                    slot.material = mat
                    used += 1
    return used


# ---------------------------------------------------------------- swapping pieces


def choose(lib, item, n):
    """(model id, model, upholstery colour, how to fit) for one piece, or None to keep the simple shape."""
    kind = item["kind"]
    style, colors = prop(item, "style") or {}, prop(item, "colors") or {}
    # A floor plant is a pot inside a "plant" piece; small table plants keep the starter one.
    named = "plant" if kind == "potplant" and item.parent and item.parent.get("kind") == "plant" else kind
    if named in lib.own_models:
        m = lib.own(named)
        if m:
            return f"own_{named}", m, None, None, "hang" if kind in ("pendant", "fixture") else "own"
    S = lib.starter
    classic = style.get("fixture") == "chandelier" or style.get("sofa") == "tufted"
    w, d = float(item.get("w", 1)), float(item.get("d", 1))
    pick = None
    if kind == "armchair":
        name = "armchair_classic" if classic else "armchair_lounge" if style.get("legs") == "metal" else "armchair_wood"
        pick = (name, None if name == "armchair_lounge" else colors.get("fabricAlt"), "pillow" if name == "armchair_wood" else None, "size")
    elif kind == "sofa" and style.get("sofa") == "tufted" and not item.get("l"):
        pick = ("sofa_tufted", colors.get("fabric"), None, "box")
    elif kind == "coffee_table":
        pick = ("coffee_round" if max(w, d) / max(0.1, min(w, d)) < 1.35 else "coffee_wood", None, None, "box")
    elif kind == "side_table":
        pick = ("side_wood", None, None, "box")
    elif kind == "tv_unit" and w > 1.1:
        pick = ("cabinet_slatted", None, None, "box")
    elif kind == "dining_chair":
        pick = ("dining_chair", colors.get("fabric"), None, "size")
    elif kind == "potplant":
        size = float(item.get("size", 0.4))
        pick = ("plant_small" if size < 0.3 else ("plant_broad", "plant_tall")[n % 2], None, None, "plant")
    elif kind == "planter":
        pick = (("plant_broad", "plant_tall")[n % 2], None, None, "plant")
    elif kind == "vase":
        pick = (("vase_neck", "vase_jar", "vase_square")[n % 3], None, None, "vase")
    elif kind in ("pendant", "fixture") and not item.get("linear"):
        f = "pendant" if item.get("round") else style.get("fixture")
        if f in ("chandelier", "globe", "pendant"):
            pick = ("light_chandelier" if f == "chandelier" else "light_globe", None, None, "hang")
    if not pick:
        return None
    m = S(pick[0])
    return (pick[0], m, pick[1], pick[2], pick[3]) if m else None


def place(lib, item, choice):
    ident, model, color, only, fit = choice
    own_parts = descendants(item, stop_at_parts=True)
    meshes = [o for o in own_parts if o.type == "MESH"]
    old = bounds(meshes, item.matrix_world.inverted())
    size = model["hi"] - model["lo"]
    if not old or min(size) < 1e-4:
        return False
    lo, hi = old
    w = float(item.get("w", hi.x - lo.x))
    d = float(item.get("d", hi.y - lo.y))
    sx = sy = sz = 1.0
    at = [Vector(((lo.x + hi.x) / 2 if fit == "hang" else 0, 0, lo.z))]
    if fit == "box":  # same width, depth and height as the drawn piece
        sx, sy, sz = w / size.x, d / size.y, (hi.z - lo.z) / size.z
        if ident == "sofa_tufted":
            sz = size.z and (sx + sy) / 2
        if max(sx, sy, sz) / min(sx, sy, sz) > 1.6:
            return False
    elif fit == "size":  # keep the model's own proportions
        sx = sy = sz = min(w / size.x, d / size.y) if item["kind"] != "dining_chair" else float(item.get("h", 0.95)) / size.z
    elif fit == "own":
        # The firm's own models stay at their real size, standing against the back of the drawn piece.
        if item["kind"] in ("sofa", "bed", "tv_unit", "sideboard", "dresser", "wardrobe", "side_table"):
            at = [Vector((0, d / 2 - size.y / 2, lo.z))]
    elif fit == "plant":
        sx = sy = sz = float(item.get("size", w)) * (1.7 if ident == "plant_small" else 2.4) / size.z
    elif fit == "vase":
        sx = sy = sz = float(item.get("h", 0.2)) * 1.25 / size.z
    elif fit == "hang":
        n = max(1, round(w / 0.6)) if item["kind"] == "pendant" and size.x < 0.5 else 1
        at = [Vector(((i - (n - 1) / 2) * 0.55, 0, hi.z - size.z)) for i in range(n)]
    if color:
        model = lib.tinted(model, ident, color, only)
    centre = (model["lo"] + model["hi"]) / 2
    for p in at:
        e = bpy.data.objects.new(f"{item['kind']}_{ident}", None)
        bpy.context.scene.collection.objects.link(e)
        e.instance_type = "COLLECTION"
        e.instance_collection = model["col"]
        e.matrix_world = item.matrix_world @ Matrix.Translation(p) @ Matrix.Diagonal((sx, sy, sz, 1)) @ Matrix.Translation(Vector((-centre.x, -centre.y, -model["lo"].z)))
    # Things standing on it (vase, lamp, books) move to the new top.
    if item["kind"] in ("tv_unit", "sideboard", "dresser", "side_table", "coffee_table", "dining_set"):
        for c in item.children:
            if c.get("kind") and c["kind"] != "tv" and c.location.z > 0.2:
                c.location.z = lo.z + size.z * sz
    for o in own_parts:
        bpy.data.objects.remove(o, do_unlink=True)
    return True


def swap_pieces(lib):
    items = [o for o in bpy.context.scene.objects if o.get("kind")]
    count = {}
    done = {}
    for it in items:
        kind = it["kind"]
        n = count[kind] = count.get(kind, -1) + 1
        try:
            c = choose(lib, it, n)
            if c and place(lib, it, c):
                done[c[0]] = done.get(c[0], 0) + 1
        except Exception as e:  # noqa: BLE001
            log(f"kept the simple {kind}: {e}")
        bpy.context.view_layer.update()
    return done


# ---------------------------------------------------------------- soft and folded shapes


def grid_mesh(name, rows, mats, smooth=True):
    """A sheet from rows of points."""
    nr, nc = len(rows), len(rows[0])
    me = bpy.data.meshes.new(name)
    faces = [(r * nc + c, r * nc + c + 1, (r + 1) * nc + c + 1, (r + 1) * nc + c) for r in range(nr - 1) for c in range(nc - 1)]
    me.from_pydata([p for row in rows for p in row], [], faces)
    for m in mats:
        me.materials.append(m)
    me.polygons.foreach_set("use_smooth", [smooth] * len(me.polygons))
    return me


def cushion(size, seed, puff, crease, pillow=False, radius=0):
    """A stuffed box: rounded edges, full faces, slightly uneven like real upholstery."""
    half = size / 2
    r = min(radius, min(half) * 0.98) if radius else min(half) * 0.62
    seg = [max(6, min(36, int(s / 0.035))) for s in size]
    index, verts, faces = {}, [], []

    def vert(p):
        k = tuple(round(c, 5) for c in p)
        if k in index:
            return index[k]
        q = Vector([max(-(half[i] - r), min(half[i] - r, p[i] * half[i])) for i in range(3)])
        n = Vector([p[i] * half[i] for i in range(3)]) - q
        n = n.normalized() if n.length > 1e-6 else Vector((0, 0, 1))
        pos = q + n * r
        full = [1 - p[i] ** 2 for i in range(3)]
        for i in range(3):
            pos[i] += n[i] * puff * full[(i + 1) % 3] * full[(i + 2) % 3]
        pos += n * crease * noise.noise(pos * 5 + seed) + n * crease * 0.4 * noise.noise(pos * 14 + seed)
        if pillow:  # full in the middle, thin at the corners
            thin = min(range(3), key=lambda i: size[i])
            edge = max(abs(p[i]) for i in range(3) if i != thin)
            corner = min(abs(p[i]) for i in range(3) if i != thin)
            pos[thin] *= 1.12 - 0.62 * edge**5 - 0.2 * corner**4
            for i in range(3):
                if i != thin:
                    pos[i] *= 1 - 0.05 * (1 - p[(set(range(3)) - {i, thin}).pop()] ** 2)
        index[k] = len(verts)
        verts.append(pos)
        return index[k]

    for ax in range(3):
        u, v = (ax + 1) % 3, (ax + 2) % 3
        for side in (-1, 1):
            for i in range(seg[u]):
                for j in range(seg[v]):
                    quad = []
                    for a, b in ((0, 0), (1, 0), (1, 1), (0, 1)):
                        p = [0, 0, 0]
                        p[ax], p[u], p[v] = side, 2 * (i + a) / seg[u] - 1, 2 * (j + b) / seg[v] - 1
                        quad.append(vert(p))
                    faces.append(quad if side > 0 else quad[::-1])
    me = bpy.data.meshes.new("cushion")
    me.from_pydata(verts, [], faces)
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    return me


def soften():
    n = 0
    for o in [o for o in bpy.context.scene.objects if o.type == "MESH" and o.get("rb")]:
        it = owner(o)
        if not it or it["kind"] not in SOFT_KINDS or not o.material_slots or key_of(o.material_slots[0].material) not in SOFT_KEYS:
            continue
        lo, hi = Vector(o.bound_box[0]), Vector(o.bound_box[6])
        size = hi - lo
        thin = min(size)
        bedding = it["kind"] == "bed" and key_of(o.material_slots[0].material) in ("fabricAlt", "linen")
        # Bases, arms, backs and headboards keep their crisp upholstered shape; loose cushions get stuffed.
        frame = size.x >= 0.9 * float(it.get("w", 9)) or size.y >= 0.9 * float(it.get("d", 9))
        pad = 0.10 <= thin <= 0.2 and not frame
        me = cushion(size, Vector((n * 3.1, n * 1.7, 0)), 0.004 if frame else thin * (0.16 if pad else 0.05), 0.012 if bedding and thin < 0.1 else 0.007 if pad else 0.002 if frame else 0.004, radius=float(o["rb"]) if frame else 0, pillow=pad and max(size) < 1.1 and size.z > 0 and (it["kind"] == "bed" or sorted(size)[1] < 0.45))
        me.transform(Matrix.Translation((lo + hi) / 2))
        me.materials.append(o.material_slots[0].material)
        o.data = me
        n += 1
    return n


def fold_curtains():
    n = 0
    for it in [o for o in bpy.context.scene.objects if o.get("kind") == "curtain"]:
        rods = [o for o in descendants(it) if o.type == "MESH" and o.material_slots and key_of(o.material_slots[0].material) == "curtain"]
        inv = it.matrix_world.inverted()
        spans = sorted(((bounds([o], inv), o) for o in rods), key=lambda s: s[0][0].x)
        groups = []
        for (lo, hi), o in spans:
            if groups and lo.x - groups[-1]["x1"] < 0.12:
                groups[-1]["x1"] = max(groups[-1]["x1"], hi.x)
            else:
                groups.append({"x0": lo.x, "x1": hi.x, "y": (lo.y + hi.y) / 2, "z0": lo.z, "z1": hi.z, "mat": o.material_slots[0].material})
        for g in groups:
            width = g["x1"] - g["x0"]
            cols = max(24, int(width / 0.01))
            rows = []
            for r in range(25):
                t = r / 24  # 0 at the top
                z = g["z1"] + (g["z0"] - g["z1"]) * t
                row = []
                for c in range(cols + 1):
                    x = g["x0"] + width * c / cols
                    ph = x / 0.115 * 2 * math.pi + 0.9 * noise.noise(Vector((x * 4, t * 1.2, n)))
                    amp = 0.028 + 0.018 * t + 0.01 * noise.noise(Vector((x * 7, n, 0)))
                    row.append((x + 0.012 * math.sin(2 * ph) * t, g["y"] + amp * math.sin(ph), z))
                rows.append(row)
            e = bpy.data.objects.new("drape", grid_mesh("drape", rows, [g["mat"]]))
            bpy.context.scene.collection.objects.link(e)
            e.parent = it
            n += 1
        for o in rods:
            bpy.data.objects.remove(o, do_unlink=True)
    return n


def flute_panels(lib):
    """Fluted and slatted feature walls as real ribs instead of a printed pattern."""
    n = 0
    if "feature" in lib.own_materials:
        return 0
    for it in [o for o in bpy.context.scene.objects if o.get("kind") == "panel"]:
        t = (prop(it, "style") or {}).get("feature")
        if t not in ("fluted", "slats"):
            continue
        for o in [o for o in descendants(it) if o.type == "MESH" and o.material_slots and key_of(o.material_slots[0].material) == "feature"]:
            lo, hi = Vector(o.bound_box[0]), Vector(o.bound_box[6])
            pitch = 0.04 if t == "fluted" else 0.05
            ribs = max(3, round((hi.x - lo.x) / pitch))
            pitch = (hi.x - lo.x) / ribs
            prof = []
            for i in range(ribs):
                x = lo.x + i * pitch
                if t == "fluted":
                    for a in range(9):
                        th = math.pi * a / 9
                        prof.append((x + pitch / 2 * (1 - math.cos(th)), lo.y - 0.014 * math.sin(th)))
                else:
                    g = pitch * 0.3
                    prof += [(x, lo.y), (x + g, lo.y), (x + g, lo.y - 0.02), (x + pitch, lo.y - 0.02), (x + pitch, lo.y)]
            prof.append((hi.x, lo.y))
            me = grid_mesh("ribs", [[(x, y, z) for x, y in prof] for z in (hi.z, lo.z)], [o.material_slots[0].material], smooth=t == "fluted")
            e = bpy.data.objects.new("ribs", me)
            bpy.context.scene.collection.objects.link(e)
            e.parent = o.parent
            e.matrix_local = o.matrix_local
            n += 1
    return n


def glow_lights(lib):
    for name in ("light_globe", "light_chandelier"):
        m = lib.models.get(name)
        if not m:
            continue
        for o in m["col"].objects:
            for mat in o.data.materials if o.type == "MESH" else []:
                b = principled(mat)
                if b and re.search(r"bulb|globe$", re.sub(r"\.\d{3}$", "", mat.name), re.I):
                    unlink(b, "Emission Color", "Emission Strength")
                    b.inputs["Emission Color"].default_value = (*hex_lin("#ffd9a8"), 1)
                    b.inputs["Emission Strength"].default_value = 0.2 + lib.lamps * 9


def apply(job):
    """Runs after the scene is loaded and its materials are upgraded."""
    if (job.get("library") or {}).get("off"):
        return
    lib = Library(job)
    if not os.path.isdir(lib.root):
        log("no starter library in this image; using the design's own shapes")
    bpy.context.view_layer.update()
    result = {}
    for name, step in (
        ("textures", lambda: texture_materials(lib)),
        ("models", lambda: swap_pieces(lib)),
        ("cushions", soften),
        ("curtains", fold_curtains),
        ("ribs", lambda: flute_panels(lib)),
        ("own surfaces", lambda: own_materials(lib)),
        ("lights", lambda: glow_lights(lib)),
    ):
        try:
            result[name] = step()
        except Exception as e:  # noqa: BLE001
            log(f"{name} skipped: {type(e).__name__}: {e}")
    log(json.dumps(result))
