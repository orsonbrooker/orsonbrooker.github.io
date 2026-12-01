#!/bin/sh
# Bakes a kid with tools/art3d/bake_kid.py from his file, tools/art3d/kids/<id>.py. Run from anywhere; work files go
# in <work-dir>, outside the repo (one work dir per kid).
#   sh tools/art3d/bake.sh head <work-dir> [reference.png] [cap]   his head from 8 sides (2 s): <work-dir>/head.png,
#                                                                  under the reference drawing if one is given
#   sh tools/art3d/bake.sh all <work-dir> [character id] [cap]     the rig test, every move, check sheets and GIFs
#                                                                  (about a minute), packed into assets/characters/<id>
#   sh tools/art3d/bake.sh capcheck <work-dir>                     how close his hands, arms and the ball come to the cap in
#                                                                  every frame (art pixels; below 0 they pass through it)
#   sh tools/art3d/bake.sh gear <work-dir> [character id]          after `all`: bakes him again in his cap and packs the cap as
#                                                                  a gear layer over his sheet (assets/characters/gear/cap/<id>.*)
# `all` and `gear` bake the kid whose file is named after the character id (default baked); for `head` and `capcheck`
# name him with KID=<id> in front. The character must already have an entry in assets/characters/index.json (id, name, pronoun); `all` fills in its
# files and stamps. Needs Blender (/Applications/Blender.app) and uv (pillow and numpy come from its cache).
set -e
R=$(cd "$(dirname "$0")/../.." && pwd)
BL=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
what=$1; W=$2
[ -n "$W" ] || { echo "usage: sh tools/art3d/bake.sh head|all <work-dir> ..."; exit 1; }
mkdir -p "$W"; W=$(cd "$W" && pwd); cd "$R"
blender() { "$BL" -b --factory-startup -P tools/art3d/bake_kid.py -- "$@" "kid=${KID:-baked}" 2>&1 | grep -i "error\|Traceback\|line [0-9]" || true; }
toon() { uv run --offline --with pillow --with numpy python3 tools/art3d/bake_toon.py "$@"; }
if [ "$what" = capcheck ]; then
  "$BL" -b --factory-startup -P tools/art3d/bake_kid.py -- "$W/capcheck" capcheck 1 cap "kid=${KID:-baked}" 2>&1 | grep "capcheck\|Error\|Traceback"
elif [ "$what" = gear ]; then
  id=${3:-baked}; KID=${KID:-$id}
  rm -rf "$W/moves-cap"
  blender "$W/moves-cap" moves 1 cap
  toon pack "$W/moves" "$R/assets/characters/$id" "$id" "cap=$W/moves-cap"
elif [ "$what" = head ]; then
  ref=$3; cap=$4
  [ "$ref" = cap ] && { ref=; cap=cap; }
  rm -rf "$W/head"
  blender "$W/head" heads 1 $cap
  toon heads "$W/head" "$W/head.png" 11
  if [ -n "$ref" ]; then toon beside "$ref" "$W/head.png" "$W/head-beside.png"; fi
else
  id=${3:-baked}; cap=$4; KID=${KID:-$id}
  for a in "rig rigtest 1" "rig4 rigtest 4" "moves moves 1"; do
    set -- $a
    rm -rf "$W/$1"
    blender "$W/$1" $2 $3 $cap
  done
  toon rigsheet "$W/rig" "$W/rigtest.png" "$W/rig4"
  toon check "$W/moves" "$W/check"
  toon gifs "$W/moves" "$W/gifs"
  toon pack "$W/moves" "$R/assets/characters/$id" "$id"
fi
