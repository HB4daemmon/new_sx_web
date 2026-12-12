"""Turns raw gpt-image-2.6 PNGs into web-ready WebP for the V4-B demo.
Usage: python3 tools/v4b-art/process.py <raw_dir>   -> assets/v4b/*.webp + manifest.json"""
import sys, os, json, hashlib
from PIL import Image

raw = sys.argv[1]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets', 'v4b')
os.makedirs(out, exist_ok=True)
SKIP = {'ic-seal'}  # the talisman tag is drawn in code instead
LIMIT = {'en-boss': 512, 'en-caveking': 512, 'en-heartdemon': 512,
         'fx-cloud': 220, 'hero': 450, 'hero-cut': 840}
man_path = os.path.join(out, 'manifest.json')
old = {r['id']: r for r in json.load(open(man_path))['assets']} if os.path.exists(man_path) else {}
rows = []
for name in sorted(os.listdir(raw)):
    id = name[:-4]
    if not name.endswith('.png') or id in SKIP or id.startswith('ic-'):  # vector icons use node tools/v4b-art/icons.mjs
        continue
    src = os.path.join(raw, name)
    im = Image.open(src)
    dst = os.path.join(out, f'{id}.webp')
    if id.startswith('bg-'):
        im = im.convert('RGB').resize((720, round(im.height * 720 / im.width)), Image.LANCZOS)
        im.save(dst, 'WEBP', quality=80, method=6)
    else:
        im = im.convert('RGBA')
        a = im.getchannel('A').point(lambda v: 0 if v < 28 else v)
        im.putalpha(a)
        im = im.crop(a.getbbox())
        lim = LIMIT.get(id, 384 if id.startswith('en-') else 256)
        im.thumbnail((lim, lim), Image.LANCZOS)
        im.save(dst, 'WEBP', quality=92, method=6)
    rows.append({'id': id, 'file': f'assets/v4b/{id}.webp', 'w': im.width, 'h': im.height,
                 'sourceSha256': hashlib.sha256(open(src, 'rb').read()).hexdigest(), 'bytes': os.path.getsize(dst)})
old.update({r['id']: r for r in rows}); rows = [old[k] for k in sorted(old)]  # merge with earlier batches
json.dump({'schemaVersion': 1, 'style': 'ink-comic (墨焰国漫)',
           'provenance': {'imageModel': 'gpt-image-2.6', 'endpoint': 'inlite router',
                          'generator': 'imagegen skill CLI (generate --quality high --no-augment)',
                          'prompts': 'tools/v4b-art/prompts.py', 'processing': 'alpha crop to bbox, HiDPI resize, WebP'},
           'assets': rows}, open(os.path.join(out, 'manifest.json'), 'w'), ensure_ascii=False, indent=1)
print(len(rows), sum(r['bytes'] for r in rows) // 1024, 'KB')
