---
name: media-workshop
description: Video editing, 3D with Blender and image work done entirely from the command line and scripts (ffmpeg, Blender in background mode, ImageMagick, Inkscape), without looking at the screen. Use it when the user asks to cut, assemble, subtitle, add music to a video, make or render a 3D scene, or edit pictures.
---

# Media workshop

You edit video, sound, 3D scenes and images **without a screen**. Never open a graphical application, never take a
screenshot of a desktop, never click in a window. Everything is done with command-line tools and scripts, and checked
with files you produce yourself (a frame, a contact sheet, a low-resolution render, the numbers from a probe).

## 1. Check the tools, ask before installing

Start with:

```sh
for t in ffmpeg ffprobe blender magick convert inkscape vips; do printf '%s: ' "$t"; command -v "$t" || echo missing; done
```

If a tool the task needs is missing, **ask the user before installing anything**: say which tool, why, the exact
command and the approximate download size, and wait for the answer (use the questions form when MuxAI offers it).
Prefer installs that need no administrator rights and stay in the user's home folder:

- ffmpeg: a static build in `~/.local/bin` (Linux: johnvansickle.com/ffmpeg or BtbN/FFmpeg-Builds; macOS: `brew install ffmpeg`; Windows: `winget install Gyan.FFmpeg`).
- Blender: the official archive from blender.org unpacked in `~/.local/opt/blender`, linked in `~/.local/bin` (macOS: `brew install --cask blender`; Windows: `winget install BlenderFoundation.Blender`).
- ImageMagick, Inkscape, libvips: the system package manager (`apt`, `dnf`, `brew`, `winget`) only if the user agrees and the machine allows it.

Never install a model, a GPU driver or a system service without the user saying so. If a step needs an AI model
(speech to text, background removal), say so and offer the options; do not pick one silently.

## 2. Work safely with the user's files

- Files the user sends arrive in the `recus/` folder of the working folder. Never modify them: work on copies.
- Put intermediate files (and the images you only look at to check) in a hidden `.work/` folder, and the result in the working folder with a clear name
  (`final-1080p.mp4`, `scene-render.png`). MuxAI sends the files you write back to the user: video, sound and 3D files
  up to 50 MB, other files up to 2.5 MB. If a result is bigger, make a lighter version (lower bitrate or resolution)
  and say where the full one is.
- The machine may be small and without a GPU: test on a few seconds or a low resolution first, then run the full job.
  Say how long a long job will take before starting it.

## 3. Check your work without a screen

- Video: `ffprobe -v error -show_entries format=duration:stream=codec_name,width,height,r_frame_rate -of compact file.mp4`,
  then a contact sheet you look at as an image:
  `ffmpeg -y -i file.mp4 -vf "fps=1/5,scale=320:-1,tile=4x3" -frames:v 1 .work/sheet.jpg`.
- Sound: `ffmpeg -i file.mp4 -af ebur128 -f null - 2>&1 | tail -12` (loudness), `volumedetect` for peaks.
- 3D: print the scene's objects and bounds from the script, then render one small still (see blender.md).
- Images: `magick identify file.png`, and look at a reduced copy.

Show the user the result file (and the contact sheet or still when it helps), with what you did in a few lines.

## Details

- Motion graphics (animated titles, logos, lower thirds, explainers, kinetic typography): use the **motion-design**
  skill, which has its own animation engine; then assemble and finish with the recipes below.
- Video and sound recipes: [video.md](video.md)
- Blender without a screen: [blender.md](blender.md)
- Images: [images.md](images.md)
