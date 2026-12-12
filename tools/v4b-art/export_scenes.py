"""Export the approved scenes.py render batch, including the identical Canvas demo copies.

python3 tools/v4b-art/export_scenes.py output/imagegen/v4b-sunny
"""
from hashlib import sha256
import json
from pathlib import Path
import sys

from PIL import Image

from scenes import BATCH

root = Path(__file__).resolve().parents[2] / 'assets/v4b'
dest = root / 'scenes'
raw = Path(sys.argv[1])
scenes = json.loads((dest / 'manifest.json').read_text())
manifest = json.loads((root / 'manifest.json').read_text())
scenes['prompts'] = 'tools/v4b-art/scenes.py'
scenes['processing'] = 'tools/v4b-art/export_scenes.py'
manifest['style'] = '明快轻国潮卡通'
manifest['provenance']['scenePrompts'] = scenes['prompts']

# The model does not always split sheets exactly in half. Exclude the actual seams
# and two extra pixels *before* resampling so the filter never samples the next panel.
for sheet, size in [('stories', (1024, 1536)), ('realms', (1086, 1448)), ('endings', (1774, 887))]:
    with Image.open(raw / (sheet + '.png')) as image:
        if image.size != size:
            raise ValueError(f'{sheet} has changed to {image.size}. Review its crop lines before exporting.')
slices = {
    'story-tea': ('stories', 0, 507), 'story-deer': ('stories', 517, 1020),
    'story-rest': ('stories', 1029, 1536),
    'realm-jade': ('realms', 0, 713), 'realm-gold': ('realms', 719, 1448),
    'end-victory': ('endings', 0, 440), 'end-defeat': ('endings', 447, 887),
}
widths = {'bg-cover': 900, 'hero-cut': 990, 'hero': 400, 'prize': 196}
for row in scenes['files']:
    name = row['id']
    if name == 'title-ink':
        continue
    source, top, bottom = slices.get(name, (name, None, None))
    src = raw / (source + '.png')
    art = Image.open(src)
    if top is not None:
        art = art.crop((0, top, art.width, bottom))
    if name in ('hero', 'prize'):
        alpha = art.getchannel('A').point(lambda a: a if a >= 28 else 0)
        art.putalpha(alpha)
        art = art.crop(alpha.getbbox())
    width = widths.get(name, 800 if name in BATCH else 768)
    art = art.resize((width, round(art.height * width / art.width)), Image.Resampling.LANCZOS)
    out = dest / (name + '.webp')
    art.save(out, quality=91 if art.mode == 'RGBA' else 84, method=6)
    row.update(src=source, width=art.width, height=art.height,
               sourceSha256=sha256(src.read_bytes()).hexdigest(), size=out.stat().st_size)
    for item in manifest['assets']:
        if item['id'] == name:
            (root / out.name).write_bytes(out.read_bytes())
            item.update(w=art.width, h=art.height, bytes=row['size'], sourceSha256=row['sourceSha256'])
    print(name, art.size, row['size'])

for data, directory, indent in [(scenes, dest, 2), (manifest, root, 1)]:
    (directory / 'manifest.json').write_text(json.dumps(data, ensure_ascii=False, indent=indent))
