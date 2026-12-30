"""Left-hand-drive cabin. Metres in Blender, rearward +Y, up +Z, left +X."""

from math import copysign, cos, sin, tau

import bpy
from mathutils import Vector


def material(name, rgb, roughness=0.65, metal=0, glow=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    pbr = mat.node_tree.nodes["Principled BSDF"].inputs
    mat.diffuse_color = pbr["Base Color"].default_value = (*rgb, 1)
    pbr["Roughness"].default_value = roughness
    pbr["Metallic"].default_value = metal
    if glow:
        pbr["Emission Color"].default_value = (*rgb, 1)
        pbr["Emission Strength"].default_value = glow
    return mat


def axes(axis, u, v, w):
    # Right-handed cross sections perpendicular to X, Y and Z respectively.
    return ((w, u, v), (v, w, u), (u, v, w))[axis]


class Parts:
    """Collect all fixed parts by material, keeping only the wheel separate."""

    def __init__(self):
        self.vertices, self.faces, self.styles = [], [], []

    def face(self, mat, indices, smooth=False):
        self.faces.append(indices)
        self.styles.append((mat, smooth))

    def skin(self, mat, rings, closed=False, smooth=True):
        count = len(rings[0])
        base = len(self.vertices)
        for ring in rings:
            self.vertices.extend(ring)
        for i in range(len(rings) if closed else len(rings) - 1):
            a = base + i * count
            b = base + (i + 1) % len(rings) * count
            for j in range(count):
                k = (j + 1) % count
                self.face(mat, (a + j, a + k, b + k, b + j), smooth)
        if not closed:
            self.face(mat, tuple(reversed(range(base, base + count))))
            self.face(mat, tuple(range(b, b + count)))

    def loft(self, mat, levels, axis=2, n=12, power=0.37):
        # Each station specifies position, section centre and half extents.
        def curve(t):
            return copysign(abs(t) ** power, t) if abs(t) > 1e-8 else 0

        section = [(curve(cos(tau * i / n)), curve(sin(tau * i / n))) for i in range(n)]
        self.skin(
            mat,
            [
                [axes(axis, x + u * rx, y + v * ry, at) for u, v in section]
                for at, x, y, rx, ry in levels
            ],
        )

    def pad(self, mat, centre, size, bevel=0, axis=1, n=12):
        at, u, v = (centre[(axis + i) % 3] for i in range(3))
        d, w, h = (size[(axis + i) % 3] / 2 for i in range(3))
        if not bevel:
            self.skin(
                mat,
                [
                    [
                        axes(axis, u + i * w, v + j * h, at + z)
                        for i, j in ((1, 1), (-1, 1), (-1, -1), (1, -1))
                    ]
                    for z in (-d, d)
                ],
                smooth=False,
            )
        else:
            r = min(bevel, d * 0.8, w * 0.8, h * 0.8)
            self.loft(
                mat,
                [
                    (at - d, u, v, w - r, h - r),
                    (at - d + r, u, v, w, h),
                    (at + d - r, u, v, w, h),
                    (at + d, u, v, w - r, h - r),
                ],
                axis=axis,
                n=n,
            )

    def rod(self, mat, a, b, radius, n=8):
        normal = (Vector(b) - Vector(a)).normalized()
        u = normal.orthogonal().normalized() * radius
        v = normal.cross(u)
        self.skin(
            mat,
            [
                [Vector(p) + u * cos(tau * i / n) + v * sin(tau * i / n) for i in range(n)]
                for p in (a, b)
            ],
        )

    def ring(self, mat, centre, radius, tube, n=32, steps=6, axis=1):
        rings = []
        for j in range(steps):
            b = tau * j / steps
            r = radius + tube * cos(b)
            rings.append(
                [
                    Vector(centre)
                    + Vector(axes(axis, r * cos(tau * i / n), r * sin(tau * i / n), tube * sin(b)))
                    for i in range(n)
                ]
            )
        self.skin(mat, rings, closed=True)

    def create(self, name, parent):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.vertices, [], self.faces)
        slots = {}
        for face, (mat, smooth) in zip(mesh.polygons, self.styles):
            if mat not in slots:
                slots[mat] = len(mesh.materials)
                mesh.materials.append(mat)
            face.material_index = slots[mat]
            face.use_smooth = smooth
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.parent = parent
        return obj


def seats(m, fabric, cloth, trim, steel):
    def headrest(x, y, z, width, height):
        for side in (-1, 1):
            cx = x + side * 0.058
            m.rod(steel, (cx, y - 0.014, z - 0.128), (cx, y, z), 0.007)
        m.loft(
            fabric,
            [
                (z - height, x, y, width * 0.76, 0.039),
                (z - height * 0.66, x, y, width, 0.063),
                (z + height * 0.48, x, y + 0.005, width * 0.96, 0.06),
                (z + height * 0.88, x, y + 0.008, width * 0.8, 0.048),
                (z + height, x, y + 0.009, width * 0.5, 0.033),
            ],
            n=16,
            power=0.53,
        )

    for x in (-0.36, 0.36):
        m.pad(trim, (x, 0.235, -0.177), (0.43, 0.39, 0.105), 0.024, axis=2)
        m.pad(fabric, (x, 0.23, -0.09), (0.492, 0.51, 0.133), 0.034, axis=2)
        m.pad(cloth, (x, 0.207, -0.026), (0.336, 0.41, 0.054), 0.016, axis=2)
        # Backrest, leaning gently away from the driver's head.
        m.loft(
            fabric,
            [
                (-0.079, x, 0.421, 0.223, 0.065),
                (0.096, x, 0.459, 0.234, 0.076),
                (0.35, x, 0.527, 0.22, 0.074),
                (0.454, x, 0.55, 0.2, 0.07),
                (0.505, x, 0.569, 0.165, 0.06),
                (0.513, x, 0.575, 0.135, 0.042),
            ],
            n=16,
        )
        m.loft(
            cloth,
            [
                (0.006, x, 0.38, 0.142, 0.032),
                (0.218, x, 0.429, 0.153, 0.034),
                (0.382, x, 0.471, 0.139, 0.032),
                (0.461, x, 0.501, 0.12, 0.023),
            ],
        )
        for side in (-1, 1):
            out = x + side * 0.193
            m.pad(fabric, (out, 0.217, -0.012), (0.11, 0.428, 0.105), 0.04, axis=2)
            m.loft(
                fabric,
                [
                    (-0.01, out, 0.368, 0.044, 0.075),
                    (0.149, out, 0.389, 0.055, 0.074),
                    (0.354, out, 0.452, 0.048, 0.067),
                    (0.444, out - side * 0.02, 0.512, 0.036, 0.052),
                ],
            )
        headrest(x, 0.567, 0.625, 0.128, 0.087)

    # Tuck the bench and floor between the liners behind Y=1.07.
    m.loft(
        fabric,
        [
            (0.765, -0.109, 0, 0.068, 0.622),
            (0.798, -0.109, 0, 0.107, 0.687),
            (1.038, -0.109, 0, 0.107, 0.687),
            (1.067, -0.109, 0, 0.107, 0.487),
            (1.25, -0.109, 0, 0.096, 0.487),
        ],
        axis=1,
        n=16,
        power=0.25,
    )
    m.loft(
        fabric,
        [
            (-0.08, 0, 1.167, 0.49, 0.092),
            (0.174, 0, 1.219, 0.49, 0.091),
            (0.207, 0, 1.224, 0.66, 0.089),
            (0.27, 0, 1.237, 0.69, 0.086),
            (0.468, 0, 1.286, 0.669, 0.082),
            (0.506, 0, 1.302, 0.622, 0.055),
        ],
        n=20,
        power=0.26,
    )
    for x in (-0.415, 0.415):
        m.pad(cloth, (x, 0.930, -0.012), (0.39, 0.254, 0.064), 0.019, axis=2)
        m.loft(
            cloth,
            [
                (0.004, x * 0.86, 1.095, 0.13, 0.028),
                (0.169, x * 0.86, 1.135, 0.13, 0.029),
                (0.21, x, 1.144, 0.178, 0.03),
                (0.29, x, 1.16, 0.178, 0.031),
                (0.449, x, 1.204, 0.143, 0.024),
            ],
        )
        headrest(x, 1.281, 0.583, 0.115, 0.072)
    headrest(0, 1.28, 0.558, 0.101, 0.057)


def door_cards(m, trim, dark, fabric, steel):
    m.pad(dark, (0, 0.09, -0.234), (1.50, 1.95, 0.035))
    m.pad(dark, (0, -0.844, -0.042), (1.49, 0.049, 0.424))
    for x, width in ((0.287, 0.056), (0.42, 0.103)):
        m.rod(trim, (x, -0.812, 0.052), (x, -0.7, -0.117), 0.01)
        m.pad(dark, (x, -0.687, -0.13), (width, 0.023, 0.079), 0.009)
        for i in range(-2, 3):
            m.pad(trim, (x, -0.674, -0.13 + i * 0.012), (width - 0.014, 0.004, 0.004))
    for sign in (-1, 1):
        for y, length in ((-0.28, 1.133), (0.797, 1.004)):
            front = y - length / 2
            rear = min(y + length / 2, 1.065)
            mid = (rear + front) / 2
            half = (rear - front) / 2
            m.loft(
                trim,
                [
                    (-0.223, sign * 0.764, mid, 0.039, half),
                    (0.18, sign * 0.763, mid, 0.055, half),
                    (0.201, sign * 0.763, y, 0.055, length / 2),
                    (0.371, sign * 0.768, y, 0.044, length / 2),
                    (0.425, sign * 0.778, y, 0.037, length / 2 - 0.012),
                ],
                power=0.21,
            )
            m.pad(fabric, (sign * 0.719, mid, 0.218), (0.042, half * 1.52, 0.253), 0.02, axis=0)
            m.pad(
                trim, (sign * 0.684, mid + 0.07, 0.096), (0.102, half * 1.18, 0.079), 0.025, axis=2
            )
            m.pad(dark, (sign * 0.679, y - 0.098, 0.137), (0.05, 0.131, 0.012))
            m.pad(dark, (sign * 0.696, y - 0.166, 0.254), (0.03, 0.157, 0.072), 0.009, axis=0)
            m.rod(steel, (sign * 0.679, y - 0.214, 0.262), (sign * 0.664, y - 0.119, 0.246), 0.01)
            m.pad(
                dark, (sign * 0.708, mid + 0.04, -0.12), (0.073, half * 1.32, 0.138), 0.03, axis=0
            )
            m.rod(
                dark,
                (sign * 0.725, y - 0.359, -0.094),
                (sign * 0.683, y - 0.359, -0.094),
                0.083,
                20,
            )


def centre_console(m, dark, trim, steel):
    m.pad(trim, (0, -0.099, -0.11), (0.237, 1.223, 0.218), 0.02, axis=2)
    m.pad(trim, (0, 0.318, 0.031), (0.212, 0.4, 0.144), 0.036, axis=2)
    m.pad(dark, (0, 0.32, 0.114), (0.221, 0.423, 0.074), 0.026, axis=2)
    m.rod(dark, (0.08, 0.177, 0.047), (0.08, -0.084, 0.088), 0.018)
    m.rod(steel, (0.08, -0.088, 0.088), (0.08, -0.096, 0.09), 0.009)
    m.pad(steel, (0, -0.303, -0.001), (0.184, 0.254, 0.019), 0.008, axis=2)
    m.loft(
        dark,
        [
            (0.006, 0, -0.303, 0.079, 0.102),
            (0.026, 0, -0.301, 0.063, 0.075),
            (0.037, 0, -0.299, 0.064, 0.071),
            (0.066, 0, -0.294, 0.035, 0.043),
            (0.081, 0, -0.29, 0.017, 0.015),
        ],
    )
    m.rod(steel, (0, -0.29, 0.079), (0, -0.284, 0.132), 0.013)
    m.pad(dark, (0, -0.285, 0.147), (0.063, 0.077, 0.081), 0.025, axis=2)
    m.pad(steel, (0, -0.285, 0.185), (0.041, 0.047, 0.007), 0.003, axis=2)
    for y in (-0.083, 0.042):
        m.rod(dark, (-0.034, y, -0.009), (-0.034, y, 0.004), 0.05, 16)


def instruments(m, dark, trim, steel, white, red, lume):
    # The cowl and deep-set dials sit just below the rim's top edge in Cockpit view.
    m.loft(
        trim,
        [
            (0.292, 0.36, -0.718, 0.211, 0.108),
            (0.41, 0.36, -0.72, 0.204, 0.107),
            (0.468, 0.36, -0.725, 0.175, 0.104),
            (0.485, 0.36, -0.733, 0.12, 0.077),
        ],
        n=20,
    )
    m.pad(dark, (0.36, -0.618, 0.371), (0.389, 0.035, 0.182), 0.012, n=24)
    for i, dx in enumerate((-0.151, -0.063, 0.063, 0.151)):
        x, y, z = 0.36 + dx, -0.593, 0.382
        radius = 0.024 if i in (0, 3) else 0.055
        m.rod(dark, (x, y - 0.014, z), (x, y, z), radius, 32)
        m.ring(steel, (x, y, z), radius, 0.0022, n=32, steps=4)
        ticks = 36 if radius > 0.03 else 8
        for j in range(ticks + 1):
            angle = 4.55 * (0.5 - j / ticks)
            r = radius - 0.0025
            tick = 0.007 if j % 4 == 0 else 0.0033
            base = len(m.vertices)
            for length, width in (
                (r, -0.0009),
                (r, 0.0009),
                (r - tick, 0.0009),
                (r - tick, -0.0009),
            ):
                m.vertices.append(
                    (
                        x + sin(angle) * length + cos(angle) * width,
                        y + 0.0005,
                        z + cos(angle) * length - sin(angle) * width,
                    )
                )
            m.face(red if i == 2 and j > 29 else white, tuple(range(base, base + 4)))
        angle = [0.67, 2.275, 1.82, -0.18][i]
        m.rod(
            red,
            (x, y + 0.002, z),
            (x + sin(angle) * radius * 0.84, y + 0.002, z + cos(angle) * radius * 0.84),
            0.00165,
            5,
        )
        m.rod(trim, (x, y + 0.001, z), (x, y + 0.005, z), 0.005)
        if ticks == 36:
            m.pad(lume, (x, y + 0.001, z - 0.026), (0.041, 0.002, 0.012))
            for j in range(5):
                m.pad(dark, (x + 0.006 * (j - 2), y + 0.0025, z - 0.026), (0.0031, 0.001, 0.006))


def dashboard(m, dark, trim, fabric, steel, white, red, lume, mirror):
    m.loft(
        trim,
        [
            (-0.747, -0.759, 0.286, 0.075, 0.113),
            (-0.704, -0.747, 0.273, 0.128, 0.15),
            (-0.547, -0.746, 0.269, 0.145, 0.158),
            (-0.188, -0.753, 0.263, 0.134, 0.164),
            (0.188, -0.753, 0.263, 0.134, 0.164),
            (0.547, -0.746, 0.269, 0.145, 0.158),
            (0.704, -0.747, 0.273, 0.128, 0.15),
            (0.747, -0.759, 0.286, 0.075, 0.113),
        ],
        axis=0,
        n=16,
        power=0.31,
    )
    m.pad(fabric, (-0.362, -0.632, 0.18), (0.456, 0.074, 0.2), 0.023)
    m.pad(dark, (-0.338, -0.594, 0.234), (0.113, 0.014, 0.03), 0.004)
    m.pad(steel, (-0.338, -0.585, 0.231), (0.084, 0.008, 0.012))
    m.pad(steel, (-0.375, -0.599, 0.313), (0.438, 0.012, 0.012))

    def vent(x, y, z, width):
        m.pad(dark, (x, y, z), (width, 0.046, 0.075), 0.009)
        for i in range(-2, 3):
            m.pad(trim, (x, y + 0.024, z + 0.01 * i), (width - 0.012, 0.006, 0.004))
        m.pad(steel, (x, y + 0.028, z), (0.026, 0.004, 0.005))

    for side in (-1, 1):
        vent(side * 0.64, -0.622, 0.352, 0.118)
        vent(side * 0.077, -0.565, 0.369, 0.113)
    instruments(m, dark, trim, steel, white, red, lume)
    # Centre stack, double-DIN audio, hazard switch and three manual HVAC dials.
    m.loft(
        trim,
        [
            (-0.134, 0, -0.603, 0.122, 0.131),
            (0.115, 0, -0.627, 0.136, 0.093),
            (0.394, 0, -0.658, 0.165, 0.095),
            (0.418, 0, -0.684, 0.14, 0.077),
        ],
    )
    m.pad(red, (0, -0.548, 0.369), (0.031, 0.031, 0.031), 0.006)
    m.pad(steel, (0, -0.554, 0.225), (0.265, 0.043, 0.199), 0.008)
    m.pad(dark, (0, -0.533, 0.251), (0.246, 0.027, 0.122), 0.008)
    m.pad(trim, (0, -0.518, 0.294), (0.191, 0.007, 0.01))
    m.pad(dark, (0, -0.514, 0.294), (0.154, 0.004, 0.004))
    m.pad(lume, (0, -0.518, 0.259), (0.136, 0.005, 0.029))
    for j in range(12):
        x = (j - 5.5) * 0.009
        h = (0.005, 0.01, 0.016, 0.01)[j % 4]
        m.pad(dark, (x, -0.515, 0.251 + h / 2), (0.005, 0.002, h))
    for j in range(6):
        x = (j - 2.5) * 0.032
        m.pad(trim, (x, -0.514, 0.217), (0.029, 0.016, 0.017))
        m.pad(white, (x, -0.505, 0.217), (0.006, 0.002, 0.002))
    for x in (-0.094, 0.094):
        m.rod(steel, (x, -0.526, 0.257), (x, -0.503, 0.257), 0.019, 16)
        m.rod(dark, (x, -0.503, 0.257), (x, -0.497, 0.257), 0.016, 16)
    for x in (-0.081, 0, 0.081):
        m.rod(dark, (x, -0.538, 0.157), (x, -0.501, 0.157), 0.029, 20)
        m.rod(trim, (x, -0.501, 0.157), (x, -0.496, 0.157), 0.023, 16)
        m.pad(white, (x, -0.495, 0.172), (0.003, 0.002, 0.01))
    m.pad(dark, (0, -0.525, 0.075), (0.194, 0.039, 0.071), 0.01)
    m.rod(dark, (0.36, -0.648, 0.277), (0.36, -0.408, 0.367), 0.056, 20)
    for side in (-1, 1):
        m.rod(dark, (0.36, -0.511, 0.332), (0.36 + side * 0.142, -0.512, 0.368), 0.009)
        m.rod(
            trim, (0.36 + side * 0.126, -0.512, 0.364), (0.36 + side * 0.191, -0.512, 0.38), 0.014
        )
    m.rod(dark, (0, -0.228, 0.919), (0, -0.299, 0.792), 0.014)
    m.pad(dark, (0, -0.292, 0.794), (0.226, 0.038, 0.074), 0.011, n=16)
    m.pad(mirror, (0, -0.271, 0.794), (0.206, 0.007, 0.058), 0.002, n=16)


def steering_wheel(body, dark, trim, steel):
    m = Parts()
    m.ring(dark, (0, 0, 0), 0.17, 0.0175, n=56, steps=10)
    for side in (-1, 1):
        m.pad(dark, (side * 0.108, -0.004, -0.003), (0.122, 0.038, 0.052), 0.014)
        m.pad(trim, (side * 0.109, 0.014, -0.004), (0.068, 0.013, 0.041), 0.005)
        m.pad(steel, (side * 0.107, 0.021, 0.002), (0.037, 0.002, 0.004))
        m.rod(dark, (side * 0.04, -0.01, -0.036), (side * 0.085, 0, -0.146), 0.02, 10)
    m.loft(
        dark,
        [
            (-0.037, 0, 0, 0.043, 0.065),
            (-0.015, 0, 0, 0.065, 0.087),
            (0.014, -0.004, 0, 0.068, 0.08),
            (0.021, -0.004, 0, 0.055, 0.074),
        ],
        axis=1,
        n=20,
        power=0.61,
    )
    m.pad(trim, (0, 0.022, 0), (0.137, 0.019, 0.102), 0.008, n=20)
    m.pad(steel, (0, 0.033, 0.006), (0.042, 0.006, 0.021), 0.002)
    m.pad(dark, (0, 0.036, 0.006), (0.036, 0.002, 0.015))
    wheel = m.create("steering_wheel", body)
    wheel.location = (0.36, -0.4, 0.37)
    wheel.rotation_euler.x = 0.35


def build_cabin(body):
    dark = material("Soft black", (0.012, 0.014, 0.017), 0.62)
    trim = material("Graphite vinyl", (0.048, 0.052, 0.058), 0.53)
    fabric = material("Graphite cloth", (0.074, 0.079, 0.086), 0.92)
    cloth = material("Seat weave", (0.119, 0.123, 0.129), 0.94)
    steel = material("Brushed trim", (0.392, 0.413, 0.427), 0.33, 0.71)
    white = material("Dial print", (0.86, 0.84, 0.75), glow=0.48)
    red = material("Instrument red", (0.65, 0.015, 0.01), glow=0.36)
    lume = material("LCD", (0.114, 0.34, 0.264), glow=0.34)
    mirror = material("Day/night mirror", (0.39, 0.46, 0.5), 0.093, 0.9)
    m = Parts()
    seats(m, fabric, cloth, trim, steel)
    door_cards(m, trim, dark, fabric, steel)
    centre_console(m, dark, trim, steel)
    dashboard(m, dark, trim, fabric, steel, white, red, lume, mirror)
    m.create("interior", body)
    steering_wheel(body, dark, trim, steel)
