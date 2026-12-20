# Video and sound with ffmpeg

Always end with a file that plays everywhere:
`-c:v libx264 -preset veryfast -crf 21 -pix_fmt yuv420p -c:a aac -b:a 160k -movflags +faststart`.

## Look first

```sh
ffprobe -v error -show_entries format=duration,size:stream=index,codec_type,codec_name,width,height,r_frame_rate,sample_rate -of compact in.mp4
ffmpeg -i in.mp4 -vf "select='gt(scene,0.35)',showinfo" -f null - 2>&1 | grep -o 'pts_time:[0-9.]*'   # scene changes
ffmpeg -i in.mp4 -af silencedetect=noise=-35dB:d=0.6 -f null - 2>&1 | grep silence_                  # silences
```

## Cut and assemble

- Exact cut (re-encodes): `ffmpeg -y -ss 00:00:12.5 -to 00:00:41 -i in.mp4 <final options> .work/part1.mp4`
- Fast cut without re-encoding (cuts on keyframes only): `ffmpeg -y -ss 12.5 -to 41 -i in.mp4 -c copy .work/part1.mp4`
- Join parts with the same format: write `.work/list.txt` with `file 'part1.mp4'` lines, then
  `ffmpeg -y -f concat -safe 0 -i .work/list.txt -c copy .work/joined.mp4`
- Join clips of different sizes: scale and pad each to the target first
  (`-vf "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30"`), then concat.
- Cross-fade two clips: `-filter_complex "[0:v][1:v]xfade=transition=fade:duration=0.5:offset=<len0-0.5>[v];[0:a][1:a]acrossfade=d=0.5[a]" -map "[v]" -map "[a]"`
- Speed: `-filter:v "setpts=0.5*PTS" -filter:a "atempo=2.0"`
- Vertical (9:16) for phones: `-vf "crop=ih*9/16:ih,scale=1080:1920"`

## Text and subtitles

- Title: `-vf "drawtext=text='Title':fontsize=64:fontcolor=white:borderw=3:x=(w-tw)/2:y=h*0.1:enable='between(t,0,3)'"`
  (add `fontfile=/path/font.ttf` when no default font is found).
- Subtitles: write an `.srt` file (timestamps `00:00:01,000 --> 00:00:03,500`), then either burn them in
  `-vf "subtitles=subs.srt:force_style='FontSize=22,Outline=2'"` or add them as a track
  `-i subs.srt -map 0 -map 1 -c copy -c:s mov_text out.mp4`.
- Subtitles from speech need a speech-to-text model (whisper.cpp, faster-whisper): ask the user before installing one.
  Without it, write the subtitles from the text the user gives.

## Music and sound

- Add music under the voice, lowered when someone speaks (ducking):
  `ffmpeg -y -i video.mp4 -stream_loop -1 -i music.mp3 -filter_complex "[1:a]volume=0.35[m];[m][0:a]sidechaincompress=threshold=0.05:ratio=8:attack=20:release=400[duck];[0:a][duck]amix=inputs=2:duration=first:normalize=0[a]" -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 160k -shortest out.mp4`
- Replace the sound: `-i video.mp4 -i music.mp3 -map 0:v -map 1:a -c:v copy -shortest`
- Fades: `-af "afade=t=in:d=1,afade=t=out:st=<len-2>:d=2"` and `-vf "fade=t=in:d=0.5,fade=t=out:st=<len-1>:d=1"`
- Even loudness (online videos): `-af loudnorm=I=-14:TP=-1.5:LRA=11`
- Clean a voice: `-af "highpass=f=80,afftdn=nf=-25,loudnorm"`

## Keep it light

- A 50 MB limit applies to files sent back: for long videos use `-crf 26` or `-vf scale=-2:720`, and check the size.
- Image sequence to video: `ffmpeg -framerate 30 -i frames/%04d.png <final options> out.mp4`
- Make a GIF: `ffmpeg -i in.mp4 -vf "fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse" out.gif`
