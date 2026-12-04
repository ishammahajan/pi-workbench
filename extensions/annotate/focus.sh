#!/bin/sh
# Focus a Pi annotate window under niri: an urgent one first (a finished turn),
# otherwise the most recently opened one.
set -eu
id=$(niri msg -j windows | jq -r '
	[.[] | select(.title // "" | startswith("Pi annotate · "))]
	| (map(select(.is_urgent)) | if length > 0 then . else empty end) // .
	| max_by(.id) | .id // empty')
[ -n "$id" ] && exec niri msg action focus-window --id "$id"
