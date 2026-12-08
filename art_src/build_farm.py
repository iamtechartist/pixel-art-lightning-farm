# Lightning Farm — builds the whole diorama headless.
#   Blender -b --python art_src/build_farm.py -- [--bake] [--preview] [--export]
# Coordinates in this file are the web's: x right-front, z left-front, y up.
# Blender position = (x, -z, y).
import bpy, bmesh, math, random, json, os, sys
from mathutils import Vector, Matrix, noise

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
random.seed(7)

def P(x, y, z):
    return Vector((x, -z, y))

def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)

def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))

def sstep(a, b, x):
    if a == b:
        return 0.0
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)

def n2(x, z, f=1.0, seed=0.0):
    return noise.noise(Vector((x * f + seed, z * f - seed, seed * 0.37)))

# ---------------------------------------------------------------- scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COL = scene.collection

MATS = {}
def mat(name, color='#ffffff', rough=0.8, metal=0.0, emit=None, emit_strength=1.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*srgb(color), 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*srgb(emit), 1)
        b.inputs['Emission Strength'].default_value = emit_strength
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
    MATS[name] = m
    return m

mat('Ground', '#ffffff', 0.92)
mat('Grass', '#ffffff', 0.9)
mat('Wood', '#5a3d2a', 0.85)
mat('WoodDark', '#3a2a22', 0.9)
mat('Copper', '#c2683a', 0.38, 1.0)
mat('CopperDark', '#7a3f2a', 0.5, 1.0)
mat('Iron', '#3a3f52', 0.55, 0.8)
mat('Insulator', '#58d6e6', 0.2, 0.0, emit='#2fb7d6', emit_strength=0.6)
mat('JarGlass', '#b9a6ff', 0.1, 0.0, emit='#8a5cff', emit_strength=1.5)
mat('Pipe', '#46506e', 0.5, 0.7)
mat('TransBody', '#4d5670', 0.55, 0.6)
mat('TransGlow', '#c9a0ff', 0.3, 0.0, emit='#a868ff', emit_strength=3.0)
mat('Cloud', '#ffffff', 1.0)
mat('Puddle', '#1b1f3a', 0.08, 0.0)
mat('Rock', '#55535f', 0.9)
mat('Rope', '#8a5a3c', 0.9)

class B:
    """Small mesh kit on one bmesh; faces carry a material slot index."""
    def __init__(self, mats):
        self.bm = bmesh.new()
        self.mats = mats

    def mi(self, name):
        return self.mats.index(name)

    def lathe(self, prof, m, segs=12, M=None, smooth=True):
        M = M or Matrix.Identity(4)
        bm = self.bm
        rings = []
        for r, h in prof:
            if r < 1e-6:
                rings.append([bm.verts.new(M @ Vector((0, 0, h)))])
            else:
                rings.append([bm.verts.new(M @ Vector((r * math.cos(2 * math.pi * i / segs),
                                                        r * math.sin(2 * math.pi * i / segs), h)))
                              for i in range(segs)])
        k = self.mi(m)
        for a, b in zip(rings, rings[1:]):
            if len(a) == 1 and len(b) == 1:
                continue
            for i in range(segs):
                j = (i + 1) % segs
                if len(a) == 1:
                    f = bm.faces.new((a[0], b[j], b[i]))
                elif len(b) == 1:
                    f = bm.faces.new((a[i], a[j], b[0]))
                else:
                    f = bm.faces.new((a[i], a[j], b[j], b[i]))
                f.material_index = k
                f.smooth = smooth

    def box(self, c, size, m, rot=None, smooth=False):
        M = Matrix.Translation(c)
        if rot is not None:
            M = M @ rot
        M = M @ Matrix.Diagonal((*size, 1))
        r = bmesh.ops.create_cube(self.bm, size=1.0, matrix=M)
        k = self.mi(m)
        for f in {f for v in r['verts'] for f in v.link_faces}:
            f.material_index = k
            f.smooth = smooth

    def ball(self, c, r, m, sub=2, scale=(1, 1, 1)):
        M = Matrix.Translation(c) @ Matrix.Diagonal((*scale, 1))
        res = bmesh.ops.create_icosphere(self.bm, subdivisions=sub, radius=r, matrix=M)
        k = self.mi(m)
        for f in {f for v in res['verts'] for f in v.link_faces}:
            f.material_index = k
            f.smooth = True
        return res['verts']

    def tube(self, pts, r, m, segs=8, joints=True):
        """Pipe through Blender-space points: a cylinder per leg, a ball at each bend."""
        for a, b in zip(pts, pts[1:]):
            d = b - a
            L = d.length
            if L < 1e-5:
                continue
            q = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
            self.lathe([(r, 0), (r, L)], m, segs, Matrix.Translation(a) @ q)
        if joints:
            for p in pts:
                self.ball(p, r * 1.45, m, 1)

    def obj(self, name, loc=(0, 0, 0)):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        for n in self.mats:
            me.materials.append(MATS[n])
        o = bpy.data.objects.new(name, me)
        o.location = loc
        COL.objects.link(o)
        return o

def white(o, name='Color'):
    me = o.data
    a = me.color_attributes.get(name) or me.color_attributes.new(name, 'FLOAT_COLOR', 'POINT')
    a.data.foreach_set('color', [1.0] * (len(me.vertices) * 4))
    me.color_attributes.active_color = a
    me.color_attributes.render_color_index = list(me.color_attributes).index(a)
    return a

# ---------------------------------------------------------------- layout
S = 6.0
ROW = 1.05                      # furrow spacing; ridges at z = k * ROW
ROD_X, ROD_Z = -3.0, [3.15, 1.05, -1.05, -3.15]
JARS = ([(-1.3, z, i) for i, z in enumerate(ROD_Z)] +
        [(0.9, 2.1, 0), (0.9, 0.0, 1), (0.9, -2.1, 2)] +
        [(2.6, 3.15, 0), (2.6, 1.05, 1)])
PUDDLES = [(-4.5, 2.625, 0.95, 0.34), (-2.1, 0.525, 0.8, 0.31), (-0.2, 3.675, 1.15, 0.35),
           (1.9, 4.725, 1.3, 0.36), (-0.3, -1.575, 0.9, 0.32), (-4.6, -1.575, 0.7, 0.3),
           (2.4, -1.5, 1.0, 0.62), (4.5, 3.7, 0.95, 0.6), (0.6, -3.4, 0.9, 0.5), (-2.0, 4.725, 0.8, 0.3)]
WATER_Y = -0.075
TRANS = (-0.7, -4.65)
SHED = (2.9, -4.35)
TRUCK = (4.55, -0.55)
SCARE = (-4.35, 4.55)
PEGS = [(-5.5, 5.5), (5.5, 5.5), (5.5, -5.5), (-5.5, -5.5)]
CLOUD_C = (-1.4, 8.2, -0.3)
CLOUD_R = (5.1, 3.7)        # long axis runs across the screen: along (x, -z)

def furrow_mask(x, z):
    return (1 - sstep(3.0, 3.7, x)) * sstep(-3.95, -3.35, z) * sstep(0.0, 0.8, S - max(abs(x), abs(z)))

def gh(x, z):
    m = furrow_mask(x, z)
    f = 0.5 + 0.5 * math.cos(2 * math.pi * z / ROW)
    h = 0.22 * (f ** 1.4) * m
    h += 0.035 * n2(x, z, 1.7, 3.1) + 0.02 * n2(x, z, 4.3, 9.0)
    for px, pz, rx, rz in PUDDLES:
        d = math.hypot((x - px) / rx, (z - pz) / rz)
        w = 1 - sstep(0.55, 1.25, d + 0.12 * n2(x, z, 2.6, 5.5))
        h = h * (1 - w) + (-0.17) * w
    edge = S - max(abs(x), abs(z))
    h -= 0.16 * (1 - sstep(0.0, 0.3, edge)) ** 2
    return h

# ---------------------------------------------------------------- ground
def build_ground():
    N = 150
    bm = bmesh.new()
    cl = bm.verts.layers.float_color.new('Color')
    C = {k: srgb(v) for k, v in dict(
        wet='#241a20', mud='#3b2922', ridge='#5a3d2b', dirt='#4a3427',
        g0='#2c431b', g1='#4a6c24', g2='#7b9834',
        s0='#3f2719', s1='#6d3621', s2='#2b1b18', s3='#191116').items()}
    grid = []
    for i in range(N + 1):
        row = []
        for j in range(N + 1):
            x = -S + 2 * S * i / N
            z = -S + 2 * S * j / N
            h = gh(x, z)
            v = bm.verts.new(P(x, h, z))
            m = furrow_mask(x, z)
            t = sstep(-0.02, 0.22, h)
            c = mix(mix(C['wet'], C['mud'], sstep(-0.16, 0.02, h)), C['ridge'], t * m)
            c = mix(c, C['dirt'], (1 - m) * 0.7 * sstep(-0.05, 0.03, h))
            c = mix(c, tuple(v * 0.8 for v in c), 0.5 + 0.5 * n2(x, z, 6.0, 2.0))
            edge = S - max(abs(x), abs(z))
            gband = 0.85 + 0.55 * n2(x, z, 0.9, 12.0) + 0.25 * n2(x, z, 3.0, 4.0)
            g = 1 - sstep(gband - 0.25, gband, edge)
            gc = mix(C['g0'], C['g1'], 0.5 + 0.9 * n2(x, z, 2.2, 7.0))
            gc = mix(gc, C['g2'], sstep(0.25, 0.6, n2(x, z, 5.0, 1.0)))
            c = mix(c, gc, g)
            v[cl] = (*c, 1)
            row.append(v)
        grid.append(row)
    for i in range(N):
        for j in range(N):
            f = bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
            f.smooth = True
    # perimeter, counter-clockwise seen from above (web x/z): walk the four edges
    per = ([(i, 0) for i in range(N)] + [(N, j) for j in range(N)] +
           [(i, N) for i in range(N, 0, -1)] + [(0, j) for j in range(N, 0, -1)])
    ring0 = [grid[i][j] for i, j in per]
    xy = [(-S + 2 * S * i / N, -S + 2 * S * j / N) for i, j in per]
    rings = [ring0]
    spec = [(0.22, -0.06, 'g'), (0.6, 0.0, 's0'), (1.05, 0.06, 's1'), (1.55, 0.22, 's2'), (2.05, 0.7, 's3')]
    for depth, inset, ck in spec:
        r = []
        for (x, z) in xy:
            k = math.atan2(z, x)
            blk = noise.cell(Vector((math.floor(k * 9.0), depth * 3.0, 1.0)))
            w = 0.6 * n2(x, z, 0.7, depth * 5) + 0.5 * (blk - 0.5)
            ins = inset * (1 + 0.5 * w) + (0.12 * w if inset > 0.1 else 0)
            L = math.hypot(x, z)
            sx, sz = x - x / L * ins * 1.3, z - z / L * ins * 1.3
            y = -depth * (1 + 0.28 * w)
            v = bm.verts.new(P(sx, y, sz))
            if ck == 'g':
                c = mix(C['g0'], C['g1'], 0.5 + 0.8 * n2(x, z, 2.2, 7.0))
            else:
                c = mix(C[ck], tuple(q * 0.7 for q in C[ck]), 0.5 + 0.8 * n2(x + depth, z, 3.0, 2.0))
            v[cl] = (*c, 1)
            r.append(v)
        rings.append(r)
    n = len(ring0)
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((a[j], a[i], b[i], b[j]))
            f.smooth = False
    cv = bm.verts.new(P(0, -2.5, 0))
    cv[cl] = (*C['s3'], 1)
    last = rings[-1]
    for i in range(n):
        bm.faces.new((last[(i + 1) % n], last[i], cv))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('Ground')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(MATS['Ground'])
    o = bpy.data.objects.new('Ground', me)
    COL.objects.link(o)
    me.color_attributes.active_color = me.color_attributes['Color']
    me.color_attributes.render_color_index = 0
    return o

def build_puddles():
    b = B(['Puddle'])
    for px, pz, rx, rz in PUDDLES:
        M = Matrix.Translation(P(px, WATER_Y, pz)) @ Matrix.Diagonal((rx * 1.45, rz * 1.45, 1, 1))
        b.lathe([(0, 0), (0.5, 0), (1.0, 0)], 'Puddle', 20, M)
    o = b.obj('Puddles')
    white(o)
    return o

def build_grass():
    bm = bmesh.new()
    cl = bm.verts.layers.float_color.new('Color')
    c0, c1, c2 = srgb('#22381a'), srgb('#4f7626'), srgb('#93ad3c')
    rnd = random.Random(3)
    count = 0
    while count < 1500:
        x, z = rnd.uniform(-S, S), rnd.uniform(-S, S)
        edge = S - max(abs(x), abs(z))
        if edge > 1.15 + 0.5 * n2(x, z, 0.9, 12.0) or edge < 0.04:
            continue
        if rnd.random() > 1.0 - edge * 0.55:
            continue
        y = gh(x, z)
        for _ in range(rnd.randint(2, 4)):
            a = rnd.uniform(0, math.tau)
            w = rnd.uniform(0.03, 0.05)
            hgt = rnd.uniform(0.16, 0.36)
            lean = rnd.uniform(0.02, 0.14)
            dx, dz = math.cos(a), math.sin(a)
            ox, oz = x + rnd.uniform(-0.07, 0.07), z + rnd.uniform(-0.07, 0.07)
            v0 = bm.verts.new(P(ox - dz * w, y - 0.02, oz + dx * w))
            v1 = bm.verts.new(P(ox + dz * w, y - 0.02, oz - dx * w))
            v2 = bm.verts.new(P(ox + dx * lean, y + hgt, oz + dz * lean))
            tip = c2 if rnd.random() < 0.3 else c1
            v0[cl] = (*c0, 1); v1[cl] = (*c0, 1); v2[cl] = (*tip, 1)
            bm.faces.new((v0, v1, v2))
        count += 1
    me = bpy.data.meshes.new('Grass')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(MATS['Grass'])
    o = bpy.data.objects.new('Grass', me)
    COL.objects.link(o)
    me.color_attributes.active_color = me.color_attributes['Color']
    me.color_attributes.render_color_index = 0
    # normals straight up so every blade takes the light the same way
    me.normals_split_custom_set_from_vertices([(0, 0, 1)] * len(me.vertices))
    return o

# ---------------------------------------------------------------- props
def build_rod(i, x, z):
    y = gh(x, z)
    b = B(['Iron', 'Copper', 'CopperDark', 'Insulator'])
    b.lathe([(0, -0.1), (0.34, -0.1), (0.34, 0.1), (0.27, 0.16), (0.2, 0.16), (0, 0.16)], 'Iron', 12)
    b.lathe([(0, 0.16), (0.17, 0.16), (0.17, 0.5), (0.2, 0.5), (0.2, 0.62), (0.14, 0.62), (0.14, 1.3),
             (0.19, 1.3), (0.19, 1.42), (0.11, 1.42), (0.11, 2.2), (0, 2.2)], 'Copper', 12)
    b.lathe([(0, 0.5), (0.215, 0.5), (0.215, 0.62), (0, 0.62)], 'CopperDark', 12)
    for k, (h, r) in enumerate([(2.25, 0.33), (2.48, 0.29), (2.71, 0.25)]):
        b.lathe([(0, h), (r * 0.7, h), (r, h + 0.05), (r, h + 0.1), (r * 0.6, h + 0.16), (0, h + 0.16)],
                'Insulator', 14)
    b.lathe([(0, 2.2), (0.08, 2.2), (0.08, 2.9), (0, 2.9)], 'CopperDark', 8)
    b.lathe([(0, 2.9), (0.1, 2.9), (0.07, 3.05), (0.0, 3.75)], 'Copper', 8)
    b.ball(Vector((0, 0, 2.98)), 0.12, 'Copper', 1)
    o = b.obj(f'Rod_{i}', P(x, y, z))
    white(o)
    return o, (x, y + 3.75, z), (x, y, z)

def build_jar(name, x, y, z, pallet=True):
    b = B(['WoodDark', 'JarGlass', 'Copper'])
    if pallet:
        for dx in (-0.26, 0, 0.26):
            b.box(Vector((dx, 0, 0.09)), (0.2, 0.8, 0.05), 'WoodDark')
        for dy in (-0.3, 0.3):
            b.box(Vector((0, dy, 0.03)), (0.78, 0.1, 0.07), 'WoodDark')
    b.lathe([(0, 0.12), (0.27, 0.12), (0.31, 0.18), (0.31, 0.66), (0.27, 0.76), (0.2, 0.8), (0.2, 0.86), (0, 0.86)],
            'JarGlass', 14)
    b.lathe([(0, 0.84), (0.235, 0.84), (0.235, 0.95), (0.2, 0.97), (0, 0.97)], 'Copper', 14)
    b.lathe([(0, 0.97), (0.05, 0.97), (0.05, 1.05), (0.075, 1.05), (0.075, 1.1), (0, 1.1)], 'Copper', 8)
    o = b.obj(name, P(x, y, z))
    white(o)
    return o

def build_pipes(paths):
    b = B(['Pipe'])
    for pts in paths:
        b.tube([P(*p) for p in pts], 0.07, 'Pipe', 8)
    o = b.obj('Pipes')
    white(o)
    return o

def build_transformer():
    x, z = TRANS
    y = gh(x, z)
    b = B(['TransBody', 'TransGlow', 'Iron', 'Insulator', 'Copper', 'WoodDark'])
    for dx in (-0.6, 0.6):
        b.box(Vector((dx, 0, 0.07)), (0.2, 1.2, 0.14), 'WoodDark')
    b.box(Vector((0, 0, 0.82)), (1.6, 1.05, 1.3), 'TransBody')
    b.box(Vector((0, 0, 1.5)), (1.7, 1.15, 0.08), 'Iron')
    b.box(Vector((0, 0, 0.17)), (1.7, 1.15, 0.08), 'Iron')
    # glowing grille faces the viewer side (+z in web space = -y in Blender)
    b.box(Vector((0, -0.535, 0.82)), (1.2, 0.03, 0.9), 'Iron')
    for k in range(6):
        b.box(Vector((-0.5 + k * 0.2, -0.56, 0.82)), (0.1, 0.04, 0.8), 'TransGlow')
    # cooling fins on the +x end
    for k in range(5):
        b.box(Vector((0.86, -0.4 + k * 0.2, 0.82)), (0.14, 0.05, 1.0), 'Iron')
    for k, dx in enumerate((-0.5, 0, 0.5)):
        base = 1.54
        b.lathe([(0, base), (0.1, base), (0.1, base + 0.5), (0, base + 0.5)], 'Iron', 8, Matrix.Translation((dx, 0, 0)))
        for q in range(3):
            h = base + 0.08 + q * 0.14
            r = 0.2 - q * 0.025
            b.lathe([(0, h), (r, h), (r, h + 0.06), (r * 0.5, h + 0.1), (0, h + 0.1)], 'Iron', 10,
                    Matrix.Translation((dx, 0, 0)))
        b.lathe([(0, base + 0.5), (0.05, base + 0.5), (0.05, base + 0.68), (0, base + 0.68)], 'Copper', 6,
                Matrix.Translation((dx, 0, 0)))
    o = b.obj('Transformer', P(x, y, z))
    white(o)
    return o, y

def build_fence_and_pegs():
    b = B(['Wood', 'WoodDark', 'Copper', 'Rock'])
    def run(pts):
        prev = None
        for (x, z) in pts:
            y = gh(x, z)
            tilt = Matrix.Rotation(random.uniform(-0.08, 0.08), 4, 'X') @ Matrix.Rotation(random.uniform(-0.08, 0.08), 4, 'Y')
            b.box(P(x, y + 0.42, z), (0.15, 0.15, 1.0), 'Wood', tilt)
            if prev:
                a, c = P(prev[0], gh(*prev), prev[1]), P(x, y, z)
                d = c - a
                q = Vector((1, 0, 0)).rotation_difference(d.normalized()).to_matrix().to_4x4()
                for hgt in (0.38, 0.72):
                    b.box((a + c) / 2 + Vector((0, 0, hgt)), (d.length + 0.1, 0.06, 0.11), 'WoodDark', q)
            prev = (x, z)
    run([(-5.25, 5.55), (-3.8, 5.55), (-2.35, 5.55)])
    run([(0.7, 5.55), (2.2, 5.55), (3.7, 5.55)])
    run([(5.55, 4.6), (5.55, 3.1), (5.55, 1.6)])
    run([(-5.55, 2.2), (-5.55, 0.7), (-5.55, -0.8)])
    tops = []
    for (x, z) in PEGS:
        y = gh(x, z)
        L = math.hypot(x, z)
        lean = Vector((0, 0, 1)).rotation_difference(P(x / L * 0.25, 1, z / L * 0.25).normalized()).to_matrix().to_4x4()
        M = Matrix.Translation(P(x, y - 0.25, z)) @ lean
        b.lathe([(0, 0), (0.15, 0), (0.15, 1.15), (0.19, 1.15), (0.19, 1.32), (0.12, 1.32), (0.12, 1.42), (0, 1.42)],
                'Wood', 10, M)
        b.lathe([(0, 1.15), (0.2, 1.15), (0.2, 1.32), (0, 1.32)], 'Copper', 10, M)
        t = M @ Vector((0, 0, 1.24))
        tops.append((t.x, t.z, -t.y))
    rnd = random.Random(11)
    for (x, z, r) in [(5.2, -2.6, 0.22), (-5.1, -3.9, 0.26), (-1.2, 5.3, 0.18), (4.9, 5.0, 0.24), (3.3, 2.6, 0.14),
                      (-5.2, 3.9, 0.2), (0.2, -5.4, 0.25), (5.3, 0.4, 0.16)]:
        vs = b.ball(P(x, gh(x, z) + r * 0.25, z), r, 'Rock', 1, (1.0, rnd.uniform(0.7, 1.1), 0.62))
        for v in vs:
            v.co += Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * r * 0.12
    o = b.obj('Fence')
    for p in o.data.polygons:
        if o.data.materials[p.material_index].name == 'Rock':
            p.use_smooth = False
    white(o)
    return o, tops

def build_cloud():
    cx, cy, cz = CLOUD_C
    rnd = random.Random(21)
    bm = bmesh.new()
    balls = []
    for i in range(70):
        a = rnd.uniform(0, math.tau)
        rf = math.sqrt(rnd.random())
        u, w = CLOUD_R[0] * rf * math.cos(a), CLOUD_R[1] * rf * math.sin(a)
        x = cx + (u + w) * 0.7071
        z = cz + (-u + w) * 0.7071
        r = (1.55 - 0.75 * rf) * rnd.uniform(0.8, 1.15)
        y = cy - 0.5 + (1 - rf * rf) * rnd.uniform(0.2, 1.7) + rnd.uniform(-0.15, 0.15)
        balls.append((x, y, z, r))
    # a flat-ish belly of smaller puffs
    for i in range(34):
        a = rnd.uniform(0, math.tau)
        rf = math.sqrt(rnd.random()) * 0.95
        u, w = CLOUD_R[0] * rf * math.cos(a), CLOUD_R[1] * rf * math.sin(a)
        balls.append((cx + (u + w) * 0.7071, cy - 0.95 + rnd.uniform(-0.12, 0.1),
                      cz + (-u + w) * 0.7071, rnd.uniform(0.6, 0.95)))
    for (x, y, z, r) in balls:
        res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r,
                                         matrix=Matrix.Translation(P(x, y, z)) @ Matrix.Diagonal((1, 1, 0.82, 1)))
        for v in res['verts']:
            d = v.co - P(x, y, z)
            v.co += d.normalized() * 0.09 * r * noise.noise(v.co * 1.9)
        for f in {f for v in res['verts'] for f in v.link_faces}:
            f.smooth = True
    me = bpy.data.meshes.new('Cloud')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(MATS['Cloud'])
    o = bpy.data.objects.new('Cloud', me)
    COL.objects.link(o)
    # origin at the cloud's centre so the page can bob and squash it
    c = P(cx, cy, cz)
    me.transform(Matrix.Translation(-c))
    o.location = c
    white(o)
    ys = [b[1] - b[3] * 0.82 for b in balls]
    return o, min(ys), balls

# ---------------------------------------------------------------- build
ground = build_ground()
puddles = build_puddles()
grass = build_grass()

rods, layout = [], {'rods': [], 'jars': [], 'paths': [], 'pegs': [], 'puddles': []}
for i, z in enumerate(ROD_Z):
    o, tip, base = build_rod(i, ROD_X, z)
    rods.append(o)
    layout['rods'].append({'name': o.name, 'tip': tip, 'base': base})

jar_objs = []
for k, (x, z, chain) in enumerate(JARS):
    y = max(gh(x + dx, z + dz) for dx in (-0.3, 0, 0.3) for dz in (-0.3, 0, 0.3)) - 0.02
    o = build_jar(f'Jar_{k}', x, y, z)
    jar_objs.append(o)
    layout['jars'].append({'name': o.name, 'pos': (x, y, z), 'chain': chain})

PY = 0.2
def gp(x, z):
    return (x, max(gh(x, z), gh(x + 0.1, z), gh(x, z + 0.1)) + 0.1, z)
paths = []
for i, z in enumerate(ROD_Z):
    paths.append({'chain': i, 'pts': [gp(ROD_X + 0.3, z), gp(-1.75, z)]})
ab = [(3.15, 2.1), (1.05, 0.0), (-1.05, -2.1)]
for i, (za, zb) in enumerate(ab):
    paths.append({'chain': i, 'pts': [gp(-0.85, za), gp(-0.2, za), gp(-0.2, zb), gp(0.45, zb)]})
bc = [(2.1, 3.15), (0.0, 1.05)]
for i, (zb, zc) in enumerate(bc):
    paths.append({'chain': i, 'pts': [gp(1.35, zb), gp(1.8, zb), gp(1.8, zc), gp(2.15, zc)]})
paths.append({'chain': 3, 'pts': [gp(ROD_X, -3.45), gp(ROD_X, -4.65), gp(TRANS[0] - 0.9, -4.65)]})
paths.append({'chain': 9, 'pts': [gp(TRANS[0] + 0.95, -4.65), gp(1.55, -4.65)]})
pipes = build_pipes([p['pts'] for p in paths])
layout['paths'] = paths

trans, ty = build_transformer()
layout['transformer'] = {'pos': (TRANS[0], ty, TRANS[1]), 'glow': (TRANS[0], ty + 0.82, TRANS[1] + 0.6)}
fence, peg_tops = build_fence_and_pegs()
layout['pegs'] = peg_tops
cloud, cloud_bottom, balls = build_cloud()
layout['cloud'] = {'center': CLOUD_C, 'radii': CLOUD_R, 'bottom': cloud_bottom}
# where the cloud's belly is, seen from below: bolt start points
bpy.context.view_layer.update()
_dg = bpy.context.evaluated_depsgraph_get()
def belly(x, z):
    hit, loc, nrm, idx, ob, _ = scene.ray_cast(_dg, P(x, 4.5, z), Vector((0, 0, 1)))
    return (x, loc.z, z) if hit and ob.name == 'Cloud' else None
layout['belly'] = [b for b in (belly(-5.5 + i * 0.75, -5.5 + j * 0.75) for i in range(15) for j in range(15)) if b]
for r in layout['rods']:
    b = belly(r['tip'][0] + 0.3, r['tip'][2] - 0.3) or belly(r['tip'][0], r['tip'][2])
    r['sky'] = b or (r['tip'][0], cloud_bottom + 0.4, r['tip'][2])
layout['puddles'] = [{'x': a, 'z': b, 'rx': c, 'rz': d, 'y': WATER_Y} for a, b, c, d in PUDDLES]
layout['shed'] = {'pos': (SHED[0], gh(*SHED), SHED[1])}
layout['truck'] = {'pos': (TRUCK[0], gh(*TRUCK), TRUCK[1])}
layout['scarecrow'] = {'pos': (SCARE[0], gh(*SCARE), SCARE[1])}

# ---------------------------------------------------------------- Scanned props
def import_prop(name, path, height=None, length=None, yaw=0.0, pos=(0, 0, 0), tris=16000, sink=0.0):
    """Import a scanned GLB, join it, set its size, rest it on the ground, face it and thin it."""
    if not os.path.exists(path):
        print('MISSING', path)
        return None
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for e in new:
        if e.type != 'MESH' and e.name in bpy.data.objects:
            bpy.data.objects.remove(e)
    me = o.data
    n = len(me.polygons)
    if n > tris:
        mod = o.modifiers.new('dec', 'DECIMATE')
        mod.ratio = tris / n
        bpy.ops.object.modifier_apply(modifier='dec')
    co = [v.co for v in me.vertices]
    mn = Vector((min(c.x for c in co), min(c.y for c in co), min(c.z for c in co)))
    mx = Vector((max(c.x for c in co), max(c.y for c in co), max(c.z for c in co)))
    size = mx - mn
    s = (height / size.z) if height else (length / max(size.x, size.y))
    ctr = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
    me.transform(Matrix.Diagonal((s, s, s, 1)) @ Matrix.Translation(-ctr))
    o.name = name
    me.name = name
    o.rotation_mode = 'XYZ'
    o.rotation_euler = (0, 0, yaw)
    o.location = P(pos[0], pos[1] - sink, pos[2])
    for p in me.polygons:
        p.use_smooth = True
    white(o)
    print('PROP', name, 'size', tuple(round(v * s, 2) for v in size), 'tris', len(me.polygons))
    return o

MODELS = os.path.join(HERE, 'models')
props = {}
props['Shed'] = import_prop('Shed', os.path.join(MODELS, 'shed_slim.glb'), height=3.3,
                            yaw=float(os.environ.get('SHED_YAW', 0)), pos=layout['shed']['pos'], sink=0.05)
props['Truck'] = import_prop('Truck', os.path.join(MODELS, 'truck_slim.glb'), length=4.3,
                             yaw=float(os.environ.get('TRUCK_YAW', 0)), pos=layout['truck']['pos'], sink=0.03)
props['Scarecrow'] = import_prop('Scarecrow', os.path.join(MODELS, 'scarecrow_slim.glb'), height=3.0,
                                 yaw=float(os.environ.get('SCARE_YAW', 0)), pos=layout['scarecrow']['pos'], sink=0.25)

# jars riding in the truck bed: found by casting down onto the truck
truck_jars = []
if props['Truck']:
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    t = props['Truck']
    fwd = Matrix.Rotation(t.rotation_euler.z, 3, 'Z') @ Vector((0, -1, 0))   # truck nose, set by TRUCK_YAW
    side = Vector((-fwd.y, fwd.x, 0))
    bed = json.loads(os.environ.get('TRUCK_BED', '[[-1.05,-0.33],[-1.05,0.33],[-1.7,-0.33],[-1.7,0.33],[-1.38,0]]'))
    for k, (a, s_) in enumerate(bed):
        p = t.location + fwd * a + side * s_
        hit, loc, nrm, idx, ob, _ = scene.ray_cast(dg, Vector((p.x, p.y, 6)), Vector((0, 0, -1)))
        yj = loc.z if hit and ob.name == 'Truck' else gh(p.x, -p.y)
        o = build_jar(f'TruckJar_{k}', p.x, yj, -p.y, pallet=False)
        o.scale = (0.8, 0.8, 0.8)
        truck_jars.append(o)
        layout['jars'].append({'name': o.name, 'pos': (p.x, yj, -p.y), 'chain': -1, 'scale': 0.8})

with open(os.path.join(ROOT, 'src', 'layout.json'), 'w') as f:
    json.dump(layout, f, indent=1)

# ---------------------------------------------------------------- Cycles
scene.render.engine = 'CYCLES'
try:
    pr = bpy.context.preferences.addons['cycles'].preferences
    pr.compute_device_type = 'METAL'
    pr.get_devices()
    for d in pr.devices:
        d.use = True
    scene.cycles.device = 'GPU'
except Exception as e:
    print('GPU setup failed', e)
world = bpy.data.worlds.new('W')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.01, 0.01, 0.025, 1)
world.node_tree.nodes['Background'].inputs[1].default_value = 1.0

def bake_ao():
    """Occlusion from Cycles into every mesh's vertex colours (the ground keeps its paint, times AO)."""
    import numpy as np
    world.light_settings.distance = 1.6
    scene.cycles.samples = 96
    scene.render.bake.target = 'VERTEX_COLORS'
    targets = [o for o in scene.objects if o.type == 'MESH' and o.name not in ('Grass', 'Puddles')]
    puddles.hide_render = True
    for o in targets:
        me = o.data
        paint = None
        if o.name == 'Ground':
            paint = np.zeros(len(me.vertices) * 4, dtype=np.float32)
            me.color_attributes['Color'].data.foreach_get('color', paint)
            ao = me.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT')
            me.color_attributes.active_color = ao
        # the cloud shades itself only, and never darkens the field under it
        cloud.hide_render = o.name != 'Cloud'
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.bake(type='AO')
        act = me.color_attributes.active_color
        a = np.zeros(len(me.vertices) * 4, dtype=np.float32)
        act.data.foreach_get('color', a)
        a = a.reshape(-1, 4)
        g = np.clip(a[:, :3].mean(axis=1), 0, 1)
        lo = 0.25 if o.name != 'Cloud' else 0.12
        g = lo + (1 - lo) * g ** (1.3 if o.name != 'Cloud' else 1.0)
        if paint is not None:
            p = paint.reshape(-1, 4)
            p[:, :3] *= g[:, None]
            me.color_attributes.remove(me.color_attributes['AO'])
            c = me.color_attributes['Color']
            c.data.foreach_set('color', p.ravel())
            me.color_attributes.active_color = c
            me.color_attributes.render_color_index = list(me.color_attributes).index(c)
        else:
            a[:, 0] = a[:, 1] = a[:, 2] = g
            a[:, 3] = 1
            act.data.foreach_set('color', a.ravel())
        print('BAKED', o.name, round(float(g.mean()), 3))
    cloud.hide_render = False
    puddles.hide_render = False

def preview(path, res=900, yaw=45, elev=32, tgt=(0, 3.6, 0), scale=19.5):
    cam_d = bpy.data.cameras.new('Cam')
    cam_d.type = 'ORTHO'
    cam_d.ortho_scale = scale
    cam = bpy.data.objects.new('Cam', cam_d)
    COL.objects.link(cam)
    tgt = P(*tgt)
    a, e = math.radians(yaw), math.radians(elev)
    d = Vector((math.cos(e) * math.sin(a), -math.cos(e) * math.cos(a) * -1, math.sin(e)))
    # camera sits toward +x,+z in web space = +x,-y in Blender
    d = Vector((math.cos(e) * math.sin(a), -math.cos(e) * math.cos(a), math.sin(e)))
    cam.location = tgt + d * 40
    cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    sun_d = bpy.data.lights.new('Sun', 'SUN')
    sun_d.energy = 2.0
    sun_d.color = (0.75, 0.7, 1.0)
    sun = bpy.data.objects.new('Sun', sun_d)
    sun.rotation_euler = (math.radians(50), 0, math.radians(-20))
    COL.objects.link(sun)
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.08, 0.07, 0.14, 1)
    scene.cycles.samples = 48
    scene.render.resolution_x = scene.render.resolution_y = res
    scene.render.filepath = path
    scene.view_settings.view_transform = 'Standard'
    # show vertex colours in the preview
    for m in (MATS['Ground'], MATS['Grass'], MATS['Cloud']):
        nt = m.node_tree
        if any(n.type == 'VERTEX_COLOR' for n in nt.nodes):
            continue
        vc = nt.nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'Color'
        nt.links.new(vc.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color'])
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)
    bpy.data.objects.remove(sun)

if '--bake' in ARGS:
    bake_ao()

if '--export' in ARGS:
    out = os.path.join(ROOT, 'public', 'farm.glb')
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, export_yup=True,
                              export_image_format='JPEG', export_jpeg_quality=85,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                              export_active_vertex_color_when_no_material=True,
                              export_cameras=False, export_lights=False, export_animations=False)
    print('EXPORTED', out, os.path.getsize(out))

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'farm.blend'))

if '--preview' in ARGS:
    preview(os.path.join(HERE, 'preview.png'))
    if os.environ.get('ZOOM'):
        x, y, z, sc = json.loads(os.environ['ZOOM'])
        preview(os.path.join(HERE, 'preview_zoom.png'), 700, tgt=(x, y, z), scale=sc)
print('DONE')
