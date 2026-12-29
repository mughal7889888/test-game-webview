"""Builds public/assets/models/suv.glb - an original (unbranded) orange 4x4.

Run:  python tools/blender/build_suv.py   (needs `pip install bpy`)
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa

reset()
OUT = os.path.join(os.path.dirname(__file__), "../../public/assets/models/suv.glb")

AXF, AXR = 1.38, -1.37      # axle positions
WR, WW = 0.43, 0.30         # tyre radius / width
TRACK = 0.80                # wheel centre x
WZ = 0.43                   # wheel centre height in rest pose
HW = 0.86                   # body half width

paint = material("paint", (0.85, 0.17, 0.012), 0.32, 0.0)
plastic = material("plastic", (0.018, 0.018, 0.02), 0.62)
steel = material("steel", (0.035, 0.037, 0.04), 0.42, 0.75)
chrome = material("chrome", (0.75, 0.76, 0.78), 0.18, 1.0)
rubber = material("rubber", (0.014, 0.014, 0.015), 0.88)
rim = material("rim", (0.09, 0.092, 0.1), 0.36, 0.9)
glass = material("glass", (0.02, 0.03, 0.03), 0.04, 0.0, alpha=0.42, double=True)
lens = material("lens", (0.8, 0.85, 0.9), 0.05, 0.0, alpha=0.25, double=True)
head = material("lamp_head", (0.9, 0.92, 0.95), 0.2, 0.0, emit=(1, 0.95, 0.85))
bar = material("lamp_bar", (0.9, 0.92, 0.95), 0.2, 0.0, emit=(0.9, 0.95, 1))
tail = material("lamp_tail", (0.35, 0.008, 0.008), 0.25, 0.0, emit=(1, 0.02, 0.01))
rev = material("lamp_reverse", (0.8, 0.8, 0.8), 0.25, 0.0, emit=(1, 1, 1))
amber = material("lamp_amber", (0.8, 0.25, 0.01), 0.25, 0.0)
interior = material("interior", (0.045, 0.04, 0.036), 0.85)
seat = material("seat", (0.10, 0.075, 0.055), 0.8)
red = material("hook", (0.55, 0.015, 0.012), 0.4)
canvas = material("canvas", (0.085, 0.09, 0.055), 0.92)
olive = material("jerry", (0.075, 0.085, 0.045), 0.5)

shell, parts = [], []      # shell pieces get the tumblehome / taper deform


def smooth(a, b, x):
    t = max(0, min(1, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def body_deform(x, f, z):
    s = 1.0
    s -= 0.075 * smooth(0.9, 2.15, f)            # nose taper
    s -= 0.035 * smooth(-1.2, -2.2, f)           # tail taper
    s -= 0.15 * max(0, z - 1.20) / 0.7           # tumblehome
    s -= 0.05 * smooth(0.95, 0.5, z)             # tuck under
    crown = 0.028 * (1 - (x / HW) ** 2) * smooth(1.05, 1.2, z)   # crowned hood/roof
    bow = 0.06 * (x / HW) ** 2 * smooth(1.3, 2.1, f)             # bowed nose
    return x * s, f - bow, z + crown


def arc(cx, cz, r, a0, a1, n):
    return [(cx + r * math.cos(a0 + (a1 - a0) * i / n), cz + r * math.sin(a0 + (a1 - a0) * i / n))
            for i in range(n + 1)]


AR = 0.555
sill = 0.60


def arch(ax):
    a = math.asin((sill - WZ) / AR)
    return arc(ax, WZ, AR, a, math.pi - a, 16)


# ---------------------------------------------------------------- lower body
profile = [(2.06, 0.70), (2.09, 0.86), (2.08, 1.05), (2.02, 1.13), (1.85, 1.165), (1.3, 1.195),
           (0.86, 1.215), (0.80, 1.215), (-1.98, 1.215), (-2.07, 1.19), (-2.09, 0.9), (-2.07, 0.66),
           (-2.0, sill)]
profile += list(reversed(arch(AXR))) + list(reversed(arch(AXF))) + [(1.97, sill)]
tub = prism(profile, -HW, HW, "tub", paint)
# cabin cavity
boolean(tub, box(0, -0.72, 1.1, 1.50, 2.56, 0.62))
# inner wheel housings so arches read as deep
bevel(tub, 0.028, 4, 32)


def groove(o, cutters):
    for c in cutters:
        boolean(o, c)


G, GD = 0.009, 0.02
cut = []
for sx in (1, -1):
    x = sx * HW
    for f0, z0, z1 in ((0.80, 0.66, 1.3), (-0.22, 0.66, 1.3), (-0.98, 1.0, 1.3)):
        cut.append(box(x, f0, (z0 + z1) / 2, GD, G, z1 - z0))
    cut.append(box(x, 0.29, 0.66, GD, 1.02, G))
    cut.append(box(x, -0.5, 0.66, GD, 0.56, G))
    # crease along the flank
    cut.append(box(x, -0.55, 1.03, GD * 0.7, 2.9, 0.006))
    # hood shut line
    cut.append(box(sx * 0.70, 1.42, 1.2, G, 1.12, 0.09))
    # wing vent
    cut.append(box(x, 0.985, 1.03, 0.05, 0.16, 0.075))
cut.append(box(0, 0.87, 1.24, 1.41, G, 0.06))
# rear door
for sx in (1, -1):
    cut.append(box(sx * 0.62, -2.09, 0.95, G, 0.06, 0.62))
cut.append(box(0, -2.09, 0.70, 1.25, 0.06, G))
# recessed grille opening
cut.append(box(0, 2.09, 0.93, 1.42, 0.13, 0.27))
groove(tub, cut)
shell.append(tub)

# hood bulge and vents
hb = prism([(1.86, 1.16), (1.78, 1.196), (1.3, 1.222), (0.98, 1.236), (0.95, 1.20)], -0.42, 0.42, "bulge", paint)
bevel(hb, 0.016, 3, 30)
shell.append(hb)
for sx in (1, -1):
    for k in range(4):
        shell.append(box(sx * 0.27, 1.18 + k * 0.055, 1.232 - k * 0.0035, 0.20, 0.028, 0.012, plastic, 0.004,
                         rot=Matrix.Rotation(math.radians(14), 3, "X")))

# ---------------------------------------------------------------- greenhouse
roof_z = 1.90
gh_pts = [(0.86, 1.205), (0.40, 1.83), (0.33, roof_z), (0.2, roof_z + 0.012), (-1.9, roof_z + 0.012), (-2.0, roof_z - 0.02),
          (-2.035, 1.78), (-2.07, 1.205)]
gh = prism(gh_pts, -HW, HW, "greenhouse", paint)
boolean(gh, prism([(0.74, 1.15), (0.30, 1.79), (0.18, 1.845), (-1.95, 1.845), (-2.0, 1.15)], -HW + 0.055, HW - 0.055))
bevel(gh, 0.03, 4, 32)
# side windows, windscreen, back light
win = {
    "front": [(0.68, 1.27), (0.325, 1.765), (-0.17, 1.765), (-0.17, 1.27)],
    "rear": [(-0.29, 1.27), (-0.29, 1.765), (-0.93, 1.765), (-0.93, 1.27)],
    "quarter": [(-1.06, 1.27), (-1.06, 1.765), (-1.86, 1.765), (-1.92, 1.27)],
}
for pts in win.values():
    c = prism(pts, -1.2, 1.2)
    bevel(c, 0.045, 3, 60)
    boolean(gh, c)
a = math.atan2(1.83 - 1.205, 0.46)
R = Matrix.Rotation(-(math.pi / 2 - a), 3, "X")
c = box(0, 0.62, 1.525, 1.46, 0.5, 0.62, rot=R)
bevel(c, 0.05, 3, 60)
boolean(gh, c)
c = box(0, -2.05, 1.53, 1.22, 0.4, 0.42)
bevel(c, 0.05, 3, 60)
boolean(gh, c)
gc = []
for sx in (1, -1):
    x = sx * HW
    for f0 in (-0.225, -0.99):
        gc.append(box(x, f0, 1.52, GD, G, 0.62))
    gc.append(box(x, -0.36, 1.825, GD, 1.27, G))
groove(gh, gc)
shell.append(gh)

for sx in (1, -1):
    for pts in win.values():
        cx = sum(p[0] for p in pts) / 4
        cz = sum(p[1] for p in pts) / 4
        pts2 = [(cx + (f - cx) * 1.05, cz + (z - cz) * 1.06) for f, z in pts]
        shell.append(prism(pts2, sx * (HW - 0.034), sx * (HW - 0.030), "glass", glass))
        # rubber seal just inside the opening
        loop = rounded([(sx * (HW - 0.012), f, z) for f, z in pts] + [(sx * (HW - 0.012), *pts[0])], 0.05)
        shell.append(tube(loop, 0.009, plastic, 6))
shell.append(box(0, 0.62, 1.52, 1.50, 0.006, 0.70, glass, rot=R))
shell.append(box(0, -2.032, 1.53, 1.26, 0.006, 0.46, glass, rot=Matrix.Rotation(math.radians(4), 3, "X")))
# roof gutters & ribs
for sx in (1, -1):
    shell.append(box(sx * (HW - 0.008), -0.82, 1.868, 0.022, 2.25, 0.014, plastic, 0.005))
    for k in range(3):
        shell.append(box(sx * (0.16 + k * 0.2), -0.85, roof_z + 0.012, 0.05, 1.75, 0.016, paint, 0.006))
# cowl and wipers
shell.append(box(0, 0.80, 1.222, 1.40, 0.10, 0.02, plastic, 0.006))
for sx in (0.42, -0.18):
    shell.append(tube([(sx, 0.83, 1.24), (sx - 0.1, 0.79, 1.30), (sx - 0.46, 0.765, 1.345)], 0.007, plastic, 6))

# ---------------------------------------------------------------- nose
for k in range(5):
    shell.append(box(0, 2.045, 0.835 + k * 0.048, 0.80, 0.02, 0.018, plastic, 0.005))
for k in range(7):
    shell.append(box(-0.36 + k * 0.12, 2.032, 0.93, 0.012, 0.012, 0.25, plastic))
shell.append(box(0, 2.0, 0.93, 1.42, 0.012, 0.27, plastic))
loop = rounded([(-0.72, 2.095, 0.79), (0.72, 2.095, 0.79), (0.72, 2.095, 1.07), (-0.72, 2.095, 1.07)], 0.05)
loop = rounded([(0, 2.095, 0.79), (0.72, 2.095, 0.79), (0.72, 2.095, 1.07), (-0.72, 2.095, 1.07),
                (-0.72, 2.095, 0.79), (0, 2.095, 0.79)], 0.05)
shell.append(tube(loop, 0.014, plastic, 8))
for sx in (1, -1):
    c = (sx * 0.565, 0, 0.93)
    shell.append(lathe([(0.122, 2.03), (0.128, 2.09), (0.118, 2.102), (0.104, 2.095), (0.098, 2.05)], "f", 36, c, plastic))
    shell.append(lathe([(0.0, 2.035), (0.055, 2.04), (0.085, 2.062), (0.099, 2.09)], "f", 36, c, chrome))
    shell.append(lathe([(0.0, 2.075), (0.03, 2.072), (0.042, 2.058), (0.045, 2.03)], "f", 24, c, head))      # projector
    shell.append(lathe([(0.082, 2.074), (0.082, 2.086), (0.097, 2.094), (0.097, 2.074)], "f", 36, c, head, closed=True))  # DRL
    shell.append(lathe([(0.0, 2.112), (0.05, 2.109), (0.09, 2.10), (0.104, 2.092)], "f", 36, c, lens))
    shell.append(box(sx * 0.80, 2.03, 0.93, 0.04, 0.07, 0.17, amber, 0.012))

# ---------------------------------------------------------------- flares, sills, trim
for ax in (AXF, AXR):
    for sx in (1, -1):
        bm = bmesh.new()
        sec = [(-0.02, AR - 0.03), (0.115, AR - 0.035), (0.135, AR - 0.015), (0.13, AR + 0.02), (0.075, AR + 0.075), (0.0, AR + 0.10), (-0.02, AR + 0.10)]
        rings = []
        N = 26
        for i in range(N + 1):
            t = math.radians(4) + (math.pi - math.radians(8)) * i / N
            flat = 1 + 0.03 * math.cos(4 * t)
            rings.append([bm.verts.new(P(sx * (HW + u), ax + math.cos(t) * r * flat, WZ + 0.02 + math.sin(t) * r * flat)) for u, r in sec])
        m = len(sec)
        for i in range(N):
            for k in range(m):
                bm.faces.new((rings[i][k], rings[i][(k + 1) % m], rings[i + 1][(k + 1) % m], rings[i + 1][k]))
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
        shell.append(obj_from_bm(bm, "flare", plastic))
        for i in range(9):
            t = math.radians(20 + i * 17.5)
            r = AR + 0.055
            parts.append(lathe([(0, 0.103), (0.009, 0.102), (0.011, 0.09)], "x", 8,
                               (0, ax + math.cos(t) * r, WZ + 0.02 + math.sin(t) * r), chrome))
            o = parts.pop()
            for v in o.data.vertices:
                v.co.x = sx * (HW + v.co.x - 0.005)
            shell.append(o)
        # wheel housing liner
        shell.append(prism(arc(ax, WZ, AR + 0.012, 0.25, math.pi - 0.25, 14) + arc(ax, WZ, AR - 0.004, math.pi - 0.25, 0.25, 14),
                           sx * 0.42, sx * (HW - 0.005), "liner", plastic))
for sx in (1, -1):
    # lower cladding + rock slider
    shell.append(box(sx * (HW + 0.004), 0.0, 0.65, 0.03, 1.62, 0.10, plastic, 0.012))
    parts.append(tube(rounded([(sx * 0.55, 0.72, 0.52), (sx * 0.96, 0.66, 0.53), (sx * 0.96, -0.66, 0.53), (sx * 0.55, -0.72, 0.52)], 0.1), 0.034, steel, 12))
    parts.append(tube([(sx * 0.86, 0.6, 0.53), (sx * 0.86, -0.6, 0.53)], 0.022, steel, 10))
    for f in (-0.45, 0, 0.45):
        parts.append(tube([(sx * 0.5, f, 0.52), (sx * 0.95, f, 0.53)], 0.02, steel, 8))
    # handles, hinges
    for f, z in ((-0.08, 1.12), (-0.86, 1.12)):
        shell.append(box(sx * (HW + 0.02), f, z, 0.022, 0.17, 0.028, plastic, 0.009))
        shell.append(box(sx * (HW + 0.004), f + 0.04, z, 0.012, 0.13, 0.055, plastic, 0.005))
    for f in (0.79, -0.235):
        for z in (0.80, 1.12):
            shell.append(box(sx * (HW + 0.007), f, z, 0.022, 0.09, 0.05, plastic, 0.007))
    for k in range(4):
        shell.append(box(sx * (HW - 0.008), 0.93 + k * 0.036, 1.03, 0.016, 0.012, 0.07, plastic))
    # mirror
    shell.append(tube([(sx * 0.84, 0.62, 1.27), (sx * 1.02, 0.66, 1.32)], 0.017, plastic, 8))
    shell.append(box(sx * 1.10, 0.66, 1.37, 0.21, 0.10, 0.17, plastic, 0.035, 3))
    shell.append(box(sx * 1.10, 0.607, 1.37, 0.175, 0.004, 0.135, chrome))
    shell.append(box(sx * 1.10, 0.712, 1.41, 0.12, 0.006, 0.018, amber))
    # mud flaps
    for ax in (AXF, AXR):
        parts.append(box(sx * 0.84, ax - 0.60, 0.47, 0.27, 0.012, 0.32, rubber, rot=Matrix.Rotation(math.radians(-8), 3, "X")))
shell.append(lathe([(0.0, 0.012), (0.062, 0.012), (0.07, 0.0)], "x", 24, (HW, -1.42, 1.08), plastic))

# snorkel
sn = rounded([(0.90, 1.05, 1.03), (0.945, 0.92, 1.12), (0.955, 0.80, 1.26), (0.845, 0.36, 1.84), (0.83, 0.33, 2.02)], 0.08)
parts.append(tube(sn, 0.036, plastic, 12))
parts.append(box(0.83, 0.345, 2.065, 0.115, 0.13, 0.13, plastic, 0.03, 3))
parts.append(box(0.83, 0.412, 2.065, 0.085, 0.004, 0.095, steel))
for f, x, z in ((0.70, 0.93, 1.40), (0.48, 0.87, 1.69)):
    parts.append(box(x - 0.03, f, z, 0.07, 0.03, 0.03, steel, 0.006))

# ---------------------------------------------------------------- front bumper, winch, bull bar
bp = prism([(2.02, 0.52), (2.22, 0.55), (2.27, 0.62), (2.27, 0.745), (2.2, 0.775), (2.02, 0.775)], -0.88, 0.88, "bumper", steel)
for sx in (1, -1):
    boolean(bp, box(sx * 0.99, 2.33, 0.6, 0.5, 0.34, 0.6, rot=Matrix.Rotation(sx * math.radians(-32), 3, "Z")))
    boolean(bp, box(sx * 0.95, 2.1, 0.42, 0.5, 0.7, 0.3, rot=Matrix.Rotation(sx * math.radians(18), 3, "Y")))
boolean(bp, box(0, 2.27, 0.66, 0.52, 0.10, 0.125))
bevel(bp, 0.010, 2, 28)
parts.append(bp)
parts.append(box(0, 2.235, 0.66, 0.50, 0.02, 0.12, steel, 0.004))
for z in (0.638, 0.682):
    parts.append(tube([(-0.12, 2.262, z), (0.12, 2.262, z)], 0.012, chrome, 10))
for x in (-0.125, 0.125):
    parts.append(tube([(x, 2.262, 0.622), (x, 2.262, 0.70)], 0.012, chrome, 10))
parts.append(tube([(0.0, 2.25, 0.66), (0.0, 2.29, 0.66)], 0.008, steel, 8))
parts.append(lathe([(0.018, 0), (0.034, 0.006), (0.034, 0.016), (0.018, 0.022)], "x", 14, (-0.011, 2.31, 0.645), red, closed=True))
for sx in (1, -1):
    parts.append(tube(rounded([(sx * 0.42, 2.25, 0.60), (sx * 0.42, 2.34, 0.595), (sx * 0.42, 2.34, 0.665), (sx * 0.42, 2.25, 0.67)], 0.03), 0.014, red, 10))
    # fog lamps in the bumper
    c = (sx * 0.62, 0, 0.665)
    parts.append(lathe([(0.0, 2.262), (0.034, 2.264), (0.037, 2.258)], "f", 20, c, bar))
    parts.append(lathe([(0.037, 2.25), (0.040, 2.278), (0.049, 2.276), (0.05, 2.25)], "f", 20, c, plastic))
bb = rounded([(-0.47, 2.22, 0.76), (-0.44, 2.27, 1.02), (-0.36, 2.25, 1.12), (0.36, 2.25, 1.12), (0.44, 2.27, 1.02), (0.47, 2.22, 0.76)], 0.09, 5)
parts.append(tube(bb, 0.026, steel, 12))
for sx in (1, -1):
    parts.append(tube(rounded([(sx * 0.445, 2.265, 0.98), (sx * 0.70, 2.22, 0.96), (sx * 0.82, 2.10, 0.80), (sx * 0.82, 2.06, 0.74)], 0.08), 0.018, steel, 10))
    # spot lamps on the bull bar
    c = (sx * 0.2, 0, 1.0)
    parts.append(lathe([(0.0, 2.20), (0.05, 2.205), (0.08, 2.24), (0.085, 2.295), (0.078, 2.30)], "f", 28, c, plastic))
    parts.append(lathe([(0.0, 2.286), (0.05, 2.284), (0.078, 2.279)], "f", 28, c, bar))
parts.append(tube([(-0.45, 2.265, 0.90), (0.45, 2.265, 0.90)], 0.018, steel, 10))
# skid plate
parts.append(prism([(2.03, 0.53), (1.72, 0.40), (1.70, 0.415), (2.03, 0.55)], -0.42, 0.42, "skid", chrome))

# ---------------------------------------------------------------- rear
bp = prism([(-2.05, 0.53), (-2.24, 0.56), (-2.27, 0.62), (-2.27, 0.735), (-2.05, 0.755)], -0.87, 0.87, "rbumper", steel)
for sx in (1, -1):
    boolean(bp, box(sx * 1.0, -2.36, 0.6, 0.5, 0.3, 0.6, rot=Matrix.Rotation(sx * math.radians(28), 3, "Z")))
bevel(bp, 0.010, 2, 28)
parts.append(bp)
for sx in (1, -1):
    parts.append(tube(rounded([(sx * 0.5, -2.25, 0.61), (sx * 0.5, -2.34, 0.605), (sx * 0.5, -2.34, 0.67), (sx * 0.5, -2.25, 0.675)], 0.03), 0.013, red, 10))
    shell.append(box(sx * 0.76, -2.09, 0.98, 0.15, 0.045, 0.34, plastic, 0.012))
    shell.append(box(sx * 0.76, -2.116, 1.075, 0.115, 0.02, 0.10, tail, 0.01))
    shell.append(box(sx * 0.76, -2.116, 0.975, 0.115, 0.02, 0.07, amber, 0.01))
    shell.append(box(sx * 0.76, -2.116, 0.88, 0.115, 0.02, 0.08, rev, 0.01))
shell.append(box(0, -2.03, 1.79, 0.40, 0.03, 0.028, tail, 0.006))
parts.append(box(-0.52, -2.285, 0.665, 0.42, 0.012, 0.10, chrome, 0.004))
# ladder on the left of the back door
for x in (-0.40, -0.60):
    shell.append(tube(rounded([(x, -2.08, 0.80), (x, -2.15, 0.86), (x, -2.12, 1.80), (x, -1.98, 1.97), (x, -1.8, 1.97)], 0.06), 0.013, steel, 8))
for k in range(5):
    z = 0.95 + k * 0.19
    shell.append(tube([(-0.40, -2.145 + k * 0.007, z), (-0.60, -2.145 + k * 0.007, z)], 0.012, steel, 8))
shell.append(box(0.50, -2.10, 1.12, 0.15, 0.03, 0.03, plastic, 0.008))
parts.append(tube([(0.24, -2.08, 1.0), (0.24, -2.22, 1.0)], 0.06, steel, 12))

# ---------------------------------------------------------------- roof rack
rz = 2.045
rl = rounded([(0, 0.30, rz), (0.66, 0.30, rz), (0.66, -1.80, rz), (-0.66, -1.80, rz), (-0.66, 0.30, rz), (0, 0.30, rz)], 0.12, 5)
parts.append(tube(rl, 0.019, steel, 10))
parts.append(tube([(x, f, z + 0.085) for x, f, z in rl], 0.015, steel, 10))
for sx in (1, -1):
    for f in (0.12, -0.38, -0.88, -1.38, -1.72):
        parts.append(tube([(sx * 0.66, f, rz), (sx * 0.66, f, rz + 0.085)], 0.011, steel, 6))
    for f in (0.0, -0.8, -1.6):
        parts.append(box(sx * 0.68, f, 1.96, 0.03, 0.06, 0.16, steel, 0.008))
for k in range(11):
    parts.append(box(0, 0.16 - k * 0.185, rz + 0.004, 1.32, 0.06, 0.012, steel))
# light bar
parts.append(box(0, 0.40, 2.08, 1.12, 0.075, 0.085, plastic, 0.014))
for k in range(12):
    parts.append(box(-0.495 + k * 0.09, 0.439, 2.08, 0.076, 0.008, 0.058, bar, 0.006))
for sx in (1, -1):
    parts.append(box(sx * 0.585, 0.37, 2.04, 0.02, 0.09, 0.14, steel, 0.004))
# cargo: duffel, case, jerry cans, traction boards
d = lathe([(0.0, -0.40), (0.10, -0.40), (0.125, -0.37), (0.13, 0), (0.125, 0.37), (0.10, 0.40), (0, 0.40)], "x", 20, (0.02, -0.12, rz + 0.13), canvas)
parts.append(d)
for x in (-0.22, 0.26):
    parts.append(lathe([(0.134, x - 0.018), (0.137, x - 0.018), (0.137, x + 0.018), (0.134, x + 0.018)], "x", 20, (0, -0.12, rz + 0.13), plastic, closed=True))
parts.append(box(-0.22, -0.72, rz + 0.14, 0.74, 0.50, 0.25, plastic, 0.03, 3))
parts.append(box(-0.22, -0.72, rz + 0.20, 0.755, 0.515, 0.02, steel, 0.006))
for f in (-0.62, -0.84):
    parts.append(box(0.40, f, rz + 0.20, 0.33, 0.165, 0.38, olive, 0.035, 3))
    parts.append(box(0.40, f + 0.084, rz + 0.19, 0.24, 0.006, 0.03, olive, rot=Matrix.Rotation(0.9, 3, "Y")))
    parts.append(box(0.40, f + 0.084, rz + 0.19, 0.24, 0.006, 0.03, olive, rot=Matrix.Rotation(-0.9, 3, "Y")))
    parts.append(tube([(0.32, f, rz + 0.415), (0.46, f, rz + 0.415)], 0.012, olive, 8))
    parts.append(tube([(0.52, f, rz + 0.38), (0.535, f, rz + 0.42)], 0.024, steel, 10))
for k in range(2):
    parts.append(box(-0.05, -1.38, rz + 0.04 + k * 0.035, 0.34 * 2.6, 0.32, 0.024, paint if k else plastic, 0.008))
parts.append(tube([(-0.80, 0.98, 1.2), (-0.815, 0.90, 1.6), (-0.83, 0.78, 2.35)], 0.005, plastic, 6))

# ---------------------------------------------------------------- interior
shell.append(box(0, -0.7, 0.80, 1.48, 2.5, 0.02, interior))
dash = prism([(0.78, 1.0), (0.80, 1.235), (0.62, 1.262), (0.46, 1.225), (0.40, 1.12), (0.44, 0.95)], -0.76, 0.76, "dash", interior)
bevel(dash, 0.02, 3)
shell.append(dash)
shell.append(box(0, 0.40, 1.16, 0.27, 0.012, 0.13, glass, 0.006))
for k in (-1, 1):
    shell.append(lathe([(0.0, 0.414), (0.052, 0.41), (0.06, 0.395)], "f", 20, (-0.37 + k * 0.066, 0, 1.19), glass))
shell.append(box(0, 0.0, 0.94, 0.22, 0.9, 0.24, interior, 0.03, 3))
parts.append(tube([(0.02, 0.14, 1.05), (0.03, 0.17, 1.22)], 0.009, steel, 8))
parts.append(lathe([(0, 0.03), (0.02, 0.022), (0.026, 0), (0.018, -0.02), (0, -0.024)], "z", 14, (0.03, 0.17, 1.235), plastic))


def make_seat(x, f, w=0.50):
    s = [box(x, f, 0.99, w, 0.50, 0.15, seat, 0.05, 4),
         box(x, f - 0.27, 1.27, w * 0.94, 0.14, 0.62, seat, 0.055, 4, rot=Matrix.Rotation(math.radians(-10), 3, "X"))]
    for s2 in (1, -1):
        s.append(box(x + s2 * w * 0.40, f - 0.235, 1.23, 0.09, 0.16, 0.46, interior, 0.035, 3, rot=Matrix.Rotation(math.radians(-10), 3, "X")))
    s.append(box(x, f - 0.355, 1.66, 0.27, 0.10, 0.17, seat, 0.04, 4))
    for s2 in (1, -1):
        s.append(tube([(x + s2 * 0.06, f - 0.34, 1.5), (x + s2 * 0.06, f - 0.352, 1.62)], 0.008, chrome, 6))
    return s


parts += make_seat(0.37, -0.08) + make_seat(-0.37, -0.08)
parts += make_seat(0.36, -1.0, 0.56) + make_seat(-0.36, -1.0, 0.56)
# roll hoop
parts.append(tube(rounded([(-0.66, -0.50, 0.85), (-0.655, -0.50, 1.45), (-0.60, -0.50, 1.80), (0.60, -0.50, 1.80), (0.655, -0.50, 1.45), (0.66, -0.50, 0.85)], 0.09), 0.02, steel, 10))
shell.append(box(0, 0.32, 1.755, 0.22, 0.015, 0.06, plastic, 0.01))

# ---------------------------------------------------------------- chassis
for sx in (1, -1):
    parts.append(box(sx * 0.42, 0, 0.56, 0.08, 4.0, 0.12, steel, 0.01))
    parts.append(tube([(sx * 0.42, AXF - 0.9, 0.50), (sx * 0.55, AXF - 0.05, 0.45)], 0.026, steel, 8))
    parts.append(tube([(sx * 0.42, AXR + 0.9, 0.50), (sx * 0.55, AXR + 0.05, 0.45)], 0.026, steel, 8))
for f in (1.7, 0.6, -0.5, -1.9):
    parts.append(box(0, f, 0.56, 0.84, 0.08, 0.08, steel, 0.01))
parts.append(box(0, 0.25, 0.50, 0.32, 0.7, 0.2, steel, 0.05, 2))
parts.append(box(0, -1.85, 0.60, 0.7, 0.3, 0.16, steel, 0.04, 2))
parts.append(tube([(-0.2, 0.9, 0.52), (-0.25, -0.8, 0.50), (-0.6, -1.9, 0.52), (-0.64, -2.26, 0.50)], 0.03, chrome, 10))

for o in shell:
    slice_mesh(o, 0.17)
    deform(o, body_deform)
for o in shell + parts:
    set_sharp(o)
body = join(shell + parts, "body")

# ---------------------------------------------------------------- live axles (separate nodes so they articulate)
axles = []
for name, ax, off in (("axle_front", AXF, 0.16), ("axle_rear", AXR, 0.0)):
    ps = [tube([(-0.68, 0, 0), (0.68, 0, 0)], 0.045, steel, 12),
          lathe([(0, -0.15), (0.07, -0.145), (0.125, -0.08), (0.14, 0), (0.125, 0.08), (0.07, 0.145), (0, 0.15)], "f", 20, (off, 0, 0), steel)]
    ps.append(lathe([(0.0, -0.17), (0.085, -0.165), (0.1, -0.13)], "f", 20, (off, 0, 0), chrome))
    if name == "axle_front":
        ps.append(tube([(-0.62, 0.17, 0.02), (0.62, 0.17, 0.02)], 0.016, chrome, 8))
    for sx in (1, -1):
        coil = [(sx * 0.52 + 0.062 * math.cos(t), 0.0 + 0.062 * math.sin(t), 0.05 + 0.27 * t / (2 * math.pi * 6))
                for t in (2 * math.pi * 6 * i / 84 for i in range(85))]
        ps.append(tube(coil, 0.0085, red, 6))
        ps.append(tube([(sx * 0.62, -0.1, 0.02), (sx * 0.56, -0.13, 0.36)], 0.024, red, 10))
        ps.append(tube([(sx * 0.565, -0.128, 0.33), (sx * 0.53, -0.145, 0.52)], 0.013, chrome, 8))
    for p in ps:
        set_sharp(p)
    o = join(ps, name)
    o.location = P(0, ax, WZ)
    axles.append(o)

# ---------------------------------------------------------------- steering wheel (own node, right-hand drive)
ps = [lathe([(0.185 + 0.016 * math.cos(t), 0.016 * math.sin(t)) for t in (2 * math.pi * k / 10 for k in range(10))], "f", 36, (0, 0, 0), plastic, closed=True),
      lathe([(0, 0.02), (0.05, 0.016), (0.06, -0.02), (0, -0.03)], "f", 20, (0, 0, 0), plastic)]
for t in (0, math.pi, -math.pi / 2):
    ps.append(tube([(0, 0, 0), (0.18 * math.cos(t), 0, 0.18 * math.sin(t))], 0.014, steel, 8))
for p in ps:
    set_sharp(p)
sw = join(ps, "steering_wheel")
sw.location = P(-0.37, 0.30, 1.19)
sw.rotation_euler = (math.radians(24), 0, 0)

# ---------------------------------------------------------------- wheel
hw = WW / 2
tyre_prof = [(0.235, -hw * 0.78), (0.245, -hw * 0.95), (0.285, -hw * 1.03), (0.34, -hw * 1.05), (0.375, -hw * 1.0), (0.398, -hw * 0.92),
             (0.407, -hw * 0.6), (0.410, 0), (0.407, hw * 0.6), (0.398, hw * 0.92), (0.375, hw * 1.0), (0.34, hw * 1.05), (0.285, hw * 1.03),
             (0.245, hw * 0.95), (0.235, hw * 0.78)]
wp = [lathe(tyre_prof, "x", 64, mat=rubber)]


def lug(angle, x, lx, lt, skew=0.0, h=0.030, r=0.4005):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        top = v.co.z > 0
        k = 0.84 if top else 1.0
        px = v.co.x * lx * k + x
        # shoulder lugs wrap over the tyre edge
        drop = max(0, abs(px) - hw * 0.72) * 0.55
        ang = angle + (v.co.y * lt * k + (px - x) * skew) / 0.41
        rr = r + (h if top else -0.012) - drop
        v.co = P(px, math.cos(ang) * rr, math.sin(ang) * rr)
    return obj_from_bm(bm, "lug", rubber, smooth=False)


N = 22
for i in range(N):
    a = 2 * math.pi * i / N
    s = math.pi / N
    wp += [lug(a, -0.038, 0.060, 0.062, 0.45), lug(a + s, 0.038, 0.060, 0.062, 0.45),
           lug(a + s * 0.6, -0.112, 0.074, 0.070 if i % 2 else 0.054, -0.28), lug(a + s * 1.6, 0.112, 0.074, 0.070 if i % 2 else 0.054, -0.28)]
    for sx in (1, -1):   # sidewall biters
        b = lug(a + s * (0.6 if sx < 0 else 1.6), 0, 0.02, 0.045, 0, 0.0, 0.0)
        for v, src in zip(b.data.vertices, [(-1, -1, -1), (-1, -1, 1), (-1, 1, -1), (-1, 1, 1), (1, -1, -1), (1, -1, 1), (1, 1, -1), (1, 1, 1)]):
            ang = a + s * (0.6 if sx < 0 else 1.6) + src[1] * 0.045
            rr = 0.352 + src[2] * (0.030 if i % 2 else 0.018)
            v.co = P(sx * (hw * 1.0 + 0.006 * (src[0] + 1)), math.cos(ang) * rr, math.sin(ang) * rr)
        wp.append(b)
# rim barrel, outer face towards +x
wp.append(lathe([(0.238, hw * 0.80), (0.252, hw * 0.86), (0.252, hw * 0.94), (0.236, hw * 0.97), (0.218, hw * 0.90), (0.210, hw * 0.6), (0.198, hw * 0.3),
                 (0.198, -hw * 0.6), (0.24, -hw * 0.82)], "x", 48, mat=rim))
for i in range(20):  # beadlock bolts
    a = 2 * math.pi * i / 20
    wp.append(lathe([(0, 0.010), (0.0065, 0.009), (0.0075, 0)], "x", 6, (hw * 0.96, 0.243 * math.cos(a), 0.243 * math.sin(a)), chrome))
for i in range(8):   # twin-taper spokes
    a = 2 * math.pi * i / 8
    bm = bmesh.new()
    sec = [(0.05, 0.030, hw * 0.52, 0.030), (0.12, 0.024, hw * 0.66, 0.026), (0.205, 0.036, hw * 0.74, 0.028)]
    rings = []
    for r, w, x, t in sec:
        ring = []
        for du, dx in ((-1, 0.6), (-0.7, 1), (0.7, 1), (1, 0.6), (1, -1), (-1, -1)):
            f, z = r, du * w
            ring.append(bm.verts.new(P(x + dx * t / 2, f * math.cos(a) - z * math.sin(a), f * math.sin(a) + z * math.cos(a))))
        rings.append(ring)
    for A, B in zip(rings, rings[1:]):
        for k in range(6):
            bm.faces.new((A[k], A[(k + 1) % 6], B[(k + 1) % 6], B[k]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1])
    wp.append(bevel(obj_from_bm(bm, "spoke", rim), 0.004, 2, 30))
wp.append(lathe([(0, hw * 0.92), (0.032, hw * 0.90), (0.038, hw * 0.75), (0.068, hw * 0.68), (0.072, hw * 0.3), (0, hw * 0.3)], "x", 28, mat=rim))
for i in range(6):
    a = 2 * math.pi * (i + 0.5) / 6
    wp.append(lathe([(0, 0.016), (0.008, 0.015), (0.010, 0)], "x", 6, (hw * 0.68, 0.053 * math.cos(a), 0.053 * math.sin(a)), chrome))
# brake disc + drum behind the spokes
wp.append(lathe([(0.06, hw * 0.12), (0.165, hw * 0.12), (0.165, hw * 0.02), (0.06, hw * 0.02)], "x", 40, mat=chrome, closed=True))
for p in wp:
    if not p.name.startswith("lug"):
        set_sharp(p)
wheel = join(wp, "wheel_src")

bake_ao([body], 40, 0.8)
bake_ao(axles + [sw, wheel], 24, 0.35)

names = {"wheel_FL": (1, AXF), "wheel_FR": (-1, AXF), "wheel_RL": (1, AXR), "wheel_RR": (-1, AXR)}
for n, (sx, ax) in names.items():
    o = bpy.data.objects.new(n, wheel.data)
    bpy.context.collection.objects.link(o)
    o.location = P(sx * TRACK, ax, WZ)
    o.rotation_euler = (0, 0, 0 if sx > 0 else math.pi)
sp = bpy.data.objects.new("spare", wheel.data)
bpy.context.collection.objects.link(sp)
sp.location = P(0.24, -2.27, 1.16)
sp.rotation_euler = (0, 0, math.pi / 2 * 1)
bpy.data.objects.remove(wheel, do_unlink=True)

tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons)
print("SUV triangles:", tris)
export(os.path.abspath(OUT))
