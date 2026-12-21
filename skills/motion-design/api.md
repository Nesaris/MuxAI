# motion.mjs reference

A scene file is an ES module. The functions below are available as globals while motion.mjs loads it (or
`import { comp, text, ... } from './motion.mjs'`). It must `export default comp(...)`, or a function that returns one.

## Composition

```js
comp({ width: 1920, height: 1080, fps: 30, duration: 5, background: '#000',
       motionBlur: true,            // or { samples: 16, shutter: 180 } (degrees, like AE)
       grain: 0.03,                 // film grain, 0 to ~0.08
       vignette: 0.3,               // darker corners, 0 to 1
       audio: [{ src: 'music.mp3', start: 0, from: 12.5, volume: 0.8, fadeIn: 0.5, fadeOut: 1.5 }] },
     [ ...layers ])
```

For a transparent background, render with `--alpha` to a .mov, a .webm or PNG frames (the `background` is then ignored).

## Layers

| Builder | Own properties |
|---|---|
| `rect({ w, h, radius })` | rounded rectangle centred on its position |
| `ellipse({ w, h })` · `circle({ r })` | |
| `star({ points, r1, r2 })` · `polygon({ sides, r })` | |
| `path('M 0 0 C ...', { ... })` or `path({ d })` | any SVG path data (M L H V C S Q T A Z); `anchor: 'center'` centres it |
| `text('Hello', { ... })` or `text({ text })` | `font, size, align` (`'center'`: centred on x; `'left'`: starts at x; `'right'`: ends at x), `tracking` (1/1000 em), `lineHeight, maxWidth, animate` |
| `image('logo.png', { w, h })` | any picture ffmpeg reads (PNG with alpha, JPEG, WebP, SVG is not supported: use `path`) |
| `video('clip.mp4', { w, h, from, speed, volume, loop })` | footage; `from` = second of the clip shown at the layer's start |
| `group({ ... }, [children])` | children are placed relative to the group; `offset` shifts their time (precomp) |

### Every layer

- `x`, `y` or `position: [x, y]`: top-level layers default to the centre of the frame, children of a group to 0, 0.
- `anchor: [ax, ay]`: the point (in the layer's own coordinates, 0,0 = centre) that sits on the position and around
  which it scales and rotates. A bar that grows from its left end: `w: 600, anchor: [-300, 0], scale: [keys(...), 1]`.
- `scale` (number or `[sx, sy]`), `rotate` (degrees), `skew` (degrees), `rotateX` / `rotateY` (a card flip,
  foreshortened; no perspective).
- `opacity` 0 to 1 (a group fades as one picture).
- `blur` (pixels), `shadow: { x, y, blur, color, opacity }`, `glow: { blur, color, strength }`,
  `tint: '#hex'` or `{ color, amount }`.
- `blend`: `normal, add, screen, multiply, overlay, softLight, hardLight, darken, lighten, difference`.
- `mask: { rect: [x, y, w, h], radius, feather, invert, opacity }`, or `{ circle: [cx, cy, r] }`, or `{ d: 'svg path' }`,
  in the layer's coordinates. Animate it like anything else (a wipe: `rect: [keys([0, -500], [1, 500]), -300, 1000, 600]`).
- `matte: layer`, `matteMode: 'alpha' | 'alphaInvert' | 'luma' | 'lumaInvert'`: track matte (the matte layer is not
  drawn; it is positioned like a sibling of the layer, so give it the same x / y to line them up).
- `start`, `end`: the layer exists only from `start` to `end` (seconds).
- `motionBlur: false` turns motion blur off for this layer.
- `name`: shown in `check` messages.

### Shapes and text paint

- `fill`: colour (`'#rrggbb'`, `'#rrggbbaa'`, `'rgba(...)'`, `'hsl(...)'`), `linearGradient([x1, y1], [x2, y2], stops)`
  or `radialGradient([cx, cy], radius, stops)`; stops are colours or `[offset, colour]`. `fill: null` for none.
- `stroke`, `strokeWidth`, `lineCap` (`round`, `butt`, `square`), `lineJoin` (`round`, `miter`, `bevel`).
- `trim: [start, end]` (0 to 1) and `trimOffset`: draw a path progressively (AE Trim Paths). Works on fills too.
- A path `d` can be keyframed between two shapes with the same commands: it morphs.

### Text animators

`animate` (one object or a list) moves each letter, word or line with its own delay, like AE's text animators:

```js
animate: [
  { by: 'char', from: { y: 120, opacity: 0, rotate: 10, scale: 0.6, blur: 8, x: 0 }, at: 0.3, dur: 0.8,
    stagger: 0.03, ease: 'expoOut', order: 'start', reveal: true },
  { by: 'word', to: { y: -80, opacity: 0 }, at: 3.6, dur: 0.4, stagger: 0.02, ease: 'expoIn' },
]
```

- `by`: `char`, `word` or `line`. `from` = state before (animates to normal), `to` = state after (from normal).
- `order`: `start`, `end`, `center`, `edges` or `random` (`seed` to choose the shuffle).
- `reveal: true` hides each line outside its own box, so letters slide in from behind an invisible edge.

## Animation helpers

- `keys([t, v], [t, v, ease], ...)`: keyframes. Values can be numbers, arrays, colours, path strings or objects.
  Before the first key and after the last, the value holds. Default ease: `easyEase` (AE's Easy Ease).
- Eases: `linear, hold, easyEase, smooth, snappy, swift, anticipate`, and `sine, quad, cubic, quart, quint, expo,
  circ, bounce` with `In`, `Out` or `InOut` (`expoOut`, `cubicInOut`...), `backOut(1.7)`, `backIn`, `backInOut`,
  `elasticOut(amplitude, period)`, `spring(bounce)`, or a cubic-bezier `[x1, y1, x2, y2]` / `'bezier(...)'`.
  `node motion.mjs eases` lists them.
- `wiggle(freq, amount, base = 0, seed)`: smooth random motion (AE's `wiggle()`), on numbers or `[x, y]`;
  `base` can itself be keys.
- `count(from, to, { at, dur, ease, decimals, prefix, suffix, separator })`: a counting number, for `text`.
- `remap(t, t0, t1, v0, v1, ease)`: AE's `ease()` / `linear()` expression helper.
- An expression is any function `(t, ctx) => value`; `ctx.lt` is the time since the layer's `start`.
  Examples: `rotate: t => t * 90` (continuous spin), `y: t => 540 + Math.sin(t * 2) * 20` (float),
  `opacity: t => (Math.floor(t * 8) % 2 ? 1 : 0.2)` (blink).
- Also: `ease(name)` returns an easing function, `lerp`, `clamp`, `noise(x, seed)`, `random(seed)` (a seeded
  generator: `const r = random(4); r()`), so a scene renders the same every time.

## Command line

| Command | Does |
|---|---|
| `new scene.mjs` | writes a starter scene |
| `check scene.mjs` | unknown properties (with "did you mean"), missing fonts or glyphs, keys outside the duration, layers never visible, text out of the title-safe area |
| `still scene.mjs 1.5 3 -o dir/` | PNG frames; `--scale 0.5`, `--alpha`, `--no-blur` |
| `sheet scene.mjs --n 12 --cols 4 -o sheet.png` | contact sheet with timecodes |
| `render scene.mjs -o out.mp4` | H.264 (bt709); `.mov` ProRes 422 HQ (4444 with `--alpha`); `.webm` VP9; `.gif`; `out/` PNG frames. `--draft` (half size, no motion blur), `--scale`, `--from`, `--to`, `--crf` |
| `fonts [name]` · `eases` | lists |

Fonts: `font: 'Inter Bold'` looks for a .ttf whose file name has those words (scene folder, `fonts/` next to it,
then the system); `font: 'fonts/Brand.ttf'` takes a file. PostScript-flavoured .otf fonts are not supported: use the
.ttf. Images, video and audio paths are relative to the scene file.

Speed: about 0.3 to 1 s per 1080p frame on one CPU core depending on blur and motion blur; a `--draft` is about 6
times faster. `MOTION_FFMPEG` / `MOTION_FFPROBE` choose other ffmpeg binaries.
