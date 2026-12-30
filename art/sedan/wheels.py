"""Factory alloys and road tyres. Cross sections below are in millimetres."""

from math import atan2, cos, degrees, radians, sin, tau

import bpy


def _finish(name, colour, metallic, roughness):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*colour, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    mat.diffuse_color = (*colour, 1)
    mat.use_backface_culling = True
    return mat


def _polar(x, radius, angle):
    # Viewed along -X. Zero is twelve o'clock, angles increase clockwise.
    return x, radius * sin(angle), radius * cos(angle)


class _Part:
    """Build continuous profile rings, retaining a single pivot per moving part."""

    def __init__(self, *materials):
        self.materials = materials
        self.vertices = []
        self.faces = []
        self.styles = []

    def loop(self, points):
        first = len(self.vertices)
        self.vertices.extend(points)
        return list(range(first, len(self.vertices)))

    def face(self, indices, material=0, smooth=True):
        self.faces.append(indices)
        self.styles.append((material, smooth))

    def bridge(self, a, b, material=0, smooth=True):
        assert len(a) == len(b)
        for i in range(len(a)):
            self.face([a[i - 1], a[i], b[i], b[i - 1]], material, smooth)

    def lathe(self, profile, segments, *, dark=(), sharp=(), cap_front=False, cap_back=False):
        first = previous = None
        for i, (x, r) in enumerate(profile):
            ring = self.loop(_polar(x, r, tau * j / segments) for j in range(segments))
            if previous:
                self.bridge(previous, ring, int(i in dark), i not in sharp)
            else:
                first = ring
            previous = ring
        if cap_front:
            self.face(first[::-1], smooth=False)
        if cap_back:
            self.face(previous, smooth=False)

    def mesh(self, name, side=1):
        mesh = bpy.data.meshes.new(name)
        # Reverse winding on the right so every exported transform has unit scale.
        verts = [(x * side / 1000, y / 1000, z / 1000) for x, y, z in self.vertices]
        faces = self.faces if side == 1 else [f[::-1] for f in self.faces]
        mesh.from_pydata(verts, [], faces)
        for mat in self.materials:
            mesh.materials.append(mat)
        for polygon, (material, smooth) in zip(mesh.polygons, self.styles):
            polygon.material_index = material
            polygon.use_smooth = smooth
        mesh.update()
        return mesh


def _tyre(rubber, grooves):
    part = _Part(rubber, grooves)
    # Rolled bead, raised sidewall rib, rounded shoulder, four rain channels.
    outer = [
        (79, 196),
        (87, 206),
        (98.4, 233),
        (101, 235),
        (99.8, 237),
        (102.5, 258),
        (99, 281),
        (91, 298),
        (82, 306),
        (60, 309),
        (59, 302),
        (53, 302),
        (52, 309),
        (23, 310),
        (22, 303),
        (16, 303),
        (15, 310),
    ]
    segments = 60
    profile = outer + [(-x, r) for x, r in outer[::-1]]
    cuts = {10, 11, 12, 14, 15, 16}
    cuts.update(len(profile) - i for i in list(cuts))
    part.lathe(profile, segments, dark=cuts, sharp=cuts | {4, len(profile) - 4})
    # Oblique shoulder sipes follow the rounded tread, tucked between channels.
    for side in (-1, 1):
        for i in range(segments):
            angle = tau * i / segments
            strip = part.loop(
                _polar(side * x, radius, angle + side * (offset + delta))
                for x, radius, offset in [
                    (60, 309.7, 0.009),
                    (82, 306.7, 0.043),
                    (91, 298.7, 0.051),
                ]
                for delta in (0, 0.009)
            )
            for j in (0, 2):
                part.face([strip[j], strip[j + 2], strip[j + 3], strip[j + 1]], 1)
    return part


def _rim(silver):
    part = _Part(silver)
    # Return flange and the inner barrel, including the back bead seat.
    part.lathe(
        [
            (-83, 203),
            (-86, 199),
            (-86, 190),
            (-81, 187),
            (-45, 187),
            (-36, 180),
            (0, 180),
            (8, 186),
            (76, 186),
            (83, 188),
            (84, 191),
            (89, 193),
            (89, 200),
            (85, 204),
            (80, 204),
        ],
        48,
    )
    return part


def _lug(part, angle, sector):
    """Join a 16-sided bolt well to one fifth of the central mounting face."""
    path = (
        [(70, a) for a in range(-36, 37, 9)]
        + [(47, 36)]
        + [(26, a) for a in range(36, -37, -18)]
        + [(47, -36)]
    )
    angles = [atan2(r * sin(radians(a)), r * cos(radians(a)) - 53) for r, a in path]

    def around(x, r, a):
        _, y, z = _polar(x, 53, angle)
        _, dy, dz = _polar(0, r, angle + a)
        return x, y + dy, z + dz

    floor = part.loop(around(73, 12, a) for a in angles)
    bore = part.loop(around(83, 13, a) for a in angles)
    lip = part.loop(around(87, 15, a) for a in angles)
    part.face(floor[::-1], 1, False)
    part.bridge(floor, bore, 1)
    part.bridge(bore, lip)
    part.bridge(lip, part.loop(_polar(87, r, angle + radians(a)) for r, a in path), smooth=False)
    # Five inset hex heads with a chamfer catching light just below the face.
    hexagon = [tau * i / 6 + sector * 0.3 for i in range(6)]
    top = part.loop(around(86, 7, a) for a in hexagon)
    edge = part.loop(around(84, 10, a) for a in hexagon)
    base = part.loop(around(73, 10, a) for a in hexagon)
    part.face(top[::-1], smooth=False)
    part.bridge(top, edge, smooth=False)
    part.bridge(edge, base, smooth=False)


def _spokes(silver, inset):
    part = _Part(silver, inset)
    for k in range(5):
        _lug(part, tau * (k + 0.5) / 5, k)
    # A shallow dished push-in centre cap with a dark reveal.
    part.lathe(
        [(91, 13), (90, 22), (88, 24), (85, 24), (85, 25), (87, 26)],
        20,
        dark=(3, 4),
        sharp=(3, 4),
        cap_front=True,
    )

    # Half of one pressed spoke. Widen it gently at the fillets into the lip
    # and at the roots. Offset the edge rings to roll the bevel down the sides.
    outline = [
        (0, 190),
        (7, 190),
        (11.4, 190),
        (12.6, 181),
        (13.7, 144),
        (16.5, 113),
        (20, 91),
        (26, 79),
        (36, 75),
    ]
    samples = outline[:-1] + [(72 - a, r) for a, r in outline[:0:-1]]

    def dish(r):
        return 3 * sin((r - 72) * 0.026) - 4 * (r - 72) / 118

    def contour(depth, bevel):
        for k in range(5):
            for a, r in samples:
                step = min(1, abs(36 - a) / 10) * min(1, min(a, 72 - a) / 11)
                angle = a + (1 if a < 36 else -1) * step * degrees(bevel / r)
                radius = r + bevel * (1 - step) * (r < 100)
                x = depth + dish(r)
                yield _polar(x, radius, radians(72 * k + angle))

    centre = part.loop(_polar(87, 70, tau * i / 40) for i in range(40))
    crown = part.loop(contour(87, -3))
    # Run the face topology along the spokes so highlights flow into each fillet.
    for k in range(5):
        spine = part.loop(_polar(88 + dish(r), r, tau * k / 5) for r in (177, 139, 108, 86))
        for side in (-1, 1):
            edge = [crown[(16 * k + side * j) % 80] for j in range(9)]
            root = [centre[(8 * k + side * j) % 40] for j in range(5)]
            part.face([spine[0], edge[1], edge[0]][::side])
            part.face([spine[0], edge[3], edge[2], edge[1]][::side])
            for j in range(3):
                part.face([spine[j + 1], edge[j + 4], edge[j + 3], spine[j]][::side])
            part.face([root[0], root[1], edge[6], spine[3]][::side])
            part.face([root[1], root[2], edge[6]][::side])
            part.face([root[2], root[3], edge[7], edge[6]][::side])
            part.face([root[3], root[4], edge[8], edge[7]][::side])
    previous = crown
    for depth, bevel in [(86, 0), (82, 3), (62, 5), (59, 2)]:
        edge = part.loop(contour(depth, bevel))
        part.bridge(previous, edge)
        previous = edge
    # The back is hidden by the rotor hat at the hub.
    back = part.loop(_polar(59, 65, atan2(y, z)) for _, y, z in contour(59, 2))
    part.bridge(previous, back, smooth=False)
    part.face(back, smooth=False)
    return part


def _disc(steel, inset, radius):
    part = _Part(steel, inset)
    # Raised hat, bright swept tracks, oxidised shoulders and ventilation gap.
    r = radius
    part.lathe(
        [
            (60, 68),
            (56, 76),
            (32, 80),
            (30, 85),
            (30, r - 3),
            (28, r),
            (24, r),
            (23, r - 6),
            (12, r - 6),
            (11, r),
            (6, r),
            (5, r - 2),
            (5, 76),
            (-12, 58),
        ],
        36,
        dark=(1, 2, 3, 7, 8, 9, 13),
        sharp=(4, 7, 8, 9, 12),
        cap_front=True,
        cap_back=True,
    )
    return part


def _caliper(iron, radius):
    part = _Part(iron)
    # A cast sliding caliper with a raised bridge over the outer pad.
    for arc, inner, outer, front, rear in [
        (24, radius - 36, radius + 16, 46, -26),
        (16, radius - 29, radius + 10, 50, 44),
    ]:
        previous = None
        for x, bevel in [(front, 6), (front - 2, 2), (front - 3, 0), (rear + 2, 0), (rear, 3)]:
            span = arc - bevel * 0.4
            corners = [
                (-span, inner + bevel + 5),
                (-span, outer - bevel - 5),
                (-span + 3, outer - bevel),
                (0, outer - bevel),
                (span - 3, outer - bevel),
                (span, outer - bevel - 5),
                (span, inner + bevel + 5),
                (span - 3, inner + bevel),
                (0, inner + bevel),
                (-span + 3, inner + bevel),
            ]
            ring = part.loop(_polar(x, r, radians(90 + a)) for a, r in corners)
            if previous:
                part.bridge(previous, ring)
            else:
                part.face(ring[::-1], smooth=False)
            previous = ring
        part.face(previous, smooth=False)
    return part


def build_wheels(car):
    silver = _finish("Satin wheel silver", (0.43, 0.445, 0.46), 0.77, 0.31)
    steel = _finish("Brake tracks", (0.11, 0.12, 0.13), 0.72, 0.49)
    inset = _finish("Recessed hardware", (0.042, 0.046, 0.05), 0.48, 0.55)
    iron = _finish("Cast calipers", (0.105, 0.11, 0.12), 0.54, 0.52)
    rubber = _finish("Road tyre", (0.012, 0.013, 0.015), 0, 0.72)
    grooves = _finish("Tread grooves", (0.002, 0.002, 0.002), 0, 0.94)

    def node(name, parent, mesh=None):
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.parent = parent
        return obj

    tyre = _tyre(rubber, grooves).mesh("205 mm road tyre")
    alloy = _rim(silver)
    casting = _spokes(silver, inset)
    for side, sign in [("l", 1), ("r", -1)]:
        rim = alloy.mesh("Factory barrel " + side, sign)
        spokes = casting.mesh("Factory casting " + side, sign)
        for axle, y, radius in [("f", -1.344, 144), ("r", 1.456, 134)]:
            suffix = "_" + axle + side
            hub = node("hub" + suffix, car)
            hub.location = (0.8 * sign, y, -0.19)
            steer = node("steer" + suffix, hub)
            camber = node("camber" + suffix, steer)
            caliper = _caliper(iron, radius).mesh("Sliding caliper" + suffix, sign)
            node("caliper" + suffix, camber, caliper)
            spin = node("spin" + suffix, camber)
            disc = _disc(steel, inset, radius).mesh("Vented disc" + suffix, sign)
            for name, mesh in [("tyre", tyre), ("rim", rim), ("spokes", spokes), ("disc", disc)]:
                node(name + suffix, spin, mesh)
