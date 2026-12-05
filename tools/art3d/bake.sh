#!/bin/sh
# Bakes a kid with tools/art3d/bake_kid.py from his file, tools/art3d/kids/<id>.py. Run from anywhere; work files go
# in <work-dir>, outside the repo (one work dir per kid).
#   sh tools/art3d/bake.sh head <work-dir> [reference.png] [cap]   his head from 8 sides (2 s): <work-dir>/head.png,
#                                                                  under the reference drawing if one is given
#   sh tools/art3d/bake.sh all <work-dir> [character id] [cap]     the rig test, every move, check sheets and GIFs
#                                                                  (about a minute), packed into assets/characters/<id>
#   sh tools/art3d/bake.sh capcheck <work-dir>                     how close his hands, arms and the ball come to the cap in
#                                                                  every frame (art pixels; below 0 they pass through it)
#   sh tools/art3d/bake.sh gear <work-dir> [character id] [items]  after `all`: bakes him again in each item (default cap; any of
#                                                                  cap backcap beanie santa headband shades goggles wrist sleeve socks
#                                                                  hightops flames stripes bolt hoodie; glasses and paint are drawn) and packs every item baked so far as a gear layer
#                                                                  over his sheet (assets/characters/gear/<item>/<id>.*)
#   sh tools/art3d/bake.sh bake <work-dir> <character id> [items]  Blender's part of `all` and `gear` only (several kids can bake
#                                                                  at once); then `pack <work-dir> <character id>`, one kid at a time
#   sh tools/art3d/bake.sh move <work-dir> <character id> <moves>  a new or changed move (dunk,hang,land) added to a kid already baked: only
#                                                                  those moves, on him and in every item baked on him, then packed
#   sh tools/art3d/bake.sh look <work-dir> [item]                  him standing, whole, from 8 sides (3 s): <work-dir>/look.png
# `all` and `gear` bake the kid whose file is named after the character id (default baked); for `head` and `capcheck`
# name him with KID=<id> in front. The character must already have an entry in assets/characters/baked.json (id, name, pronoun, as); `all` fills in its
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
  [ $# -gt 3 ] && shift 3 || set -- cap
  for item in "$@"; do
    rm -rf "$W/moves-$item"
    blender "$W/moves-$item" moves 1 "wear=$item"
  done
  worn=
  for d in "$W"/moves-*; do [ -f "$d/frames-moves.json" ] && worn="$worn ${d##*/moves-}=$d"; done
  worn="$worn glasses=$W/moves paint=$W/moves"  # (drawn on, not baked: from his own frames)
  toon pack "$W/moves" "$R/assets/characters/$id" "$id" $worn
elif [ "$what" = bake ]; then
  # Blender's part only, for baking several kids at once: his moves, and again in each item. Then `pack`.
  id=${3:-baked}; KID=${KID:-$id}
  [ $# -gt 3 ] && shift 3 || set --
  for item in "" "$@"; do
    rm -rf "$W/moves${item:+-$item}"
    blender "$W/moves${item:+-$item}" moves 1 ${item:+wear=$item}
  done
elif [ "$what" = move ]; then
  # A new or changed move, added to a kid whose work dir still has the rest: bakes only those moves, on him and
  # in every item already baked on him, then packs him. (Seconds an item, not the minutes a whole bake takes.
  # Changing a move the game already has this way is fine too: its frames are baked over.)
  id=${3:-baked}; KID=${KID:-$id}; only=$4
  [ -n "$only" ] || { echo "usage: sh tools/art3d/bake.sh move <work-dir> <character id> <move,move>"; exit 1; }
  for d in "$W/moves" "$W"/moves-*; do
    [ -f "$d/frames-moves.json" ] || continue
    item=${d##*/moves}; item=${item#-}
    blender "$d" moves 1 "only=$only" ${item:+wear=$item}
  done
  [ -n "$NO_PACK" ] && exit 0
  worn=
  for d in "$W"/moves-*; do [ -f "$d/frames-moves.json" ] && worn="$worn ${d##*/moves-}=$d"; done
  worn="$worn glasses=$W/moves paint=$W/moves"  # (drawn on, not baked: from his own frames)
  toon pack "$W/moves" "$R/assets/characters/$id" "$id" $worn
elif [ "$what" = pack ]; then
  # After `bake`: check sheets, GIFs, his sheet and a gear layer for every item baked on him. (One kid at a
  # time: it writes the shared lists in assets/characters.)
  id=${3:-baked}
  worn=
  for d in "$W"/moves-*; do [ -f "$d/frames-moves.json" ] && worn="$worn ${d##*/moves-}=$d"; done
  worn="$worn glasses=$W/moves paint=$W/moves"  # (drawn on, not baked: from his own frames)
  toon check "$W/moves" "$W/check"
  toon gifs "$W/moves" "$W/gifs"
  toon pack "$W/moves" "$R/assets/characters/$id" "$id" $worn
elif [ "$what" = look ]; then
  rm -rf "$W/head"
  blender "$W/head" heads 1 ${3:+wear=$3}
  toon heads "$W/head" "$W/look.png" 5 whole
elif [ "$what" = head ]; then
  ref=$3; cap=$4
  [ -n "$ref" ] && [ ! -f "$ref" ] && { cap=$ref; ref=; }  # (an item to wear, not a picture)
  rm -rf "$W/head"
  blender "$W/head" heads 1 ${cap:+wear=$cap}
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
