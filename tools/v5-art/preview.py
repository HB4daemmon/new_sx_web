"""Review images for the V5 clay set: a labelled contact sheet (with anchors) and a full-screen board mock-up.

python3 tools/v5-art/preview.py <out_dir>   -> <out_dir>/contact.png, <out_dir>/mockup.png (pillow + numpy)
"""
from pathlib import Path
import json, math, sys
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
MAN = json.loads((ROOT / 'assets/v5/manifest.json').read_text())
FR = {f['id']: f for f in MAN['frames']}
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / 'output/imagegen/v5-preview')
OUT.mkdir(parents=True, exist_ok=True)


def font(size):
    for p in [str(Path.home() / '.fonts/wqy-microhei.ttc'), '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf']:
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def load(id):
    return Image.open(ROOT / FR[id]['file']).convert('RGBA')


def contact():
    ids = [f['id'] for f in MAN['frames']]
    cw, ch, cols = 240, 270, 7
    rows = math.ceil(len(ids) / cols)
    sheet = Image.new('RGBA', (cols * cw, rows * ch), (238, 226, 206, 255))
    d = ImageDraw.Draw(sheet)
    f = font(18)
    for i, id in enumerate(ids):
        x0, y0 = (i % cols) * cw, (i // cols) * ch
        for yy in range(y0 + 8, y0 + 228, 20):  # checker shows transparency
            for xx in range(x0 + 8, x0 + cw - 8, 20):
                if (xx // 20 + yy // 20) % 2:
                    d.rectangle([xx, yy, min(xx + 19, x0 + cw - 9), min(yy + 19, y0 + 227)], fill=(225, 211, 188, 255))
        im = load(id)
        im.thumbnail((cw - 20, 216), Image.LANCZOS)
        px, py = x0 + (cw - im.width) // 2, y0 + 10 + (216 - im.height) // 2
        sheet.alpha_composite(im, (px, py))
        a = FR[id]['anchor']
        ax, ay = px + a['x'] * im.width, py + a['y'] * im.height
        d.line([ax - 7, ay, ax + 7, ay], fill=(220, 30, 30, 255), width=2)
        d.line([ax, ay - 7, ax, ay + 7], fill=(220, 30, 30, 255), width=2)
        d.text((x0 + 10, y0 + 234), f"{id}  {FR[id]['w']}×{FR[id]['h']}", font=f, fill=(60, 40, 30, 255))
    sheet.convert('RGB').save(OUT / 'contact.png', optimize=True)


def mockup():
    W, H, C = 720, 1280, 72
    cols, rows = 8, 14
    bx, by = (W - cols * C) // 2, 96
    img = load('bg/sky').resize((W, H), Image.LANCZOS)
    floor = load('tile/floor').resize((C, C), Image.LANCZOS)
    special = {(2, 6): 'tile/fire', (3, 6): 'tile/fire', (5, 7): 'tile/hole', (6, 3): 'tile/ice', (6, 4): 'tile/ice',
               (1, 10): 'tile/thorn', (2, 10): 'tile/thorn', (3, 10): 'tile/thorn', (4, 10): 'tile/thorn'}
    for r in range(rows):
        for c in range(cols):
            x, y = bx + c * C, by + r * C
            img.alpha_composite(floor, (x, y))
            t = special.get((c, r))
            if t:
                img.alpha_composite(load(t).resize((C, C), Image.LANCZOS), (x, y))
    # Walls: one segment per row, left as drawn, right mirrored.
    wall_state = {('L', 4): 'wall/cracked', ('R', 7): 'wall/broken', ('R', 6): 'wall/cracked', ('L', 11): 'wall/broken'}
    for r in range(rows):
        for side in 'LR':
            id = wall_state.get((side, r), 'wall/intact')
            im = load(id)
            im = im.resize((max(1, round(im.width * C / im.height)), C), Image.LANCZOS)
            if side == 'R':
                im = im.transpose(Image.FLIP_LEFT_RIGHT)
            x = bx - im.width + 10 if side == 'L' else bx + cols * C - 10
            img.alpha_composite(im, (x, by + r * C))
    # Pieces: (id, col, row, cells of base width)
    pieces = [('mon/golem', 1.5, 1.5, 1.3), ('mon/bat', 5.5, 1.2, .9), ('mon/fox', 1, 3.5, .9), ('mon/fox', 6, 3.8, .9),
              ('mon/crow', 1.8, 5, .9), ('prop/bell', 3.6, 5, 1.2), ('mon/crow', 5, 5.8, .8), ('mon/crow', 6, 5.8, .8),
              ('mon/banner', 4.5, 8.6, .9), ('mon/bat', 6.2, 9.5, .9), ('mon/boss', 3.8, 2.6, 2.0), ('mon/mole', 0.8, 8.2, .9),
              ('prop/rock', 2.5, 8.7, 1), ('prop/flag', 6.5, 12, .9), ('hero', 1, 12.3, 1)]
    under = load('mon/mole-under')
    under.thumbnail((C, C), Image.LANCZOS)
    img.alpha_composite(under, (bx + 5 * C + (C - under.width) // 2, by + 11 * C + (C - under.height) // 2))
    for id, c, r, cells in sorted(pieces, key=lambda p: p[2]):
        im = load(id)
        f = FR[id]
        s = cells * C / (f.get('base', 0.8) * im.width)
        im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
        cx, cy = bx + (c + .5) * C, by + (r + .5) * C
        img.alpha_composite(im, (round(cx - f['anchor']['x'] * im.width), round(cy - f['anchor']['y'] * im.height)))
    # Artifacts in flight.
    for id, c, r, length, angle in [('item/sword', 3.5, 7, 2.4, -18), ('item/seal', 5.4, 6.9, 1.1, 0),
                                    ('item/gourd', 2.6, 11.3, 1.0, 20), ('item/cone', 4.2, 12.2, 1.8, 60)]:
        im = load(id)
        s = length * C / max(im.size)
        im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS).rotate(angle, expand=True, resample=Image.BICUBIC)
        img.alpha_composite(im, (round(bx + (c + .5) * C - im.width / 2), round(by + (r + .5) * C - im.height / 2)))
    gate = load('gate')
    gw = int(cols * C * 0.78)
    gate = gate.resize((gw, round(gate.height * gw / gate.width)), Image.LANCZOS)
    img.alpha_composite(gate, ((W - gw) // 2, by + rows * C - int(gate.height * 0.55)))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([16, 16, W - 16, 76], 22, fill=(31, 104, 98, 235), outline=(232, 190, 92, 255), width=3)
    d.text((40, 28), '第 1-3 关 · 山门试锋（示意）', font=font(28), fill=(255, 236, 180, 255))
    img.convert('RGB').save(OUT / 'mockup.png', optimize=True)


if __name__ == '__main__':
    contact()
    mockup()
    print('wrote', OUT / 'contact.png', OUT / 'mockup.png')
