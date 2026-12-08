# Re-export farm.glb from the baked farm.blend without re-baking.
import bpy, os
HERE = os.path.dirname(os.path.abspath(__file__))
for name in ('Ground', 'Grass'):
    me = bpy.data.objects[name].data
    c = me.color_attributes['Color']
    me.color_attributes.active_color = c
    me.color_attributes.render_color_index = list(me.color_attributes).index(c)
    print(name, [a.name for a in me.color_attributes], me.color_attributes.render_color_index)
out = os.path.join(HERE, '..', 'public', 'farm.glb')
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, export_yup=True,
                          export_image_format='JPEG', export_jpeg_quality=85,
                          export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                          export_active_vertex_color_when_no_material=True,
                          export_cameras=False, export_lights=False, export_animations=False)
print('EXPORTED', os.path.getsize(out))
