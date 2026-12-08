"""Turns raw gpt-image-2.6 PNGs (transparent sprites + one opaque background) into web-ready WebP.
Usage: python3 tools/v4-art/process.py <raw_dir> <style>   -> assets/v4/<style>/*.webp + manifest.json"""
import sys, os, json, hashlib
from PIL import Image

raw, style = sys.argv[1], sys.argv[2]
out = os.path.join(os.path.dirname(__file__), '..', '..', 'assets', 'v4', style)
os.makedirs(out, exist_ok=True)
rows = []
for name in sorted(os.listdir(raw)):
    if not name.endswith('.png'):
        continue
    id, src = name[:-4], os.path.join(raw, name)
    im = Image.open(src)
    dst = os.path.join(out, f'{id}.webp')
    if id.startswith('bg-'):
        im = im.convert('RGB')
        im = im.resize((720, round(im.height * 720 / im.width)), Image.LANCZOS)
        im.save(dst, 'WEBP', quality=76, method=6)
    else:
        im = im.convert('RGBA')
        a = im.getchannel('A').point(lambda v: 0 if v < 24 else v)  # drop faint haze
        im.putalpha(a)
        im = im.crop(a.getbbox())
        limit = 360 if id in ('en-boss', 'hero') else 256 if id.startswith('en-') else 160
        im.thumbnail((limit, limit), Image.LANCZOS)
        im.save(dst, 'WEBP', quality=82, method=6)
    rows.append({'id': id, 'file': f'assets/v4/{style}/{id}.webp', 'w': im.width, 'h': im.height,
                 'sourceSha256': hashlib.sha256(open(src, 'rb').read()).hexdigest(), 'bytes': os.path.getsize(dst)})
json.dump({'schemaVersion': 1, 'style': style,
           'provenance': {'imageModel': 'gpt-image-2.6', 'endpoint': 'inlite router (codex channel)',
                          'generator': 'imagegen skill CLI (generate --quality high --no-augment --background transparent)',
                          'prompts': f'tools/v4-art/styles.py {style}',
                          'processing': 'alpha crop to bbox, downscale, WebP'},
           'assets': rows}, open(os.path.join(out, 'manifest.json'), 'w'), ensure_ascii=False, indent=1)
print(style, len(rows), sum(r['bytes'] for r in rows) // 1024, 'KB')
