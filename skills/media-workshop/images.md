# Images

ImageMagick 7 is `magick`; version 6 is `convert` / `identify` / `montage`. libvips (`vips`) is faster on large images.

```sh
magick identify -format '%wx%h %m %[colorspace]\n' in.jpg
magick in.jpg -auto-orient -resize 1600x1600\> -quality 85 out.jpg            # smaller, kept in proportion
magick in.jpg -gravity center -crop 16:9 +repage out.jpg                       # crop to a ratio
magick in.png -trim +repage -bordercolor white -border 40 out.png              # trim and add a margin
magick in.jpg -brightness-contrast 5x10 -modulate 100,115 out.jpg              # light, contrast, saturation
magick in.jpg -gravity south -pointsize 48 -fill white -stroke black -strokewidth 2 -annotate +0+40 'Text' out.jpg
magick logo.png -resize 20% in.jpg +swap -gravity southeast -geometry +30+30 -composite out.jpg   # watermark
magick montage *.jpg -tile 4x -geometry 400x400+8+8 sheet.jpg                  # contact sheet
magick in.png -define icon:auto-resize=256,128,64,48,32,16 favicon.ico
for f in recus/*.HEIC; do magick "$f" ".work/$(basename "${f%.*}").jpg"; done   # batch
```

- SVG to PNG or PDF: `inkscape in.svg --export-type=png --export-width=2000` (or `--export-type=pdf`).
- Write SVG yourself for logos, diagrams and simple illustrations, then export it.
- Background removal and upscaling need an AI model (rembg, Real-ESRGAN): ask the user before installing one.
- Keep the originals; write results with a suffix (`-web.jpg`, `-crop.png`) and check them with `identify` and a reduced copy.
