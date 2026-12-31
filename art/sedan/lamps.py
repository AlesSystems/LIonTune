"""Wraparound optics, grille, brightwork and embedded LIonTune crests."""

from itertools import pairwise
from math import ceil, pi, sin

import bpy
import numpy as np
from mathutils import Vector
from shell import apron, bright, liner, rubber, seam, side, skin
from surface import ROOT, material, mix, oval, round_path, steps

basin = material("Headlamp housing", "505256", 0.31, 0.56)
reflector = material("Optical aluminium", "b2b4b3", 0.26, 0.85)
facet = material("Reflector ribs", "65686c", 0.25, 0.75)
bulb = material("Halogen", "fbf2da", 0.2, 0.4, glow=0.2)
amber = material("Amber prisms", "db842f", 0.29, 0.42, glow=0.08)
red = material("Stop lens", "9f070b", 0.25, 0.20, glow=0.09)
flute = material("Ruby prisms", "710209", 0.27, 0.17)
clear = material("Polycarbonate", "9299a1", 0.10, 0.10, 0.085)
slat = material("Grille slats", "303134", 0.37, 0.33)


def outline(points, radius=0.14):
    # Subdivide long edges as well as corners to follow the curved panel.
    path = round_path(points, radius)
    result = []
    for a, b in zip(path, path[1:] + path[:1]):
        result.extend(a.lerp(b, t) for t in steps(ceil((b - a).length / 0.032))[:-1])
    return result


def patch(end, mat, path, lift, dome=0.0, rings=4):
    centre = sum(path, Vector((0, 0))) / len(path)
    rows = []
    for t in steps(rings, 0.002, 1):
        rows.append([apron(end, *centre.lerp(pt, t), lift + dome * (1 - t * t)) for pt in path])
    skin.grid(mat, rows, (0, 1 if end else -1, 0), wrap=True)


def piping(end, mat, path, lift, r):
    skin.tube(mat, [apron(end, p, z, lift) for p, z in path], r, True, n=4)


def radial(end, mat, p, z, w, h, lift, dome, n=20):
    loop = [Vector((p + w * x, z + h * y)) for x, y in oval(n)]
    patch(end, mat, loop, lift, dome, 3)
    return loop


def bowl(s, p, z, w, h):
    # A fluted reflector with a spun lip, central bulb and dark socket.
    rim = radial(0, reflector, s * p, z, w, h, 0.027, -0.012, 36)
    piping(0, bright, rim, 0.026, 0.0029)
    for i, (dx, dz) in enumerate(oval(32)):
        skin.grid(
            facet if i % 3 else bright,
            [
                [
                    apron(
                        0,
                        s * (p + w * (dx * scale + dz * j)),
                        z + h * (dz * scale - dx * j),
                        0.017 + 0.011 * scale * scale + k,
                    )
                    for j, k in [(-0.044, 0), (0.002, 0.003), (0.05, 0)]
                ]
                for scale in (0.27, 0.55, 0.72, 0.97)
            ],
            (0, -1, 0),
        )
    radial(0, basin, s * p, z, 0.023, 0.022, 0.021, 0.003, 16)
    radial(0, bright, s * p, z, 0.015, 0.015, 0.025, 0.005, 16)
    radial(0, bulb, s * p, z, 0.007, 0.008, 0.031, 0.002, 12)


def headlamp(s):
    path = outline(
        [
            (s * p, z)
            for p, z in [
                (0.452, 0.623),
                (0.501, 0.732),
                (0.589, 0.762),
                (0.777, 0.785),
                (0.892, 0.781),
                (0.929, 0.743),
                (0.897, 0.647),
                (0.739, 0.627),
            ]
        ],
        [0.17, 0.18, 0.28, 0.32, 0.28, 0.28, 0.23, 0.26],
    )
    patch(0, basin, path, 0.012, 0.002)
    piping(0, rubber, path, 0.012, 0.008)
    piping(0, bright, path, 0.017, 0.0028)
    bowl(s, 0.548, 0.68, 0.063, 0.048)
    bowl(s, 0.706, 0.7, 0.089, 0.068)
    indicator = outline(
        [
            (s * p, z)
            for p, z in [
                (0.802, 0.641),
                (0.818, 0.766),
                (0.889, 0.763),
                (0.913, 0.743),
                (0.886, 0.657),
            ]
        ],
        0.12,
    )
    patch(0, amber, indicator, 0.023, 0.003)
    piping(0, reflector, indicator, 0.023, 0.002)
    for p in steps(7, 0.817, 0.884):
        skin.tube(facet, [apron(0, s * p, h, 0.026) for h in steps(5, 0.655, 0.758)], 0.00135, n=4)
    for h in steps(5, 0.666, 0.743):
        skin.tube(amber, [apron(0, s * p, h, 0.027) for p in steps(5, 0.813, 0.889)], 0.0015, n=4)
    skin.tube(bright, [apron(0, s * 0.619, h, 0.025) for h in steps(8, 0.63, 0.759)], 0.0024)
    patch(0, clear, path, 0.029, 0.009)


def grille():
    # Narrow horizontal bars in a chromed perimeter.
    path = outline([(-0.411, 0.741), (0.411, 0.741), (0.346, 0.599), (-0.346, 0.599)], 0.135)
    patch(0, liner, path, 0.011)
    piping(0, seam, path, 0.011, 0.012)
    piping(0, bright, path, 0.018, 0.009)
    for s in (-1, 1):
        skin.tube(
            seam,
            [apron(0, s * p, 0.741 - 0.14 * (p - 0.41), 0.0015) for p in steps(4, 0.407, 0.505)],
            0.0027,
        )
    for h in (0.633, 0.668, 0.703):
        reach = 0.347 + 0.44 * (h - 0.599)
        skin.tube(slat, [apron(0, p, h, 0.019) for p in steps(18, -reach, reach)], 0.009)
        skin.tube(
            facet, [apron(0, p, h + 0.006, 0.025) for p in steps(18, -reach, reach)], 0.00175, n=4
        )
    for sign in (-1, 0, 1):
        if sign:
            points = [(0.647, 0.304), (0.683, 0.396), (0.841, 0.399), (0.816, 0.314)]
            points = [(p * sign, z) for p, z in points]
        else:
            points = [(-0.542, 0.391), (0.542, 0.391), (0.493, 0.277), (-0.493, 0.277)]
        path = outline(points, 0.14)
        # Recessed mouth. Return the rim to the bumper and locate the bars
        # inside it. Use the same press profile as the bumper skin.
        rings = [[apron(0, p, z, depth, press=True) for p, z in path] for depth in (0.002, 0.01)]
        skin.grid(seam, rings, wrap=True)
        centre = sum(path, Vector((0, 0))) / len(path)
        skin.grid(
            liner,
            [
                [apron(0, *centre.lerp(pt, t), 0.008, press=True) for pt in path]
                for t in steps(6, 0.001, 1)
            ],
            (0, -1, 0),
            wrap=True,
        )
        for h in [0.337, 0.37] if sign else [0.317, 0.355]:
            a, b = (0.685 * sign, 0.818 * sign) if sign else (-0.502, 0.502)
            skin.tube(
                slat,
                [apron(0, p, h, 0.015, press=True) for p in steps(6 if sign else 20, a, b)],
                0.007,
            )
    for p in steps(6, -0.398, 0.398):
        skin.tube(slat, [apron(0, p, h, 0.012, press=True) for h in steps(6, 0.287, 0.387)], 0.0045)


def tail(s):
    path = outline(
        [
            (s * p, z)
            for p, z in [
                (0.53, 0.723),
                (0.641, 1.008),
                (0.747, 1.013),
                (0.845, 0.98),
                (0.906, 0.892),
                (0.894, 0.757),
                (0.852, 0.726),
            ]
        ],
        0.16,
    )
    patch(1, red, path, 0.009, 0.007)
    piping(1, rubber, path, 0.01, 0.0052)
    for p in (0.659, 0.793):
        for h, w, r in [(0.772, 0.064, 0.039), (0.94, 0.05, 0.047)]:
            if p == 0.659 and h > 0.90:
                w = 0.041
                p = 0.691
            rim = radial(1, red, s * p, h, w, r, 0.018, 0.006)
            piping(1, flute, rim, 0.02, 0.0024)
            radial(1, flute, s * p, h, w * 0.66, r * 0.65, 0.023, 0.001, 16)
            radial(1, red, s * p, h, w * 0.56, r * 0.55, 0.025, 0.001, 16)
    middle = outline(
        [(s * p, z) for p, z in [(0.57, 0.813), (0.601, 0.889), (0.899, 0.888), (0.897, 0.814)]],
        0.055,
    )
    patch(1, reflector, middle, 0.021, 0.002)
    piping(1, flute, middle, 0.022, 0.0026)
    for p in (0.668, 0.804):
        rim = radial(1, facet, s * p, 0.851, 0.053, 0.032, 0.024, 0.002)
        piping(1, bright, rim, 0.026, 0.002)
        radial(1, bulb, s * p, 0.851, 0.019, 0.016, 0.027, 0.001, 16)
    for p in steps(24, 0.609, 0.892):
        skin.tube(facet, [apron(1, s * p, h, 0.028) for h in (0.82, 0.85, 0.882)], 0.00135, n=4)
    for h in [0.744, 0.762, 0.782, 0.8, 0.913, 0.932, 0.951, 0.968]:
        skin.tube(
            flute,
            [
                apron(1, s * p, h, 0.027)
                for p in steps(9, 0.548 + (h - 0.744) * 0.406, 0.866 - max(0, h - 0.886) * 0.6)
            ],
            0.00115,
            n=3,
        )
    patch(1, clear, path, 0.027, 0.012)


def trunk():
    for s in (-1, 1):
        tail(s)
        path = [
            (0.677, 1.067),
            (0.64, 1.012),
            (0.53, 0.717),
            (0.516, 0.687),
            (0.506, 0.675),
            (0.49, 0.665),
            (0.46, 0.66),
            (0, 0.66),
        ]
        line = []
        for a, b in pairwise(path):
            line += [
                apron(1, s * mix(a[0], b[0], t), mix(a[1], b[1], t), 0.0018)
                for t in steps(10 if b[0] == 0 else 6)[:-1]
            ]
        line.append(apron(1, 0, 0.66, 0.0018))
        skin.tube(seam, line, 0.003)
        for h in (0.789, 0.895):
            rim = [
                apron(1, 0.136 * s + x * 0.011, h + y * 0.011, 0.004, press=True)
                for x, y in oval(12)
            ]
            skin.tube(bright, rim, 0.003, True)
            skin.grid(
                seam,
                [
                    rim,
                    [
                        apron(1, 0.136 * s + x * 0.0001, h + y * 0.0001, 0.004, press=True)
                        for x, y in oval(12)
                    ],
                ],
                (0, 1, 0),
                wrap=True,
            )
        for end, z, at in [(0, 0.628, -1.544), (1, 0.68, 1.578)]:
            line = [
                apron(end, s * p, z, 0.001) for p in steps(14, 0.857 if end else 0.889, 1.02986)
            ]
            line += [side(s, y, z, 0.001) for y in steps(9, line[-1].y, at)[1:]]
            skin.tube(seam, line, 0.0022)
    handle = outline([(-0.393, 0.967), (0.393, 0.967), (0.388, 0.931), (-0.388, 0.931)], 0.22)
    patch(1, bright, handle, 0.009, 0.016)
    piping(1, seam, handle, 0.008, 0.003)
    skin.tube(bright, [apron(1, p, 0.938, 0.023) for p in steps(24, -0.382, 0.382)], 0.007)
    skin.tube(rubber, [(-0.126, 1.547, 1.062), (0.126, 1.547, 1.062)], 0.032, n=12)
    skin.tube(red, [(-0.102, 1.576, 1.074), (0.102, 1.576, 1.074)], 0.014, n=10)
    # Modest rolled exhaust tip and silencer tucked under the right corner.
    skin.tube(slat, [(-0.509, 1.812, 0.235), (-0.509, 2.117, 0.23)], 0.076, n=16)
    skin.tube(basin, [(-0.509, 2.08, 0.219), (-0.509, 2.316, 0.195)], 0.034, n=16)
    skin.tube(liner, [(-0.509, 2.263, 0.201), (-0.509, 2.317, 0.195)], 0.031, n=16)
    skin.grid(
        liner,
        [[(-0.509 + x * r, 2.291, 0.195 + y * r) for x, y in oval(16)] for r in (0.033, 0.0001)],
        (0, 1, 0),
        wrap=True,
    )


def badges():
    # The project's own full-colour logo. Use its black ground as a mask,
    # retaining the dark outlines, so the trunk colour shows in the gaps.
    badge = material("LIonTune enamel", "ffffff", 0.235, 0.3)
    source = bpy.data.images.load(str(ROOT / "docs/images/logo.jpg"))
    source.scale(384, 216)
    pixels = np.array(source.pixels[:], dtype=np.float32).reshape(-1, 4)
    pixels[:, 3] = np.clip(pixels[:, :3].max(axis=1) * 160 - 0.55, 0, 1)
    logo = bpy.data.images.new("LIonTune", 384, 216, alpha=True)
    logo.pixels.foreach_set(pixels.ravel())
    logo.pack()
    tree = badge.node_tree
    tex = tree.nodes.new("ShaderNodeTexImage")
    tex.image = logo
    bs = tree.nodes["Principled BSDF"]
    tree.links.new(tex.outputs["Color"], bs.inputs["Base Color"])
    tree.links.new(tex.outputs["Alpha"], bs.inputs["Alpha"])
    for end, z, lift in [(0, 0.671, 0.037), (1, 1.024, 0.016)]:
        rows, uv = [], []
        for v in steps(6):
            rows.append(
                [
                    apron(
                        end,
                        (u - 0.5) * 0.204 * (-1 if end else 1),
                        z + (v - 0.5) * 0.115,
                        lift + 0.004 * sin(pi * u),
                    )
                    for u in steps(12)
                ]
            )
            uv.append([(u, v) for u in steps(12)])
        skin.grid(badge, rows, (0, 1 if end else -1, 0), uv=uv)
