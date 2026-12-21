// Demo scene for motion.mjs: a 6-second product intro with the usual After Effects moves.
// node motion.mjs check example.mjs && node motion.mjs sheet example.mjs && node motion.mjs render example.mjs -o example.mp4
const W = 1920, H = 1080, CX = W / 2, CY = H / 2;
const ACCENT = '#7c7dff', INK = '#f4f4f8', MUTED = '#9a9cb4', BG = '#0c0d12';

// a logo mark: a ring that draws itself, then a check inside it
const logo = group({ x: CX, y: CY - 150, scale: keys([0.2, 0.6], [1.1, 1, 'backOut(2)'], [4.6, 1], [5.2, 0.8, 'expoIn']), opacity: keys([0.2, 0], [0.5, 1], [4.7, 1], [5.2, 0]) }, [
  ellipse({ r: 70, fill: null, stroke: ACCENT, strokeWidth: 10, trim: [0, keys([0.3, 0], [1.3, 1, 'expoOut'])], rotate: -90, glow: { blur: 30, strength: 0.6 } }),
  path({ d: 'M -30 2 L -8 24 L 34 -22', stroke: INK, strokeWidth: 12, trim: [0, keys([0.9, 0], [1.4, 1, 'expoOut'])] }),
]);

export default comp({ width: W, height: H, fps: 30, duration: 6, background: BG, motionBlur: true, grain: 0.025, vignette: 0.3 }, [
  // background: two slow lights and a faint grid that drifts (parallax: far planes move less)
  ellipse({ w: 1500, h: 1100, x: wiggle(0.15, 120, CX - 300), y: wiggle(0.12, 80, CY - 120), fill: radialGradient([0, 0], 750, ['#2b2d7a88', '#0c0d1200']) }),
  ellipse({ w: 1200, h: 900, x: wiggle(0.1, 100, CX + 420), y: wiggle(0.13, 60, CY + 200), fill: radialGradient([0, 0], 600, ['#6a2d7a55', '#0c0d1200']) }),
  group({ x: keys([0, CX - 30], [6, CX + 30, 'linear']), y: CY, opacity: 0.07 },
    Array.from({ length: 13 }, (_, i) => rect({ x: (i - 6) * 160, w: 2, h: H * 1.2, fill: '#ffffff' }))),

  logo,

  // title, letter by letter, rising from behind a mask
  text({ text: 'Motion, made simple', size: 132, y: CY + 30, tracking: -20, fill: INK,
    animate: [
      { by: 'char', from: { y: 160, rotate: 8 }, at: 0.7, dur: 1.0, stagger: 0.028, ease: 'expoOut', reveal: true },
      { by: 'char', to: { y: -120, opacity: 0 }, at: 4.6, dur: 0.5, stagger: 0.012, ease: 'expoIn' },
    ] }),

  // subtitle words, slightly later (overlapping action)
  text({ text: 'Keyframes, easing, masks and motion blur, written as code', size: 40, y: CY + 140, fill: MUTED,
    animate: [
      { by: 'word', from: { y: 30, opacity: 0, blur: 12 }, at: 1.3, dur: 0.8, stagger: 0.06, ease: 'expoOut' },
      { by: 'word', to: { opacity: 0 }, at: 4.5, dur: 0.4, stagger: 0.02, ease: 'quadIn' },
    ] }),

  // a counter and a bar, the kind of thing an explainer needs
  group({ y: CY + 300, opacity: keys([1.9, 0], [2.3, 1], [4.5, 1], [4.9, 0]) }, [
    rect({ w: 600, h: 10, radius: 5, fill: '#ffffff1a' }),
    rect({ x: -300, anchor: [-300, 0], w: 600, h: 10, radius: 5, fill: linearGradient([-300, 0], [300, 0], [ACCENT, '#d07cff']), scale: [keys([2.0, 0], [3.6, 1, 'expoOut']), 1] }),
    text({ text: count(0, 98.6, { at: 2.0, dur: 1.6, decimals: 1, suffix: ' %' }), size: 34, y: -44, fill: INK, align: 'center' }),
  ]),

  // closing wipe: a circle grows from the logo and fills the screen
  circle({ r: 1300, x: CX, y: CY - 150, fill: ACCENT, scale: keys([4.9, 0], [5.6, 1, 'expoInOut']) }),
  text({ text: 'example.org', size: 64, y: CY, fill: BG, tracking: 40, opacity: keys([5.45, 0], [5.8, 1]), scale: keys([5.45, 0.92], [6, 1, 'expoOut']) }),
]);
