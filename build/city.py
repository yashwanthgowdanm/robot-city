"""Builds the robot city in Blender (bpy): rounds the edges, smooths the shading, bakes soft shadows and
street-lamp light into the vertices, saves robot-city.blend and writes city.bin for the browser.
Run: python city.py [folder for city.bin]"""
import bpy, bmesh, json, math, sys, time, struct, os
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = sys.argv[1] if len(sys.argv) > 1 else HERE; T0 = time.time()
D = json.load(open(HERE + '/shapes.json')); PARTS = D['parts']; LAMPS = [Vector(p) for p in D['lamps']]
rng = np.random.default_rng(4)
def lin(h):
    c = np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255; return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
FLAT = {'PlaneGeometry', 'TorusGeometry', 'IcosahedronGeometry', 'SphereGeometry', 'CapsuleGeometry', 'OctahedronGeometry', 'ConeGeometry'}
def solid(p):
    """One shape: weld, merge flat faces, round the edges. Returns verts, faces, per-corner normals."""
    if not isinstance(p['v'][0], list): p['v'] = [p['v'][i:i + 3] for i in range(0, len(p['v']), 3)]
    bm = bmesh.new(); vs = [bm.verts.new(v) for v in p['v']]; bm.verts.ensure_lookup_table()
    for i in range(0, len(p['f']), 3):
        a = [vs[j] for j in p['f'][i:i + 3]]
        if len(set(a)) == 3 and not bm.faces.get(a): bm.faces.new(a)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-3)
    if p['k'] not in FLAT:
        bmesh.ops.dissolve_limit(bm, angle_limit=.02, verts=bm.verts[:], edges=bm.edges[:])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        co = np.array([v.co for v in bm.verts]); size = np.sort(np.ptp(co, axis=0)); m = size[0]
        if m > .16:
            w = min(.14, m * .13); es = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > .6]
            if es: bmesh.ops.bevel(bm, geom=es, offset=w, offset_type='OFFSET', segments=2 if m > 2.2 else 1, profile=.6, affect='EDGES', clamp_overlap=True)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.normal_update(); bm.verts.index_update(); F = bm.faces; V = [tuple(v.co) for v in bm.verts]; out = []; lim = math.cos(.93)
    double = p['k'] == 'PlaneGeometry'
    for f in F:
        n = f.normal; c = []
        for v in f.verts:
            s = Vector((0, 0, 0))
            for g in v.link_faces:
                if g.normal.dot(n) > lim: s += g.normal * g.calc_area() ** 2
            c.append((v.index, tuple(s.normalized() if s.length > 0 else n)))
        out.append(c)
    bm.free(); return V, out
def balls(k):  # leaves: a little lumpy, so trees don't look like beads
    return k in ('#5ba35a', '#6cb35a', '#4f9a55', '#7cc06a', '#74b768')
SKIP_AO = lambda n: n.endswith('Lit') or n in ('bulbs', 'hills') or n.startswith('cloud')
geo = {}; soup_v, soup_f = [], []
for name, part in PARTS.items():
    verts, norms, cols, tris = [], [], [], []
    for p in part['prims']:
        if p['k'] == 'IcosahedronGeometry' and balls(p['c']):
            a = np.array(p['v']).reshape(-1, 3); c = a.mean(0); q = a - c; ph = rng.random(3) * 6; a = c + q * (1 + .1 * np.sin(q[:, :1] * 4 + ph[0]) * np.cos(q[:, 1:2] * 4 + ph[1]) + .06 * np.sin(q[:, 2:] * 7 + ph[2])); p['v'] = a.tolist()
        V, faces = solid(p); col = lin(p['c']); seen = {}
        for f in faces:
            ids = []
            for vi, n in f:
                key = (vi, round(n[0], 2), round(n[1], 2), round(n[2], 2))
                if key not in seen: seen[key] = len(verts); verts.append(V[vi]); norms.append(n); cols.append(col)
                ids.append(seen[key])
            for i in range(1, len(ids) - 1): tris.append((ids[0], ids[i], ids[i + 1]))
    geo[name] = dict(v=np.array(verts, float), n=np.array(norms, float), c=np.array(cols, float), t=np.array(tris, int), at=np.array(part['at'], float), moves=part['moves'])
    if not part['moves'] and not SKIP_AO(name):
        b = len(soup_v); soup_v += [tuple(v) for v in geo[name]['v'] + geo[name]['at']]; soup_f += [(a + b, c + b, d + b) for a, c, d in tris]
print('shapes', sum(len(g['v']) for g in geo.values()), 'verts', sum(len(g['t']) for g in geo.values()), 'tris', round(time.time() - T0), 's', flush=True)

# Soft shadows (how much sky each point can see) and lamp light, per vertex
world = BVHTree.FromPolygons(soup_v, soup_f)
N = 20; k = np.arange(N) + .5; r = np.sqrt(k / N); a = k * 2.399963; HEMI = np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - k / N)], 1)
def bake(g, tree, off, lamps):
    V, Nn = g['v'] + off, g['n']; ao = np.ones(len(V)); gl = np.zeros(len(V)); memo = {}; cast = tree.ray_cast
    for i in range(len(V)):
        n = Nn[i]; key = tuple(np.round(np.concatenate([V[i], n]), 1 if lamps else 2)) if False else None
        t = np.cross(n, (0, 1, 0) if abs(n[1]) < .9 else (1, 0, 0)); t /= np.linalg.norm(t) + 1e-9; b = np.cross(n, t); d = HEMI @ np.stack([t, b, n]); o = Vector(V[i] + n * .035); hit = 0
        for q in d.tolist():
            h = cast(o, q, 6.0)[3]
            if h is not None: hit += 1 - min(1, h / 6) ** .6 * .85
        ao[i] = 1 - hit / N
        if lamps:
            s = 0
            for L in LAMPS:
                D_ = L - o; q = D_.length_squared
                if q > 150: continue
                q_ = math.sqrt(q); c = (n[0] * D_[0] + n[1] * D_[1] + n[2] * D_[2]) / q_
                if c <= 0: continue
                if D_[1] < -.6: continue
                if cast(o, D_, max(.01, q_ - .6))[3] is None: s += c / (1 + q * .055) * (1 - q / 150)
            gl[i] = s
    return ao, gl
for name, g in geo.items():
    n = len(g['v']); g['ao'] = np.ones(n); g['gl'] = np.zeros(n)
    if SKIP_AO(name): continue
    if g['moves']:
        g['ao'], _ = bake(g, BVHTree.FromPolygons([tuple(v) for v in g['v']], [tuple(map(int, t)) for t in g['t']]), 0, False); g['gl'][:] = .3
    else: g['ao'], g['gl'] = bake(g, world, g['at'], True)
print('light baked', round(time.time() - T0), 's', flush=True)

# A .blend to open and edit
bpy.ops.wm.read_factory_settings(use_empty=True)
def material(name, glow):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED'); a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'; nt.links.new(a.outputs['Color'], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .75
    if glow: nt.links.new(a.outputs['Color'], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 3
    return m
MAT, LIT = material('City', 0), material('Lights', 1)
for name, g in geo.items():
    me = bpy.data.meshes.new(name); z = g['v'][:, [0, 2, 1]] * (1, -1, 1); me.from_pydata(z.tolist(), [], g['t'].tolist()); me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    ca = me.color_attributes.new('Col', 'BYTE_COLOR', 'POINT'); ca.data.foreach_set('color', np.concatenate([g['c'] * (.35 + .65 * g['ao'][:, None]), np.ones((len(z), 1))], 1).ravel()); me.normals_split_custom_set_from_vertices((g['n'][:, [0, 2, 1]] * (1, -1, 1)).tolist())
    ob = bpy.data.objects.new(name, me); ob.location = (g['at'][0], -g['at'][2], g['at'][1]); me.materials.append(LIT if name.endswith('Lit') or name == 'bulbs' else MAT); bpy.context.collection.objects.link(ob)
bpy.ops.wm.save_as_mainfile(filepath=HERE + '/robot-city.blend', compress=True)

# city.bin: a JSON header, then per part positions, normals, colours (light in the 4th byte) and triangles
head, blob = {}, bytearray()
def put(a):
    while len(blob) % 4: blob.append(0)
    o = len(blob); blob.extend(a.tobytes()); return o
for name, g in geo.items():
    v = g['v']; lo, hi = v.min(0), v.max(0); s = np.full(3, max((hi - lo).max(), 1e-4)); q = np.round((v - lo) / s * 65535).astype('<u2'); q = np.concatenate([q, np.zeros((len(q), 1), '<u2')], 1)
    n = np.concatenate([np.round(g['n'] * 127).astype('i1'), np.zeros((len(v), 1), 'i1')], 1); lit = g['c'] * (.3 + .7 * np.clip(g['ao'], 0, 1)[:, None] ** 1.15); c = np.concatenate([np.round(np.sqrt(np.clip(lit, 0, 1)) * 255), np.round(np.clip(g['gl'], 0, 1.6) / 1.6 * 255)[:, None]], 1).astype('u1')
    t = g['t'].ravel(); big = len(v) > 65535
    head[name] = dict(n=len(v), t=len(t), at=g['at'].tolist(), lo=np.round(lo, 4).tolist(), s=np.round(s, 5).tolist(), p=put(q), m=put(n), c=put(c), i=put(t.astype('<u4' if big else '<u2')), w=4 if big else 2)
import gzip
h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
open(OUT + '/city.bin', 'wb').write(gzip.compress(struct.pack('<4sI', b'CITY', len(h)) + h + bytes(blob), 9, mtime=0)); print('city.bin', os.path.getsize(OUT + '/city.bin') // 1024, 'KB', round(time.time() - T0), 's')
