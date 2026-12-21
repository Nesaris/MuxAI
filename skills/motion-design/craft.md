# The craft: what makes motion look professional

Tools do not make good motion; these habits do. Apply them by default, break them only on purpose.

## Timing and easing

- **Never linear** for anything that starts or stops. Linear is only for constant drifts (a slow background pan, a
  spinning loader) and for opacity on very short fades.
- **Entrances ease out** (fast start, soft landing): `expoOut` for a confident, modern feel, `cubicOut` softer,
  `snappy` for UI. **Exits ease in** (`expoIn`, `cubicIn`) and are faster: about 2/3 of the entrance.
- Moves from one place to another on screen: `smooth` or `cubicInOut` (ease in and out).
- **Durations** at 30 fps: small UI elements 0.25–0.4 s, titles 0.6–1.0 s, big transitions 0.7–1.2 s, camera moves
  2 s or more. Faster feels energetic, slower feels premium; never sluggish.
- **Overshoot** (`backOut(1.5)`, `spring(0.3)`, `elasticOut`) only for playful accents: one or two per piece.
- **Hold to read**: text stays still at least 1 s plus 0.3 s per word before it leaves.

## Choreography

- **Stagger** related elements instead of moving them together: letters 0.02–0.05 s apart, words 0.05–0.1 s,
  list items or cards 0.06–0.12 s. Use `order: 'center'` or `'random'` for variety.
- **Overlapping action**: start the next element before the previous one has landed (30–50 % overlap). Nothing
  waits for anything else to completely finish.
- **Hierarchy**: the most important element moves first and most; secondary elements follow with smaller moves.
- **Direction**: everything enters following one logic (the same side, or from the centre outwards). Exits continue
  the motion (they leave the way the story goes) rather than reversing the entrance.
- **One idea at a time**: the eye can follow one main movement; secondary motion is smaller and quieter.

## Depth and life

- Keep the frame alive: a slow push on the whole scene (a group scaling 1 → 1.04 over the shot, linear), drifting
  background lights (`wiggle(0.1–0.2, 60–150)`), a subtle grid or particles moving slower than the foreground.
- **Parallax**: three planes (background moves least, foreground most). Same move, different amounts.
- **Motion blur on** (`motionBlur: true`) for anything that moves fast; it is the single biggest "looks real" switch.
- Soft **shadows** under raised elements (large blur, low opacity, offset down), **glow** only on light sources and
  accents, never on body text.
- Finish with a touch of **grain** (0.02–0.04) and **vignette** (0.2–0.35): it removes the flat, digital look and hides
  gradient banding.

## Typography

- Two fonts at most (often one family in two weights). Titles: tight tracking (−10 to −30), body: 0.
- Minimum sizes at 1080p: body 32–40 px, labels 24 px; on vertical video, larger (titles 90–140 px).
- Keep text inside the **title-safe area** (5 % margin, `check` warns) and away from where platforms put their UI
  (vertical video: top 12 % and bottom 20 %).
- Reveal text from behind an edge (`reveal: true` with `from: { y: size }`), by masks, or letter by letter; avoid
  plain fades for titles.

## Colour and composition

- A dark or light neutral background, one accent colour, one secondary at most. Check contrast on the stills.
- Align to a grid; equal spacing; leave breathing room. A styleframe that does not look good still will not look good
  moving.

## Transitions (better than a crossfade)

- **Mask wipe**: animate a `mask.rect` across a group, with a little `feather`.
- **Shape wipe**: a circle or rectangle in the accent colour scales up to cover the frame (`expoInOut`), the next
  scene is revealed when it shrinks or as another shape.
- **Push**: both scenes slide together in the same direction (`smooth`), with motion blur.
- **Match cut**: an element of scene A becomes an element of scene B (same position and size, then it transforms).
- **Zoom through**: scale the outgoing scene up (1 → 1.3, `expoIn`) while fading it, the incoming one comes from 0.9.

## Sound

Music and sound effects make half of the result. Place the key accents on beats (one beat = 60 / BPM seconds) and
put a short whoosh or click on the big moves (an `audio` entry per effect, with its `start`). Use only sounds the user
gave you or that are free to use.

## Recipes

### Kinetic title

```js
text({ text: 'Built for speed', size: 150, tracking: -25, fill: '#fff',
  animate: [
    { by: 'char', from: { y: 170, rotate: 6 }, at: 0.2, dur: 0.9, stagger: 0.03, ease: 'expoOut', reveal: true },
    { by: 'char', to: { y: -170 }, at: 3, dur: 0.5, stagger: 0.015, ease: 'expoIn', reveal: true },
  ] })
```

### Logo reveal with a self-drawing outline

```js
group({ y: 480, scale: keys([0, 0.8], [1.2, 1, 'expoOut']) }, [
  path({ d: LOGO_PATH, anchor: 'center', fill: null, stroke: '#fff', strokeWidth: 4, trim: [0, keys([0, 0], [1.2, 1, 'cubicInOut'])] }),
  path({ d: LOGO_PATH, anchor: 'center', fill: '#fff', opacity: keys([1.0, 0], [1.5, 1]) }),
])
```

### Lower third

```js
group({ x: 160, y: 860, start: 1, end: 6 }, [
  rect({ x: 3, y: 0, w: 6, h: keys([1, 0], [1.4, 110, 'expoOut'], [5.4, 110], [5.7, 0, 'expoIn']), fill: '#7c7dff' }),
  text({ text: 'Alex Example', size: 52, align: 'left', x: 30, y: -22, fill: '#fff',
    mask: { rect: [-10, -60, keys([1.2, 0], [1.8, 700, 'expoOut'], [5.3, 700], [5.6, 0, 'expoIn']), 120] } }),
  text({ text: 'Product designer, example.org', size: 30, align: 'left', x: 30, y: 32, fill: '#b9bad0',
    opacity: keys([1.5, 0], [1.9, 1], [5.2, 1], [5.4, 0]) }),
])
```

### Counter and bar chart

```js
const data = [42, 77, 58, 91];
group({ y: 600 }, data.map((v, i) => group({ x: (i - 1.5) * 220 }, [
  rect({ w: 120, h: v * 4, anchor: [0, v * 2], y: 0, radius: 8, fill: '#7c7dff',
    scale: [1, keys([0.5 + i * 0.1, 0], [1.3 + i * 0.1, 1, 'expoOut'])] }),
  text({ text: count(0, v, { at: 0.5 + i * 0.1, dur: 0.8 }), y: -v * 4 - 40, size: 40, fill: '#fff' }),
])))
```

### Seamless loop

Make every animated value periodic over the duration: `rotate: t => (t / D) * 360`,
`y: t => Math.sin((t / D) * 2 * Math.PI) * 30`, or keys whose first and last values are equal. Check the first and
last frame of the sheet: they must match.

### Picture-in-picture product shot

```js
group({ y: keys([0, 620], [1.2, 540, 'expoOut']), rotateX: keys([0, 25], [1.4, 0, 'expoOut']),
  shadow: { y: 40, blur: 80, opacity: 0.45 } }, [
  image('screenshot.png', { w: 1200, mask: { rect: [-600, -375, 1200, 750], radius: 24 } }),
])
```

## Before you deliver

- [ ] `check` reports no error; warnings are understood.
- [ ] Stills at each key moment look like good styleframes.
- [ ] Contact sheet: the story reads in order, nothing pops in or out abruptly, nothing is cut by the frame edges.
- [ ] First and last frames are clean (or identical for a loop).
- [ ] Final render plays at the right size, frame rate and duration; sound is in sync.
