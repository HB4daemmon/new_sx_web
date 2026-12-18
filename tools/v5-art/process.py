"""Raw gpt-image PNGs -> trimmed, uniformly sized WebP sources + manifest with anchors.

python3 tools/v5-art/process.py [raw_dir]   (default output/imagegen/v5; needs pillow + numpy)
-> assets/v5/src/<group>/<name>.webp and assets/v5/manifest.json

Anchors are fractions of the frame. Pawns (mon/*, prop/bell|rock|flag, hero) anchor on the centre of the
base ellipse (its widest row near the bottom); `base` is the base width as a fraction of the frame width so
the renderer can scale a pawn to the cell. Items point right and anchor at their centre. Tiles are square.
"""
from pathlib import Path
import hashlib, json, os, sys
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from prompts import JOBS

ROOT = Path(__file__).resolve().parents[2]
RAW = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / 'output/imagegen/v5')
OUT = ROOT / 'assets/v5'
SRC = OUT / 'src'

# Source size (long edge of the trimmed sprite, px). Atlases are scaled down from these.
SIZE = {'mon/golem': 448, 'mon/boss': 512, 'mon/mole-under': 320, 'hero': 448, 'gate': 768,
        'prop/flag': 448, 'prop/bell': 384, 'prop/rock': 320}
TILE = 256          # square tiles (floor/ice opaque, hole/fire/thorn transparent overlays)
WALL_H = 320        # wall segments, one board row tall; mirrored by the renderer for the right side
WALL_ASPECT = 2.4   # height / width of one segment
SKY_W = 720


def kind(id):
    if id.startswith('tile/'): return 'tile'
    if id.startswith('wall/'): return 'wall'
    if id.startswith('item/'): return 'item'
    if id == 'bg/sky': return 'bg'
    if id in ('gate', 'mon/mole-under'): return 'ground'
    return 'pawn'


def trim(im):
    a = np.asarray(im.getchannel('A')).copy()
    a[a < 24] = 0
    im.putalpha(Image.fromarray(a))
    # Ignore stray specks: a row/column counts only with a few covered pixels.
    rows, cols = np.flatnonzero((a > 0).sum(1) >= 4), np.flatnonzero((a > 0).sum(0) >= 4)
    return im.crop((cols[0], rows[0], cols[-1] + 1, rows[-1] + 1))


def fit(im, long_edge):
    s = long_edge / max(im.size)
    return im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)


def base_anchor(im):
    """Centre of the display base / plinth: the middle of the band of rows in the bottom 20% that are at
    least 95% as wide as the widest of them (top-face equator down to the gold rim)."""
    a = np.asarray(im.getchannel('A')) > 96
    h = a.shape[0]
    spans = {}
    for y in range(int(h * 0.8), h):
        xs = np.flatnonzero(a[y])
        if xs.size:
            spans[y] = (xs[0], xs[-1])
    widest = max(x1 - x0 for x0, x1 in spans.values())
    band = [y for y, (x0, x1) in spans.items() if x1 - x0 >= 0.95 * widest]
    y = (band[0] + band[-1]) / 2
    x = np.mean([sum(spans[r]) / 2 for r in band])
    return {'x': round(float(x) / im.width, 4), 'y': round(y / h, 4)}, round(widest / im.width, 4)


def process(job):
    id = job['id']
    raw = RAW / (id.replace('/', '__') + '.png')
    if not raw.exists():
        return None
    im = Image.open(raw)
    k = kind(id)
    row = {'id': id, 'kind': k, 'anchor': {'x': 0.5, 'y': 0.5}}
    if k == 'bg':
        im = im.convert('RGB')
        im = im.resize((SKY_W, round(im.height * SKY_W / im.width)), Image.LANCZOS)
    elif id in ('tile/floor', 'tile/ice'):
        im = im.convert('RGB')
        side = min(im.size)  # centre square, the model sometimes adds a thin border; shave 3%
        m = round(side * 0.03)
        l, t = (im.width - side) // 2 + m, (im.height - side) // 2 + m
        im = im.crop((l, t, l + side - 2 * m, t + side - 2 * m)).resize((TILE, TILE), Image.LANCZOS)
    elif k == 'tile':
        im = fit(trim(im.convert('RGBA')), TILE)
        canvas = Image.new('RGBA', (TILE, TILE))
        canvas.alpha_composite(im, ((TILE - im.width) // 2, (TILE - im.height) // 2))
        im = canvas
    elif k == 'wall':
        im = trim(im.convert('RGBA'))
        # The model draws a long rail; one board row shows its top end (post cap + a short run) at about 1:2.4.
        im = im.crop((0, 0, im.width, min(im.height, round(im.width * WALL_ASPECT))))
        im = im.resize((round(im.width * WALL_H / im.height), WALL_H), Image.LANCZOS)
        row['anchor'] = {'x': 0.5, 'y': 0.5}
    else:
        im = fit(trim(im.convert('RGBA')), SIZE.get(id, 384))
        if k == 'pawn':
            row['anchor'], row['base'] = base_anchor(im)
        elif k == 'ground':
            row['anchor'] = {'x': 0.5, 'y': 0.92 if id == 'gate' else 0.6}
        elif k == 'item':
            row['facing'] = 'right' if im.width > im.height * 1.3 else 'any'
    dst = SRC / (id + '.webp')
    dst.parent.mkdir(parents=True, exist_ok=True)
    if im.mode == 'RGB':
        im.save(dst, 'WEBP', quality=86, method=6)
    else:
        im.save(dst, 'WEBP', quality=90, alpha_quality=100, method=6)
    row.update({'file': str(dst.relative_to(ROOT)), 'w': im.width, 'h': im.height, 'bytes': dst.stat().st_size,
                'sourceSha256': hashlib.sha256(raw.read_bytes()).hexdigest()})
    return row


if __name__ == '__main__':
    man = OUT / 'manifest.json'
    old = {r['id']: r for r in json.loads(man.read_text())['frames']} if man.exists() else {}
    for job in JOBS:
        row = process(job)
        if row:
            old[row['id']] = row
        elif job['id'] not in old:
            print('missing raw', job['id'])
    order = [j['id'] for j in JOBS]
    rows = [old[i] for i in order if i in old]
    man.write_text(json.dumps({
        'schemaVersion': 1, 'style': 'S2 clay jade-gold (黏土 白玉金边)',
        'provenance': {'imageModel': 'gpt-image-2.6', 'endpoint': 'inlite gateway', 'mode': 'edit of tools/v5-art/ref/s2-jade-gold.jpg',
                       'prompts': 'tools/v5-art/prompts.py', 'processing': 'tools/v5-art/process.py'},
        'conventions': {'pawnAnchor': 'centre of the base ellipse; base = base width / frame width',
                        'items': 'fly toward +x (right); rotate by heading', 'walls': 'left side segment, one row tall; mirror for right',
                        'tiles': 'square; floor/ice edges are slab edges so cells line up'},
        'frames': rows}, ensure_ascii=False, indent=1) + '\n')
    print(len(rows), 'frames', sum(r['bytes'] for r in rows) // 1024, 'KB of sources')
