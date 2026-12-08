# Blender -b --python art_src/slim.py -- name [tris]
# Raw prop GLB (about 5 M triangles) -> art_src/models/<name>_slim.glb (decimated, 1K textures). Then the raw file can go.
import bpy, sys, os
a = sys.argv[sys.argv.index('--') + 1:]
name, tris = a[0], int(a[1]) if len(a) > 1 else 18000
here = os.path.dirname(os.path.abspath(__file__))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(here, 'models', name + '.glb'))
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1: bpy.ops.object.join()
o = bpy.context.view_layer.objects.active
n = len(o.data.polygons)
import bmesh
bm = bmesh.new(); bm.from_mesh(o.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bm.to_mesh(o.data); bm.free()
for k in range(5):
    cur = len(o.data.polygons)
    if cur <= tris * 1.15: break
    m = o.modifiers.new('d', 'DECIMATE'); m.ratio = max(0.02, tris / cur)
    bpy.ops.object.modifier_apply(modifier='d')
    print('PASS', k, cur, '->', len(o.data.polygons))
for img in bpy.data.images:
    if img.size[0] > 1024: img.scale(1024, 1024)
    print('IMG', img.name, tuple(img.size))
bb = [o.matrix_world @ v.co for v in o.data.vertices]
print('BOUNDS', [round(min(v[i] for v in bb), 3) for i in range(3)], [round(max(v[i] for v in bb), 3) for i in range(3)])
print('TRIS', n, '->', len(o.data.polygons), 'mats', [mm.name for mm in o.data.materials])
bpy.ops.export_scene.gltf(filepath=os.path.join(here, 'models', name + '_slim.glb'), export_format='GLB',
                          export_image_format='JPEG', export_jpeg_quality=88, export_yup=True)
