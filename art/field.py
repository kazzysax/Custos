"""Renders the wildflower valley behind the landing page.

Run: blender -b --factory-startup --python-exit-code 1 -P art/field.py -- [fast]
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
    near = 0.35 * np.sin(x * 0.10 + 0.6) + 0.22 * np.sin(y * 0.16 + x * 0.05) + 0.012 * x
    dip = -5.5 * (1 / (1 + np.exp(-(y - 46) / 7)))
    hills = (
        20 * bump(x, y, 60, 118, 50, 17, 0.62) + 15 * bump(x, y, -52, 122, 52, 17, -0.42) + 27 * bump(x, y, 8, 196, 78, 24, 0.40)
        + 34 * bump(x, y, -112, 236, 86, 28, -0.34) + 38 * bump(x, y, 134, 276, 100, 34, 0.36) + 46 * bump(x, y, -8, 356, 150, 40, -0.16)
        + 58 * bump(x, y, -200, 446, 160, 48, 0.12) + 60 * bump(x, y, 200, 468, 170, 50, -0.14)
    )
    folds = 0.7 * np.sin(x * 0.055 + y * 0.028) * (1 / (1 + np.exp(-(y - 90) / 14)))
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
    stretch.inputs["Scale"].default_value = (0.012, 0.045, 0.05)
    l.new(where.outputs["Position"], stretch.inputs[0])
    drift = n.new("ShaderNodeTexNoise")
    drift.inputs["Scale"].default_value, drift.inputs["Detail"].default_value = 1.6, 9
    l.new(stretch.outputs[0], drift.inputs[0])
    colors = ramp(n, [(0.30, "#5560b8"), (0.40, "#8a6cc0"), (0.47, "#6d8a48"), (0.53, "#c9a052"), (0.60, "#d8b25e"), (0.68, "#c78ab4"), (0.78, "#7d74c8")])
    l.new(drift.outputs["Fac"], colors.inputs[0])
    speck = n.new("ShaderNodeTexNoise")
    speck.inputs["Scale"].default_value, speck.inputs["Detail"].default_value = 1.1, 12
    speck.inputs["Roughness"].default_value = 0.8
    l.new(where.outputs["Position"], speck.inputs[0])
    speckle = ramp(n, [(0.36, "#5a5a5a"), (0.64, "#ffffff")])
    l.new(speck.outputs["Fac"], speckle.inputs[0])
    mix = n.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.75
    l.new(colors.outputs[0], mix.inputs[6])
    l.new(speckle.outputs[0], mix.inputs[7])
    # Atmosphere: far ridges melt into warm lilac haze.
    view = n.new("ShaderNodeCameraData")
    far = n.new("ShaderNodeMapRange")
    far.inputs["From Min"].default_value, far.inputs["From Max"].default_value = 140, 640
    far.inputs["To Max"].default_value = 0.6
    l.new(view.outputs["View Distance"], far.inputs[0])
    haze = n.new("ShaderNodeEmission")
    haze.inputs[0].default_value, haze.inputs[1].default_value = lin("#c9a3c4"), 0.75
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
    value.inputs["To Min"].default_value, value.inputs["To Max"].default_value = 0.7, 1.35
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


GREEN = petal_material("green", "#4f7a3c", 0.35)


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


def bluebell(color):
    """A spike of small blossoms, the plant that makes the valley blue."""
    verts, faces, slots = [], [], []
    top, lean = random.uniform(0.34, 0.46), (random.uniform(-0.05, 0.05), random.uniform(-0.05, 0.05))
    add_stem(verts, faces, slots, top, lean)
    for ring in range(7):
        t = 0.45 + 0.55 * ring / 6
        centre = (lean[0] * t * t, lean[1] * t * t, top * t)
        size = 0.062 * (1.15 - 0.75 * ring / 6)
        for k in range(5):
            add_petal(verts, faces, slots, centre, k * 1.2566 + ring * 0.7, 0.35, size, size * 0.42, 1)
    for k in range(5):
        add_petal(verts, faces, slots, (0, 0, 0.02), k * 1.2566 + 0.4, 0.95, 0.24, 0.016, 0)
    return make_mesh("bell", verts, faces, slots, [GREEN, color])


def daisy(color, heart):
    verts, faces, slots = [], [], []
    for _ in range(3):
        top, lean = random.uniform(0.3, 0.5), (random.uniform(-0.14, 0.14), random.uniform(-0.14, 0.14))
        add_stem(verts, faces, slots, top, lean)
        centre = (lean[0], lean[1], top)
        for k in range(8):
            add_petal(verts, faces, slots, centre, k * 0.785, 0.45, 0.062, 0.022, 1)
        for k in range(5):
            add_petal(verts, faces, slots, (centre[0], centre[1], centre[2] + 0.006), k * 1.2566, 0.7, 0.02, 0.011, 2)
    return make_mesh("daisy", verts, faces, slots, [GREEN, color, heart])


def tuft():
    verts, faces, slots = [], [], []
    for _ in range(11):
        add_petal(verts, faces, slots, (random.uniform(-0.05, 0.05), random.uniform(-0.05, 0.05), 0), random.uniform(0, 6.283), random.uniform(1.0, 1.45), random.uniform(0.28, 0.48), 0.009, 0)
    return make_mesh("tuft", verts, faces, slots, [GREEN])


blue, royal = petal_material("blue", "#6c7cff", 0.45), petal_material("royal", "#4c5cf4", 0.45)
violet, lilac = petal_material("violet", "#9a78f5", 0.45), petal_material("lilac", "#c3aaff", 0.5)
pink, rose, gold = petal_material("pink", "#ffa6dc", 0.45), petal_material("rose", "#ff7cc8", 0.45), petal_material("gold", "#ffd668", 0.3)
KINDS = [
    ("royal", [bluebell(royal) for _ in range(3)], 0.22), ("blue", [bluebell(blue) for _ in range(3)], 0.30),
    ("violet", [bluebell(violet) for _ in range(2)], 0.17), ("lilac", [bluebell(lilac)], 0.12),
    ("pink", [daisy(pink, gold), daisy(rose, gold)], 0.10), ("tuft", [tuft(), tuft()], 0.12),
]
plants = bpy.data.collections.new("plants")
flat, weights = [], []
for _, variants, share in KINDS:
    for obj in variants:
        obj.name = f"p{len(flat):02d}"
        plants.objects.link(obj)
        flat.append(obj)
        weights.append(share / len(variants))

CAMERA = (0.0, -4.2, 2.35)


def scatter(count, near, far, half_angle, scale):
    """Points spread so the picture is filled evenly: dense up close, thinner where plants overlap."""
    y = near * (far / near) ** rng.random(count)
    x = (rng.random(count) * 2 - 1) * (y * math.tan(half_angle) + 1.6)
    y = y + CAMERA[1]
    patch = np.sin(x * 0.9 + y * 0.35) + np.sin(x * 0.31 - y * 0.8 + 2) + np.sin(x * 0.12 + y * 0.21 + 4)
    kind = rng.choice(len(flat), count, p=np.array(weights) / sum(weights))
    pinks = [i for i, obj in enumerate(flat) if 9 <= i <= 10]
    swap = np.isin(kind, pinks) & (rng.random(count) > 0.62 + 0.36 * np.clip(patch, -1, 1))
    kind[swap] = rng.integers(0, 6, swap.sum())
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

# ---- Light: a low golden sun from the right, raking across the ridges, under a soft evening sky. ----
sun = bpy.data.lights.new("sun", "SUN")
sun.energy, sun.color, sun.angle = 8.5, (1.0, 0.80, 0.56), 0.03
sun_obj = bpy.data.objects.new("sun", sun)
sun_obj.rotation_euler = Vector((-0.90, -0.12, -0.30)).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(sun_obj)

world = bpy.data.worlds.new("sky")
scene.world = world
world.use_nodes = True
n, l = world.node_tree.nodes, world.node_tree.links
coords = n.new("ShaderNodeTexCoord")
split = n.new("ShaderNodeSeparateXYZ")
l.new(coords.outputs["Generated"], split.inputs[0])
sky = ramp(n, [(0.0, "#ffc98f"), (0.05, "#f7b59c"), (0.13, "#cf9fc6"), (0.28, "#8a84c8"), (0.6, "#5a64b4")])
l.new(split.outputs["Z"], sky.inputs[0])
l.new(sky.outputs[0], n["Background"].inputs[0])
n["Background"].inputs[1].default_value = 1.15

camera = bpy.data.cameras.new("camera")
camera.lens, camera.clip_end = 32, 2000
camera.dof.use_dof, camera.dof.focus_distance, camera.dof.aperture_fstop = True, 8.5, 5.6
cam = bpy.data.objects.new("camera", camera)
cam.location = (CAMERA[0], CAMERA[1], CAMERA[2] + float(height(0, CAMERA[1])))
cam.rotation_euler = (math.radians(83), 0, 0)
scene.collection.objects.link(cam)
scene.camera = cam

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 20 if FAST else 48
scene.cycles.use_adaptive_sampling = True
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 5
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Punchy"
scene.view_settings.exposure = 1.05
scene.render.resolution_x = 960 if FAST else 2080
scene.render.resolution_y = 540 if FAST else 1170
scene.render.image_settings.file_format = "PNG"
scene.render.filepath = os.path.join(HERE, "..", "work", "field-fast.png" if FAST else "field.png")
bpy.ops.render.render(write_still=True)
print("RENDERED", scene.render.filepath)
