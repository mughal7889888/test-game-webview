"""Builds public/assets/models/eagle.glb - a feathered golden eagle with a jointed wing rig.

Node hierarchy: eagle > wing_{L,R}_1 > wing_{L,R}_2 > wing_{L,R}_3, plus tail and head.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa

reset()
random.seed(7)
OUT = os.path.join(os.path.dirname(__file__), "../../public/assets/models/eagle.glb")
feather = material("feather", (1, 1, 1), 0.75, double=True)
beak = material("beak", (0.62, 0.42, 0.05), 0.35)
claw = material("claw", (0.02, 0.02, 0.02), 0.35)
eye = material("eye", (0.25, 0.10, 0.01), 0.08)

DARK, MID, GOLD, PALE = (0.075, 0.048, 0.030), (0.21, 0.125, 0.066), (0.50, 0.29, 0.105), (0.58, 0.49, 0.37)


def mix(a, b, t):
    t = max(0, min(1, t))
    return tuple(x * (1 - t) + y * t for x, y in zip(a, b))


class Mesh:
    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.float_color.new("AO")

    def face(self, vs, cols):
        try:
            f = self.bm.faces.new(vs)
        except ValueError:
            return
        for l, c in zip(f.loops, cols):
            l[self.col] = (*c, 1)

    def feather(self, x, f, z, ang, length, width, base, tip, droop=0.06, bars=0, roll=0.0, notch=0.0):
        """One vane in the wing plane. ang: 0 points backwards, + sweeps outwards (+x)."""
        n = 7
        dx, df = math.sin(ang), -math.cos(ang)
        px, pf = math.cos(ang), math.sin(ang)
        rows, cols = [], []
        j = random.uniform(0.9, 1.1)
        for i in range(n + 1):
            t = i / n
            w = width * min(1, 0.45 + 2.2 * t) * (1 - max(0, (t - 0.72) / 0.28) ** 2.2 * 0.92)
            if notch and t > 0.45:
                w *= 1 - notch * min(1, (t - 0.45) / 0.15)
            c = x + dx * length * t, f + df * length * t, z - droop * length * t * t
            row = []
            for s, lift in ((-1, 0.0), (0, 0.10), (1, 0.0)):
                row.append(self.bm.verts.new(P(c[0] + px * s * w / 2, c[1] + pf * s * w / 2, c[2] + lift * w + roll * s * w)))
            rows.append(row)
            cc = mix(base, tip, t ** 1.4)
            if bars and int(t * bars * 2) % 2:
                cc = mix(cc, DARK, 0.45)
            cols.append(tuple(v * j for v in cc))
        for i in range(n):
            for k in range(2):
                self.face((rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]),
                          (cols[i], mix(cols[i], DARK, 0.25), mix(cols[i + 1], DARK, 0.25), cols[i + 1]))

    def loft(self, rings, colors, sides=18):
        """rings: (centre xyz, radius_a, radius_b, axis) where axis 'f' or 'x' is the loft direction."""
        vs = []
        for (cx, cf, cz), ra, rb, ax in rings:
            ring = []
            for k in range(sides):
                a = 2 * math.pi * k / sides
                c, s = math.cos(a), math.sin(a)
                ring.append(self.bm.verts.new(P(cx + ra * c, cf, cz + rb * s) if ax == "f" else P(cx, cf + ra * c, cz + rb * s)))
            vs.append(ring)
        for i in range(len(vs) - 1):
            for k in range(sides):
                k2 = (k + 1) % sides
                self.face((vs[i][k], vs[i][k2], vs[i + 1][k2], vs[i + 1][k]), (colors[i], colors[i], colors[i + 1], colors[i + 1]))
        self.face(vs[0], [colors[0]] * sides)
        self.face(vs[-1], [colors[-1]] * sides)

    def done(self, name):
        bm = self.bm
        me = bpy.data.meshes.new(name)
        bm.normal_update()
        bm.to_mesh(me)
        bm.free()
        me.color_attributes.active_color = me.color_attributes["AO"]
        me.materials.append(feather)
        for p in me.polygons:
            p.use_smooth = True
        o = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(o)
        return o


def solid(o):
    ca = o.data.color_attributes.new("AO", "FLOAT_COLOR", "CORNER")
    for d in ca.data:
        d.color = (1, 1, 1, 1)
    o.data.color_attributes.active_color = ca
    return o


# ---- body
m = Mesh()
prof = [(-0.36, 0.015, 0.012, 0.0), (-0.30, 0.055, 0.04, 0.0), (-0.20, 0.088, 0.072, -0.005), (-0.08, 0.112, 0.105, -0.012), (0.04, 0.122, 0.122, -0.012),
        (0.14, 0.115, 0.112, 0.0), (0.22, 0.088, 0.086, 0.016), (0.28, 0.066, 0.066, 0.03)]
m.loft([((0, f, z), a, b, "f") for f, a, b, z in prof], [mix(MID, DARK, 0.3), MID, DARK, DARK, MID, mix(MID, GOLD, 0.25), mix(MID, GOLD, 0.6), GOLD], 22)
# contour feathers over the back, breast and flanks
for i in range(230):
    t = random.random()
    f = 0.24 - t * 0.52
    k = min(range(len(prof)), key=lambda q: abs(prof[q][0] - f))
    _, ra, rb, zc = prof[k]
    a = random.uniform(0, 2 * math.pi)
    c = mix(mix(GOLD, MID, t * 3), DARK, random.uniform(0, 0.7) * (0.4 + t))
    m.feather(ra * 0.97 * math.cos(a), f, zc + rb * 0.99 * math.sin(a), random.uniform(-0.12, 0.12) + math.cos(a) * -0.25, random.uniform(0.07, 0.11), 0.042, c, mix(c, PALE, 0.18),
              droop=0.5 * math.sin(a) if abs(math.sin(a)) > 0.2 else 0.1)
body = m.done("body")
leg = []
for sx in (1, -1):
    leg.append(tube([(sx * 0.05, -0.12, -0.10), (sx * 0.05, -0.20, -0.125), (sx * 0.048, -0.25, -0.115)], 0.014, beak, 8))
    for k in (-1, 0, 1):
        leg.append(tube([(sx * 0.048, -0.245, -0.117), (sx * 0.048 + k * 0.016, -0.285, -0.125), (sx * 0.048 + k * 0.02, -0.305, -0.142)], 0.006, claw, 6))
body = join([body] + [solid(o) for o in leg], "eagle")

# ---- head
m = Mesh()
m.loft([((0, -0.03, -0.012), 0.064, 0.064, "f"), ((0, 0.02, 0.0), 0.060, 0.058, "f"), ((0, 0.065, 0.012), 0.056, 0.053, "f"), ((0, 0.105, 0.016), 0.048, 0.044, "f"),
        ((0, 0.135, 0.010), 0.031, 0.030, "f"), ((0, 0.148, 0.006), 0.019, 0.020, "f")], [GOLD, GOLD, mix(GOLD, PALE, 0.1), mix(GOLD, MID, 0.35), MID, MID], 18)
for i in range(70):
    a, f = random.uniform(0, 2 * math.pi), random.uniform(-0.02, 0.09)
    c = mix(GOLD, MID, random.uniform(0, 0.6))
    m.feather(0.056 * math.cos(a), f, 0.006 + 0.055 * math.sin(a), 0, 0.06, 0.022, c, mix(c, PALE, 0.25), droop=0.2 * math.sin(a))
head = m.done("head")
bk = lathe([(0.0195, 0.145), (0.019, 0.165), (0.014, 0.185), (0.007, 0.200), (0.001, 0.208)], "f", 14, (0, 0, 0.004), beak)
for v in bk.data.vertices:
    d = max(0, -v.co.y - 0.16)
    v.co.z -= d * d * 11
hs = [head, solid(bk)]
for sx in (1, -1):
    hs.append(solid(lathe([(0, 0.006), (0.006, 0.004), (0.0085, 0)], "x", 12, (0, 0.112, 0.026), eye)))
    for v in hs[-1].data.vertices:
        v.co.x = sx * (v.co.x + 0.042)
    hs.append(solid(box(sx * 0.041, 0.112, 0.037, 0.012, 0.034, 0.006, claw, 0.002)))
head = join(hs, "head")
head.location = P(0, 0.28, 0.034)

# ---- tail fan
m = Mesh()
for i in range(12):
    s = (i - 5.5) / 5.5
    m.feather(s * 0.035, 0.0, 0.006 - abs(s) * 0.012, s * 0.42, 0.34 - abs(s) * 0.03, 0.066, mix(PALE, MID, 0.55), DARK, bars=4, droop=0.03)
for i in range(14):
    s = (i - 6.5) / 6.5
    m.feather(s * 0.04, 0.05, 0.018, s * 0.35, 0.15, 0.05, MID, mix(MID, GOLD, 0.3))
    m.feather(s * 0.04, 0.05, -0.014, s * 0.35, 0.15, 0.05, MID, PALE)
tail = m.done("tail")
tail.location = P(0, -0.30, 0.0)

# ---- wings: three segments, shoulder > elbow > wrist
SEG = [0.30, 0.36, 0.20]


def wing_segment(idx):
    m = Mesh()
    L = SEG[idx]
    ch = [(0.075, 0.034), (0.058, 0.026), (0.038, 0.017), (0.012, 0.007)]
    a, b = ch[idx], ch[idx + 1]
    rings = [((L * i / 5 - (0.02 if i == 0 else 0), 0.0, 0.0), a[0] + (b[0] - a[0]) * i / 5, a[1] + (b[1] - a[1]) * i / 5, "x") for i in range(6)]
    m.loft(rings, [mix(MID, GOLD, 0.25)] * 6, 14)
    if idx < 2:
        n = 8 if idx == 0 else 10
        for i in range(n):
            x = L * (i + 0.5) / n
            m.feather(x, -0.02, -0.003 + i * 0.0006, 0.03 + (0.16 * i / n if idx else 0), 0.36 - (0.03 * (1 - i / n) if idx == 0 else 0), 0.075, mix(MID, PALE, 0.35), DARK, bars=5, droop=0.08)
    else:
        for i in range(10):   # fingered primaries
            t = i / 9
            m.feather(0.02 + t * 0.17, -0.015 + t * 0.012, 0.0 + i * 0.0012, 0.22 + t * 1.22, 0.42 + 0.16 * math.sin(t * math.pi * 0.72), 0.070 - 0.012 * t, mix(PALE, MID, 0.35), DARK,
                      droop=-0.10 - 0.05 * t, bars=3, notch=0.42 if i > 3 else 0)
    # covert rows, top and underside
    for row, (off, ln, w) in enumerate(((0.0, 0.20, 0.055), (0.025, 0.135, 0.045), (0.045, 0.085, 0.036))):
        n = int(L / (w * 0.62))
        for i in range(n):
            x = L * (i + 0.5) / n + random.uniform(-0.004, 0.004)
            sweep = 0.05 + (0.15 * i / n if idx == 1 else 0) + (0.25 + 0.8 * i / n if idx == 2 else 0)
            top = mix(mix(MID, GOLD, 0.18 * row + random.uniform(0, 0.25)), DARK, 0.25 if row == 0 else 0)
            th = a[1] + (b[1] - a[1]) * i / n
            m.feather(x, off, th * (0.55 + row * 0.16), sweep, ln, w, top, mix(top, PALE, 0.22), droop=0.13)
            m.feather(x, off, -th * (0.55 + row * 0.14), sweep, ln, w, mix(top, DARK, 0.3), mix(top, PALE, 0.3), droop=-0.08)
    return m


for side, sx in (("L", 1), ("R", -1)):
    random.seed(11)
    parent = body
    loc = (sx * 0.085, 0.13, 0.045)
    for idx in range(3):
        m = wing_segment(idx)
        if sx < 0:
            for v in m.bm.verts:
                v.co.x *= -1
            bmesh.ops.reverse_faces(m.bm, faces=m.bm.faces)
        o = m.done(f"wing_{side}_{idx + 1}")
        o.parent = parent
        o.location = P(*loc)
        loc = (sx * SEG[idx], 0, 0)
        parent = o
head.parent = body
tail.parent = body
print("Eagle triangles:", sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons))
export(os.path.abspath(OUT))
