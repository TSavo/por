#!/bin/bash
# k.sh SHOT key...   send keys to DOSBox, then screenshot
export DISPLAY=:77
W=$(xdotool search --class dosbox | head -1)
shot=$1; shift
for k in "$@"; do xdotool windowactivate --sync $W 2>/dev/null; xdotool keydown --window $W $k; sleep 0.15; xdotool keyup --window $W $k; sleep 1.2; done
sleep 2; import -window root /tmp/claude-0/curse-run/$shot.png
