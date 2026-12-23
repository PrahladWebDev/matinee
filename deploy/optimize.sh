#!/usr/bin/env bash
# Make videos browser-friendly and instant-start, WITHOUT losing anything:
#   * mkv / mov / avi (and mp4 files a browser cannot play) -> mp4
#   * H.264 video is copied as is; HEVC, 10-bit and other codecs browsers cannot play are re-encoded to H.264 (slow)
#   * EVERY audio track is kept (AC3 / DTS / ... become AAC), with its language and name
#   * EVERY text subtitle track is kept; picture subtitles (Blu-ray / DVD), which mp4 cannot hold, are saved
#     next to the video as "<name>.subs.mks"
#   * the index is moved to the front of the file ("faststart") so playback begins and seeks immediately
# The original is only deleted after the new file was checked (same length, same number of audio and subtitle tracks).
# Files that are already fine are skipped, so it is safe to run again and again.
#
# Matinee runs this by itself for new files. By hand, for one file or a whole folder:
#   ./deploy/optimize.sh "/var/media/matinee/Friends"
set -u
target="${1:-.}"
for c in ffmpeg ffprobe; do command -v $c >/dev/null || { echo "$c not installed (sudo apt install ffmpeg)"; exit 1; }; done
[ -e "$target" ] || { echo "Not found: $target"; exit 1; }
# stay out of the way of everything else on the server
renice -n 19 $$ >/dev/null 2>&1; ionice -c3 -p $$ >/dev/null 2>&1

probe() { ffprobe -v error "$@" </dev/null 2>/dev/null; }
count() { probe -select_streams "$2" -show_entries stream=index -of csv=p=0 "$1" | grep -c '[0-9]'; }
title() { probe -select_streams "$2" -show_entries stream_tags=title -of default=nk=1:nw=1 "$1" | head -1; }
length() { probe -show_entries format=duration -of csv=p=0 "$1"; }

failed=0
optimize() {
  local f="$1" dir name stem ext tmp final info vcodec pix i codec ch n=0 kept=0 pics=0 need="" encode="" t
  dir="$(dirname "$f")"; name="$(basename "$f")"; stem="${name%.*}"; ext="${name##*.}"; ext="${ext,,}"
  tmp="$dir/.$stem.tmp.mp4"
  echo "-> $f"

  # one worker per file, even when this script and the site look at the same file
  local lock="$tmp.lock"
  exec 9>"$lock" || { echo "   cannot write to this folder, skipped"; failed=1; return; }
  if ! flock -n 9; then echo "   already being worked on, skipped"; failed=3; return; fi

  info="$(probe -select_streams V:0 -show_entries stream=codec_name,pix_fmt -of csv=p=0 "$f" | head -1)"
  vcodec="${info%%,*}"; pix="${info#*,}"; pix="${pix%%,*}"
  if [ -z "$vcodec" ]; then echo "   no readable video in this file, skipped"; failed=1; rm -f "$lock"; return; fi

  local -a v=(-c:v copy) maps=(-map 0:V:0) a=() s=() names=()
  case "$vcodec:$pix" in
    h264:yuv420p|h264:yuvj420p) ;;
    vp9:*|av1:*) ;;
    *) encode=1; need="$vcodec $pix video"; v=(-c:v libx264 -preset fast -crf 21 -pix_fmt yuv420p) ;;
  esac

  # audio: keep every track
  while IFS=, read -r codec ch; do
    [ -n "$codec" ] || continue
    maps+=(-map "0:a:$n")
    case "$codec" in
      aac|mp3) a+=("-c:a:$n" copy) ;;
      *) need="${need:+$need, }$codec audio"; ch="${ch//[^0-9]/}"; ch="${ch:-2}"
         if [ "$ch" -gt 2 ]; then a+=("-c:a:$n" aac "-b:a:$n" 384k "-ac:a:$n" 6); else a+=("-c:a:$n" aac "-b:a:$n" 192k); fi ;;
    esac
    t="$(title "$f" "a:$n")"; [ -n "$t" ] && names+=("-metadata:s:a:$n" "handler_name=$t")
    n=$((n+1))
  done < <(probe -select_streams a -show_entries stream=codec_name,channels -of csv=p=0 "$f")

  # subtitles: text goes into the mp4, pictures into a separate file
  i=0
  while IFS=, read -r codec _; do
    [ -n "$codec" ] || continue
    case "$codec" in
      subrip|srt|ass|ssa|mov_text|webvtt|text) maps+=(-map "0:s:$i"); s=(-c:s mov_text)
        t="$(title "$f" "s:$i")"; [ -n "$t" ] && names+=("-metadata:s:s:$kept" "handler_name=$t"); kept=$((kept+1)) ;;
      *) pics=$((pics+1)) ;;
    esac
    i=$((i+1))
  done < <(probe -select_streams s -show_entries stream=codec_name -of csv=p=0 "$f")

  case "$ext" in
    mp4|m4v)
      # is the index (moov) in front of the picture data (mdat)?
      [ "$(ffmpeg -nostdin -v trace -i "$f" 2>&1 | grep -m1 -oE "type:'(moov|mdat)'")" = "type:'mdat'" ] && need="${need:+$need, }index at the end" ;;
    *) need="${need:+$need, }$ext container" ;;
  esac
  if [ -z "$need" ]; then echo "   already fine"; rm -f "$lock"; return; fi
  echo "   fixing: $need${encode:+ (re-encoding, this can take hours)}"

  # never fill the disk: the new file needs about as much room as the old one
  local size free
  size=$(stat -c %s "$f"); free=$(( $(df -Pk "$dir" | awk 'NR==2{print $4}') * 1024 ))
  if [ "$free" -lt $(( size + size / 5 + 1073741824 )) ]; then echo "   not enough free disk space, skipped"; failed=1; rm -f "$lock"; return; fi

  if ! ffmpeg -nostdin -v error -y -i "$f" "${maps[@]}" "${v[@]}" ${a[@]+"${a[@]}"} ${s[@]+"${s[@]}"} ${names[@]+"${names[@]}"} -max_muxing_queue_size 9999 -movflags +faststart -f mp4 "$tmp"; then
    echo "   failed, original kept"; failed=1; rm -f "$tmp" "$lock"; return
  fi
  if [ "$pics" -gt 0 ] && ! ffmpeg -nostdin -v error -y -i "$f" -map 0:s -c copy -f matroska "$tmp.mks"; then
    echo "   could not save the picture subtitles, original kept"; failed=1; rm -f "$tmp" "$tmp.mks" "$lock"; return
  fi

  # check the result before touching the original
  if [ "$(count "$tmp" a)" != "$n" ] || [ "$(count "$tmp" s)" != "$kept" ] ||
     ! awk -v x="$(length "$f")" -v y="$(length "$tmp")" 'BEGIN{ if (y+0<=0) exit 1; if (x+0<=0) exit 0; d=x-y; if (d<0) d=-d; exit !(d <= 3 || d <= x*0.01) }'; then
    echo "   the new file is not complete, original kept"; failed=1; rm -f "$tmp" "$tmp.mks" "$lock"; return
  fi
  # deleted, moved or overwritten while we were busy?
  if [ ! -e "$f" ] || [ "$(stat -c %s "$f")" != "$size" ]; then echo "   the file changed meanwhile, skipped"; rm -f "$tmp" "$tmp.mks" "$lock"; return; fi

  final="$dir/$stem.mp4"
  if [ "$f" != "$final" ]; then i=1; while [ -e "$final" ]; do final="$dir/$stem ($i).mp4"; i=$((i+1)); done; fi
  chmod --reference="$f" "$tmp" 2>/dev/null
  [ -e "$tmp.mks" ] && mv -f "$tmp.mks" "${final%.mp4}.subs.mks"
  mv -f "$tmp" "$final" && { [ "$f" = "$final" ] || rm -f "$f"; }
  rm -f "$lock"
  echo "RESULT $final"
}

if [ -f "$target" ]; then
  optimize "$target"
  exit $failed
fi
# .webm already plays in browsers. Hidden files and folders (.thumbs, .audio, unfinished work) are left alone.
while IFS= read -r -d '' f; do optimize "$f"; done < <(
  find "$target" -mindepth 1 -name '.*' -prune -o -type f \( -iname '*.mkv' -o -iname '*.mp4' -o -iname '*.mov' -o -iname '*.avi' -o -iname '*.m4v' \) -print0)
echo "Done. Matinee picks up the changes by itself within a minute."
