#!/usr/bin/env bash
# Rebuild Gymos's original silent exercise loops and reduced-motion posters.
set -euo pipefail
cd "$(dirname "$0")/.."
studio=$(mktemp -d)
trap 'rm -f "$studio/motion"; rmdir "$studio"' EXIT
clang++ -std=c++17 -O3 scripts/motion.cpp -o "$studio/motion"
names=(assisted_pullups incline_bench_press lateral_raises incline_flyes hammer_curls dragon_flag hack_squat walking_lunges
       incline_press_15 goblet_squat rdl seated_row mat_crunches hip_thrust lat_pulldown skull_crusher walk)
frames=(104 100 90 108 92 132 116 174 102 118 116 101 95 110 112 104 39)
for i in "${!names[@]}"; do
  name=${names[$i]}
  if [[ "${1:-}" != --posters-only ]] && (( i >= ${FIRST_CLIP:-0} )); then
    "$studio/motion" "$i" "${frames[$i]}" 800 | ffmpeg -v error -y -f rawvideo -pixel_format rgb24 \
      -video_size 1440x800 -framerate 30 -i - -vf 'scale=720:400:flags=lanczos:out_color_matrix=bt709,format=yuv420p' \
      -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart \
      -preset medium -threads 2 -c:v libx264 -crf 15 -an "assets/motion/$name.mp4"
  fi
  ffmpeg -loglevel error -y -ss 0.65 -i "assets/motion/$name.mp4" -frames:v 1 \
    -vf 'scale=540:300:flags=lanczos' "assets/exercises/$name.png"
done
