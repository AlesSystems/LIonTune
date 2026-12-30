"""Small modelling tools for lofts, trim extrusions and die-cut openings.

Points are (left, aft, height above ground), in metres. Convert to the
vehicle's centre-of-mass frame only when writing the mesh.
"""

from collections import defaultdict
from math import copysign, cos, sin, tau
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]


def mix(a, b, t):
    return a + (b - a) * t


def steps(n, a=0, b=1):
    return [mix(a, b, i / n) for i in range(n + 1)]


def ease(t):
    t = min(1, max(0, t))
    return t * t * (3 - 2 * t)


def curve(keys, u):
    """Cubic Hermite interpolation with monotone slopes, also at creases."""
    for i, (x, y) in enumerate(keys):
        if u <= x:
            if i == 0:
                return y
            x0, y0 = keys[i - 1]
            h = x - x0
            d = (y - y0) / h

            def slope(j, d=d):
                if j == 0 or j == len(keys) - 1:
                    return d
                a, b = keys[j - 1], keys[j + 1]
                ax, ay = keys[j]
                m = (ay - a[1]) / (ax - a[0])
                n = (b[1] - ay) / (b[0] - ax)
                return 0 if m * n <= 0 else 2 * m * n / (m + n)

            t = (u - x0) / h
            return mix(y0, y, ease(t)) + h * t * (1 - t) * ((1 - t) * slope(i - 1) - t * slope(i))
    return keys[-1][1]


def round_path(points, fraction=0.18, n=4):
    """Round each corner along a quadratic through the control polygon."""
    v = [Vector(p) for p in points]
    out = []
    for i, b in enumerate(v):
        f = fraction if isinstance(fraction, (float, int)) else fraction[i]
        a = b.lerp(v[i - 1], f)
        c = b.lerp(v[(i + 1) % len(v)], f)
        out.extend(a.lerp(b, t).lerp(b.lerp(c, t), t) for t in steps(n))
    return out


def oval(n=32, power=1):
    def signed(x):
        return copysign(abs(x) ** power, x)

    return [(signed(cos(a)), signed(sin(a))) for a in steps(n, 0, tau)[:-1]]


def material(name, rgb, roughness=0.4, metallic=0, alpha=1, coat=0, glow=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    linear = tuple((int(rgb[i : i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4))
    m.diffuse_color = (*linear, alpha)
    b.inputs["Base Color"].default_value = (*linear, 1)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = roughness
    # Setting roughness alone emits a clearcoat extension. Restrict it to
    # the paint so GLTFLoader can use MeshStandardMaterial on the trim.
    if coat:
        b.inputs["Coat Weight"].default_value = coat
        b.inputs["Coat Roughness"].default_value = 0.16
    b.inputs["Alpha"].default_value = alpha
    if glow:
        b.inputs["Emission Color"].default_value = (*linear, 1)
        b.inputs["Emission Strength"].default_value = glow
    if alpha != 1:
        m.surface_render_method = "BLENDED"
    return m


def empty(name, parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    return obj


class Surface:
    """Collect panels per material to keep stationary details in one draw."""

    def __init__(self):
        self.parts = defaultdict(lambda: ([], [], []))

    def grid(self, mat, rows, facing=None, wrap=False, uv=None, flip=False):
        rows = [list(map(Vector, row)) for row in rows]
        verts, faces, coords = self.parts[mat]
        width = len(rows[0])
        base = len(verts)
        if facing is not None:
            i, j = (len(rows) - 1) // 2, (width - 1) // 2
            u = rows[i][j + 1] - rows[i][j]
            v = rows[i + 1][j] - rows[i][j]
            flip = u.cross(v).dot(Vector(facing)) < 0
        for i, row in enumerate(rows):
            assert len(row) == width
            verts.extend(row)
            if uv:
                coords.extend(uv[i])
            if not i:
                continue
            for j in range(width if wrap else width - 1):
                a = base + (i - 1) * width
                c, d = a + j, a + (j + 1) % width
                face = (c, d, d + width, c + width)
                faces.append(face[::-1] if flip else face)

    def tube(self, mat, path, r, closed=False, n=6):
        """Transport a section down the path without flipping at inflections."""
        p = list(map(Vector, path))
        rows = []
        side = None
        for i, pt in enumerate(p):
            prev = p[i - 1] if i or closed else pt
            nxt = p[(i + 1) % len(p)] if i + 1 < len(p) or closed else pt
            v = (nxt - prev).normalized()
            if side is None:
                side = v.orthogonal()
            up = v.cross(side).normalized()
            side = up.cross(v)
            radius = r[i] if isinstance(r, list) else r
            rows.append([pt + (side * x + up * z) * radius for x, z in oval(n)])
        if closed:
            rows.append(rows[0])
        self.grid(mat, rows, wrap=True)

    def emit(self, parent):
        for mat, (verts, faces, coords) in self.parts.items():
            name = mat.name.replace(" ", "_")
            mesh = bpy.data.meshes.new(name)
            mesh.from_pydata([(x, y, z - 0.5) for x, y, z in verts], [], faces)
            mesh.materials.append(mat)
            if coords:
                layer = mesh.uv_layers.new()
                for loop in mesh.loops:
                    layer.data[loop.index].uv = coords[loop.vertex_index]
            mesh.polygons.foreach_set("use_smooth", [True] * len(faces))
            mesh.update()
            obj = bpy.data.objects.new(name, mesh)
            bpy.context.collection.objects.link(obj)
            obj.parent = parent
