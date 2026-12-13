"""Export the reviewed clay.py originals. Requires Pillow, numpy and scipy.

python tools/v4b-art/export_clay.py
"""
from hashlib import sha256
import json

import numpy as np
from PIL import Image
from scipy import ndimage

from clay import ROOT, OUT

DEST = ROOT / 'assets/v4b/clay'
DEST.mkdir(exist_ok=True)
rows = []


def export(name, image, source=None):
    file = DEST / f'{name}.webp'
    image.save(file, quality=94 if image.mode == 'RGBA' else 87, method=6)
    row = dict(id=name, file=str(file.relative_to(ROOT)), w=image.width, h=image.height, bytes=file.stat().st_size)
    if source:
        row.update(src=source, sourceSha256=sha256((OUT / f'{source}.png').read_bytes()).hexdigest())
    rows.append(row)


# Gaps include the entire seam and filter support on both sides.
banners = {
    'stories': ((1024, 1536), [('story-tea', 0, 514), ('story-deer', 522, 1017), ('story-rest', 1025, 1536)]),
    'realms': ((1024, 1536), [('realm-jade', 0, 761), ('realm-gold', 769, 1536)]),
    'endings': ((1774, 887), [('end-victory', 0, 439), ('end-defeat', 447, 887)]),
}
for source, (size, cuts) in banners.items():
    with Image.open(OUT / f'{source}.png') as sheet:
        if sheet.size != size:
            raise ValueError(f'Check seams for new {source}')
        for name, start, end in cuts:
            part = sheet.crop((0, start, sheet.width, end))
            part.thumbnail((884, 720), Image.Resampling.LANCZOS)
            export(name, part, source)

for name in ['bg-cover', 'bg-map', 'bg-dusk', 'bg-peak', 'bg-cave', 'hero-cut']:
    with Image.open(OUT / f'{name}.png') as image:
        image.thumbnail((1152 if name == 'hero-cut' else 900, 1600), Image.Resampling.LANCZOS)
        export(name, image, name)

sprites = {
    'foes': (2, 'en-boss en-golem en-crow en-bat'),
    'demons': (2, 'en-caveking en-heartdemon en-fox en-banner'),
    'arts': (3, 'ic-sword ic-fire ic-bell ic-greatsword ic-thunder ic-dantian'),
    'tools': (3, 'ic-pearl ic-pipe ic-ladle ic-censer ic-stamp fx-cloud'),
    'relics1': (3, 'rl-splitSword rl-prism rl-pierceFeather rl-whirlTassel rl-swordManual rl-thunderBell rl-chimeJade rl-thunderCore rl-arcRing'),
    'relics2': (3, 'rl-twinChannel rl-chainClasp rl-bridge rl-triBell rl-volley rl-quakeDrum rl-abacus rl-stoneLion ui-ingot'),
    'treasures': (2, 'prize ui-cup ui-slip fx-sword'),
    'sockets': (2, 'ui-socket ui-active ui-center ui-tier'),
    'hero': (1, 'hero'), 'wheel': (1, 'ui-clay-wheel'), 'title-ink': (1, 'title-ink'),
}
for source, (columns, names) in sprites.items():
    sheet = Image.open(OUT / f'{source}.png')
    alpha = np.array(sheet.getchannel('A'))
    # Work from the actual connected silhouettes, not equal cells. The tiger's
    # foot and the lotus cross their nominal boundaries on the original sheets.
    ids, _ = ndimage.label(alpha >= 55, np.ones((3, 3)))
    sizes = np.bincount(ids.ravel())
    boxes = [(i, y, x) for i, (y, x) in enumerate(ndimage.find_objects(ids), 1) if sizes[i] > 1000]
    if len(boxes) != len(names.split()):
        raise ValueError(f'Check silhouettes for new {source}')
    boxes.sort(key=lambda row: row[1].start + row[1].stop)
    ordered = []
    for start in range(0, len(boxes), columns):
        ordered.extend(sorted(boxes[start:start + columns], key=lambda row: row[2].start))
    for name, (index, y, x) in zip(names.split(), ordered):
        mask = ndimage.binary_dilation(ids[y, x] == index, iterations=2)
        cut = sheet.crop((x.start, y.start, x.stop, y.stop))
        cut.putalpha(Image.fromarray(np.where(mask & (alpha[y, x] > 25), alpha[y, x], 0)))
        side = {'title-ink': 900, 'ui-clay-wheel': 672, 'hero': 414, 'ui-cup': 496,
                'ui-slip': 460, 'ui-tier': 108, 'ui-ingot': 108}.get(name, 384 if name.startswith('en-') else 256)
        cut.thumbnail((side, side), Image.Resampling.LANCZOS)
        if name.startswith('ic-'):
            tile = Image.new('RGBA', (side, side))
            tile.paste(cut, ((side-cut.width)//2, (side-cut.height)//2))
            cut = tile
        if name in ('ui-clay-wheel', 'ui-socket', 'ui-active', 'ui-center'):
            cut = cut.resize((side, side), Image.Resampling.LANCZOS)
        export(name, cut, source)


def relief(face, rim, radius=18):
    """Bake a 3x nine-slice tile with a rounded face, raised lip, reflected light and contact shadow."""
    y, x = (np.indices((168, 168)) + .5) / 3 - 28
    noise = np.random.default_rng(3).normal(0, 1, x.shape)

    def distance(cx, cy, r):
        a = np.abs(x) - cx + r
        b = np.abs(y + 1.5) - cy + r
        return r - np.hypot(np.maximum(a, 0), np.maximum(b, 0)) - np.minimum(0, np.maximum(a, b))

    def layer(d, color, bevel):
        t = np.clip(1 - d / bevel, 0, 1)
        slope = np.sqrt(1 - (1 - t)**2)
        ny, nx = np.gradient(d * 3)
        light = (.34 * nx + .84 * ny) * slope
        shading = 1 + .43 * light - .24 * t - .0028 * y + .012 * noise
        gloss = 106 * np.exp(-((t - .81) / .14)**2) * (np.maximum(light, 0) + .06)
        return shading[..., None] * color + (gloss + 46 * np.maximum(light, 0)**2)[..., None]

    edge = distance(24, 22.5, radius)
    face_edge = distance(21.9, 20.3, radius - 2.1)
    base = np.roll(edge, 8, axis=0)
    base[:8] = -50
    color = layer(base, np.array(rim) * .64, 1.3)
    lip = layer(edge, rim, 1.7)
    color = np.where((edge > 0)[..., None], lip, color)
    color = np.where((face_edge > 0)[..., None], layer(face_edge, face, 4.7), color)
    shadow = ndimage.gaussian_filter((base > 0).astype(float), 5) * .4
    opacity = np.maximum(np.clip(np.maximum(edge, base) * 3 + .5, 0, 1), shadow)
    return Image.fromarray(np.clip(np.dstack((color, 255 * opacity)), 0, 255).astype('uint8'))


gold = (235, 171, 80)
for material, face, rim, radius in [
    ('jade', (119, 221, 203), (43, 133, 133), 21),
    ('honey', (255, 207, 111), gold, 21),
    ('teal', (33, 91, 98), (45, 123, 124), 16),
    ('ivory', (251, 239, 217), (227, 192, 135), 16),
    ('red', (207, 72, 45), (183, 61, 37), 19),
    ('seal', (218, 63, 34), gold, 9),
    ('gilt', (35, 90, 89), gold, 21),
    ('amethyst', (113, 100, 158), (95, 78, 125), 16),
    ('ochre', (177, 93, 46), (148, 83, 38), 16),
]:
    export('mat-' + material, relief(face, rim, radius))

y, x = (np.indices((128, 128)) + .5) / 64 - 1
falloff = np.clip(1 - np.hypot(x, y), 0, 1)**2
glow = Image.new('RGBA', (128, 128), 'white')
glow.putalpha(Image.fromarray(np.uint8(falloff * 255)))
export('fx-light', glow)
manifest = dict(schemaVersion=1, style='黏土潮玩', provenance=dict(
    imageModel='gpt-image-2.6', generator='imagegen skill CLI (edit --quality high --no-augment)',
    prompts='tools/v4b-art/clay.py', processing='tools/v4b-art/export_clay.py',
    references=['style-ingame/01-blindbox-3d.png', 'style-explore/01-blindbox-3d.png']),
    assets=sorted(rows, key=lambda item: item['id']))
(DEST / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
print(len(rows), 'sprites,', sum(row['bytes'] for row in rows) // 1024, 'KiB')
