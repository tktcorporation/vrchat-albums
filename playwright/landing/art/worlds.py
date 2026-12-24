"""見本のアルバムに使う、架空のワールドの写真を描く。

Python 3.13 に bpy（Blender）を入れて実行すると、../photos に書き出す。1 枚に 1 分ほどかかる。
    pip install bpy
    python playwright/landing/art/worlds.py             # すべて
    python playwright/landing/art/worlds.py snow cafe-1 # ワールドか写真を選んで
"""

import sys, os, math, random

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import bpy

R = math.radians
# 横長・縦長・人のいないワールドの絵・大きく開いて見せる写真
W, T, P, L = (1600, 900), (900, 1600), (1200, 900), (2560, 1440)

# 見本の登場人物。どれも架空。
CAST = {
    "momo": dict(
        hair="#f2a7b5", outfit="#fff4ef", accent="#e8637c", ears="rabbit", style="long", eye="#b8476a"
    ),
    "kuro": dict(
        hair="#2a2733", outfit="#34364a", accent="#f0a13a", ears="cat", style="short", eye="#e0a02a"
    ),
    "sora": dict(hair="#a9c9ee", outfit="#f3f6fb", accent="#3f74c9", ears=None, style="twin", eye="#2f6fc4"),
    "mugi": dict(
        hair="#d99a4e", outfit="#e9dcc3", accent="#7b9c5a", ears="fox", style="short", eye="#4f8a4a"
    ),
    "yuki": dict(
        hair="#eceaf2", outfit="#8fb3c9", accent="#ffffff", ears="horn", style="long", eye="#6f8fd0"
    ),
    "nagi": dict(hair="#5a4636", outfit="#2f5d62", accent="#f2d28b", ears=None, style="bun", eye="#7a5230"),
}


def who(n, loc, face=0, **k):
    return avatar(loc, R(face), **{**CAST[n], **k})


def station():
    sky(
        [
            (-1, "#33406e"),
            (-0.02, "#f7a873"),
            (0.05, "#fbb685"),
            (0.16, "#ec8f8f"),
            (0.36, "#9a78b8"),
            (0.7, "#4b5aa3"),
            (1, "#33428a"),
        ],
        1.0,
        glow=[((-0.35, 1, 0.07), "#ffd9a0", 700, 9), ((-0.35, 1, 0.07), "#ff9d5c", 14, 0.55)],
    )
    light("SUN", (0, 0, 9), 3.2, "#ffb27a", 0.02, target=(3.2, -9, 7.6))
    light("AREA", (3, -7, 6), 160, "#a9b6ff", 6, target=(0, 0, 0))
    water(-0.35, "#22355f", bump=0.10, scale=0.9)
    c = mat("#ffd5c4", 1)
    for i, (x, y, z, s) in enumerate(
        [(-60, 150, 14, 9), (45, 170, 20, 11), (95, 160, 12, 8), (-110, 160, 24, 9), (5, 190, 9, 6)]
    ):
        cloud((x, y, z), s, c, i)
    conc, edge, wood, dk, steel = (
        mat("#cbb9ad", 0.8),
        mat("#f2c33c", 0.6),
        mat("#8a5a3c", 0.6),
        mat("#3f3440", 0.6),
        mat("#8d8a96", 0.35, 0.7),
    )
    box((0, 0, -0.12), (16, 3.2, 0.3), conc)
    box((0, 1.38, 0.035), (16, 0.2, 0.012), edge, bevel=0)
    for x in range(-7, 8, 2):
        cyl((x, 0, -1), 0.16, 1.8, conc)
    for x in (-3.4, 0.2, 3.8):
        rod((x, -0.9, 0), (x, -0.9, 2.5), 0.05, dk)
        rod((x, -0.9, 2.3), (x, 0.55, 2.62), 0.035, dk)
    box((0.2, -0.25, 2.62), (8.6, 2.1, 0.07), wood, rot=(R(6), 0, 0))
    for x in (-3, -1.5, 0, 1.5, 3, 4):
        box((x + 0.2, -0.25, 2.57), (0.06, 2.0, 0.08), dk, rot=(R(6), 0, 0))
    box((-1.4, -0.72, 0.42), (1.7, 0.42, 0.06), wood)
    box((-1.4, -0.93, 0.72), (1.7, 0.05, 0.34), wood, rot=(R(-8), 0, 0))
    for x in (-2.1, -0.7):
        box((x, -0.72, 0.2), (0.06, 0.36, 0.4), dk)
    # 駅名標
    for x in (2.05, 3.15):
        rod((x, -0.95, 0), (x, -0.95, 1.55), 0.03, dk)
    box((2.6, -0.95, 1.3), (1.5, 0.05, 0.62), mat("#f7f3ec", 0.6))
    box((2.6, -0.98, 1.17), (1.5, 0.02, 0.07), mat("#e8833a", 0.6), bevel=0)
    box((2.6, -0.985, 1.40), (0.5, 0.012, 0.10), dk, bevel=0)
    box((2.6, -0.985, 1.07), (0.28, 0.012, 0.04), dk, bevel=0)
    # 線路
    for y in (2.2, 3.1):
        box((0, y, -0.27), (160, 0.06, 0.08), steel, bevel=0)
    for i in range(-60, 60):
        box((i * 0.8, 2.65, -0.33), (0.22, 1.5, 0.07), dk, bevel=0)
    for x in range(-28, 40, 8):
        rod((x, 4.1, -1), (x, 4.1, 4.4), 0.06, dk)
        rod((x, 4.1, 4.1), (x, 2.4, 4.1), 0.04, dk)
    box((0, 2.65, 4.0), (160, 0.012, 0.012), dk, bevel=0)
    box((0, 2.65, 4.35), (160, 0.012, 0.012), dk, bevel=0)
    ball((-0.4, -0.75, 2.36), 0.09, mat("#ffe2ae", 0.4, glow=14))
    light("POINT", (-0.4, -0.5, 2.2), 26, "#ffce8a", 0.1)
    ball((3.0, -0.75, 2.36), 0.09, mat("#ffe2ae", 0.4, glow=14))
    light("POINT", (3.0, -0.5, 2.2), 26, "#ffce8a", 0.1)


def train():
    body, cream, glass = mat("#e4694a", 0.35), mat("#f7ead6", 0.4), mat("#ffdf9e", 0.2, glow=2.2)
    dk = mat("#3a3038", 0.6)
    for k in range(2):
        x0 = 7.0 + k * 7.4
        box((x0, 2.65, 0.85), (7, 1.5, 1.0), body, bevel=0.12)
        box((x0, 2.65, 1.75), (7, 1.5, 1.1), cream, bevel=0.18)
        box((x0, 2.65, 2.35), (6.7, 1.3, 0.14), dk, bevel=0.05)
        for i in range(6):
            box((x0 - 2.7 + i * 1.08, 1.88, 1.68), (0.78, 0.05, 0.6), glass, bevel=0.04)
        for i in (-2.4, 2.4):
            cyl((x0 + i, 2.65, 0.05), 0.34, 1.1, dk, rot=(R(90), 0, 0))
    box((3.47, 2.65, 1.72), (0.05, 1.1, 0.6), glass, bevel=0.04)
    for y in (2.2, 3.1):
        ball((3.45, y, 0.95), 0.11, mat("#fff3cf", 0.3, glow=18))


STATION = [
    ("station-0", P, lambda: (train(), camera((-3.4, -2.6, 2.0), (3.2, 3.2, 1.0), 24))),
    (
        "station-1",
        W,
        lambda: (
            who("momo", (-1.75, -0.62, 0.13), 172, sit=True),
            who("kuro", (-1.1, -0.62, 0.13), 188, sit=True, tilt=0.12),
            camera((-1.1, -5.6, 1.15), (0.35, 3, 1.35), 28),
        ),
    ),
    (
        "station-2",
        L,
        lambda: (
            train(),
            who("sora", (0.4, 0.75, 0.03), 150, arms=("up", "down")),
            who("mugi", (1.2, 0.55, 0.03), 165),
            camera((-3.6, -1.9, 1.5), (2.7, 2.3, 1.15), 27),
        ),
    ),
    (
        "station-3",
        T,
        lambda: (
            who("momo", (6.0, 1.0, 0.03), 180, arms="wide"),
            camera((6.0, -2.6, 0.8), (5.6, 4, 2.2), 24),
        ),
    ),
    (
        "station-4",
        W,
        lambda: (
            who("momo", (5.18, 0.2, 0.03), 12, arms=("front", "up"), tilt=0.1),
            who("kuro", (5.8, 0.42, 0.03), 0, shut=True),
            who("sora", (6.4, 0.22, 0.03), -12, arms=("up", "down"), tilt=-0.12),
            camera((5.9, -2.75, 1.05), (5.8, 0.4, 1.02), 34, dof=(5.8, 0.2, 1)),
        ),
    ),
]


def library():
    sky([(-1, "#6db7d8"), (0, "#d8f0f6"), (0.1, "#a9dbf0"), (0.5, "#5fb0e0"), (1, "#3b86cb")], 1.15)
    light("SUN", (0, 0, 9), 4.5, "#fff0d2", 0.02, target=(-5, -9, -1.5))
    light("AREA", (0, -4, 4.2), 130, "#ffe3bd", 5, target=(0, 2, 0))
    water(-1.5, "#2a86a8", bump=0.16, scale=0.5, loc=(0, 210))
    for i, (x, y, z, s) in enumerate([(-40, 160, 16, 10), (38, 175, 20, 12), (90, 180, 10, 8)]):
        cloud((x, y, z), s, mat("#ffffff", 1, glow=0.12), i + 20)
    fl, wd, dw, wall = mat("#a97850", 0.35), mat("#9a6a45", 0.5), mat("#6d4630", 0.5), mat("#efe5d6", 0.8)
    for i in range(-14, 15):
        box((i * 0.5, 0, -0.05), (0.49, 11, 0.1), fl, bevel=0.004)
    box((0, 0, 5.1), (14, 11, 0.15), wall)
    # 奥の大きな窓
    for x in range(-6, 7, 2):
        box((x, 5, 2.5), (0.12, 0.16, 5.1), dw)
    for z in (0.35, 3.4):
        box((0, 5, z), (13, 0.14, 0.1), dw)
    ring((0, 5, 3.4), 1.0, 0.05, dw, rot=(R(90), 0, 0))
    r = random.Random(4)
    pal = ["#c8553d", "#e0a458", "#3d6b7d", "#f0e0c6", "#7a9e7e", "#30475e", "#d98a7b", "#b7c9d6", "#8d5a86"]
    for sx in (-1, 1):
        box((sx * 6.0, 0, 2.5), (0.1, 10, 5), dw)
        for k in range(4):
            y0 = -3.6 + k * 2.4
            for y in (y0 - 1.15, y0 + 1.15):
                box((sx * 5.72, y, 2.3), (0.55, 0.07, 4.6), wd)
            for j in range(7):
                z = 0.12 + j * 0.72
                box((sx * 5.72, y0, z), (0.55, 2.3, 0.06), wd)
                if j == 6:
                    continue
                y = y0 - 1.06
                while y < y0 + 1.0:
                    t = r.uniform(0.05, 0.12)
                    h = r.uniform(0.36, 0.58)
                    if r.random() < 0.9:
                        box(
                            (sx * 5.66, y + t / 2, z + 0.03 + h / 2),
                            (0.36, t * 0.94, h),
                            mat(r.choice(pal), 0.7),
                            bevel=0.006,
                        )
                    y += t
    # 机と本
    for x, y in ((-1.9, 1.6), (1.9, 1.6)):
        cyl((x, y, 0.72), 0.85, 0.07, wd, bevel=0.015)
        cyl((x, y, 0.36), 0.07, 0.7, dw)
        cyl((x, y, 0.03), 0.4, 0.05, dw)
        for i in range(4):
            box(
                (x - 0.3, y + 0.1, 0.79 + i * 0.06),
                (0.42, 0.3, 0.055),
                mat(pal[(i * 2 + int(x > 0)) % 9], 0.7),
                rot=(0, 0, i * 0.25),
                bevel=0.008,
            )
        cyl((x + 0.38, y - 0.1, 0.86), 0.03, 0.22, mat("#d9b45f", 0.3, 0.8))
        ball((x + 0.38, y - 0.1, 1.02), 0.11, mat("#ffe0a0", 0.4, glow=7), (1, 1, 0.7))
    box((0, 0.6, 0.004), (3.0, 4.4, 0.012), mat("#b9584a", 0.95), bevel=0)
    box((0, 0.6, 0.008), (2.6, 4.0, 0.012), mat("#e9d3b0", 0.95), bevel=0)
    for x, s in ((-4.4, 3), (4.5, 4)):
        cyl((x, 4.1, 0.25), 0.3, 0.5, mat("#d8cfc2", 0.8), r2=0.36)
        for i in range(12):
            a = i * 0.52
            ball(
                (x + math.cos(a) * 0.42, 4.1 + math.sin(a) * 0.36, 1.0 + (i % 4) * 0.22),
                0.3,
                mat(["#4d7c4f", "#6a9a5b"][i % 2], 0.7),
                (1, 0.28, 0.6),
                rot=(a, 0.7, a),
                seg=16,
            )
    for x in (-2.6, 0, 2.6):
        rod((x, 0, 5), (x, 0, 3.7), 0.012, dw)
        ball((x, 0, 3.6), 0.2, mat("#ffe7b8", 0.4, glow=5))


LIBRARY = [
    ("library-0", P, lambda: (camera((-1.6, -4.6, 1.9), (0.9, 4, 2.0), 20),)),
    (
        "library-1",
        W,
        lambda: (
            who("nagi", (-1.9, 0.55, 0.0), 180),
            who("yuki", (0, 3.7, 0), 180, arms="wide"),
            camera((0, -5.2, 1.75), (0, 4, 2.0), 21),
        ),
    ),
    (
        "library-2",
        W,
        lambda: (
            who("nagi", (4.35, 1.2, 0), -110, arms=("up", "down")),
            who("mugi", (3.4, 0.2, 0), -160, arms="front"),
            camera((1.2, -2.2, 1.35), (5.2, 1.7, 1.25), 27),
        ),
    ),
    ("library-3", T, lambda: (who("yuki", (0.2, 3.5, 0), 185), camera((0.4, -1.6, 1.0), (0.1, 5, 2.35), 22))),
    (
        "library-4",
        W,
        lambda: (
            who("nagi", (-0.42, 2.2, 0), 14, tilt=0.1),
            who("yuki", (0.32, 2.35, 0), -8, arms=("wide", "up"), shut=True),
            camera((0, -0.6, 1.12), (0, 2.6, 1.06), 34, dof=(0, 2.2, 1)),
        ),
    ),
]


def rooftop():
    sky(
        [(-1, "#0a0a1c"), (0, "#3a2352"), (0.12, "#251c4a"), (0.5, "#10122e"), (1, "#070919")], 1.0, stars=0.8
    )
    r = random.Random(8)
    wins = [
        mat(c, 0.4, glow=g)
        for c, g in (("#ffb347", 1.5), ("#52b7ff", 1.3), ("#ff6fb0", 1.3), ("#ffd28a", 1.9))
    ]
    tower = [mat(c, 0.35) for c in ("#1c1b33", "#241d3d", "#161a30")]
    for i in range(70):
        a = r.uniform(-1.25, 1.25)
        d = r.uniform(14, 60)
        x, y = math.sin(a) * d, math.cos(a) * d + 3
        w, h = r.uniform(2.4, 5), r.uniform(5, 19) * (0.6 + d / 60)
        box((x, y, h / 2 - 9), (w, w, h), tower[i % 3], bevel=0)
        for _ in range(int(h * 2.4)):
            k = r.choice(wins)
            zz = r.uniform(0.4, h - 0.4) - 9
            box(
                (x + r.uniform(-w / 2 + 0.3, w / 2 - 0.3), y - w / 2 - 0.02, zz),
                (r.uniform(0.2, 0.6), 0.03, 0.22),
                k,
                bevel=0,
            )
        if i % 9 == 0:
            box(
                (x, y - w / 2 - 0.06, h - 9 - 1.4),
                (w * 0.8, 0.08, 0.5),
                mat(r.choice(["#ff4f9a", "#38d6ff", "#ffb03a", "#9b6bff"]), 0.4, glow=3),
                bevel=0.02,
            )
    fl, dk = mat("#2c2a3c", 0.22), mat("#15141f", 0.4)
    for i in range(-6, 7):
        for j in range(-5, 4):
            box((i * 1.0, j * 1.0, -0.05), (0.985, 0.985, 0.1), fl, bevel=0.01)
    for x in [i * 0.9 for i in range(-7, 8)]:
        rod((x, 3.4, 0), (x, 3.4, 1.0), 0.018, dk)
    for z in (0.55, 1.0):
        rod((-6.4, 3.4, z), (6.4, 3.4, z), 0.02, dk)
    box((0, 3.4, 0.06), (12.8, 0.07, 0.05), mat("#ff3d94", 0.4, glow=4), bevel=0)
    # バーカウンターと看板
    box((-3.7, 1.6, 0.5), (2.4, 0.6, 1.0), mat("#3b2b55", 0.4), bevel=0.04)
    box((-3.7, 1.6, 1.03), (2.6, 0.75, 0.06), mat("#d9cbe8", 0.15))
    box((-3.7, 1.28, 0.12), (2.4, 0.04, 0.04), mat("#1fc4ff", 0.4, glow=5), bevel=0)
    for i, c in enumerate(("#ff7ab8", "#7fe3ff", "#ffc76b")):
        cyl((-4.4 + i * 0.45, 1.55, 1.16), 0.05, 0.2, mat(c, 0.1, glow=1.6), r2=0.075)
    ring((-3.7, 2.6, 2.3), 0.62, 0.035, mat("#ff3d94", 0.4, glow=4.5), rot=(R(90), 0, 0))
    ring((-3.7, 2.6, 2.3), 0.40, 0.025, mat("#1fc4ff", 0.4, glow=4.5), rot=(R(90), 0, 0))
    for x in (-4.2, -3.2):
        rod((x, 2.66, 0), (x, 2.66, 2.1), 0.025, dk)
    # ソファ
    sf = mat("#6a4aa0", 0.7)
    box((3.4, 1.9, 0.24), (2.6, 0.9, 0.36), sf, bevel=0.1)
    box((3.4, 2.32, 0.6), (2.6, 0.25, 0.6), sf, bevel=0.1)
    for i in range(22):
        t = i / 21
        ball(
            (-6 + 12 * t, 1.2 + 0.4 * math.sin(t * 7), 3.05 - 0.7 * math.sin(t * math.pi * 3) ** 2),
            0.045,
            mat("#ffd9a0", 0.4, glow=26),
            seg=12,
        )
    light("AREA", (0, -4, 4), 120, "#ff9cc9", 3, target=(0, 1.5, 0.6))
    light("AREA", (5, 0, 4), 110, "#6fc8ff", 3, target=(0, 1.5, 0.6))
    light("AREA", (-3.7, 0.2, 3), 45, "#7fe3ff", 1, target=(-3.7, 1.6, 0.6))


ROOFTOP = [
    ("rooftop-0", P, lambda: (camera((-1.4, -4.2, 1.9), (-1.2, 6, 1.9), 21),)),
    (
        "rooftop-1",
        W,
        lambda: (
            who("kuro", (-0.7, 2.85, 0), 175),
            who("momo", (0.0, 2.85, 0), 188, arms=("wide", "down")),
            camera((0.4, -3.9, 1.35), (0, 6, 1.75), 25),
        ),
    ),
    (
        "rooftop-2",
        W,
        lambda: (
            who("kuro", (-3.6, 0.75, 0), 175),
            who("nagi", (-4.3, 2.15, 0), 15, arms=("front", "down")),
            camera((-1.2, -1.6, 1.3), (-3.9, 2.0, 1.2), 28),
        ),
    ),
    (
        "rooftop-3",
        T,
        lambda: (who("sora", (0.2, 2.7, 0), 200, arms="up"), camera((-0.4, -1.9, 0.7), (0.5, 6, 2.6), 22)),
    ),
    (
        "rooftop-4",
        W,
        lambda: (
            who("sora", (2.75, 1.72, 0.15), 6, sit=True, arms=("wide", "up")),
            who("kuro", (3.4, 1.72, 0.15), 0, sit=True, shut=True),
            who("momo", (4.05, 1.72, 0.15), -6, sit=True, arms=("up", "down")),
            camera((3.3, -1.6, 1.15), (3.4, 2, 1.0), 34, dof=(3.4, 1.6, 1)),
        ),
    ),
]


def hill():
    sky(
        [(-1, "#0b1030"), (-0.02, "#3f5a8f"), (0.07, "#2c4584"), (0.3, "#17255e"), (1, "#080d2c")],
        1.0,
        stars=1.5,
        glow=[((0.4, 1, 0.28), "#ff9fd6", 9, 0.10), ((-0.2, 1, 0.75), "#8fb6ff", 6, 0.10)],
    )
    light("SUN", (0, 0, 9), 0.7, "#9fb8ff", 0.05, target=(4, 5, 0))
    r = random.Random(3)
    g = [mat("#2f5240", 0.9), mat("#3b6349", 0.9)]
    ball((0, 6, -18.6), 19, g[0], (1.5, 1.2, 1), seg=96)
    for i in range(7):
        ball(
            (-60 + i * 21, 78 + (i % 3) * 14, -14),
            20,
            mat("#1b2b52", 1),
            (1.2, 0.6, 1 + (i % 2) * 0.22),
            seg=40,
        )

    def gz(x, y):
        v = 1 - (x / 28.5) ** 2 - ((y - 6) / 22.8) ** 2
        return -18.6 + 19 * math.sqrt(max(v, 0))

    for i in range(1500):
        x, y = r.uniform(-7, 7), r.uniform(-5.5, 9)
        h = r.uniform(0.08, 0.24)
        cyl(
            (x, y, gz(x, y) + h / 2 - 0.02),
            0.017,
            h,
            g[i % 2],
            r2=0.002,
            rot=(r.uniform(-0.3, 0.3), r.uniform(-0.3, 0.3), 0),
            verts=5,
        )
    for i in range(60):
        x, y = r.uniform(-6, 6), r.uniform(0.8, 7)
        ball((x, y, gz(x, y) + r.uniform(0.15, 1.6)), 0.022, mat("#e8ff9a", 0.4, glow=22), seg=8)
    # テント
    z = gz(2.5, 3.4)
    cyl(
        (2.5, 3.4, z + 0.82),
        1.75,
        1.75,
        mat("#e9a15b", 0.8, glow=0.35),
        r2=0.03,
        verts=4,
        rot=(0, 0, R(45 + 14)),
    )
    box(
        (2.21, 2.18, z + 0.48),
        (0.62, 0.05, 0.95),
        mat("#ffdf9f", 0.6, glow=3.2),
        rot=(R(-33), 0, R(14)),
        bevel=0.02,
    )
    light("POINT", (2.2, 1.8, z + 0.5), 28, "#ffb765", 0.2)
    # たき火
    zf = gz(-0.2, 1.6)
    for i in range(7):
        a = i * 0.9
        ball(
            (-0.2 + math.cos(a) * 0.36, 1.6 + math.sin(a) * 0.36, zf + 0.04), 0.1, mat("#6e6a75", 0.9), seg=12
        )
    for i in range(4):
        a = i * 1.57
        rod(
            (-0.2 + math.cos(a) * 0.26, 1.6 + math.sin(a) * 0.26, zf + 0.04),
            (-0.2, 1.6, zf + 0.26),
            0.035,
            mat("#5a3d2b", 0.8),
        )
    for i, (h, w, c, gl) in enumerate(
        ((0.5, 0.17, "#ff7a2a", 10), (0.36, 0.12, "#ffb545", 18), (0.22, 0.07, "#fff0b0", 26))
    ):
        cyl((-0.2, 1.6 - i * 0.03, zf + 0.1 + h / 2), w, h, mat(c, 0.5, glow=gl), r2=0.01)
    light("POINT", (-0.2, 1.45, zf + 0.55), 75, "#ff9a4a", 0.18)
    global GZ
    GZ = gz


HILL = [
    ("hill-0", P, lambda: (camera((1.2, -3.8, 1.1), (1.0, 5, 2.5), 22),)),
    (
        "hill-1",
        W,
        lambda: (
            who("mugi", (-1.05, 1.75, GZ(-1.05, 1.75)), 60, sit=True),
            who("yuki", (0.62, 1.9, GZ(0.6, 1.9)), -60, sit=True, arms="front"),
            camera((-0.3, -4.6, 1.15), (0.7, 5, 2.35), 24),
        ),
    ),
    (
        "hill-2",
        W,
        lambda: (
            who("sora", (-1.6, 2.6, GZ(-1.6, 2.6)), 190, arms=("up", "down")),
            camera((-1.0, -2.2, 0.7), (-1.3, 6, 3.3), 22),
        ),
    ),
    (
        "hill-3",
        T,
        lambda: (
            who("mugi", (-0.9, 3.5, GZ(-0.9, 3.5)), 180),
            who("sora", (-0.35, 3.5, GZ(-0.35, 3.5)), 180),
            camera((-0.4, -2.4, 0.75), (-0.4, 6, 3.6), 21),
        ),
    ),
    (
        "hill-4",
        W,
        lambda: (
            who("mugi", (-0.85, 1.25, GZ(-0.85, 1.25)), 25, sit=True, arms="front"),
            who("yuki", (0.5, 1.25, GZ(0.5, 1.25)), -25, sit=True, shut=True, tilt=0.1),
            camera((-0.2, -2.1, 1.0), (-0.18, 1.6, 0.85), 34, dof=(-0.2, 1.3, 0.8)),
        ),
    ),
]


def cafe():
    sky(
        [
            (-1, "#cfe6fb"),
            (-0.1, "#ffd3df"),
            (0.05, "#ffc9d6"),
            (0.2, "#b5d6fa"),
            (0.55, "#6fb1f0"),
            (1, "#3f86d8"),
        ],
        1.0,
    )
    light("SUN", (0, 0, 9), 4.2, "#fff2dc", 0.03, target=(4, 7, -1))
    cl = mat("#ffffff", 1, glow=0.10)
    pk = mat("#ffe6ec", 1, glow=0.08)
    r = random.Random(11)
    for i in range(26):
        cloud(
            (r.uniform(-60, 60), r.uniform(14, 95), r.uniform(-13, -5)), r.uniform(4, 8), [cl, pk][i % 2], i
        )
    for i in range(5):
        cloud((-50 + i * 26, 100, 12 + (i % 3) * 8), 6, cl, i + 50)
    gr, rk = mat("#9fcf86", 0.9), mat("#c9b6a8", 0.9)
    ball((0, 1.2, -0.62), 5.2, gr, (1, 0.85, 0.12), seg=64)
    cyl((0, 1.2, -3.0), 0.6, 4.6, rk, r2=4.3, verts=14)
    for x, y, z, s in ((-11, 16, 1.5, 1.6), (12, 20, 3.5, 2.0), (4, 32, 7, 2.6)):
        ball((x, y, z), s, gr, (1, 1, 0.22))
        cyl((x, y, z - s * 0.7), 0.2, s * 1.4, rk, r2=s * 0.86, verts=10)
        tree(
            (x, y, z + 0.2 * s),
            s * 0.5,
            mat("#8a6a58", 0.8),
            [mat("#f7bccb", 0.8), mat("#ffd3dc", 0.8)],
            int(s * 10),
        )
    wl, rf, wd, gl = (
        mat("#fff7ec", 0.7),
        mat("#ef8f8a", 0.6),
        mat("#b98a63", 0.6),
        mat("#ffe9b8", 0.3, glow=1.4),
    )
    box((1.6, 3.2, 1.1), (3.4, 2.2, 2.3), wl, bevel=0.06)
    cyl((1.6, 3.2, 2.83), 2.7, 1.2, rf, r2=0.25, verts=4, rot=(0, 0, R(45)))
    box((0.75, 2.07, 0.85), (0.75, 0.06, 1.6), wd)
    box((2.4, 2.07, 1.3), (1.3, 0.06, 0.9), gl)
    box((2.4, 2.04, 1.3), (0.05, 0.06, 0.9), wd)
    box((2.4, 2.0, 0.8), (1.5, 0.16, 0.07), wd)
    for i in range(8):
        box((0.05 + i * 0.44, 1.72, 2.06), (0.44, 0.9, 0.05), [rf, wl][i % 2], rot=(R(24), 0, 0), bevel=0.01)
    for x, y in ((-2.0, 0.8), (-0.4, -0.7)):
        cyl((x, y, 0.62), 0.52, 0.05, wl, bevel=0.01)
        cyl((x, y, 0.33), 0.035, 0.6, wd)
        for k, c in ((-0.17, "#ef8f8a"), (0.17, "#8fc3f2")):
            cyl((x + k, y, 0.71), 0.06, 0.12, mat(c, 0.4), r2=0.07)
        cyl((x, y + 0.2, 0.68), 0.12, 0.07, mat("#ffe2a8", 0.7))
        ball((x, y + 0.2, 0.74), 0.05, mat("#e8504f", 0.5))
        for sx in (-0.75, 0.75):
            cyl((x + sx, y, 0.3), 0.2, 0.05, wd)
            cyl((x + sx, y, 0.15), 0.03, 0.3, wd)
    cyl((-2.0, 0.8, 1.5), 0.03, 1.8, wd)
    cyl((-2.0, 0.8, 2.42), 1.25, 0.45, mat("#ffd98f", 0.7), r2=0.03, verts=10)
    tree(
        (-3.4, 3.0, 0),
        1.25,
        mat("#8a6a58", 0.8),
        [mat("#f7bccb", 0.8), mat("#ffd3dc", 0.8), mat("#f3a9bd", 0.8)],
        5,
        16,
    )
    for i in range(46):
        a, d = r.uniform(0, 6.28), r.uniform(2.6, 4.6)
        x, y = math.cos(a) * d, 1.2 + math.sin(a) * d * 0.8
        if y < 1.6:
            ball(
                (x, y, 0.08), 0.06, mat(r.choice(["#ffffff", "#ffd45e", "#f49ab0"]), 0.8), (1, 1, 0.6), seg=10
            )


CAFE = [
    ("cafe-0", P, lambda: (camera((-2.8, -7.4, 3.0), (-0.2, 3, 1.5), 27),)),
    (
        "cafe-1",
        W,
        lambda: (
            who("momo", (-1.25, 0.8, 0.0), 40, sit=True, arms="front"),
            who("sora", (-2.75, 0.8, 0.0), -30, sit=True),
            who("nagi", (0.75, 1.35, 0), 0, arms=("up", "down")),
            camera((-1.2, -6.6, 2.0), (-0.2, 3, 1.45), 27),
        ),
    ),
    (
        "cafe-2",
        W,
        lambda: (
            who("sora", (-3.0, -0.6, 0.0), 200, arms="wide"),
            camera((-1.4, -4.3, 1.2), (-3.4, 9, 1.0), 25),
        ),
    ),
    (
        "cafe-3",
        T,
        lambda: (
            who("nagi", (0.85, 1.35, 0), 8, arms=("front", "up")),
            camera((0.3, -3.0, 1.1), (1.2, 3, 1.75), 26),
        ),
    ),
    (
        "cafe-4",
        W,
        lambda: (
            who("momo", (-1.02, -0.55, 0.2), 30, sit=True, arms=("front", "up"), shut=True),
            who("sora", (0.22, -0.55, 0.2), -30, sit=True, arms="front", tilt=0.1),
            camera((-0.4, -3.6, 1.45), (-0.4, -0.2, 0.86), 36, dof=(-0.4, -0.7, 0.8)),
        ),
    ),
]


def snow():
    sky(
        [(-1, "#22335c"), (0, "#6f8fbf"), (0.12, "#46669f"), (0.45, "#22386f"), (1, "#12204a")],
        0.9,
        stars=0.7,
    )
    light("SUN", (0, 0, 9), 0.9, "#a9c4ff", 0.06, target=(5, 6, 0))
    sn = mat("#f1f6ff", 0.85, sss=0.05)
    r = random.Random(6)
    ball((0, 6, -29.6), 30, sn, (2, 1.4, 1), seg=96)
    for i in range(6):
        ball((-70 + i * 28, 90, -16), 30, mat("#7f9bc9", 1), (0.8, 0.5, 1.15 + (i % 2) * 0.3), seg=32)
    wd, dk, gl = mat("#7a4f38", 0.7), mat("#4a3128", 0.7), mat("#ffcf7d", 0.4, glow=7)

    def house(x, y, w, rot=0):
        e = bpy.data.objects.new("e", None)
        bpy.context.collection.objects.link(e)
        e.location = (x, y, -0.35)
        e.rotation_euler = (0, 0, rot)
        P = dict(parent=e)
        box((0, 0, 1.0), (w, 2.4, 2.1), wd, **P)
        for s in (-1, 1):
            box((s * w * 0.29, 0, 2.55), (w * 0.82, 3.1, 0.2), sn, rot=(0, s * R(42), 0), bevel=0.09, **P)
            box((s * w * 0.28, -0.02, 2.42), (w * 0.8, 2.9, 0.12), dk, rot=(0, s * R(42), 0), **P)
        cyl((0, 0, 2.3), w * 0.52, 2.3, wd, rot=(R(90), 0, 0), verts=3, parent=e).scale = (1, 0.82, 1)
        box((0, -1.22, 0.85), (0.7, 0.06, 1.6), dk, **P)
        box((0, -1.25, 1.2), (0.44, 0.05, 0.5), gl, bevel=0.02, **P)
        for s in (-1, 1):
            box((s * w * 0.31, -1.22, 1.2), (0.62, 0.06, 0.7), gl, **P)
            box((s * w * 0.31, -1.26, 1.2), (0.04, 0.05, 0.7), dk, **P)
            box((s * w * 0.31, -1.26, 1.2), (0.62, 0.05, 0.04), dk, **P)
        box((0, -1.23, 2.45), (0.4, 0.06, 0.4), gl, **P)
        box((w * 0.28, 0.4, 3.3), (0.4, 0.4, 0.9), mat("#8d6f66", 0.8), **P)
        box((w * 0.28, 0.4, 3.8), (0.5, 0.5, 0.14), sn, bevel=0.05, **P)
        light("POINT", (x, y - 1.9, 1.0), 45, "#ffb964", 0.3)

    house(-3.3, 4.6, 3.2, R(14))
    house(3.4, 5.4, 3.6, R(-14))
    house(0.3, 11.5, 3.2)
    for i in range(16):
        s = 1 if i % 2 else -1
        x, y = s * r.uniform(5.2, 13), r.uniform(3, 20)
        h = r.uniform(2.4, 4.4)
        for k in range(4):
            cyl(
                (x, y, -0.4 + h * (0.28 + k * 0.2)),
                h * (0.32 - k * 0.065),
                h * 0.34,
                mat("#2f5a55", 0.9),
                r2=0.03,
                verts=14,
            )
            cyl((x, y, -0.4 + h * (0.33 + k * 0.2)), h * (0.26 - k * 0.06), h * 0.25, sn, r2=0.02, verts=14)
    for i in range(6):
        for s in (-1, 1):
            x, y = s * (1.25 + i * 0.06), 0.2 + i * 1.7
            z = -29.6 + 30 * math.sqrt(1 - (x / 60) ** 2 - ((y - 6) / 42) ** 2)
            cyl((x, y, z + 0.3), 0.16, 0.34, sn, r2=0.13)
            ball((x, y, z + 0.55), 0.13, mat("#ffd48c", 0.4, glow=11), (1, 1, 1.15))
            cyl((x, y, z + 0.74), 0.2, 0.12, sn, r2=0.03)
            light("POINT", (x, y - 0.3, z + 0.6), 6, "#ffb964", 0.1)
    for i in range(420):
        ball(
            (r.uniform(-7, 7), r.uniform(-3.5, 9), r.uniform(0.1, 5)),
            r.uniform(0.008, 0.02),
            mat("#ffffff", 0.8, glow=1.2),
            seg=8,
        )
    # 雪だるま
    ball((-1.95, 1.7, 0.35), 0.42, sn)
    ball((-1.95, 1.7, 0.95), 0.29, sn)
    cyl((-1.95, 1.41, 0.95), 0.035, 0.22, mat("#ef8a3a", 0.6), r2=0.005, rot=(R(90), 0, 0))
    cyl((-1.95, 1.7, 1.26), 0.2, 0.22, mat("#c8453d", 0.7), r2=0.16)
    for x in (-0.09, 0.09):
        ball((-1.95 + x, 1.43, 1.03), 0.025, mat("#241d22", 0.4), seg=12)


SNOW = [
    ("snow-0", P, lambda: (camera((-1.2, -5.4, 2.6), (0.2, 6, 1.6), 24),)),
    (
        "snow-1",
        W,
        lambda: (
            who("yuki", (-0.25, 1.9, 0.27), 180),
            who("momo", (0.4, 1.9, 0.27), 180, arms=("down", "up")),
            camera((0, -5.2, 1.7), (0, 6, 1.75), 26),
        ),
    ),
    (
        "snow-2",
        W,
        lambda: (
            who("kuro", (-1.2, 1.55, 0.27), -25, arms=("down", "wide")),
            camera((-1.2, -1.9, 1.1), (-1.7, 3, 1.1), 28, dof=(-1.5, 1.6, 1)),
        ),
    ),
    ("snow-3", T, lambda: (who("yuki", (0, 3.4, 0.3), 180), camera((0, -1.8, 1.0), (0, 8, 2.3), 24))),
]


def aqua():
    sky([(-1, "#02223c"), (0, "#0b5f86"), (0.5, "#28a3c4"), (1, "#9be8ee")], 0.8)
    light("AREA", (0, 8, 13), 2600, "#bff4ff", 9, target=(0, 6, 0))
    light("AREA", (0, -3, 3.2), 45, "#ffd6b0", 2, target=(0, 2, 0.5))
    r = random.Random(9)
    ball((0, 14, -31), 30, mat("#4fa3a8", 0.95), (2, 1.5, 1), seg=64)
    fl, st = mat("#6f9fb0", 0.12), mat("#e8eef0", 0.3, 0.4)
    box((0, 3, -0.05), (3.4, 24, 0.1), fl, bevel=0)
    for s in (-1, 1):
        box((s * 1.72, 3, 0.02), (0.07, 24, 0.06), mat("#8ff0ff", 0.4, glow=7), bevel=0)
    for i in range(-3, 9):
        y = i * 1.9
        ring((0, y, 0.15), 1.95, 0.045, st, rot=(R(90), 0, 0))
    cor = ["#ff8f7a", "#ffc35e", "#e874a8", "#8f7be0", "#ff6f61", "#6fd6a8"]
    for i in range(90):
        s = r.choice((-1, 1))
        x, y = s * r.uniform(2.6, 9), r.uniform(0, 22)
        z = -31 + 30 * math.sqrt(max(0, 1 - (x / 60) ** 2 - ((y - 14) / 45) ** 2))
        m = mat(r.choice(cor), 0.7)
        k = r.uniform(0.5, 1.3)
        if i % 3 == 0:
            for j in range(5):
                a = j * 1.26
                rod(
                    (x, y, z),
                    (x + math.cos(a) * 0.4 * k, y + math.sin(a) * 0.4 * k, z + r.uniform(0.6, 1.1) * k),
                    0.07 * k,
                    m,
                )
        elif i % 3 == 1:
            ball((x, y, z + 0.1), 0.5 * k, m, (1, 1, 0.7), seg=20)
        else:
            for j in range(4):
                cyl(
                    (x + j * 0.16, y + (j % 2) * 0.16, z + 0.4 * k),
                    0.07,
                    (0.5 + j * 0.16) * k,
                    m,
                    r2=0.1,
                    verts=16,
                )

    def fish(x, y, z, s, c, a):
        e = bpy.data.objects.new("f", None)
        bpy.context.collection.objects.link(e)
        e.location = (x, y, z)
        e.rotation_euler = (0, 0, a)
        e.scale = (s, s, s)
        m = mat(c, 0.35)
        ball((0, 0, 0), 0.2, m, (1.5, 0.5, 0.85), parent=e, seg=20)
        cyl((-0.34, 0, 0), 0.16, 0.16, m, r2=0.02, rot=(0, R(90), 0), parent=e, verts=4)
        for t in (-1, 1):
            ball((0.17, t * 0.075, 0.04), 0.028, mat("#1a1a22", 0.3), parent=e, seg=10)

    for i in range(75):
        a = r.uniform(0, 3.1416)
        d = r.uniform(2.5, 7.5)
        fish(
            math.cos(a) * d,
            r.uniform(2, 18),
            0.3 + math.sin(a) * d,
            r.uniform(0.55, 1.4),
            r.choice(["#ffb347", "#ff7e5f", "#f7f3d0", "#7fd0ff", "#ffd84f", "#c39bff"]),
            r.choice((0, 3.14)) + r.uniform(-0.5, 0.5),
        )
    # くじら
    e = bpy.data.objects.new("w", None)
    bpy.context.collection.objects.link(e)
    e.location = (1.2, 15, 6.6)
    e.rotation_euler = (0, 0.12, 0.35)
    b, be = mat("#3f6f9e", 0.5), mat("#dfeef2", 0.6)
    ball((0, 0, 0), 2.1, b, (1.75, 0.85, 0.78), parent=e, seg=48)
    ball((0.35, 0, -0.35), 1.85, be, (1.65, 0.8, 0.72), parent=e, seg=48)
    cyl((-4.1, 0, 0.25), 0.75, 2.6, b, r2=0.16, rot=(0, R(-83), 0), parent=e)
    for t in (-1, 1):
        ball((-5.3, t * 0.75, 0.45), 0.7, b, (0.7, 1.3, 0.16), rot=(0, 0, t * 0.5), parent=e)
        ball((0.6, t * 1.75, -0.7), 0.7, b, (0.6, 1.4, 0.16), rot=(t * -0.4, 0, t * -0.4), parent=e)
        ball((2.55, t * 1.12, 0.05), 0.09, mat("#1a1a22", 0.3), parent=e)
    for i in range(80):
        ball(
            (r.uniform(-7, 7), r.uniform(1, 14), r.uniform(1, 8)),
            r.uniform(0.02, 0.06),
            mat("#d8fbff", 0.1, glow=0.8),
            seg=10,
        )


AQUA = [
    ("aqua-0", P, lambda: (camera((-0.5, -2.6, 1.6), (0.4, 9, 2.6), 20),)),
    (
        "aqua-1",
        W,
        lambda: (
            who("sora", (-0.35, 2.4, 0), 178, arms=("down", "up")),
            who("nagi", (0.45, 2.6, 0), 184),
            camera((0, -3.6, 1.15), (0, 9, 2.1), 23),
        ),
    ),
    (
        "aqua-2",
        W,
        lambda: (who("nagi", (1.0, 2.2, 0), 215, arms="up"), camera((-1.2, -0.8, 0.95), (1.6, 6, 2.2), 24)),
    ),
    (
        "aqua-3",
        T,
        lambda: (who("sora", (0, 3.6, 0), 180, arms="wide"), camera((0, -1.4, 0.8), (0, 9, 3.4), 22)),
    ),
    (
        "aqua-4",
        W,
        lambda: (
            who("sora", (-0.45, 1.5, 0), 12, arms=("front", "up"), tilt=0.1),
            who("nagi", (0.35, 1.6, 0), -10, shut=True, arms=("up", "down")),
            camera((0, -1.35, 1.05), (0, 2, 1.06), 32, dof=(0, 1.5, 1)),
        ),
    ),
]


def shrine():
    sky(
        [(-1, "#ffd9dc"), (0, "#ffe7dc"), (0.12, "#ffd9dc"), (0.4, "#bcd4f2"), (1, "#7fb0e6")],
        1.05,
        glow=[((0.5, 1, 0.2), "#fff1cf", 40, 0.9)],
    )
    light("SUN", (0, 0, 9), 3.6, "#ffe9cc", 0.03, target=(-4, -6, 0))
    light("AREA", (0, -6, 5), 220, "#ffe3e6", 6, target=(0, 2, 1))
    r = random.Random(2)
    gr, st, red, dk = mat("#a7bf8a", 0.95), mat("#cfc8c0", 0.85), mat("#d8452f", 0.45), mat("#39303a", 0.5)
    ball((0, 8, -49.7), 50, gr, (2, 1.4, 1), seg=96)
    for i in range(24):
        box(
            (r.uniform(-0.06, 0.06), -4 + i * 0.8, 0.33 - ((i * 0.8 - 12) ** 2) * 0.0021),
            (1.9 + r.uniform(-0.1, 0.1), 0.72, 0.1),
            st,
            rot=(0, 0, r.uniform(-0.03, 0.03)),
            bevel=0.04,
        )
    for k in range(7):
        y, s = 1.8 + k * 2.1, 1.0
        z = 0.2
        for x in (-1.35, 1.35):
            cyl((x, y, z + 1.4), 0.13, 2.9, red, r2=0.115)
            cyl((x, y, z + 0.1), 0.18, 0.35, dk)
        box((0, y, z + 2.45), (3.3, 0.16, 0.18), red)
        box((0, y, z + 2.95), (3.9, 0.22, 0.2), red)
        box((0, y, z + 3.1), (4.15, 0.32, 0.12), dk)
        if k == 0:
            box((0, y - 0.1, z + 2.7), (0.36, 0.06, 0.42), dk)
            box((0, y - 0.14, z + 2.7), (0.26, 0.03, 0.32), mat("#e9c46a", 0.4), bevel=0)
    leaf = [mat("#f8c3d0", 0.85, sss=0.1), mat("#ffdbe3", 0.85, sss=0.1), mat("#f1a6bb", 0.85, sss=0.1)]
    for i, (x, y, s) in enumerate(
        [
            (-3.6, 1.5, 1.5),
            (3.8, 2.6, 1.7),
            (-4.4, 5.6, 1.9),
            (4.6, 7.4, 1.9),
            (-3.9, 10, 1.7),
            (4.0, 12.4, 1.8),
            (-7.5, 3, 2),
            (8, 4, 2.1),
            (-9, 12, 2.3),
            (9, 14, 2.4),
        ]
    ):
        tree((x, y, 0), s, mat("#6a4a42", 0.9), leaf, i, 26, 1.25)
    for i in range(700):
        x, y = r.uniform(-6, 6), r.uniform(-3.5, 12)
        up = r.random() < 0.22
        z = r.uniform(0.4, 4) if up else 0.34 + (0.04 if abs(x) < 0.95 else -0.02) - ((y - 8) ** 2) * 0.0052
        ball(
            (x, y, z),
            0.04,
            leaf[i % 3],
            (1, 0.75, 0.2),
            rot=(r.uniform(0, 3), r.uniform(0, 3), 0) if up else (0, 0, r.uniform(0, 3)),
            seg=8,
        )
    for s in (-1, 1):
        for y in (0.6, 5):
            cyl((s * 1.7, y, 0.45), 0.13, 0.7, st)
            box((s * 1.7, y, 0.95), (0.36, 0.36, 0.3), st)
            box((s * 1.7, y, 0.95), (0.24, 0.38, 0.2), mat("#ffe0a0", 0.4, glow=3), bevel=0)
            cyl((s * 1.7, y, 1.2), 0.34, 0.2, st, r2=0.06, verts=4, rot=(0, 0, R(45)))


SHRINE = [
    ("shrine-0", P, lambda: (camera((-0.6, -4.4, 1.2), (0.1, 6, 2.0), 23),)),
    (
        "shrine-1",
        W,
        lambda: (
            who("yuki", (-0.35, 1.0, 0.33), 180),
            who("mugi", (0.35, 0.85, 0.32), 184, arms=("up", "down")),
            camera((0, -5.0, 1.55), (0, 6, 1.95), 27),
        ),
    ),
    (
        "shrine-2",
        W,
        lambda: (
            who("momo", (-0.9, 0.3, 0.3), 20, arms="wide", shut=True),
            camera((0.8, -2.7, 1.0), (-1.6, 3, 1.7), 26, dof=(-0.9, 0.3, 1.2)),
        ),
    ),
    ("shrine-3", T, lambda: (who("momo", (0, 1.0, 0.33), 180), camera((0, -3.6, 0.95), (0, 6, 2.2), 25))),
]

# 名前: (場所を作る関数, 撮る写真, 明るさの補正)
WORLDS = {
    "station": (station, STATION, 0.6),
    "library": (library, LIBRARY, 0.45),
    "rooftop": (rooftop, ROOFTOP, 0.7),
    "hill": (hill, HILL, 0.95),
    "cafe": (cafe, CAFE, -0.1),
    "snow": (snow, SNOW, 0.85),
    "aqua": (aqua, AQUA, 0.65),
    "shrine": (shrine, SHRINE, 0.3),
}

if __name__ == "__main__":
    only = sys.argv[1:]
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "photos")
    for name, (build, shots, exposure) in WORLDS.items():
        for shot, size, stage in shots:
            if only and shot not in only and name not in only:
                continue
            reset()
            build()
            stage()
            render(os.path.join(out, shot + ".jpg"), *size, exposure=exposure)
