"""
Zukhti real render: turns the CRM's exported 3D scene (GLB) into a photographic picture with Blender Cycles.

Run inside Blender:   blender -b --factory-startup -P render_job.py -- job.json scene.glb out.jpg
or with the bpy module: python render_job.py job.json scene.glb out.jpg

job.json (from the CRM):
  camera  {p:[x,y,z], t:[x,y,z], fov, walk}   viewer space: x = plan x, y = up, z = plan y (metres)
  mood    {id, sun:{color,intensity,elevation,azimuth}, lamps, bg}
  lamps   [{p:[x,y,z]}]                       one warm light per room
  width, height, samples
"""

import json
import math
import os
import re
import sys
import tempfile
import time

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import library  # noqa: E402

# ---------------------------------------------------------------- helpers


def v3(p):
    """Viewer space (y up) -> Blender (z up). Same conversion the glTF importer applies."""
    return Vector((p[0], -p[2], p[1]))


def hex_rgb(h, default=(1, 1, 1)):
    try:
        h = h.lstrip("#")
        srgb = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
        lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
        return tuple(lin)
    except Exception:
        return default


def base_name(mat):
    return re.sub(r"\.\d{3}$", "", mat.name)


def principled(mat):
    if not mat.node_tree:
        return None
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            return n
    return None


def set_in(node, name, value):
    if node and name in node.inputs:
        try:
            node.inputs[name].default_value = value
        except Exception:
            pass


def base_texture(mat, bsdf):
    """The image texture feeding Base Color, if any."""
    inp = bsdf.inputs["Base Color"]
    for link in inp.links:
        n = link.from_node
        seen = 0
        while n and n.type != "TEX_IMAGE" and seen < 4:
            n = n.inputs[0].links[0].from_node if n.inputs and n.inputs[0].links else None
            seen += 1
        if n and n.type == "TEX_IMAGE":
            return n
    return None


def add_bump(mat, bsdf, strength, distance=0.002, source=None):
    """Surface relief from the material's own picture (or fine noise), so finishes don't look flat."""
    nt = mat.node_tree
    if bsdf.inputs["Normal"].links:
        return
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = distance
    if source is None:
        tex = base_texture(mat, bsdf)
        if tex:
            bw = nt.nodes.new("ShaderNodeRGBToBW")
            nt.links.new(tex.outputs["Color"], bw.inputs[0])
            source = bw.outputs[0]
    if source is None:
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 180.0
        noise.inputs["Detail"].default_value = 6.0
        source = noise.outputs["Fac"]
    nt.links.new(source, bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])


def add_wood_grain(mat, bsdf, scale=6.0):
    """Wood grain for plain-coloured wood: the colour stays, the grain gives it life."""
    nt = mat.node_tree
    if bsdf.inputs["Base Color"].links:
        return
    col = tuple(bsdf.inputs["Base Color"].default_value)
    coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.0, 1.0, 14.0)
    nt.links.new(coord.outputs["Object"], mapping.inputs["Vector"])
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "RINGS"
    wave.inputs["Scale"].default_value = scale
    wave.inputs["Distortion"].default_value = 6.0
    wave.inputs["Detail"].default_value = 3.0
    wave.inputs["Detail Scale"].default_value = 1.5
    nt.links.new(mapping.outputs["Vector"], wave.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    dark = tuple(max(0.0, c * 0.62) for c in col[:3]) + (1.0,)
    light = tuple(min(1.0, c * 1.12) for c in col[:3]) + (1.0,)
    ramp.color_ramp.elements[0].color = dark
    ramp.color_ramp.elements[1].color = light
    nt.links.new(wave.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    rough = nt.nodes.new("ShaderNodeMapRange")
    rough.inputs["To Min"].default_value = 0.38
    rough.inputs["To Max"].default_value = 0.6
    nt.links.new(wave.outputs["Fac"], rough.inputs["Value"])
    nt.links.new(rough.outputs["Result"], bsdf.inputs["Roughness"])
    add_bump(mat, bsdf, 0.08, 0.001, wave.outputs["Fac"])


def make_glass(mat, tint=(0.9, 0.95, 0.96), frosted=False):
    """Architectural glass: refracts for the camera, lets light and shadows through (no dark windows)."""
    nt = mat.node_tree
    for n in list(nt.nodes):
        if n.type != "OUTPUT_MATERIAL":
            nt.nodes.remove(n)
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    glass = nt.nodes.new("ShaderNodeBsdfPrincipled")
    glass.inputs["Base Color"].default_value = (*tint, 1)
    glass.inputs["Roughness"].default_value = 0.25 if frosted else 0.0
    glass.inputs["IOR"].default_value = 1.45
    glass.inputs["Transmission Weight"].default_value = 1.0
    transparent = nt.nodes.new("ShaderNodeBsdfTransparent")
    path = nt.nodes.new("ShaderNodeLightPath")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(path.outputs["Is Shadow Ray"], mix.inputs["Fac"])
    nt.links.new(glass.outputs["BSDF"], mix.inputs[1])
    nt.links.new(transparent.outputs["BSDF"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    try:
        mat.blend_method = "HASHED"
    except Exception:
        pass


# ---------------------------------------------------------------- materials

FABRICS = {"fabric", "fabricAlt", "linen", "velvet", "rug", "rattan"}
WOODS = {"wood", "woodDark", "door", "frame", "legs"}
TEXTURED = {"floor", "wetFloor", "deck", "feature", "fluted"}


def upgrade_materials(job):
    lamps = float(job.get("mood", {}).get("lamps", 0))
    walk = bool(job.get("camera", {}).get("walk"))
    wall_color = None
    for mat in bpy.data.materials:
        if base_name(mat) == "zk_wall" and principled(mat):
            wall_color = tuple(principled(mat).inputs["Base Color"].default_value)
            break
    for mat in bpy.data.materials:
        bsdf = principled(mat)
        if not bsdf:
            continue
        name = base_name(mat)
        key = name[3:] if name.startswith("zk_") else ""
        # Nothing glows except lamps (the viewer fakes light bounce with glowing ceilings).
        if key != "light":
            set_in(bsdf, "Emission Strength", 0.0)
        set_in(bsdf, "Specular IOR Level", 0.5)

        if key == "glass":
            make_glass(mat)
        elif key == "light":
            set_in(bsdf, "Emission Color", (*hex_rgb("#ffd9a8"), 1))
            set_in(bsdf, "Emission Strength", 0.15 + lamps * 14.0)
        elif key == "ceiling":
            set_in(bsdf, "Roughness", 0.95)
            add_bump(mat, bsdf, 0.03, 0.001)
        elif key == "wallCap" and walk and wall_color:
            # Inside the home the tops/ends of walls are just wall, not the dark cut of the dollhouse view.
            set_in(bsdf, "Base Color", wall_color)
            set_in(bsdf, "Roughness", 0.9)
        elif key in ("wall", "accentWall", "wallCap"):
            set_in(bsdf, "Roughness", 0.9)
            add_bump(mat, bsdf, 0.04, 0.001)
        elif key in TEXTURED:
            add_bump(mat, bsdf, 0.12, 0.002)
            r = bsdf.inputs["Roughness"].default_value
            if r < 0.3:  # marble, polished stone
                set_in(bsdf, "Coat Weight", 0.35)
                set_in(bsdf, "Coat Roughness", 0.04)
        elif key in FABRICS:
            set_in(bsdf, "Sheen Weight", 0.6 if key == "velvet" else 0.35)
            set_in(bsdf, "Sheen Roughness", 0.4)
            set_in(bsdf, "Roughness", 0.92)
            add_bump(mat, bsdf, 0.25, 0.002)
        elif key in ("curtain", "sheer"):
            set_in(bsdf, "Roughness", 1.0)
            set_in(bsdf, "Sheen Weight", 0.3)
            set_in(bsdf, "Transmission Weight", 0.35 if key == "curtain" else 0.6)
            set_in(bsdf, "Subsurface Weight", 0.1)
        elif key == "legs" and bsdf.inputs["Metallic"].default_value > 0.5:
            pass  # brass or black metal legs
        elif key in WOODS:
            add_wood_grain(mat, bsdf)
        elif key in ("cabinet",):
            set_in(bsdf, "Roughness", 0.42)
            add_bump(mat, bsdf, 0.02, 0.001)
        elif key == "counter":
            set_in(bsdf, "Coat Weight", 0.5)
            set_in(bsdf, "Coat Roughness", 0.05)
        elif key == "ceramic":
            set_in(bsdf, "Roughness", 0.05)
            set_in(bsdf, "Coat Weight", 0.6)
        elif key in ("metal", "chrome", "brass", "rail"):
            set_in(bsdf, "Metallic", 1.0)
        elif key == "screen":
            set_in(bsdf, "Roughness", 0.04)
            set_in(bsdf, "Coat Weight", 1.0)
        elif key in ("leaf", "leafDark"):
            set_in(bsdf, "Subsurface Weight", 0.25)
            set_in(bsdf, "Roughness", 0.55)
        # Glass-like transparency from the viewer is not needed elsewhere.
        if key not in ("sheer", "glass"):
            set_in(bsdf, "Alpha", 1.0)


# ---------------------------------------------------------------- light

EXPOSURE = {"morning": 0.9, "golden": 0.55, "evening": 0.9, "night": 1.0, "moody": 0.15}


def setup_world_and_sun(job):
    mood = job.get("mood", {})
    sun = mood.get("sun", {})
    el = float(sun.get("elevation", 0.8))
    az = float(sun.get("azimuth", 0.0))
    intensity = float(sun.get("intensity", 2.0))
    mid = mood.get("id", "morning")

    world = bpy.data.worlds.new("Sky")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes["Background"]
    if mid == "night":
        bg.inputs["Color"].default_value = (*hex_rgb("#1b2333"), 1)
        bg.inputs["Strength"].default_value = 0.6
    else:
        sky = nt.nodes.new("ShaderNodeTexSky")
        sky.sky_type = "MULTIPLE_SCATTERING"
        sky.sun_disc = False
        sky.sun_elevation = max(0.03, el)
        sky.sun_rotation = math.atan2(math.sin(az), math.cos(az))
        sky.altitude = 50
        sky.air_density = 1.0
        sky.aerosol_density = 1.6  # a little haze, like a city
        nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
        bg.inputs["Strength"].default_value = {"golden": 0.35, "evening": 0.12, "moody": 0.25}.get(mid, 0.45)

    if not job.get("camera", {}).get("walk"):
        # Dollhouse views: a soft studio backdrop for the camera; the sky still lights the home.
        out = next(n for n in nt.nodes if n.type == "OUTPUT_WORLD")
        studio = nt.nodes.new("ShaderNodeBackground")
        dark = mid in ("evening", "night", "moody")
        studio.inputs["Color"].default_value = (*hex_rgb("#2e2925" if dark else "#efe9e1"), 1)
        studio.inputs["Strength"].default_value = 1.0
        path = nt.nodes.new("ShaderNodeLightPath")
        mix = nt.nodes.new("ShaderNodeMixShader")
        nt.links.new(path.outputs["Is Camera Ray"], mix.inputs["Fac"])
        nt.links.new(bg.outputs["Background"], mix.inputs[1])
        nt.links.new(studio.outputs["Background"], mix.inputs[2])
        nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])

    # The sun: same direction as in the 3D viewer.
    d = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el))).normalized()
    sd = bpy.data.lights.new("Sun", "SUN")
    sd.energy = intensity * (1.6 if mid != "night" else 0.8)
    sd.color = hex_rgb(sun.get("color", "#fff6ea"))
    sd.angle = math.radians(1.2)
    so = bpy.data.objects.new("Sun", sd)
    so.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(so)


def add_lamps(job):
    level = float(job.get("mood", {}).get("lamps", 0))
    if job.get("camera", {}).get("walk"):
        # Interior photographers add a little soft light even by day, so rooms away from the window aren't black.
        level = max(level, 0.12)
    if level <= 0.01:
        return
    for i, l in enumerate(job.get("lamps", [])):
        ld = bpy.data.lights.new(f"Lamp{i}", "POINT")
        ld.energy = 85.0 * level
        ld.shadow_soft_size = 0.25
        ld.color = hex_rgb("#ffcf96")
        lo = bpy.data.objects.new(f"Lamp{i}", ld)
        lo.location = v3(l["p"])
        bpy.context.scene.collection.objects.link(lo)


# ---------------------------------------------------------------- camera


def setup_camera(job, width, height):
    cam = job["camera"]
    p, t = v3(cam["p"]), v3(cam["t"])
    fov_y = math.radians(float(cam.get("fov", 60)))
    cd = bpy.data.cameras.new("Cam")
    co = bpy.data.objects.new("Cam", cd)
    bpy.context.scene.collection.objects.link(co)
    bpy.context.scene.camera = co
    co.location = p
    aspect = width / height
    cd.sensor_fit = "VERTICAL"
    cd.angle_y = fov_y
    cd.clip_start = 0.03
    cd.clip_end = 400
    look = t - p
    horiz = math.hypot(look.x, look.y)
    pitch = math.atan2(look.z, horiz) if horiz > 1e-6 else 0
    if cam.get("walk") and abs(pitch) < math.radians(28) and horiz > 1e-6:
        # Two-point perspective (straight verticals, like architectural photography): level camera + lens shift.
        level = Vector((look.x, look.y, 0))
        co.rotation_euler = level.to_track_quat("-Z", "Y").to_euler()
        tan_x = math.tan(fov_y / 2) * aspect
        cd.shift_y = math.tan(pitch) / (2 * tan_x)
    else:
        co.rotation_euler = look.to_track_quat("-Z", "Y").to_euler()


# ---------------------------------------------------------------- render


def use_gpu():
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
    except Exception:
        return None
    for kind in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            devs = [d for d in prefs.devices if d.type == kind]
            if devs:
                for d in prefs.devices:
                    d.use = d.type == kind
                return kind
        except Exception:
            continue
    return None


# How bright the middle tones of an indoor picture should be, per mood (0.18 = a normal photo).
BRIGHTNESS = {"morning": 0.27, "golden": 0.21, "evening": 0.15, "night": 0.10, "moody": 0.085}


# Colour temperature the camera is set to: lower takes more of the orange out of lamp light.
WHITE = {"morning": 4700, "golden": 5600, "evening": 4600, "night": 4700, "moody": 4700}


def meter(sc, target):
    """Takes a tiny test picture and returns the exposure that makes it look right, like a camera's light meter."""
    r = sc.render
    keep = (r.resolution_percentage, sc.cycles.samples, r.filepath, r.image_settings.file_format)
    path = os.path.join(tempfile.mkdtemp(), "meter.exr")
    try:
        r.resolution_percentage = max(5, round(240 / r.resolution_x * 100))
        sc.cycles.samples = 48
        r.image_settings.file_format = "OPEN_EXR"
        r.filepath = path
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(path)
        px = np.empty(len(img.pixels), dtype=np.float32)
        img.pixels.foreach_get(px)
        lum = px.reshape(-1, img.channels)[:, :3] @ np.array([0.2126, 0.7152, 0.0722])
        # Ignore the brightest part (windows, lamps) and the deepest shadows.
        lum = np.sort(lum)[int(len(lum) * 0.08) : int(len(lum) * 0.88)]
        middle = float(np.exp(np.log(np.maximum(lum, 1e-5)).mean()))
        return max(-9.0, min(9.0, math.log2(target / max(middle, 1e-5))))
    finally:
        r.resolution_percentage, sc.cycles.samples, r.filepath, r.image_settings.file_format = keep


def render(job, out):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    gpu = use_gpu()
    sc.cycles.device = "GPU" if gpu else "CPU"
    width, height = int(job.get("width", 1280)), int(job.get("height", 720))
    sc.render.resolution_x, sc.render.resolution_y = width, height
    sc.render.resolution_percentage = 100
    sc.cycles.samples = int(job.get("samples", 128))
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.015
    sc.cycles.use_denoising = True
    sc.cycles.denoiser = "OPTIX" if gpu == "OPTIX" else "OPENIMAGEDENOISE"
    try:
        sc.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    except Exception:
        pass
    sc.cycles.max_bounces = 10
    sc.cycles.diffuse_bounces = 5
    sc.cycles.glossy_bounces = 4
    sc.cycles.transmission_bounces = 8
    sc.cycles.transparent_max_bounces = 16
    sc.cycles.caustics_reflective = False
    sc.cycles.caustics_refractive = False
    sc.cycles.sample_clamp_indirect = 8.0
    sc.cycles.blur_glossy = 1.0
    try:
        sc.cycles.use_light_tree = True
    except Exception:
        pass
    sc.view_settings.view_transform = "AgX"
    try:
        sc.view_settings.look = "Medium High Contrast"
    except Exception:
        pass
    mid = job.get("mood", {}).get("id", "morning")
    walk = job.get("camera", {}).get("walk", False)
    sc.view_settings.exposure = EXPOSURE.get(mid, 0.5) + (0.6 if walk else -0.4)
    setup_camera(job, width, height)
    if walk:
        try:
            sc.view_settings.use_white_balance = True
            sc.view_settings.white_balance_temperature = WHITE.get(mid, 5000)
        except Exception:
            pass
        try:
            sc.view_settings.exposure = meter(sc, BRIGHTNESS.get(mid, 0.18))
            print(f"ZK_EXPOSURE {sc.view_settings.exposure:.2f}", flush=True)
        except Exception as e:  # noqa: BLE001
            print(f"ZK_EXPOSURE fixed: {e}", flush=True)
    sc.render.image_settings.file_format = "JPEG"
    sc.render.image_settings.quality = 92
    sc.render.filepath = os.path.abspath(out)
    bpy.ops.render.render(write_still=True)
    return gpu


def main(job_path, glb_path, out_path):
    t0 = time.time()
    with open(job_path) as f:
        job = json.load(f)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb_path)
    for o in list(bpy.data.objects):
        if o.type in ("LIGHT", "CAMERA"):
            bpy.data.objects.remove(o, do_unlink=True)
    upgrade_materials(job)
    library.apply(job)
    setup_world_and_sun(job)
    add_lamps(job)
    gpu = render(job, out_path)
    print(f"ZK_DONE {time.time() - t0:.1f}s gpu={gpu}", flush=True)


if __name__ == "__main__":
    argv = sys.argv
    args = argv[argv.index("--") + 1 :] if "--" in argv else argv[1:]
    if len(args) != 3:
        print("usage: render_job.py job.json scene.glb out.jpg", file=sys.stderr)
        sys.exit(2)
    main(*args)
