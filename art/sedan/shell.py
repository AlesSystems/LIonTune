"""Stock body in side stations, with swept bumpers and rolled wheel openings."""

from itertools import pairwise
from math import cos, exp, hypot, pi, sin, sqrt

from mathutils import Vector
from surface import Surface, curve, ease, material, mix, oval, steps

skin = Surface()
paint = material("Porcelain white", "e6e5e3", 0.30, 0.14, coat=0.83)
strip = material("Satin paint", "d8d6d3", 0.36, 0.12)
seam = material("Panel gap", "414144", 0.56)
rubber = material("Rubber seals", "191b1d", 0.58)
liner = material("Underbody", "141517", 0.89)
bright = material("Brightwork", "d6d7da", 0.2, 0.92)
glass = material("Solar glass", "34383b", 0.145, 0.24, 0.51)
mirror = material("Mirror", "adb6be", 0.19, 0.78)
# Station of each axle relative to the centre of mass, measured aft.
AXLES = (-1.344, 1.456)
ENDS = (-1.80, 1.90)
SCREENS = (-0.898, 1.82)
END_P = 0.70 + 0.21 * pi / 2


def belt(y):
    return curve(
        [
            (-1.80, 0.805),
            (-1.56, 0.856),
            (-1.17, 0.912),
            (-0.898, 0.946),
            (-0.45, 0.959),
            (0.58, 0.995),
            (1.34, 1.027),
            (1.82, 1.043),
            (1.90, 1.043),
        ],
        y,
    )


def rocker(y):
    return curve([(-1.80, 0.214), (-1.1, 0.187), (0.91, 0.187), (1.9, 0.229)], y)


def flank(y, h):
    # Draft and two shallow break lines in the door skins. The shoulder
    # rolls in to meet the glass and drops away ahead of the front wheel.
    top = belt(y)
    edge = top - mix(0.085, 0.135, ease((y + 1.8) / 0.88))
    w = curve(
        [
            (0.178, 0.835),
            (0.212, 0.868),
            (0.254, 0.878),
            (0.297, 0.879),
            (0.333, 0.875),
            (0.37, 0.882),
            (0.42, 0.887),
            (0.62, 0.903),
            (edge - 0.018, 0.911),
            (edge, 0.91),
        ],
        h,
    )
    f = ease((-y - 0.91) / 0.89) + ease((y - 1.42) / 0.48) * 0.24
    roll = curve(
        [(0, 0), (0.16, 0.075), (0.6, 0.39), (0.86, 0.67), (1, 1)], (h - edge) / (top - edge)
    )
    w -= (0.09 - 0.045 * f) * roll
    wheel_dist = min(hypot(y - a, max(0, h - 0.31)) for a in AXLES)
    flare = 0.018 * exp(-(((wheel_dist - 0.387) / 0.055) ** 2))
    return w + flare - 0.014 * ease((abs(y) - 1.5) / 0.4)


def side(s, y, h, out=0):
    return (s * (flank(y, h) + out), y, h)


def shell_sides():
    stations = steps(4, ENDS[0], AXLES[0] - 0.379)[:-1]
    for i, a in enumerate(AXLES):
        # Even angular sampling keeps the opening tangent at its sides.
        stations += [a - 0.376 * cos(t) for t in steps(40, 0, pi)]
        if i == 0:
            stations += steps(32, a + 0.38, AXLES[1] - 0.38)
    stations += steps(4, AXLES[1] + 0.379, ENDS[1])
    for s in (-1, 1):
        rings = []
        for y in stations:
            z0 = rocker(y)
            d = min(abs(y - a) for a in AXLES)
            if d <= 0.3760001:
                z0 = 0.31 + sqrt(max(0.376**2 - d * d, 0))
            crown = belt(y)
            crease = crown - mix(0.085, 0.135, ease((y + 1.8) / 0.88))
            heights = [
                max(z0, mix(rocker(y), crease - 0.018, t))
                for t in (0, 0.04, 0.09, 0.15, 0.20, 0.235, 0.26, 0.30, 0.4, 0.55, 0.68, 0.84, 1)
            ]
            # Keep rows distinct over the arch for smooth vertex normals.
            heights = [mix(h, mix(z0, crease - 0.018, i / 12), 0.12) for i, h in enumerate(heights)]
            heights += [mix(crease, crown, t) for t in (0, 0.1, 0.22, 0.45, 0.65, 0.82, 0.93, 1)]
            rings.append([side(s, y, z) for z in heights])
        skin.grid(paint, rings, (s, 0, 0))
        for a in AXLES:
            # Small return into the opening, then a shadowed inner fender.
            border = [(a - 0.376, rocker(a - 0.376)), (a - 0.376, 0.259)]
            border += [(a - 0.376 * cos(t), 0.31 + 0.376 * sin(t)) for t in steps(40, 0, pi)]
            border += [(a + 0.376, 0.259), (a + 0.376, rocker(a + 0.376))]
            lip, well = [], []
            for y, h in border:
                x = flank(y, h)
                dy, dz = (y - a) / 0.376, max(h - 0.31, 0) / 0.376
                lip.append(
                    [
                        (s * (x - dx), y - dy * d, h - dz * d)
                        for dx, d in [(0, -0.002), (0.004, 0.004), (0.019, 0.008), (0.036, 0.008)]
                    ]
                )
                well.append(
                    [
                        (s * (x - 0.033), y - dy * 0.008, h - dz * 0.008),
                        (s * 0.53, y - dy * 0.008, h - dz * 0.008),
                        (s * 0.50, y, 0.17),
                    ]
                )
            skin.grid(paint, lip, (0, 0, -1))
            skin.grid(liner, well, (0, 0, -1))
            # Dark inner tub and the visible ends of the subframe. They
            # remain on the sprung body when the hubs move independently.
            skin.grid(
                liner, [[(s * 0.501, y, h), (s * 0.501, y, 0.166)] for y, h in border], (s, 0, 0)
            )
            for dy in (-0.166, 0.166):
                skin.tube(
                    liner,
                    [(s * 0.3, a + dy, 0.206), (s * 0.525, a + dy, 0.197), (s * 0.701, a, 0.191)],
                    [0.045, 0.042, 0.026],
                    n=8,
                )
            skin.tube(liner, [(s * 0.38, a, 0.316), (s * 0.70, a, 0.31)], 0.031, n=8)
            skin.tube(
                strip,
                [
                    side(s, y + (y - a) * 0.047, h + max(h - 0.31, 0) * 0.047, 0.0008)
                    for y, h in border
                ],
                0.0022,
                n=4,
            )
        for start, end in [
            (ENDS[0], AXLES[0] - 0.376),
            (AXLES[0] + 0.376, AXLES[1] - 0.376),
            (AXLES[1] + 0.376, ENDS[1]),
        ]:
            skin.grid(
                paint,
                [
                    [
                        side(s, y, rocker(y)),
                        (s * 0.808, y, rocker(y) - 0.009),
                        (s * 0.73, y, rocker(y) + 0.008),
                    ]
                    for y in steps(22, start, end)
                ],
                (0, 0, -1),
            )
    skin.grid(
        liner,
        [
            [(s * w, y, z) for s in (-1, 1)]
            for y, w, z in [
                (-2.0, 0.62, 0.235),
                (-1.8, 0.72, 0.184),
                (-1.76, 0.50, 0.176),
                (-0.97, 0.50, 0.166),
                (-0.96, 0.79, 0.166),
                (1.07, 0.79, 0.166),
                (1.08, 0.50, 0.166),
                (1.85, 0.5, 0.221),
                (1.91, 0.73, 0.226),
                (2.18, 0.66, 0.25),
            ]
        ],
        (0, 0, -1),
    )


def brow(end, p):
    if end:
        return 1.088 - 0.045 * ease((abs(p) - 0.48) / (END_P - 0.48))
    return 0.756 + 0.049 * ease((abs(p) - 0.38) / (END_P - 0.38))


def apron(end, p, h, offset=0, press=False):
    """Distance around a rounded end, height, then local surface relief.

    p is signed. Both the lamp lenses and bumper trim use this same
    parametrisation, so their bezels follow the corners in both planes.
    """
    s = 1 if p >= 0 else -1
    p = abs(p)
    a = max(0, (p - 0.70) / 0.21)
    x = p if p < 0.70 else 0.70 + 0.21 * sin(a)
    k = (min(0.7, p) / 0.7) ** 2
    if end:
        d = curve(
            [
                (0.23, 0.102),
                (0.25, 0.067),
                (0.305, 0.033),
                (0.37, 0.027),
                (0.407, 0.012),
                (0.47, 0.004),
                (0.596, 0),
                (0.624, 0.008),
                (0.659, 0.043),
                (0.678, 0.058),
                (0.707, 0.059),
                (0.86, 0.067),
                (1.035, 0.10),
                (1.064, 0.111),
                (1.088, 0.14),
            ],
            h,
        )
        y = 2.41 - 0.085 * k - 0.051 * sin(a) - 0.374 * (1 - cos(a))
        sign = 1
    else:
        d = curve(
            [
                (0.21, 0.068),
                (0.238, 0.034),
                (0.256, 0.031),
                (0.277, 0.046),
                (0.30, 0.044),
                (0.385, 0.024),
                (0.418, 0.01),
                (0.446, 0.005),
                (0.535, 0),
                (0.572, 0.005),
                (0.598, 0.024),
                (0.614, 0.036),
                (0.654, 0.048),
                (0.74, 0.081),
                (0.805, 0.112),
            ],
            h,
        )
        y = -2.25 + 0.125 * k + 0.075 * sin(a) + 0.25 * (1 - cos(a))
        sign = -1
    if press:
        if end:
            # Stamped licence-plate pocket under the lift handle.
            pocket = ease((0.343 + 0.25 * (h - 0.78) - p) / 0.059)
            d += 0.047 * pocket * ease((h - 0.742) / 0.049) * ease((0.97 - h) / 0.03)
        else:
            opening = max(
                ease((0.55 + 0.33 * (h - 0.31) - p) / 0.04),
                ease((p - 0.64) / 0.026) * ease((0.868 - p) / 0.025),
            )
            d += 0.036 * opening * ease((h - 0.261) / 0.043) * ease((0.421 - h) / 0.037)
    # Blend back into the side skin with no height-dependent station drift.
    y += sign * (offset - d) * cos(a)
    side_width = flank(ENDS[end], h + belt(ENDS[end]) - brow(end, p))
    x += (side_width - 0.91) * ease(p / END_P) + sin(a) * offset
    return Vector((s * x, y, h))


def bumpers():
    for end in (0, 1):
        rows = []
        for p in steps(80, -END_P, END_P):
            heights = (
                [
                    0.214,
                    0.226,
                    0.237,
                    0.251,
                    0.26,
                    0.27,
                    0.283,
                    0.301,
                    0.33,
                    0.365,
                    0.391,
                    0.41,
                    0.42,
                    0.434,
                    0.454,
                    0.51,
                    0.547,
                    0.566,
                    0.578,
                    0.593,
                    0.605,
                    0.617,
                    0.645,
                    0.682,
                    0.72,
                ]
                if not end
                else [
                    0.229,
                    0.237,
                    0.25,
                    0.275,
                    0.305,
                    0.33,
                    0.364,
                    0.387,
                    0.406,
                    0.429,
                    0.48,
                    0.54,
                    0.59,
                    0.61,
                    0.625,
                    0.635,
                    0.65,
                    0.667,
                    0.681,
                    0.704,
                    0.742,
                    0.751,
                    0.77,
                    0.787,
                    0.805,
                    0.89,
                    0.931,
                    0.945,
                    0.96,
                    0.976,
                    1.015,
                ]
            )
            heights += steps(3, heights[-1], brow(end, p))[1:]
            rows.append([apron(end, p, h, press=True) for h in heights])
        skin.grid(paint, rows, (0, 1 if end else -1, 0))
        skin.grid(
            paint,
            [
                [
                    row[0],
                    (row[0].x * 0.98, mix(row[0].y, ENDS[end], 0.20), row[0].z - 0.009),
                    (row[0].x * 0.90, ENDS[end], row[0].z + 0.01),
                ]
                for row in rows
            ],
            (0, 0, -1),
        )


def deck(end, t, u):
    """u is signed fractional width, t runs from the nose/tail to the glass."""
    p = END_P * u
    v = abs(u)
    at = apron(end, p, brow(end, p))
    y = mix(at.y, SCREENS[end] + (0.095 if end else -0.095) * (1 - v * v), t)
    # Match the tumblehome at the screen, including the crown across the cowl.
    x = mix(at.x, u * flank(SCREENS[end], belt(SCREENS[end])), t)
    nominal = mix(flank(ENDS[end], belt(ENDS[end])), flank(SCREENS[end], belt(SCREENS[end])), t)
    x += (flank(y, belt(y)) - nominal) * u**5
    rim = mix(belt(ENDS[end]), belt(SCREENS[end]), t)
    depth = (0.038 if end else 0.022) * (1 - v * v)
    z = mix(at.z, belt(SCREENS[end]) + depth, t)
    z += (belt(mix(ENDS[end], SCREENS[end], t)) - rim) * v**4
    z += (0.012 if end else 0.041) * sin(pi * t) * (1 - v * v)
    if not end:
        # Crown and pressed bonnet ribs grow out of the headlamp shut line.
        z += 0.012 * sin(pi * t) * exp(-(((v - 0.646) / 0.054) ** 2))
    return Vector((x, y, z))


def decks():
    for end in (0, 1):
        skin.grid(
            paint,
            [[deck(end, t, u) for u in steps(80, -1, 1)] for t in steps(22 if not end else 12)],
            (0, 0, 1),
        )
        for s in (-1, 1):
            skin.tube(
                seam,
                [deck(end, t, s * mix(0.657 if end else 0.812, 0.965, ease(t))) for t in steps(28)],
                0.0027,
            )


# The outside roof rail, daylight opening, and screen crown. Keep matching
# stations on these paths so the A and C pillars close exactly on the glass.
RAIL = [
    (-0.898, 0.946, -0.095, 0.022),
    (-0.75, 1.046, -0.091, 0.022),
    (-0.57, 1.166, -0.084, 0.023),
    (-0.39, 1.286, -0.075, 0.027),
    (-0.268, 1.357, -0.064, 0.032),
    (-0.207, 1.389, -0.056, 0.035),
    (-0.143, 1.413, -0.047, 0.037),
    (-0.05, 1.432, -0.034, 0.04),
    (0.09, 1.445, -0.02, 0.041),
    (0.255, 1.451, -0.01, 0.042),
    (0.445, 1.452, 0, 0.042),
    (0.636, 1.45, 0.012, 0.041),
    (0.794, 1.44, 0.03, 0.04),
    (0.92, 1.421, 0.05, 0.039),
    (1.016, 1.394, 0.065, 0.038),
    (1.112, 1.359, 0.071, 0.036),
    (1.275, 1.288, 0.08, 0.036),
    (1.47, 1.199, 0.085, 0.036),
    (1.65, 1.117, 0.092, 0.037),
    (1.82, 1.043, 0.095, 0.038),
]
DAYLIGHT = [
    (-0.8, 0.961),
    (-0.739, 1.005),
    (-0.575, 1.111),
    (-0.395, 1.227),
    (-0.273, 1.303),
    (-0.213, 1.333),
    (-0.138, 1.361),
    (-0.045, 1.38),
    (0.093, 1.391),
    (0.25, 1.396),
    (0.445, 1.396),
    (0.636, 1.393),
    (0.794, 1.383),
    (0.89, 1.369),
    (0.971, 1.347),
    (1.065, 1.301),
    (1.21, 1.201),
    (1.325, 1.111),
    (1.358, 1.073),
    (1.368, 1.04),
]


def cabin(s, y, h, out=0):
    base = belt(y)
    t = max(0, h - base)
    return Vector((s * (flank(y, base) - 0.255 * t - 0.367 * t * t + out), y, h))


def roof(i, u):
    y, z, bow, crown = RAIL[i]
    return (u * cabin(1, y, z).x, y + bow * (1 - u * u), z + crown * (1 - u * u))


def greenhouse():
    for s in (-1, 1):
        # Windshield/header and rear screen share the same crowned roof strip.
        for start, end, screen in ((0, 5, True), (5, 14, False), (14, len(RAIL) - 1, True)):
            sections = [
                (0, 0.868, glass),
                (0.868, 0.926, rubber),
                (0.926, 0.94, seam),
                (0.94, 1, paint),
            ]
            if not screen:
                sections = [(0, 0.925, paint), (0.925, 0.94, rubber), (0.94, 1, paint)]
            for a, b, mat in sections:
                skin.grid(
                    mat,
                    [
                        [roof(i, u * s) for u in steps(16 if a == 0 else 2, a, b)]
                        for i in range(start, end + 1)
                    ],
                    (0, 0, 1),
                )
        for i in [0, 5, 14, len(RAIL) - 1]:
            skin.tube(rubber, [roof(i, u * s) for u in steps(16, 0, 0.933)], 0.009)

        # A dark headliner and pillar returns give the cabin a solid edge.
        def inner(pt):
            x, y, z = pt
            return (x * 0.987, y, z - 0.018)

        skin.grid(
            rubber, [[inner(roof(i, s * u)) for u in steps(10)] for i in range(5, 15)], (0, 0, -1)
        )
        for i in (5, 14):
            skin.grid(
                rubber, [[roof(i, s * u), inner(roof(i, s * u))] for u in steps(12)], (0, -1, 0)
            )
        # Continuous upper door surround and painted sail panel.
        ribs = []
        for (y, z, *_), (gy, gz) in zip(RAIL, DAYLIGHT):
            ribs.append(
                [
                    cabin(s, mix(y, gy, t), mix(z, gz, t), 0.004 * sin(pi * t))
                    for t in (0, 0.18, 0.5, 0.89, 1)
                ]
            )
        skin.grid(paint, ribs, (s, 0, 0))
        skin.grid(rubber, [[inner(rib[0]), inner(rib[-1]), rib[-1]] for rib in ribs], (-s, 0, 0))
        tops, lows = [], []
        for y, z in DAYLIGHT:
            top = cabin(s, y, z)
            bottom = cabin(s, y, belt(y) + 0.013)
            tops.append(top)
            lows.append(bottom)
        path = tops + lows[::-1]
        skin.tube(rubber, path, 0.0105, True, 8)
        skin.tube(seam, [p + Vector((s * 0.005, 0, -0.004)) for p in lows], 0.006)
        skin.grid(
            paint,
            [[cabin(s, y, belt(y)), bottom] for (y, _), bottom in zip(DAYLIGHT, lows)],
            (s, 0, 0),
        )
        skin.grid(
            glass,
            [
                [cabin(s, y, mix(belt(y) + 0.013, z, t), -0.005) for t in steps(7)]
                for y, z in DAYLIGHT
            ],
            (s, 0, 0),
        )
        # Close the ends of the window frames back to the shoulder.
        for k, reach in [(0, SCREENS[0]), (-1, SCREENS[1])]:
            gy, gz = DAYLIGHT[k]
            skin.grid(
                paint,
                [
                    [cabin(s, y, belt(y)), cabin(s, y, mix(belt(reach), gz, t))]
                    for t, y in zip(steps(10), steps(10, reach, gy))
                ],
                (s, 0, 0),
            )
        for y0, y1, w in [(0.306, 0.379, 0.114), (1.02, 1.057, 0.029)]:
            top = curve(DAYLIGHT, y1)
            skin.grid(
                rubber,
                [
                    [
                        cabin(s, y, mix(belt(y), curve(DAYLIGHT, y), t), 0.001)
                        for y in steps(4, mix(y0, y1, t) - w / 2, mix(y0, y1, t) + w / 2)
                    ]
                    for t in steps(9)
                ],
                (s, 0, 0),
            )
            if w > 0.1:
                skin.tube(
                    seam,
                    [cabin(s, mix(y0, y1, t), mix(belt(y0), top, t), 0.003) for t in steps(9)],
                    0.003,
                )
        # Mirror mounting triangle.
        skin.grid(
            rubber,
            [
                [cabin(s, y, belt(y) + 0.009, 0.004), cabin(s, y, curve(DAYLIGHT, y), 0.004)]
                for y in steps(8, -0.795, -0.608)
            ],
            (s, 0, 0),
        )
    # Cowl, rear parcel shelf and the high-mounted stop lamp base.
    for y0, y1, h in [(-0.989, -0.77, 0.929), (1.13, 1.914, 1.008)]:
        skin.grid(rubber, [[(s * 0.794, y, h) for s in (-1, 1)] for y in (y0, y1)], (0, 0, 1))
    for x in (-0.43, 0.30):
        path = [
            (
                x - 0.283 + t * 0.547,
                -0.976 + 0.06 * ((x - 0.283 + t * 0.547) / 0.8) ** 2 + 0.013 * t,
                0.979 + 0.009 * sin(pi * t) + 0.014 * t,
            )
            for t in steps(13)
        ]
        skin.tube(rubber, path, 0.006)
        skin.tube(rubber, [(x - 0.203, -1.005, 0.974), (x - 0.101, -0.99, 0.99), path[7]], 0.008)
    for i in range(10):
        y = 1.164 + i * 0.059
        z = curve([(a, b) for a, b, *_ in RAIL], y)
        skin.tube(
            seam,
            [
                (u * cabin(1, y, z).x, y + 0.082 * (1 - u * u), z + 0.035 * (1 - u * u))
                for u in steps(12, -0.834, 0.834)
            ],
            0.00048,
            n=3,
        )


def doors():
    for s in (-1, 1):
        for pairs in [
            [
                (-0.806, belt(-0.806)),
                (-0.846, 0.852),
                (-0.869, 0.65),
                (-0.858, 0.453),
                (-0.831, 0.337),
                (-0.815, 0.32),
                (-0.79, 0.315),
            ],
            [(0.306, belt(0.306)), (0.282, 0.798), (0.272, 0.578), (0.28, 0.399), (0.295, 0.315)],
            [
                (1.37, belt(1.37)),
                (1.372, 0.907),
                (1.351, 0.819),
                (1.299, 0.745),
                (1.16, 0.662),
                (1.066, 0.55),
                (1.025, 0.436),
                (0.998, 0.342),
                (0.976, 0.321),
                (0.949, 0.315),
            ],
        ]:
            line = []
            for (a, b), (c, d) in pairwise(pairs):
                line.extend(side(s, mix(a, c, t), mix(b, d, t), 0.0014) for t in steps(7)[:-1])
            line.append(side(s, *pairs[-1]))
            skin.tube(seam, line, 0.0027, n=5)
        skin.tube(seam, [side(s, y, 0.315, 0.0005) for y in steps(45, -0.79, 0.949)], 0.0026)
        for y0, y1 in [(-0.813, 0.275), (0.284, 1.035)]:
            rows = []
            for y in steps(18, y0, y1):
                h = 0.562 + y * 0.016
                width = 0.22 if y in (y0, y1) else 1
                rows.append(
                    [
                        side(s, y, h + dz, offset * width)
                        for dz, offset in [
                            (-0.022, 0),
                            (-0.019, 0.009),
                            (-0.012, 0.013),
                            (0.009, 0.014),
                            (0.017, 0.011),
                            (0.021, 0),
                        ]
                    ]
                )
            skin.grid(strip, rows, (s, 0, 0))
            skin.tube(seam, [row[1] for row in rows], 0.0017, n=4)
        for y in (0.135, 1.185):
            h = belt(y) - 0.141
            # Recess and a projecting lift handle with painted end caps.
            for mat, w, r, dx, dz in [
                (seam, 0.093, 0.042, 0.001, 0),
                (strip, 0.089, 0.039, 0.003, 0),
                (paint, 0.105, 0.019, 0.016, 0.009),
            ]:
                rows = []
                for i in steps(14, -1, 1):
                    a = max(0, 1 - abs(i) ** 5) ** 0.4
                    rows.append(
                        [
                            side(s, y + i * w, h + dz + j * r * a, dx * a + 0.011 * (1 - j * j) * a)
                            for j in steps(6, -1, 1)
                        ]
                    )
                skin.grid(mat, rows, (s, 0, 0))
            if s == 1 and y < 0.3:
                skin.tube(
                    bright,
                    [side(s, y + 0.086, h + 0.007, 0.023), side(s, y + 0.086, h + 0.007, 0.027)],
                    0.008,
                    n=12,
                )
                skin.tube(seam, [side(s, y + 0.086, h + dz, 0.027) for dz in (0.003, 0.012)], 0.002)
        # Rounded colour-keyed door mirrors, black joint and rear-facing glass.
        skin.tube(
            rubber,
            [cabin(s, -0.683, 1.001), (s * 0.89, -0.64, 1.003), (s * 0.933, -0.632, 1.021)],
            [0.039, 0.031, 0.026],
            n=12,
        )

        def cap(scale, y, s=s):
            return [
                (
                    s * (0.956 + u * 0.098 * scale),
                    y + 0.015 * u,
                    1.047 + v * 0.061 * scale + 0.005 * u,
                )
                for u, v in oval(24, 0.65)
            ]

        skin.grid(
            paint,
            [
                cap(f, y)
                for f, y in [
                    (0.005, -0.709),
                    (0.46, -0.705),
                    (0.76, -0.686),
                    (0.95, -0.658),
                    (1, -0.619),
                    (0.983, -0.601),
                    (0.934, -0.595),
                ]
            ],
            wrap=True,
            flip=s == 1,
        )
        skin.grid(
            rubber, [cap(0.94, -0.596), cap(0.88, -0.593), cap(0.8, -0.601)], wrap=True, flip=s == 1
        )
        skin.grid(
            mirror, [cap(0.84, -0.597), cap(0.62, -0.597), cap(0.01, -0.597)], (0, 1, 0), wrap=True
        )
    # Fuel filler on the left quarter.
    skin.tube(
        seam,
        [side(1, 1.68 + u * 0.099, 0.88 + v * 0.082, 0.0006) for u, v in oval(36, 0.37)],
        0.0027,
        True,
    )
