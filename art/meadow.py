"""Renders the landing page picture: the crew standing neck-deep in a wildflower meadow.

Run node art/export-crew.mjs first, then: blender -b --factory-startup --python-exit-code 1 -P art/meadow.py -- [fast]
"""
import math
import os
import random
import sys

import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
FAST = "fast" in sys.argv
random.seed(11)
rng = np.random.default_rng(11)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def lin(value):
    value = value.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(value[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1)


# ---- Land: a flower meadow that dips, then long smooth ridges rolling away. y runs into the distance. ----
def bump(x, y, cx, cy, sx, sy, turn=0.0):
    c, s = math.cos(turn), math.sin(turn)
    u, v = (x - cx) * c + (y - cy) * s, -(x - cx) * s + (y - cy) * c
    return np.exp(-((u / sx) ** 2) - (v / sy) ** 2)


def height(x, y):
    x, y = np.asarray(x, float), np.asarray(y, float)
    near = 0.16 * np.sin(x * 0.22 + 0.6) + 0.14 * np.sin(y * 0.3 + x * 0.12) - 0.035 * x
    dip = -9 * (1 / (1 + np.exp(-(y - 34 + 0.35 * x) / 6)))
    hills = (
        15 * bump(x, y, 62, 112, 62, 20, 0.5) + 12 * bump(x, y, -66, 128, 66, 20, -0.34) + 20 * bump(x, y, 6, 196, 92, 27, 0.26)
        + 24 * bump(x, y, -128, 250, 100, 32, -0.26) + 28 * bump(x, y, 140, 290, 118, 38, 0.24) + 31 * bump(x, y, -10, 380, 170, 46, -0.1)
        + 36 * bump(x, y, -210, 470, 180, 54, 0.1) + 38 * bump(x, y, 210, 490, 190, 56, -0.1)
    )
    folds = 1.1 * np.sin(x * 0.05 + y * 0.035) * (1 / (1 + np.exp(-(y - 80) / 14)))
    return near + dip + hills + folds


def grid(name, xs, ys):
    gx, gy = np.meshgrid(xs, ys)
    verts = np.column_stack([gx.ravel(), gy.ravel(), height(gx, gy).ravel()])
    w = len(xs)
    faces = [(r * w + c, r * w + c + 1, (r + 1) * w + c + 1, (r + 1) * w + c) for r in range(len(ys) - 1) for c in range(w - 1)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts.tolist(), [], faces)
    mesh.polygons.foreach_set("use_smooth", [True] * len(faces))
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


def ramp(nodes, stops):
    node = nodes.new("ShaderNodeValToRGB")
    while len(node.color_ramp.elements) < len(stops):
        node.color_ramp.elements.new(0.5)
    for element, (at, color) in zip(node.color_ramp.elements, stops):
        element.position, element.color = at, lin(color)
    return node


def land_material():
    m = bpy.data.materials.new("land")
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    bsdf = n["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.95
    bsdf.inputs["Sheen Weight"].default_value = 0.0
    where = n.new("ShaderNodeNewGeometry")
    # Broad colour drifts, stretched sideways the way flowers follow the slope.
    stretch = n.new("ShaderNodeMapping")
    stretch.inputs["Scale"].default_value = (0.006, 0.05, 0.12)
    l.new(where.outputs["Position"], stretch.inputs[0])
    drift = n.new("ShaderNodeTexNoise")
    drift.inputs["Scale"].default_value, drift.inputs["Detail"].default_value = 1.0, 4
    l.new(stretch.outputs[0], drift.inputs[0])
    colors = ramp(n, [(0.28, "#3f58b8"), (0.40, "#6672cc"), (0.48, "#8b7cc6"), (0.55, "#7f9468"), (0.63, "#d8bd80"), (0.76, "#6f7ccc")])
    l.new(drift.outputs["Fac"], colors.inputs[0])
    speck = n.new("ShaderNodeTexNoise")
    speck.inputs["Scale"].default_value, speck.inputs["Detail"].default_value = 1.1, 12
    speck.inputs["Roughness"].default_value = 0.8
    l.new(where.outputs["Position"], speck.inputs[0])
    speckle = ramp(n, [(0.30, "#a4a4a4"), (0.64, "#ffffff")])
    l.new(speck.outputs["Fac"], speckle.inputs[0])
    mix = n.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.75
    l.new(colors.outputs[0], mix.inputs[6])
    l.new(speckle.outputs[0], mix.inputs[7])
    # Atmosphere: far ridges melt into warm lilac haze.
    view = n.new("ShaderNodeCameraData")
    far = n.new("ShaderNodeMapRange")
    far.inputs["From Min"].default_value, far.inputs["From Max"].default_value = 90, 640
    far.inputs["To Max"].default_value = 0.72
    l.new(view.outputs["View Distance"], far.inputs[0])
    haze = n.new("ShaderNodeEmission")
    haze.inputs[0].default_value, haze.inputs[1].default_value = lin("#d9dcf0"), 0.95
    blend = n.new("ShaderNodeMixShader")
    l.new(mix.outputs[2], bsdf.inputs["Base Color"])
    l.new(far.outputs[0], blend.inputs[0])
    l.new(bsdf.outputs[0], blend.inputs[1])
    l.new(haze.outputs[0], blend.inputs[2])
    l.new(blend.outputs[0], n["Material Output"].inputs[0])
    return m


def soil_material():
    m = bpy.data.materials.new("soil")
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = lin("#2c3f2a")
    m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 1
    return m


far_land = grid("far", np.linspace(-420, 420, 320), np.concatenate([np.linspace(44, 200, 200), np.linspace(202, 620, 160)]))
far_land.data.materials.append(land_material())
meadow = grid("meadow", np.linspace(-70, 70, 260), np.linspace(-6, 62, 160))
meadow.data.materials.append(soil_material())


# ---- Flowers: a few small plants, instanced many thousands of times. ----
def petal_material(name, color, glow):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    bsdf = n["Principled BSDF"]
    info = n.new("ShaderNodeObjectInfo")
    tint = n.new("ShaderNodeHueSaturation")
    tint.inputs["Color"].default_value = lin(color)
    spread = n.new("ShaderNodeMapRange")
    spread.inputs["To Min"].default_value, spread.inputs["To Max"].default_value = 0.475, 0.535
    l.new(info.outputs["Random"], spread.inputs[0])
    l.new(spread.outputs[0], tint.inputs["Hue"])
    value = n.new("ShaderNodeMapRange")
    value.inputs["To Min"].default_value, value.inputs["To Max"].default_value = 0.55, 1.2
    l.new(info.outputs["Random"], value.inputs[0])
    l.new(value.outputs[0], tint.inputs["Value"])
    l.new(tint.outputs[0], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.7
    # Thin petals let the low sun through.
    shine = n.new("ShaderNodeBsdfTranslucent")
    l.new(tint.outputs[0], shine.inputs[0])
    blend = n.new("ShaderNodeMixShader")
    blend.inputs[0].default_value = glow
    l.new(bsdf.outputs[0], blend.inputs[1])
    l.new(shine.outputs[0], blend.inputs[2])
    l.new(blend.outputs[0], n["Material Output"].inputs[0])
    return m


GREEN = petal_material("green", "#6b8f4e", 0.4)
TIP = petal_material("tip", "#a9b8ff", 0.35)


def make_mesh(name, verts, faces, slots, materials):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    for m in materials:
        mesh.materials.append(m)
    mesh.polygons.foreach_set("material_index", slots)
    obj = bpy.data.objects.new(name, mesh)
    return obj


def add_petal(verts, faces, slots, centre, turn, tilt, length, width, slot):
    c, s = math.cos(turn), math.sin(turn)
    base = len(verts)
    for along, side in [(0, 0), (0.55, -1), (1, -0.35), (1, 0.35), (0.55, 1)]:
        r, h = along * length * math.cos(tilt), along * length * math.sin(tilt) - 0.25 * length * along * along
        verts.append((centre[0] + r * c - side * width * s, centre[1] + r * s + side * width * c, centre[2] + h))
    faces.append((base, base + 1, base + 2, base + 3, base + 4))
    slots.append(slot)


def add_stem(verts, faces, slots, top, lean, radius=0.006):
    base = len(verts)
    for t in (0, 0.5, 1):
        for k in range(3):
            a = k * 2.094
            verts.append((lean[0] * t * t + radius * math.cos(a), lean[1] * t * t + radius * math.sin(a), top * t))
    for ring in range(2):
        for k in range(3):
            a, b = base + ring * 3 + k, base + ring * 3 + (k + 1) % 3
            faces.append((a, b, b + 3, a + 3))
            slots.append(0)


def add_bud(verts, faces, slots, centre, size, slot):
    base = len(verts)
    for dx, dy, dz in [(1, 0, 0), (0, 1, 0), (-1, 0, 0), (0, -1, 0), (0, 0, 1.25), (0, 0, -1)]:
        verts.append((centre[0] + dx * size, centre[1] + dy * size, centre[2] + dz * size))
    for k in range(4):
        faces.extend([(base + k, base + (k + 1) % 4, base + 4), (base + (k + 1) % 4, base + k, base + 5)])
        slots.extend([slot, slot])


def bluebell(color):
    """A spike of small blossoms, the plant that makes the valley blue."""
    verts, faces, slots = [], [], []
    top, lean = random.uniform(0.34, 0.46), (random.uniform(-0.05, 0.05), random.uniform(-0.05, 0.05))
    add_stem(verts, faces, slots, top, lean)
    rings = random.choice((8, 9, 10))
    for ring in range(rings):
        t = 0.5 + 0.5 * ring / (rings - 1)
        reach = 0.034 * (1.1 - 0.85 * ring / (rings - 1))
        for k in range(6 if ring < rings - 3 else 3):
            a = k * 1.0472 + ring * 0.52 + random.uniform(-0.2, 0.2)
            centre = (lean[0] * t * t + reach * math.cos(a), lean[1] * t * t + reach * math.sin(a), top * t + random.uniform(-0.006, 0.006))
            add_bud(verts, faces, slots, centre, random.uniform(0.012, 0.017) * (1.1 - 0.35 * ring / rings), 2 if ring >= rings - 2 else 1)
    for k in range(5):
        add_petal(verts, faces, slots, (0, 0, 0.02), k * 1.2566 + 0.4, 0.95, 0.24, 0.016, 0)
    return make_mesh("bell", verts, faces, slots, [GREEN, color, TIP])


def daisy(color, heart):
    verts, faces, slots = [], [], []
    for _ in range(3):
        top, lean = random.uniform(0.3, 0.5), (random.uniform(-0.14, 0.14), random.uniform(-0.14, 0.14))
        add_stem(verts, faces, slots, top, lean)
        centre = (lean[0], lean[1], top)
        for k in range(8):
            add_petal(verts, faces, slots, centre, k * 0.785, 0.95, 0.040, 0.013, 1)
        for k in range(5):
            add_petal(verts, faces, slots, (centre[0], centre[1], centre[2] + 0.006), k * 1.2566, 0.7, 0.02, 0.011, 2)
    return make_mesh("daisy", verts, faces, slots, [GREEN, color, heart])


def tuft():
    verts, faces, slots = [], [], []
    for _ in range(11):
        add_petal(verts, faces, slots, (random.uniform(-0.05, 0.05), random.uniform(-0.05, 0.05), 0), random.uniform(0, 6.283), random.uniform(1.0, 1.45), random.uniform(0.28, 0.48), 0.009, 0)
    return make_mesh("tuft", verts, faces, slots, [GREEN])


blue, royal = petal_material("blue", "#3f62f0", 0.45), petal_material("royal", "#2440d8", 0.45)
violet, lilac = petal_material("violet", "#6a58e6", 0.45), petal_material("lilac", "#9a92f6", 0.5)
pink, rose, gold = petal_material("pink", "#f59ac8", 0.45), petal_material("rose", "#ee6fb0", 0.45), petal_material("gold", "#ffd668", 0.3)
KINDS = [
    ("royal", [bluebell(royal) for _ in range(3)], 0.24), ("blue", [bluebell(blue) for _ in range(3)], 0.30),
    ("violet", [bluebell(violet) for _ in range(2)], 0.17), ("lilac", [bluebell(lilac)], 0.12),
    ("pink", [daisy(pink, gold), daisy(rose, gold)], 0.10), ("tuft", [tuft(), tuft()], 0.20),
]
plants = bpy.data.collections.new("plants")
flat, weights = [], []
for _, variants, share in KINDS:
    for obj in variants:
        obj.name = f"p{len(flat):02d}"
        plants.objects.link(obj)
        flat.append(obj)
        weights.append(share / len(variants))

CAMERA = (0.0, -4.2, 1.75)

# Who stands where: x, y, size, turn towards the camera, and how far the body is below the flower tops.
CREW = {
    "foreman": (-2.35, 1.9, 0.74, 0.30), "scout": (-0.95, 4.3, 0.74, 0.25), "scribe": (-2.75, 5.8, 0.76, 0.45), "engineer": (0.15, 1.0, 0.72, -0.08),
    "qa": (2.35, 3.7, 0.74, -0.25), "detective": (1.35, 6.4, 0.80, -0.15), "reviewer": (2.1, 1.0, 0.72, -0.38),
}
CHIN = {"foreman": 0.98, "scout": 0.70, "qa": 0.86, "detective": 1.02, "engineer": 0.66, "reviewer": 0.84, "scribe": 1.10}
TOPS = 0.40


def scatter(count, near, far, half_angle, scale):
    """Points spread so the picture is filled evenly: dense up close, thinner where plants overlap."""
    y = near * (far / near) ** rng.random(count)
    x = (rng.random(count) * 2 - 1) * (y * math.tan(half_angle) + 1.6)
    y = y + CAMERA[1]
    clear = np.ones(count, bool)
    for cx, cy, scale_, _ in CREW.values():
        clear &= np.hypot(x - cx, y - cy) > 0.60 * scale_
    x, y = x[clear], y[clear]
    count = len(x)
    # Low green hollows wander through the blue, as they do in a real meadow.
    bare = np.sin(x * 0.7 - y * 0.9 + 1) + np.sin(x * 1.3 + y * 0.45 + 3) + 0.8 * np.sin(x * 0.25 + y * 1.6)
    patch = np.sin(x * 0.9 + y * 0.35) + np.sin(x * 0.31 - y * 0.8 + 2) + np.sin(x * 0.12 + y * 0.21 + 4)
    kind = rng.choice(len(flat), count, p=np.array(weights) / sum(weights))
    pinks = [i for i, obj in enumerate(flat) if 9 <= i <= 10]
    swap = np.isin(kind, pinks) & (rng.random(count) > 0.62 + 0.36 * np.clip(patch, -1, 1))
    kind[swap] = rng.integers(0, 6, swap.sum())
    tufts = [i for i, obj in enumerate(flat) if i >= 11]
    green = (bare > 0.95) & (rng.random(count) < 0.72)
    kind[green] = rng.choice(tufts, green.sum())
    size = scale * (0.75 + 0.55 * rng.random(count)) * (1 + 0.010 * np.clip(y, 0, 60))
    size[np.isin(kind, pinks)] *= 0.85
    return np.column_stack([x, y, height(x, y) - 0.01]), kind, size


def instances(name, points, kind, size):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points.tolist(), [], [])
    mesh.attributes.new("kind", "INT", "POINT").data.foreach_set("value", kind.astype(np.int32))
    mesh.attributes.new("size", "FLOAT", "POINT").data.foreach_set("value", size.astype(np.float32))
    turn = np.column_stack([rng.normal(0, 0.10, len(points)), rng.normal(0.05, 0.10, len(points)), rng.random(len(points)) * 6.283])
    mesh.attributes.new("turn", "FLOAT_VECTOR", "POINT").data.foreach_set("vector", turn.astype(np.float32).ravel())
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    tree = bpy.data.node_groups.new(name, "GeometryNodeTree")
    tree.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    tree.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    n, l = tree.nodes, tree.links
    start, end = n.new("NodeGroupInput"), n.new("NodeGroupOutput")
    source = n.new("GeometryNodeCollectionInfo")
    source.inputs["Collection"].default_value = plants
    source.inputs["Separate Children"].default_value = True
    source.inputs["Reset Children"].default_value = True
    place = n.new("GeometryNodeInstanceOnPoints")
    place.inputs["Pick Instance"].default_value = True

    def named(attribute, kind_name):
        node = n.new("GeometryNodeInputNamedAttribute")
        node.data_type = kind_name
        node.inputs["Name"].default_value = attribute
        return next(s for s in node.outputs if s.enabled and s.name == "Attribute")

    turn_node = n.new("FunctionNodeEulerToRotation")
    l.new(named("turn", "FLOAT_VECTOR"), turn_node.inputs[0])
    l.new(start.outputs[0], place.inputs["Points"])
    l.new(source.outputs[0], place.inputs["Instance"])
    l.new(named("kind", "INT"), place.inputs["Instance Index"])
    l.new(turn_node.outputs[0], place.inputs["Rotation"])
    l.new(named("size", "FLOAT"), place.inputs["Scale"])
    l.new(place.outputs[0], end.inputs[0])
    obj.modifiers.new("scatter", "NODES").node_group = tree


amount = 0.45 if FAST else 1.0
instances("flowers", *scatter(int(330000 * amount), 1.7, 62, 0.66, 1.0))

# ---- The crew: the same figures as in the studio, sunk to the chin in flowers. ----
for name, (cx, cy, size, turn) in CREW.items():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, "..", "work", "glb", name + ".glb"))
    holder = bpy.data.objects.new(name, None)
    scene.collection.objects.link(holder)
    for obj in set(bpy.data.objects) - before - {holder}:
        if obj.parent is None:
            obj.parent = holder
    holder.location = (cx, cy, float(height(cx, cy)) + TOPS - CHIN[name] * size)
    holder.rotation_euler = (0, 0, turn + math.atan2(cx - CAMERA[0], cy - CAMERA[1]) * -0.6)
    holder.scale = (size, size, size)

# ---- Light: a low golden sun from the right, raking across the ridges, under a soft evening sky. ----
sun = bpy.data.lights.new("sun", "SUN")
sun.energy, sun.color, sun.angle = 7.4, (1.0, 0.79, 0.52), 0.04
sun_obj = bpy.data.objects.new("sun", sun)
sun_obj.rotation_euler = Vector((-0.90, 0.16, -0.33)).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(sun_obj)

world = bpy.data.worlds.new("sky")
scene.world = world
world.use_nodes = True
n, l = world.node_tree.nodes, world.node_tree.links
coords = n.new("ShaderNodeTexCoord")
split = n.new("ShaderNodeSeparateXYZ")
l.new(coords.outputs["Generated"], split.inputs[0])
sky = ramp(n, [(0.0, "#fff1d6"), (0.10, "#fdf0d9"), (0.25, "#f3ecdf"), (0.45, "#d5e0f2"), (0.8, "#a9c0ea")])
l.new(split.outputs["Z"], sky.inputs[0])
l.new(sky.outputs[0], n["Background"].inputs[0])
# The camera sees a bright cream sky, while the land is lit more softly so the flowers keep their colour.
path, strength = n.new("ShaderNodeLightPath"), n.new("ShaderNodeMapRange")
strength.inputs["To Min"].default_value, strength.inputs["To Max"].default_value = 0.78, 2.6
l.new(path.outputs["Is Camera Ray"], strength.inputs[0])
l.new(strength.outputs[0], n["Background"].inputs[1])

camera = bpy.data.cameras.new("camera")
camera.lens, camera.clip_end = 34, 2000
camera.dof.use_dof, camera.dof.focus_distance, camera.dof.aperture_fstop = True, 6.4, 4.0
cam = bpy.data.objects.new("camera", camera)
cam.location = (CAMERA[0], CAMERA[1], CAMERA[2] + float(height(0, CAMERA[1])))
cam.rotation_euler = (math.radians(87.5), 0, 0)
scene.collection.objects.link(cam)
scene.camera = cam

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 20 if FAST else 40
scene.cycles.use_adaptive_sampling = True
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 5
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Punchy"
scene.view_settings.exposure = 0.72
scene.render.resolution_x = 960 if FAST else 2240
scene.render.resolution_y = 540 if FAST else 1260
scene.render.film_transparent = True
scene.render.image_settings.file_format, scene.render.image_settings.color_mode = "PNG", "RGBA"
scene.render.filepath = os.path.join(HERE, "..", "work", "meadow-fast.png" if FAST else "meadow.png")
from bpy_extras.object_utils import world_to_camera_view
bpy.context.view_layer.update()
for name, (cx, cy, size, _) in CREW.items():
    spot = world_to_camera_view(scene, cam, Vector((cx, cy, float(height(cx, cy)) + TOPS)))
    print("SPOT", name, round(spot.x * 100, 1), round((1 - spot.y) * 100, 1), round(spot.z, 2))
bpy.ops.render.render(write_still=True)
print("RENDERED", scene.render.filepath)
