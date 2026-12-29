"""Small modelling helpers on top of bmesh.

Authoring space for vehicles: x = left, f = forward, z = up.
Blender -Y is "forward" so exported glTF models face +Z.
"""
import math
import bpy  # must come first: it provides bmesh and mathutils
import bmesh
from mathutils import Matrix, Vector


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, rough=0.5, metal=0.0, emit=None, alpha=1.0, double=False):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Alpha"].default_value = alpha
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = 1
    m.use_backface_culling = not double
    return m


def P(x, f, z):
    return Vector((x, -f, z))


def obj_from_bm(bm, name, mat=None, smooth=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    if mat:
        me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = smooth
    return o


def activate(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def apply_mods(o):
    activate(o)
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    return o


def bevel(o, width=0.02, segments=3, angle=35):
    m = o.modifiers.new("b", "BEVEL")
    m.width = width
    m.segments = segments
    m.limit_method = "ANGLE"
    m.angle_limit = math.radians(angle)
    m.harden_normals = False
    m.use_clamp_overlap = True
    return apply_mods(o)


def boolean(o, cutter, op="DIFFERENCE"):
    m = o.modifiers.new("c", "BOOLEAN")
    m.object = cutter
    m.operation = op
    m.solver = "EXACT"
    apply_mods(o)
    bpy.data.objects.remove(cutter, do_unlink=True)
    return o


def prism(points, x0, x1, name="prism", mat=None):
    """Extrude a side profile [(f, z), ...] from x0 to x1."""
    bm = bmesh.new()
    a = [bm.verts.new(P(x0, f, z)) for f, z in points]
    b = [bm.verts.new(P(x1, f, z)) for f, z in points]
    n = len(points)
    bm.faces.new(a)
    bm.faces.new(list(reversed(b)))
    for i in range(n):
        bm.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n]))
    return obj_from_bm(bm, name, mat)


def box(cx, cf, cz, sx, sf, sz, mat=None, bev=0.0, seg=2, rot=None, name="box"):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(sx, sf, sz), verts=bm.verts)
    if rot is not None:
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=rot, verts=bm.verts)
    bmesh.ops.translate(bm, vec=P(cx, cf, cz), verts=bm.verts)
    o = obj_from_bm(bm, name, mat)
    if bev:
        bevel(o, bev, seg)
    return o


def tube(path, r, mat=None, sides=10, closed=False, name="tube"):
    """Round tube along authoring-space points."""
    pts = [P(*p) for p in path]
    bm = bmesh.new()
    n = len(pts)
    rings = []
    ref = None
    for i, p in enumerate(pts):
        if closed:
            t = (pts[(i + 1) % n] - pts[i - 1]).normalized()
        else:
            t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        if ref is None:
            ref = t.orthogonal().normalized()
        ref = (ref - t * ref.dot(t)).normalized()
        bi = t.cross(ref)
        rings.append([bm.verts.new(p + (ref * math.cos(a) + bi * math.sin(a)) * r)
                      for a in (2 * math.pi * k / sides for k in range(sides))])
    for i in range(n if closed else n - 1):
        A, B = rings[i], rings[(i + 1) % n]
        for k in range(sides):
            bm.faces.new((A[k], A[(k + 1) % sides], B[(k + 1) % sides], B[k]))
    if not closed:
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
    return obj_from_bm(bm, name, mat)


def rounded(path, radius=0.06, seg=4):
    """Round the corners of a polyline."""
    pts = [Vector(p) for p in path]
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        a, b, c = pts[i - 1], pts[i], pts[i + 1]
        r = min(radius, (a - b).length * 0.45, (c - b).length * 0.45)
        p0 = b + (a - b).normalized() * r
        p1 = b + (c - b).normalized() * r
        for k in range(seg + 1):
            t = k / seg
            out.append(p0 * (1 - t) ** 2 + b * 2 * t * (1 - t) + p1 * t * t)
    out.append(pts[-1])
    return [tuple(p) for p in out]


def lathe(profile, axis="x", segs=48, center=(0, 0, 0), mat=None, name="lathe", closed=False):
    """Revolve [(radius, along), ...] about the x, f or z axis."""
    bm = bmesh.new()
    rings = []
    for s in range(segs):
        a = 2 * math.pi * s / segs
        ring = []
        for r, t in profile:
            c, d = math.cos(a) * r, math.sin(a) * r
            p = {"x": (t, c, d), "f": (c, t, d), "z": (c, d, t)}[axis]
            ring.append(bm.verts.new(P(p[0] + center[0], p[1] + center[1], p[2] + center[2])))
        rings.append(ring)
    m = len(profile)
    for s in range(segs):
        A, B = rings[s], rings[(s + 1) % segs]
        for k in range(m if closed else m - 1):
            try:
                bm.faces.new((A[k], A[(k + 1) % m], B[(k + 1) % m], B[k]))
            except ValueError:
                pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    return obj_from_bm(bm, name, mat)


def mirrored(fn):
    """Build a part for both sides; fn receives the side sign."""
    return [fn(1), fn(-1)]


def slice_mesh(o, step=0.12):
    """Cut a mesh along regular planes so later deforms and vertex AO have resolution."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for ax in range(3):
        lo = min(v.co[ax] for v in bm.verts)
        hi = max(v.co[ax] for v in bm.verts)
        k = math.floor(lo / step) + 1
        while k * step < hi:
            no = Vector((0, 0, 0))
            no[ax] = 1
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:],
                                   plane_co=no * (k * step + 0.0007), plane_no=no, dist=1e-4)
            k += 1
    bm.to_mesh(o.data)
    bm.free()


def deform(o, fn):
    for v in o.data.vertices:
        x, f, z = fn(v.co.x, -v.co.y, v.co.z)
        v.co = P(x, f, z)


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    return o


def set_sharp(o, angle=38):
    activate(o)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def bake_ao(objs, samples=48, distance=0.7):
    """Bake ambient occlusion into a vertex colour layer (exported as COLOR_0)."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    if sc.world is None:
        sc.world = bpy.data.worlds.new("w")
    sc.world.light_settings.distance = distance
    for o in objs:
        ca = o.data.color_attributes.new("AO", "FLOAT_COLOR", "CORNER")
        o.data.color_attributes.active_color = ca
        activate(o)
        bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")


def export(path):
    for me in bpy.data.meshes:      # the exporter only writes the render-active colour layer
        if len(me.color_attributes):
            me.color_attributes.active_color_index = me.color_attributes.render_color_index = 0
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", export_yup=True, export_apply=True,
        export_animations=False, export_vertex_color="ACTIVE", export_all_vertex_colors=False,
        export_active_vertex_color_when_no_material=True, export_texcoords=False)
