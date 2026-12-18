#!/bin/bash
# V5 S2 clay art: render raw sources, then process them into assets/v5 and pack the atlases.
#   tools/v5-art/run.sh [frame-id regex]      e.g. 'mon/(crow|fox)'   (needs OPENAI_API_KEY in the environment)
# Re-render a frame: delete output/imagegen/v5/<group>__<name>.png first.
set -e
cd "$(dirname "$0")/../.."
export OPENAI_BASE_URL=${OPENAI_BASE_URL:-https://cli.inlite.cn/v1}
PY=(uv run -q --no-project --with openai --with pillow --with numpy python)
"${PY[@]}" tools/v5-art/gen.py "$@" || echo "some frames failed, see output/imagegen/v5/*.log"
"${PY[@]}" tools/v5-art/process.py
node scripts/atlas-v5.mjs
