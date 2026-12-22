"""Renders the Custos studio backdrop. The browser draws the crew on top with the same camera.

Coordinates here are the browser's: x right-front, z left-front, y up. P() converts to Blender's.
Run: blender -b --factory-startup --python-exit-code 1 -P art/room.py -- [fast]
"""
import json
import math
import os
import random
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
FAST = "fast" in sys.argv
random.seed(7)
VIEW = json.load(open(os.path.join(HERE, "..", "web", "view.json"), encoding="utf8"))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def P(x, y, z):
    return (x, -z, y)


def srgb(value):
    value = value.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(value[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1)


def mat(name, color, rough=0.6, metal=0.0, coat=0.0, emit=0.0, glass=0.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = srgb(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Transmission Weight"].default_value = glass
    if emit:
        b.inputs["Emission Color"].default_value = srgb(color)
        b.inputs["Emission Strength"].default_value = emit
    return m


CREAM = mat("cream", "#f3ece2", 0.55)
WALL = mat("wall", "#f1e9de", 0.85)
FLOOR = mat("floor", "#f2ebe1", 0.24, coat=0.25)
WHITE = mat("white", "#fbf8f3", 0.38, coat=0.2)
OAK = mat("oak", "#d9b587", 0.5)
INK = mat("ink", "#2b2a45", 0.4)
STEEL = mat("steel", "#c9ccd2", 0.24, metal=1.0)
CORK = mat("cork", "#cfa06d", 0.9)
LEAF = mat("leaf", "#4d9a55", 0.42)
LEAF2 = mat("leaf2", "#6fb35e", 0.42)
SOIL = mat("soil", "#4a372c", 0.95)
RUG = mat("rug", "#d9d2f2", 0.98)
THREAD = mat("thread", "#d9405c", 0.6)
PAPER = mat("paper", "#fffdf8", 0.75)
BRASS = mat("brass", "#d9a94e", 0.28, metal=1.0)
GLASS = mat("glass", "#f4fbff", 0.03, glass=1.0)


def finish(obj, material, bevel=0.0, segments=4):
    obj.data.materials.clear()
    obj.data.materials.append(material)
    if bevel:
        mod = obj.modifiers.new("bevel", "BEVEL")
        mod.width, mod.segments, mod.limit_method = bevel, segments, "ANGLE"
    for poly in obj.data.polygons:
        poly.use_smooth = True
    if bevel:
        normal = obj.modifiers.new("normals", "WEIGHTED_NORMAL")
        normal.keep_sharp = True
    return obj


def box(x0, x1, y0, y1, z0, z1, material, bevel=0.03):
    bpy.ops.mesh.primitive_cube_add(size=1, location=P((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    obj = bpy.context.object
    obj.scale = (x1 - x0, z1 - z0, y1 - y0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(obj, material, min(bevel, (x1 - x0) / 2.05, (y1 - y0) / 2.05, (z1 - z0) / 2.05))


def cylinder(x, z, y0, y1, r0, r1, material, bevel=0.02, vertices=64):
    bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=r0, radius2=r1, depth=y1 - y0, location=P(x, (y0 + y1) / 2, z))
    return finish(bpy.context.object, material, bevel)


def ball(x, y, z, r, material, squash=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=r, location=P(x, y, z))
    obj = bpy.context.object
    obj.scale = (squash[0], squash[2], squash[1])
    return finish(obj, material)


def tube(points, radius, material):
    curve = bpy.data.curves.new("tube", "CURVE")
    curve.dimensions, curve.bevel_depth, curve.bevel_resolution, curve.resolution_u = "3D", radius, 4, 16
    spline = curve.splines.new("BEZIER")
    spline.bezier_points.add(len(points) - 1)
    for target, point in zip(spline.bezier_points, points):
        target.co = P(*point)
        target.handle_left_type = target.handle_right_type = "AUTO"
    obj = bpy.data.objects.new("tube", curve)
    scene.collection.objects.link(obj)
    curve.materials.append(material)
    return obj


def leaf(x, y, z, length, width, turn, lift, material):
    """A blade that rises, then droops, with a crease down the middle."""
    rows, verts, faces = 14, [], []
    for i in range(rows + 1):
        t = i / rows
        out = length * (0.18 * t + 0.62 * t * t) * math.cos(lift)
        up = length * (t * math.sin(lift) + 0.25 * t - 0.42 * t ** 3)
        half = width * math.sin(math.pi * min(1, t * 0.93 + 0.07)) ** 0.75 * (1 - 0.25 * t)
        for side in (-1, 0, 1):
            sx, sz = side * half, out
            verts.append(P(x + sz * math.cos(turn) - sx * math.sin(turn), y + up + abs(side) * half * 0.28, z + sz * math.sin(turn) + sx * math.cos(turn)))
    for i in range(rows):
        for j in range(2):
            a = i * 3 + j
            faces.append((a, a + 1, a + 4, a + 3))
    mesh = bpy.data.meshes.new("leaf")
    mesh.from_pydata(verts, [], faces)
    obj = bpy.data.objects.new("leaf", mesh)
    scene.collection.objects.link(obj)
    finish(obj, material)
    obj.modifiers.new("thick", "SOLIDIFY").thickness = 0.012
    obj.modifiers.new("smooth", "SUBSURF").render_levels = 1


def plant(x, z, y, size, blades):
    cylinder(x, z, y, y + 0.42 * size, 0.2 * size, 0.27 * size, CREAM, 0.03 * size)
    cylinder(x, z, y + 0.40 * size, y + 0.425 * size, 0.23 * size, 0.23 * size, SOIL, 0)
    for i in range(blades):
        turn = i * 2.39996 + random.uniform(-0.2, 0.2)
        lift = 1.32 - 0.75 * (i / blades) + random.uniform(-0.08, 0.08)
        leaf(x, y + 0.4 * size, z, size * random.uniform(0.95, 1.3), size * 0.17, turn, lift, LEAF if i % 3 else LEAF2)


def books(x0, x1, y, z0, z1, along="z"):
    colors = ["#e07c55", "#7fa8dd", "#ecc667", "#69b8a6", "#ad95dd", "#efe6d6", "#e79bb0", "#54598a"]
    at = z0
    while at < z1 - 0.1:
        wide, tall = random.uniform(0.07, 0.13), random.uniform(0.4, 0.56)
        color = random.choice(colors)
        box(x0, x1 - random.uniform(0, 0.08), y, y + tall, at, at + wide - 0.008, mat("book" + color, color, 0.65), 0.012)
        at += wide


# ---- Shell ----
S = 10.0
box(-0.25, S + 0.12, -0.38, 0, -0.25, S + 0.12, FLOOR, 0.07)
box(-0.25, 0, 0, 3.5, -0.25, S + 0.12, WALL, 0.05)
box(0, S + 0.12, 0, 3.5, -0.25, 0, WALL, 0.05)
box(0, 0.05, 0, 0.18, 0, S, WHITE, 0.012)
box(0, S, 0, 0.18, 0, 0.05, WHITE, 0.012)
box(3.3, 7.7, 0, 0.035, 2.6, 7.2, RUG, 0.03)

# ---- Foreman: the planning board (the browser draws what is on it) ----
box(1.3, 4.5, 1.12, 2.98, 0.0, 0.09, STEEL, 0.03)
box(1.38, 4.42, 1.2, 2.9, 0.06, 0.1, WHITE, 0.004)
box(1.7, 4.1, 1.05, 1.1, 0.02, 0.24, STEEL, 0.015)
for i, c in enumerate(["#e07c55", "#5c7fd6", "#4aa37c"]):
    cylinder(2.3 + i * 0.3, 0.15, 1.1, 1.13, 0.035, 0.035, mat("pen" + c, c, 0.4), 0)

plant(5.45, 0.75, 0, 1.5, 11)

# ---- Detective: the evidence board ----
box(6.5, 9.3, 1.1, 2.98, 0, 0.1, OAK, 0.03)
box(6.6, 9.2, 1.2, 2.88, 0.06, 0.12, CORK, 0.004)
pins = []
for i, (x, y, c) in enumerate([(6.85, 2.3, "#fffdf8"), (7.6, 2.42, "#ffe59a"), (8.45, 2.26, "#cfe2ff"), (7.15, 1.45, "#ffd3dd"), (7.98, 1.6, "#fffdf8"), (8.7, 1.42, "#d2f0dc")]):
    note = box(x - 0.24, x + 0.24, y - 0.2, y + 0.22, 0.121, 0.13, mat("note" + c, c, 0.8), 0.002)
    note.rotation_euler = (0, random.uniform(-0.1, 0.1), 0)
    for row in range(3):
        box(x - 0.16, x + 0.12 - row * 0.05, y - 0.06 - row * 0.055, y - 0.035 - row * 0.055, 0.13, 0.134, mat("line", "#a9a3bd", 0.8), 0)
    pins.append((x, y + 0.15, 0.17))
    ball(x, y + 0.15, 0.17, 0.035, THREAD)
for a, b in [(0, 1), (1, 2), (1, 4), (3, 4), (4, 5)]:
    tube([pins[a], tuple((p + q) / 2 - (0.04 if k == 1 else 0) for k, (p, q) in enumerate(zip(pins[a], pins[b]))), pins[b]], 0.009, THREAD)

# ---- Scout: the commit shelf along the left wall ----
z0, z1, depth, height = 1.2, 4.7, 0.85, 1.3
box(0.02, depth, height - 0.09, height, z0, z1, WHITE, 0.025)
box(0.02, depth, 0.0, 0.1, z0, z1, WHITE, 0.025)
box(0.02, 0.06, 0.05, height - 0.05, z0, z1, CREAM, 0)
for i in range(5):
    z = z0 + (z1 - z0 - 0.08) * i / 4
    box(0.02, depth, 0.03, height - 0.02, z, z + 0.08, WHITE, 0.02)
cell = (z1 - z0) / 4
box(0.05, depth - 0.02, 0.62, 0.68, z0 + 0.05, z1 - 0.05, WHITE, 0.01)
for i in range(4):
    a, b = z0 + cell * i + 0.12, z0 + cell * (i + 1) - 0.1
    if i != 1:
        books(0.12, 0.72, 0.68, a, b if i != 3 else a + 0.4)
    if i != 2:
        books(0.12, 0.7, 0.1, a, b if i != 0 else a + 0.45)
ball(0.45, 0.85, z0 + cell * 1.5, 0.17, mat("clay", "#e2b49b", 0.8))
box(0.2, 0.65, 0.1, 0.34, z0 + cell * 2.3, z0 + cell * 2.75, OAK, 0.03)
plant(0.44, 1.65, height, 0.62, 13)
for i, c in enumerate(["#e9dcc8", "#d98d66", "#8fa8d8"]):
    box(0.2, 0.72, height + i * 0.075, height + 0.068 + i * 0.075, 2.7 + i * 0.03, 3.35 - i * 0.04, mat("flat" + c, c, 0.65), 0.015)
bpy.ops.mesh.primitive_torus_add(location=P(0.46, height + 0.47, 3.02), major_radius=0.17, minor_radius=0.062, rotation=(math.pi / 2, 0, math.pi / 4), major_segments=64, minor_segments=24)
finish(bpy.context.object, mat("clay", "#e2b49b", 0.8))

# ---- The window over QA's bench ----
box(0, 0.12, 1.55, 3.05, 6.0, 8.5, WHITE, 0.03)
sky = mat("sky", "#27306f", 0.5, emit=0.75)
box(0.1, 0.13, 1.65, 2.95, 6.1, 8.4, sky, 0)
box(0.1, 0.16, 1.62, 2.98, 7.21, 7.29, WHITE, 0.01)
ball(0.13, 2.6, 6.6, 0.15, mat("moon", "#ffe9bf", 0.5, emit=2.2), (0.12, 1, 1))
for _ in range(26):
    ball(0.135, random.uniform(1.75, 2.88), random.uniform(6.15, 8.35), random.uniform(0.007, 0.015), mat("star", "#ffffff", 0.5, emit=2.5), (0.2, 1, 1))

# ---- QA: the test bench ----
box(0.05, 1.12, 0.98, 1.08, 5.5, 8.9, WHITE, 0.035)
box(0.08, 1.08, 0, 1.0, 5.55, 5.67, WHITE, 0.03)
box(0.08, 1.08, 0, 1.0, 8.73, 8.85, WHITE, 0.03)
box(0.1, 1.0, 0.3, 0.98, 7.55, 8.7, CREAM, 0.03)
for k in range(2):
    box(0.99, 1.03, 0.37 + k * 0.31, 0.63 + k * 0.31, 7.62, 8.63, WHITE, 0.02)
    ball(1.05, 0.5 + k * 0.31, 8.12, 0.032, BRASS)


def flask(x, z, color, size=1.0):
    y = 1.08
    cylinder(x, z, y, y + 0.3 * size, 0.17 * size, 0.055 * size, GLASS, 0.015)
    cylinder(x, z, y + 0.29 * size, y + 0.45 * size, 0.052 * size, 0.056 * size, GLASS, 0.006)
    cylinder(x, z, y + 0.012, y + 0.15 * size, 0.155 * size, 0.105 * size, mat("liquid" + color, color, 0.12, coat=0.6), 0.012)


flask(0.5, 5.95, "#53c98a", 1.1)
flask(0.62, 6.4, "#f0a13f", 0.85)
box(0.35, 0.75, 1.08, 1.13, 6.85, 7.6, OAK, 0.015)
box(0.35, 0.75, 1.32, 1.36, 6.85, 7.6, OAK, 0.012)
for i, c in enumerate(["#ef7d98", "#6aa3ec", "#53c98a", "#f0c24b"]):
    z = 6.97 + i * 0.17
    cylinder(0.55, z, 1.13, 1.55, 0.045, 0.045, GLASS, 0.004)
    cylinder(0.55, z, 1.135, 1.27 + 0.05 * (i % 3), 0.038, 0.038, mat("liquid" + c, c, 0.12, coat=0.6), 0.004)
box(0.25, 0.42, 1.08, 1.13, 8.0, 8.5, INK, 0.02)
box(0.3, 0.37, 1.12, 1.78, 7.85, 8.65, INK, 0.03)
box(0.368, 0.376, 1.18, 1.72, 7.91, 8.59, mat("green screen", "#1c3a3c", 0.3, emit=0.4), 0)

# ---- Engineer: the desk in the middle ----
box(5.2, 6.55, 0.94, 1.06, 3.15, 6.5, WHITE, 0.055)
box(5.2, 6.55, 0.03, 1.02, 3.15, 3.28, WHITE, 0.05)
box(5.2, 6.55, 0.03, 1.02, 6.37, 6.5, WHITE, 0.05)
cylinder(6.05, 4.75, 1.06, 1.085, 0.3, 0.3, STEEL, 0.01)
box(6.07, 6.13, 1.08, 1.5, 4.62, 4.88, STEEL, 0.02)
box(5.98, 6.07, 1.32, 2.28, 3.95, 5.55, STEEL, 0.035)
box(5.4, 5.72, 1.06, 1.085, 4.25, 5.1, WHITE, 0.012)
for row in range(4):
    for key in range(11):
        box(5.43 + row * 0.068, 5.487 + row * 0.068, 1.085, 1.1, 4.29 + key * 0.072, 4.35 + key * 0.072, CREAM, 0.006)
plant(6.15, 6.05, 1.06, 0.42, 10)
cylinder(6.1, 3.5, 1.06, 1.28, 0.085, 0.1, mat("mug", "#e07c55", 0.35, coat=0.5), 0.012)
bpy.ops.mesh.primitive_torus_add(location=P(6.1, 1.17, 3.62), major_radius=0.06, minor_radius=0.016, rotation=(0, math.pi / 2, 0))
finish(bpy.context.object, mat("mug", "#e07c55", 0.35, coat=0.5))
for i, c in enumerate(["#8fa8d8", "#efe6d6", "#e79bb0"]):
    box(5.5 + i * 0.02, 5.9, 1.06 + i * 0.06, 1.115 + i * 0.06, 5.6, 6.0 - i * 0.03, mat("flat" + c, c, 0.65), 0.012)
# The chair: a low soft shell, so the Engineer's shoulders stay visible.
cylinder(4.45, 4.75, 0.06, 0.1, 0.42, 0.36, STEEL, 0.02)
cylinder(4.45, 4.75, 0.1, 0.46, 0.05, 0.05, STEEL, 0)
box(4.0, 4.95, 0.44, 0.62, 4.27, 5.23, CREAM, 0.085)
box(3.86, 4.04, 0.56, 1.5, 4.25, 5.25, CREAM, 0.085)

# ---- Reviewer: the inspection counter ----
box(8.45, 9.6, 1.0, 1.12, 3.4, 6.2, OAK, 0.04)
box(8.55, 9.5, 0.02, 1.02, 3.5, 6.1, WHITE, 0.05)
for k in range(3):
    box(8.52, 8.56, 0.1, 0.92, 3.6 + k * 0.82, 4.34 + k * 0.82, CREAM, 0.02)
for k in range(3):
    box(9.0 + k * 0.012, 9.45, 1.13 + k * 0.014, 1.142 + k * 0.014, 3.75, 4.3 - k * 0.02, PAPER, 0.002)
box(8.75, 9.1, 1.12, 1.16, 5.35, 5.72, INK, 0.02)
cylinder(8.92, 5.53, 1.16, 1.24, 0.1, 0.1, THREAD, 0.02)
cylinder(8.92, 5.53, 1.24, 1.42, 0.035, 0.045, OAK, 0.01)
cylinder(9.3, 3.6, 1.12, 1.16, 0.16, 0.15, BRASS, 0.01)
tube([(9.3, 1.15, 3.6), (9.32, 1.75, 3.55), (9.15, 2.02, 3.85), (9.05, 1.98, 4.0)], 0.018, BRASS)
cylinder(9.04, 4.03, 1.8, 2.0, 0.21, 0.07, mat("shade", "#ea7f9f", 0.45), 0.012)
ball(9.04, 1.83, 4.03, 0.06, mat("bulb", "#fff0c9", 0.5, emit=5))

# ---- Scribe: a low table and a cushion, near the front ----
box(4.5, 6.5, 0.56, 0.66, 8.45, 9.55, OAK, 0.045)
for x, z in [(4.65, 8.6), (6.35, 8.6), (4.65, 9.4), (6.35, 9.4)]:
    cylinder(x, z, 0, 0.58, 0.035, 0.055, OAK, 0)
box(5.0, 5.55, 0.66, 0.7, 8.72, 9.28, PAPER, 0.008)
box(5.75, 6.25, 0.66, 0.78, 8.7, 9.15, mat("ledger", "#4d5aa8", 0.5), 0.02)
box(5.79, 6.21, 0.78, 0.86, 8.74, 9.11, mat("ledger2", "#d98d66", 0.5), 0.02)
cylinder(4.78, 9.2, 0.66, 0.78, 0.07, 0.08, mat("inkpot", "#2b2a45", 0.15, coat=1), 0.02)
ball(3.55, 0.17, 9.0, 0.62, mat("cushion", "#c9bfee", 0.95), (1, 0.3, 1))

# ---- Light: a big soft key from the upper left, sky fill, and Khronos neutral colour to match the browser. ----
world = bpy.data.worlds.new("world")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.86, 0.91, 1.0, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.5


def aim(obj, target):
    direction = [t - s for s, t in zip(obj.location, target)]
    from mathutils import Vector
    obj.rotation_euler = Vector(direction).to_track_quat("-Z", "Y").to_euler()


def area(position, target, size, power, color):
    light = bpy.data.lights.new("area", "AREA")
    light.size, light.energy, light.color = size, power, color
    obj = bpy.data.objects.new("area", light)
    obj.location = P(*position)
    aim(obj, P(*target))
    scene.collection.objects.link(obj)


area((3.0, 13, 15), (4.5, 0, 4.5), 3.6, 3000, (1.0, 0.95, 0.88))
area((17, 9, 4), (5, 0.5, 4), 7.0, 420, (0.86, 0.9, 1.0))

camera = bpy.data.cameras.new("camera")
camera.type, camera.ortho_scale, camera.clip_end = "ORTHO", VIEW["width"], 200
cam = bpy.data.objects.new("camera", camera)
target, back = VIEW["target"], VIEW["direction"]
cam.location = P(*[t + d * 30 for t, d in zip(target, back)])
aim(cam, P(*target))
scene.collection.objects.link(cam)
scene.camera = cam

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 24 if FAST else 110
scene.cycles.use_adaptive_sampling = True
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 7
scene.cycles.sample_clamp_indirect = 8
scene.render.film_transparent = True
scene.view_settings.view_transform = "Khronos PBR Neutral"
scene.view_settings.exposure = VIEW["exposure"]
scene.render.resolution_x = 960 if FAST else 2400
scene.render.resolution_y = round(scene.render.resolution_x * VIEW["height"] / VIEW["width"])
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.filepath = os.path.join(HERE, "..", "work", "room-fast.png" if FAST else "room.png")
if "strip" in sys.argv:
    # Only the top 6 percent, to extend an earlier render without repeating it.
    scene.render.use_border, scene.render.use_crop_to_border = True, True
    scene.render.border_min_x, scene.render.border_max_x = 0, 1
    scene.render.border_min_y, scene.render.border_max_y = 0.94, 1
    scene.render.filepath = os.path.join(HERE, "..", "work", "room-strip.png")
bpy.ops.render.render(write_still=True)
print("RENDERED", scene.render.filepath)
