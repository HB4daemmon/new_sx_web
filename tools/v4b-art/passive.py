"""Render the five passive (蓄势) artifact icons in the clay style, one image per icon.

OPENAI_BASE_URL=... python tools/v4b-art/passive.py [names ...]
Uses the same approved style plate and prompt blocks as clay.py. Set PLATE to the
style-ingame reference when build/v4b-shots is not present in this checkout.
Then run `node tools/v4b-art/export_passive.mjs` to trim them into assets/v4b/clay/.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os
import subprocess
import sys

from clay import CLI, CUT, ICONS, OUT, ROOT, STYLE

PLATE = Path(os.environ.get('PLATE', ROOT / 'build/v4b-shots/style-ingame/01-blindbox-3d.png'))
SINGLE = ('Exactly ONE standalone object centered in the square frame, filling about 70 percent of it, '
          'matching the other wheel powerup icons of the reference in scale, palette and finish.')
ICONS_PASSIVE = {
    'ic-swordStele': 'an upright rounded celadon jade stone stele tablet on a small cloud plinth, a glossy golden flying sword relief sculpted diagonally across its face, tiny mint sword-light glints',
    'ic-thunderBanner': 'a small triangular violet silk command flag with wavy gold trim flying from a red lacquer pole with a gold finial, a chunky gold lightning bolt emblem on the cloth',
    'ic-riverVase': 'a plump translucent emerald jade vase with a gold rim and gold band, three little turquoise water streams arcing down into its open mouth',
    'ic-sealStele': 'a squat dark teal jade tortoise carrying a short ivory stone tablet on its back, the tablet capped in vermilion with a raised round gold seal knob, sturdy and heavy',
    'ic-turtleShell': 'a round domed turtle shell shield of glossy emerald jade hexagon plates with raised satin gold rims and a soft inner glow, seen from the front',
}


def render(name):
    output = OUT / f'{name}.png'
    if output.exists():
        return 0
    prompt = ' '.join([STYLE, ICONS, SINGLE, 'Object: ' + ICONS_PASSIVE[name] + '.', CUT])
    with (OUT / f'{name}.log').open('w') as log:
        result = subprocess.run([sys.executable, str(CLI), 'edit', '--model', 'gpt-image-2.6',
                                 '--image', str(PLATE), '--size', '1024x1024', '--quality', 'high', '--no-augment',
                                 '--background', 'transparent', '--output-format', 'png',
                                 '--prompt', prompt, '--out', str(output)], stdout=log, stderr=log)
    print('failed' if result.returncode else 'ok', name, flush=True)
    return result.returncode


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(int(os.getenv('JOBS', '5'))) as pool:
        sys.exit(int(any(list(pool.map(render, sys.argv[1:] or ICONS_PASSIVE)))))
