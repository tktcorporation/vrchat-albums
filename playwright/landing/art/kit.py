"""Blender で小物・人形・空を組み立てる部品。worlds.py から使う。"""

import bpy, bmesh, math, random
from mathutils import Vector


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()
    CACHE.clear()


MATS = {}


def rgb(h):
    h = h.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c) + (1,)


def mat(color, rough=0.6, metal=0.0, glow=0.0, clear=0.0, alpha=1.0, sss=0.0):
    key = (color, rough, metal, glow, clear, alpha, sss)
    if key in MATS:
        return MATS[key]
    m = bpy.data.materials.new(str(key))
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = rgb(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Transmission Weight"].default_value = clear
    b.inputs["Alpha"].default_value = alpha
    b.inputs["Subsurface Weight"].default_value = sss
    b.inputs["Subsurface Radius"].default_value = (0.2, 0.1, 0.08)
    if glow:
        b.inputs["Emission Color"].default_value = rgb(color)
        b.inputs["Emission Strength"].default_value = glow
    MATS[key] = m
    return m


CACHE = {}


def _put(key, build, m, loc, rot, parent, scale=(1, 1, 1)):
    """同じ形のメッシュを使い回す。物が増えても遅くならない。"""
    me = CACHE.get(key)
    if me is None:
        me = bpy.data.meshes.new("m")
        bm = bmesh.new()
        build(bm)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(None)
        CACHE[key] = me
    o = bpy.data.objects.new("o", me)
    bpy.context.scene.collection.objects.link(o)
    o.location, o.rotation_euler, o.scale = loc, rot, scale
    o.material_slots[0].link = "OBJECT"
    o.material_slots[0].material = m
    if parent:
        o.parent = parent
    return o


def _smooth(bm, test=lambda f: True):
    for f in bm.faces:
        f.smooth = test(f)


def box(loc, size, m, rot=(0, 0, 0), bevel=0.02, parent=None):
    bevel = min(bevel, min(size) * 0.45)

    def build(bm):
        bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, vec=size, verts=bm.verts)
        if bevel > 0.003:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=3, profile=0.5, affect="EDGES")

    return _put(("box", tuple(round(x, 3) for x in size), bevel), build, m, loc, rot, parent)


def ball(loc, r, m, scale=(1, 1, 1), rot=(0, 0, 0), parent=None, seg=32):
    def build(bm):
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=1)
        _smooth(bm)

    return _put(("ball", seg), build, m, loc, rot, parent, tuple(r * x for x in scale))


def cyl(loc, r, h, m, rot=(0, 0, 0), parent=None, r2=None, verts=32, bevel=0.0):
    r2 = r if r2 is None else r2

    def build(bm):
        bmesh.ops.create_cone(bm, cap_ends=True, radius1=r, radius2=r2, depth=h, segments=verts)
        if verts > 12:
            _smooth(bm, lambda f: len(f.verts) == 4)

    return _put(("cyl", round(r, 4), round(r2, 4), round(h, 4), verts), build, m, loc, rot, parent)


def ring(loc, R, r, m, rot=(0, 0, 0), parent=None):
    def build(bm):
        n, k = 64, 14
        vs = [
            [
                bm.verts.new(
                    (
                        (R + r * math.cos(6.2831853 * j / k)) * math.cos(6.2831853 * i / n),
                        (R + r * math.cos(6.2831853 * j / k)) * math.sin(6.2831853 * i / n),
                        r * math.sin(6.2831853 * j / k),
                    )
                )
                for j in range(k)
            ]
            for i in range(n)
        ]
        for i in range(n):
            for j in range(k):
                bm.faces.new((vs[i][j], vs[(i + 1) % n][j], vs[(i + 1) % n][(j + 1) % k], vs[i][(j + 1) % k]))
        _smooth(bm)

    return _put(("ring", R, r), build, m, loc, rot, parent)


def rod(a, b, r, m, parent=None):
    a, b = Vector(a), Vector(b)
    d = b - a
    o = cyl((a + b) / 2, r, d.length, m, parent=parent, verts=16)
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    ball(a, r, m, parent=parent, seg=16)
    ball(b, r, m, parent=parent, seg=16)
    return o


def light(kind, loc, power, color="#ffffff", size=1.0, target=None, spot=None):
    d = bpy.data.lights.new("l", kind)
    d.energy = power
    d.color = rgb(color)[:3]
    if kind == "AREA":
        d.size = size
    elif kind == "SUN":
        d.angle = size
    else:
        d.shadow_soft_size = size
    if spot:
        d.spot_size = math.radians(spot)
        d.spot_blend = 0.6
    o = bpy.data.objects.new("l", d)
    o.location = loc
    bpy.context.collection.objects.link(o)
    if target is not None:
        o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return o


def sky(stops, strength=1.0, stars=0.0, glow=None):
    """stops: [(高さ -1..1, 色)]。glow: (方向, 色, 鋭さ, 強さ) で太陽や月のまわりを明るくする。"""
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    n, l = w.node_tree.nodes, w.node_tree.links
    n.clear()
    out = n.new("ShaderNodeOutputWorld")
    bg = n.new("ShaderNodeBackground")
    l.new(bg.outputs[0], out.inputs[0])
    co = n.new("ShaderNodeTexCoord")
    sep = n.new("ShaderNodeSeparateXYZ")
    l.new(co.outputs["Generated"], sep.inputs[0])
    mr = n.new("ShaderNodeMapRange")
    mr.inputs[1].default_value = -1
    mr.inputs[2].default_value = 1
    l.new(sep.outputs[2], mr.inputs[0])
    ramp = n.new("ShaderNodeValToRGB")
    l.new(mr.outputs[0], ramp.inputs[0])
    els = ramp.color_ramp.elements
    while len(els) > 1:
        els.remove(els[-1])
    for i, (z, c) in enumerate(stops):
        e = els[0] if i == 0 else els.new((z + 1) / 2)
        e.position = (z + 1) / 2
        e.color = rgb(c)
    col = ramp.outputs[0]

    def add(sock_a, sock_b):
        a = n.new("ShaderNodeVectorMath")
        a.operation = "ADD"
        l.new(sock_a, a.inputs[0])
        l.new(sock_b, a.inputs[1])
        return a.outputs[0]

    if glow:
        for direction, c, sharp, power in glow:
            dot = n.new("ShaderNodeVectorMath")
            dot.operation = "DOT_PRODUCT"
            l.new(co.outputs["Generated"], dot.inputs[0])
            dot.inputs[1].default_value = Vector(direction).normalized()
            mx = n.new("ShaderNodeMath")
            mx.operation = "MAXIMUM"
            mx.inputs[1].default_value = 0
            l.new(dot.outputs["Value"], mx.inputs[0])
            pw = n.new("ShaderNodeMath")
            pw.operation = "POWER"
            pw.inputs[1].default_value = sharp
            l.new(mx.outputs[0], pw.inputs[0])
            sc = n.new("ShaderNodeVectorMath")
            sc.operation = "SCALE"
            sc.inputs[0].default_value = [x * power for x in rgb(c)[:3]]
            l.new(pw.outputs[0], sc.inputs["Scale"])
            col = add(col, sc.outputs[0])
    if stars:
        for scale, th, power in ((110, 0.075, 1.6), (45, 0.045, 4.5)):
            v = n.new("ShaderNodeTexVoronoi")
            v.inputs["Scale"].default_value = scale
            l.new(co.outputs["Generated"], v.inputs["Vector"])
            m = n.new("ShaderNodeMapRange")
            m.inputs[1].default_value = 0
            m.inputs[2].default_value = th
            m.inputs[3].default_value = power * stars
            m.inputs[4].default_value = 0
            l.new(v.outputs["Distance"], m.inputs[0])
            sc = n.new("ShaderNodeVectorMath")
            sc.operation = "SCALE"
            sc.inputs[0].default_value = (0.85, 0.92, 1.0)
            l.new(m.outputs[0], sc.inputs["Scale"])
            col = add(col, sc.outputs[0])
    l.new(col, bg.inputs[0])
    bg.inputs[1].default_value = strength


def water(z, color, size=400, rough=0.03, bump=0.12, scale=1.2, loc=(0, 0), stretch=(1, 1, 1)):
    me = bpy.data.meshes.new("water")
    h = size / 2
    me.from_pydata([(-h, -h, 0), (h, -h, 0), (h, h, 0), (-h, h, 0)], [], [(0, 1, 2, 3)])
    o = bpy.data.objects.new("water", me)
    bpy.context.scene.collection.objects.link(o)
    o.location = (loc[0], loc[1], z)
    m = bpy.data.materials.new("water")
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n["Principled BSDF"]
    b.inputs["Base Color"].default_value = rgb(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Specular IOR Level"].default_value = 0.9
    co = n.new("ShaderNodeTexCoord")
    mp = n.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = stretch
    l.new(co.outputs["Object"], mp.inputs[0])
    t = n.new("ShaderNodeTexNoise")
    t.inputs["Scale"].default_value = scale
    t.inputs["Detail"].default_value = 4
    l.new(mp.outputs[0], t.inputs["Vector"])
    bp = n.new("ShaderNodeBump")
    bp.inputs["Strength"].default_value = bump
    bp.inputs["Distance"].default_value = 0.2
    l.new(t.outputs[0], bp.inputs["Height"])
    l.new(bp.outputs[0], b.inputs["Normal"])
    o.data.materials.append(m)
    return o


def cloud(loc, s, m, seed=0, flat=0.62):
    r = random.Random(seed)
    for i in range(14):
        a = r.uniform(-1, 1)
        h = (1 - abs(a)) * r.uniform(0.2, 1)
        ball(
            (loc[0] + a * 2.2 * s, loc[1] + r.uniform(-0.6, 0.6) * s, loc[2] + h * s * 0.9),
            s * r.uniform(0.45, 0.85) * (1.15 - 0.5 * abs(a)),
            m,
            scale=(1.15, 1, flat + 0.25),
            seg=24,
        )


def tree(loc, s, trunk, leaf, seed=0, n=12, spread=1.0):
    r = random.Random(seed)
    x, y, z = loc
    rod((x, y, z), (x + 0.1 * s, y, z + 1.5 * s), 0.12 * s, trunk)
    for i in range(4):
        a = r.uniform(0, 6.28)
        rod(
            (x + 0.1 * s, y, z + (1.0 + i * 0.12) * s),
            (x + math.cos(a) * 0.9 * s, y + math.sin(a) * 0.9 * s, z + 2.0 * s),
            0.06 * s,
            trunk,
        )
    for i in range(n):
        a, d = r.uniform(0, 6.28), r.uniform(0, 1.1) * s * spread
        ball(
            (x + math.cos(a) * d, y + math.sin(a) * d, z + (2.1 + r.uniform(-0.2, 0.8)) * s),
            r.uniform(0.45, 0.75) * s,
            leaf[i % len(leaf)],
            seg=20,
            scale=(1, 1, 0.8),
        )


SKIN = "#f6cfb8"


def avatar(
    loc,
    face=0.0,
    hair="#5a4636",
    outfit="#e9e4dc",
    accent="#e88b3a",
    ears=None,
    style="short",
    arms="down",
    eye="#3a6ea8",
    s=1.0,
    sit=False,
    tilt=0.0,
    skirt=True,
    shut=False,
):
    """顔の大きい小さな人形。face=0 で -Y を向く。"""
    root = bpy.data.objects.new("a", None)
    bpy.context.collection.objects.link(root)
    root.location = loc
    root.rotation_euler = (0, 0, face)
    root.scale = (s, s, s)
    P = dict(parent=root)
    sk, hr, of, ac = mat(SKIN, 0.5, sss=0.15), mat(hair, 0.38), mat(outfit, 0.75), mat(accent, 0.6)
    dark, white = mat("#241d22", 0.3), mat("#ffffff", 0.3, glow=0.6)
    dz = -0.27 if sit else 0
    # 脚
    for x in (-0.085, 0.085):
        if sit:
            rod((x, 0, 0.26), (x, -0.26, 0.26), 0.055, sk, **P)
            rod((x, -0.26, 0.26), (x, -0.28, 0.02), 0.05, sk, **P)
            ball((x, -0.31, 0.0), 0.07, ac, (1, 1.4, 0.8), **P)
        else:
            rod((x, 0, 0.45), (x, 0, 0.08), 0.055, sk, **P)
            ball((x, -0.03, 0.055), 0.07, ac, (1, 1.45, 0.85), **P)
    # 体
    cyl((0, 0, 0.60 + dz), 0.23 if skirt else 0.16, 0.44, of, r2=0.095, bevel=0.02, **P)
    ring((0, 0, 0.79 + dz), 0.095, 0.03, ac, **P)
    ball((0, -0.115, 0.76 + dz), 0.035, ac, **P)
    # 腕
    zs = 0.74 + dz
    poses = {
        "down": ((-0.12, 0), (-0.25, -0.03, 0.50)),
        "up": ((-0.12, 0), (-0.30, -0.04, 1.06)),
        "front": ((-0.12, 0), (-0.13, -0.27, 0.72)),
        "wide": ((-0.12, 0), (-0.40, -0.03, 0.80)),
    }
    left, right = arms if isinstance(arms, tuple) else (arms, arms)
    for side, pose in ((1, left), (-1, right)):
        a, b = poses[pose]
        e = (b[0] * side, b[1], b[2] + dz)
        rod((a[0] * side, 0, zs), e, 0.045, of, **P)
        ball(e, 0.055, sk, **P)
    # 頭
    h = bpy.data.objects.new("h", None)
    bpy.context.collection.objects.link(h)
    h.parent = root
    h.location = (0, 0, 1.03 + dz)
    h.rotation_euler = (0, tilt, 0)
    H = dict(parent=h)
    ball((0, 0, 0), 0.27, sk, (1.02, 0.95, 0.94), **H)
    ball((0, 0.045, 0.035), 0.292, hr, (1.04, 1, 1), **H)
    for i, x in enumerate((-0.2, -0.11, 0, 0.11, 0.2)):
        ball(
            (x, -0.205 + abs(x) * 0.45, 0.15 - abs(x) * 0.28),
            0.095,
            hr,
            (0.85, 0.55, 1.15 + abs(x) * 2.2),
            rot=(0.25, x * 1.6, 0),
            **H
        )
    if style == "long":
        ball((0, 0.13, -0.24), 0.24, hr, (1.05, 0.62, 1.55), **H)
    if style == "twin":
        for x in (-1, 1):
            ball((x * 0.30, 0.07, 0.06), 0.06, ac, **H)
            ball((x * 0.37, 0.08, -0.18), 0.105, hr, (0.8, 0.8, 2.3), rot=(0, -x * 0.22, 0), **H)
    if style == "bun":
        for x in (-1, 1):
            ball((x * 0.19, 0.07, 0.27), 0.105, hr, **H)
    if ears in ("cat", "fox"):
        k = 1.0 if ears == "cat" else 1.35
        for x in (-1, 1):
            cyl(
                (x * 0.16, 0.02, 0.29 + 0.03 * k),
                0.085,
                0.17 * k,
                hr,
                r2=0.012,
                rot=(0, x * 0.32, 0),
                verts=20,
                **H
            )
            cyl(
                (x * 0.16, -0.03, 0.285 + 0.03 * k),
                0.05,
                0.12 * k,
                mat("#f3b9b4", 0.7),
                r2=0.008,
                rot=(0, x * 0.32, 0),
                verts=20,
                **H
            )
    if ears == "rabbit":
        for x in (-1, 1):
            ball((x * 0.11, 0.03, 0.43), 0.07, hr, (0.85, 0.5, 2.9), rot=(0, x * 0.16, 0), **H)
            ball(
                (x * 0.11, -0.002, 0.43),
                0.045,
                mat("#f3b9b4", 0.7),
                (0.8, 0.4, 3.4),
                rot=(0, x * 0.16, 0),
                **H
            )
    if ears == "horn":
        for x in (-1, 1):
            cyl(
                (x * 0.16, -0.02, 0.30),
                0.045,
                0.17,
                mat("#f4e6c8", 0.4),
                r2=0.008,
                rot=(0, x * 0.45, 0),
                verts=20,
                **H
            )
    for x in (-1, 1):
        if shut:
            ball((x * 0.105, -0.247, -0.035), 0.04, dark, (1.1, 0.25, 0.22), rot=(0, x * 0.15, 0), **H)
        else:
            ball((x * 0.105, -0.238, -0.03), 0.05, dark, (0.82, 0.34, 1.25), **H)
            ball((x * 0.105, -0.251, -0.048), 0.036, mat(eye, 0.3, glow=0.25), (0.8, 0.3, 0.95), **H)
            ball((x * 0.105 - 0.015, -0.262, -0.008), 0.014, white, (1, 0.5, 1), **H)
        ball((x * 0.17, -0.205, -0.105), 0.035, mat("#f29f98", 0.8), (1, 0.3, 0.55), rot=(0, 0, x * 0.5), **H)
    ball((0, -0.256, -0.115), 0.018, mat("#b0505a", 0.6), (1.3, 0.35, 0.7), **H)
    if ears in ("cat", "fox") and not sit:
        ball(
            (0.13, 0.24, 0.42), 0.085 if ears == "cat" else 0.13, hr, (0.7, 1.6, 1.0), rot=(0.8, 0, -0.5), **P
        )
    return root


def camera(loc, target, lens=35, dof=None, fstop=2.8):
    c = bpy.data.cameras.new("c")
    c.lens = lens
    o = bpy.data.objects.new("c", c)
    bpy.context.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    if dof:
        c.dof.use_dof = True
        c.dof.focus_distance = (Vector(dof) - Vector(loc)).length
        c.dof.aperture_fstop = fstop
    bpy.context.scene.camera = o
    return o


def render(path, w, h, exposure=0.0):
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = 40
    s.cycles.use_adaptive_sampling = True
    s.cycles.adaptive_threshold = 0.03
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 5
    s.cycles.sample_clamp_indirect = 4
    s.render.resolution_x, s.render.resolution_y = w, h
    s.view_settings.view_transform = "AgX"
    s.view_settings.look = "AgX - Punchy"
    s.view_settings.exposure = exposure
    s.render.image_settings.file_format = "JPEG"
    s.render.image_settings.quality = 86
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)
