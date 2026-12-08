# Pixel Art Lightning Farm (three.js)

A storm cloud roped down over a muddy plot, with four copper rods under it and rows of jars that fill with what the rods catch. It looks like pixel art, but it is a 3D scene drawn live in the browser with three.js: every frame is rendered small, outlined, and snapped to a 48-colour palette. Click a rod and the cloud strikes it.

## [See it live in your browser →](https://iamtechartist.com/pixel-art-lightning-farm/)

Nothing to install. Open the link, press Enter, and click a rod.

[![A dark storm cloud roped to the corners of a small farm plot, a white bolt running from it down a copper rod between rows of jars glowing violet. Click to see it live.](docs/preview.jpg)](https://iamtechartist.com/pixel-art-lightning-farm/)

MIT License · by [Techartist](https://iamtechartist.com/)

## How the picture is made

All of it is in `src/pixel.js`, about 190 lines, and it works on any three.js scene.

1. **Draw small.** The canvas is about 330 pixels on its short side and the browser scales it up by a whole number, so every art pixel is a clean square.
2. **Outline.** A second pass draws the scene's normals. Lines go where depth jumps (silhouettes) and where normals turn sharply (creases). The line is put on the far side of an edge, so thin things such as rails, masts and ropes keep their own colour instead of turning black.
3. **Leave some things unlined.** Grass is drawn after the outline pass, since a line round every blade would turn the patch black. Bolts, rain and sparks go on last, unlit.
4. **Glow.** A bright pass and two small blurs at half size, added back in.
5. **Palette.** Each pixel is matched to its nearest and second-nearest colours in `src/palette.json`, and a 4×4 ordered dither chooses between them where the two are close.

The camera is orthographic and the lights follow it round, so the plot is lit the same from every side.

## What else is in it

- **The storm** (`src/main.js`): bolts as jagged line strips that start where the cloud's edge is seen from the camera, a sky flash in two palette steps, sparks, smoke and moths in one point buffer, rain with splashes, and a wet-ground shader with puddle rings and a shock ring under each strike.
- **Sound with no audio files** (`src/audio.js`): rain, a transformer hum, thunder and the zap of a jar filling, all synthesised with Web Audio.
- **The model** (`public/farm.glb`): the island, rods, jars, cloud, fence, truck, shed and scarecrow, with colour and ambient occlusion baked into vertex colours.
- **The Blender side** (`art_src/`): `build_farm.py` builds the whole plot from code in Blender 5.3 and bakes it. `models/` has the truck, shed and scarecrow as separate files, which the script places on the plot.

## Run it

```
npm install
npm run dev        # http://localhost:5230
npm run build      # static files in dist/
```

It needs Node 20.19 or newer. It uses three.js 0.187 and Vite, and nothing else. It runs on WebGL 2, so any current browser will do.

Controls:

- Click or tap a rod to call a strike. The scarecrow can be struck too.
- Drag to turn the plot. The arrow buttons and the left and right arrow keys turn it an eighth of the way round.
- Space: a strike on a rod picked at random. `1` to `4`: a strike on that rod.
- Mouse wheel: closer in, up to three times.

Add to the address:

- `?px=220` for bigger art pixels, `?px=480` for finer ones (the number is how many fit across the short side).
- `?noui` to hide the controls for stills.
- `?noauto` to stop the storm striking by itself.

## Rebuilding the model

```
blender -b --python art_src/build_farm.py -- --bake --export
```

This writes `public/farm.glb`, `src/layout.json` (where the rods, jars and ropes are, which the page reads) and a Blender file, `art_src/farm.blend`, to open and look round. `art_src/reexport.py` exports the model again from that file without baking.

## License

MIT, see [LICENSE](LICENSE). It covers the code, the 3D models and the sound: use them, change them and ship them, in personal or commercial work. Keep the license file with any copy you pass on.

The Techartist name and logo (the loading screen in `index.html` and the icons in `public/`) are not part of the license. Put your own in before you publish something built on this.
