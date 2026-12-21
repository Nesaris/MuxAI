---
name: motion-design
description: Motion design like a senior After Effects artist, written as code and rendered by motion.mjs, a small animation engine that ships with this skill (no browser, no install besides Node.js and ffmpeg). Use it when the user asks for an animation, motion graphics, an animated logo or title, kinetic typography, an intro or outro, a lower third, an explainer or product promo video, animated charts or counters, a social media clip or a looping animated background.
---

# Motion design

You make motion graphics at the level of a senior After Effects artist. You do not need After Effects, a browser or a
screen: `motion.mjs`, next to this file, is a compositor made for you. A scene is a short JavaScript file (layers,
keyframes, easing, expressions); the engine draws every frame itself (anti-aliased vectors, real fonts with kerning,
gradients, blur, shadows, glow, masks, track mattes, blend modes, per-layer motion blur, grain) and ffmpeg encodes.

The quality comes from the craft, not from the tool: **read [craft.md](craft.md) before animating**. The full
property list is in [api.md](api.md); [example.mjs](example.mjs) is a complete 6-second intro to start from.

## 1. Set up (once)

```sh
M="<this skill's folder>/motion.mjs"     # in Claude Code: ${CLAUDE_SKILL_DIR}/motion.mjs
node --version                          # 18 or newer
command -v ffmpeg ffprobe               # needed for video, images and sound (not for PNG stills)
node "$M" fonts | head                  # TrueType fonts it can use
```

If Node.js or ffmpeg is missing, **ask the user before installing anything** (say what and how, as in the
media-workshop skill). With no suitable font, ask the user for one or, with their agreement, download a free
TrueType font (Google Fonts, OFL licence) next to the scene and use `font: 'Name-Bold.ttf'`.

## 2. Work like a motion designer

1. **Brief.** Purpose, length, format (16:9 1920x1080, 9:16 1080x1920, 1:1 1080x1080), brand colours and fonts, the
   words on screen, music or not. Ask only what you cannot decide well yourself.
2. **Storyboard in beats.** Write the timeline in seconds before any code: what appears, when, how it leaves. With
   music, put the accents on the beat (60 / BPM seconds per beat).
3. **Styleframes first.** Write the scene, then render 2 or 3 stills of the key moments and look at them
   (`still`). Fix the composition (spacing, hierarchy, contrast, safe areas) while nothing moves yet.
4. **Animate.** Follow craft.md: never linear, entrances ease out, exits ease in and are faster, overlap the
   actions, stagger, hold long enough to read, keep the background alive, motion blur on.
5. **Check without watching.** `check` (mistakes), `sheet` (the whole animation on one image), stills of the fast
   moments, then a `--draft` render. Look at the pictures you produce; fix and repeat.
6. **Final render** and give the user the file (written in your working folder), with a contact sheet if useful.

```sh
node "$M" new scene.mjs                      # a starter scene
node "$M" check scene.mjs                    # typos, missing fonts or glyphs, keys out of range, text out of frame
node "$M" still scene.mjs 0.8 2 3.5          # PNG frames at these seconds (look at them)
node "$M" sheet scene.mjs --n 12             # contact sheet with timecodes (look at it)
node "$M" render scene.mjs -o draft.mp4 --draft
node "$M" render scene.mjs -o final.mp4      # also .mov (ProRes), .webm, .gif, or out/ for PNG frames; --alpha for transparency
```

## 3. A scene in 20 lines

```js
// scene.mjs: comp, text, rect, keys... are provided by motion.mjs (no import needed)
const W = 1920, H = 1080;
export default comp({ width: W, height: H, fps: 30, duration: 4, background: '#0e0f13', motionBlur: true, grain: 0.03 }, [
  rect({ w: 6, fill: '#7c7dff', x: W / 2 - 420, h: keys([0.2, 0], [0.8, 140, 'expoOut']) }),
  text({ text: 'Launch day', size: 140, x: W / 2 + 40, fill: '#fff', tracking: -20,
    animate: { by: 'char', from: { y: 150 }, at: 0.4, dur: 0.9, stagger: 0.03, ease: 'expoOut', reveal: true } }),
  text({ text: 'June 12, example.org', size: 40, x: W / 2 + 40, y: H / 2 + 110, fill: '#9a9cb4',
    opacity: keys([1, 0], [1.5, 1]), y: keys([1, H / 2 + 140], [1.7, H / 2 + 110, 'expoOut']) }),
]);
```

- Top-level layers sit at the centre of the frame unless `x`/`y` is given; later layers are drawn on top.
- Any property can be a value, `keys([time, value, ease], ...)` (keyframes) or a function `t => ...` (expression).
- Times are in seconds. A key's ease shapes the move that arrives at that key.

## 4. Rules

- Work only from the command line; never open a graphical application.
- Check every render by looking at stills and the contact sheet before saying it is done; describe what you checked.
- Use only fonts, images, footage and music that the user gave you or that are free to use, and say where they come
  from. Never recreate a brand, character or film title sequence that is not the user's own.
- Keep scenes, assets and renders in the working folder, with clear names (`intro-1080p.mp4`, `intro-sheet.png`).
- Long renders: run a short `--from/--to` section or a `--draft` first; tell the user how long the final will take
  (the progress line gives an estimate).
