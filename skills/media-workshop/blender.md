# Blender without a screen

Blender runs fully in the background and is driven by Python (`bpy`). Never start its window.

```sh
blender --version
blender -b -P .work/scene.py -- --out "$PWD/render.png"        # build and render from a script
blender -b file.blend -P .work/edit.py                           # open a .blend, change it, save it
blender -b file.blend -o "$PWD/frames/####" -F PNG -f 1         # render one frame of an existing file
blender -b file.blend -o "$PWD/anim_" -F FFMPEG -a              # render the animation
```

Arguments after `--` reach the script through `sys.argv[sys.argv.index('--') + 1:]`.

## A script that builds, checks and renders

```python
import bpy, sys, math
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
out = args[args.index('--out') + 1] if '--out' in args else '/tmp/render.png'

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

bpy.ops.mesh.primitive_plane_add(size=10)
bpy.ops.mesh.primitive_monkey_add(location=(0, 0, 1))
obj = bpy.context.active_object
bpy.ops.object.shade_smooth()
mat = bpy.data.materials.new('Paint'); mat.use_nodes = True
mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.8, 0.2, 0.1, 1)
obj.data.materials.append(mat)

bpy.ops.object.light_add(type='SUN', location=(4, -4, 8)); bpy.context.active_object.data.energy = 3
bpy.ops.object.camera_add(location=(0, -7, 3), rotation=(math.radians(72), 0, 0))
scene.camera = bpy.context.active_object

# No GPU here: Cycles on the CPU, few samples for a check, more for the final image.
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 32
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 1280, 720, 50
scene.render.filepath = out
for o in scene.objects: print('OBJECT', o.name, o.type, tuple(round(v, 2) for v in o.dimensions))
bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=out.rsplit('.', 1)[0] + '.blend')
```

## Rules

- Check with numbers first (object list, dimensions, frame range, camera position), then with a small render
  (`resolution_percentage = 25`, `samples = 16`). Look at that image before rendering the final one.
- Without a GPU, EEVEE may fail in background mode: use Cycles on the CPU, or `BLENDER_WORKBENCH` for quick previews.
- Animation: set keyframes from the script (`obj.keyframe_insert('location', frame=1)`), set `scene.frame_start/end`,
  and render to frames (PNG) then assemble with ffmpeg, so a stopped render can resume.
- Import and export: `bpy.ops.wm.obj_import`, `bpy.ops.import_scene.gltf`, `bpy.ops.wm.stl_import`;
  `bpy.ops.export_scene.gltf(filepath='model.glb')`, `bpy.ops.wm.stl_export(filepath='model.stl')`.
  The operator names change between versions: read `blender --version` and adapt.
- A long render: say how long one frame takes, multiply, and ask before rendering hundreds of frames.
