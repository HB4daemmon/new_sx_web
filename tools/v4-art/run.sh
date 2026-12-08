#!/bin/bash
# Generates V4 demo art via the imagegen CLI (inlite router, gpt-image-2.6). Raw PNGs go to $OUT (not committed).
#   STYLE=guochao|ink|qinglv  OUT=<raw dir>  PY=<python with openai installed>  JOBS=<parallel>
STYLE=${STYLE:?set STYLE}; OUT=${OUT:?set OUT=/dir/for/raw/pngs}; PY=${PY:-python3}
MODEL=${MODEL:-gpt-image-2.6}
mkdir -p "$OUT"
IMAGE_GEN=~/.codex/skills/.system/imagegen/scripts/image_gen.py
export OPENAI_BASE_URL=${OPENAI_BASE_URL:-https://cli.inlite.cn/v1}
gen() { id=$(jq -r .id <<<"$1"); [ -s "$OUT/$id.png" ] && return
  bg=$([ "$(jq -r .transparent <<<"$1")" = true ] && echo transparent || echo opaque)
  "$PY" "$IMAGE_GEN" generate --model "$MODEL" --quality high --no-augment --background "$bg" --output-format png \
    --size "$(jq -r .size <<<"$1")" --prompt "$(jq -r .prompt <<<"$1")" --out "$OUT/$id.png" >"$OUT/$id.log" 2>&1 && echo "ok $STYLE/$id" || echo "FAIL $STYLE/$id"; }
export -f gen; export OUT IMAGE_GEN OPENAI_BASE_URL MODEL PY STYLE
"$PY" "$(dirname "$0")/styles.py" "$STYLE" | xargs -d '\n' -P "${JOBS:-4}" -I{} bash -c 'gen "$@"' _ {}
