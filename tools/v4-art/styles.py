"""Prompt sets for the V4 聚灵玉轮 demo art. Usage: python3 styles.py <style> > prompts.jsonl
Styles: guochao (locked baseline: Q-version guochao line art), ink (水墨淡彩), qinglv (青绿金碧)."""
import json, sys

STYLES = {
    'guochao': ('Clean cute chibi Chinese guochao cartoon (Q-version), simple flat 2D illustration, '
                'uniform thick dark warm-brown outline (#3E3228) around every shape, hard-edged flat color fills '
                'with at most one flat shadow tone, no gradients, no glow, no soft blur, no texture noise; palette: '
                'warm rice-white, celadon jade green, matte gold, cinnabar red, ink brown'),
    'ink': ('Chinese ink-wash painting with light color (shuimo dancai), loose confident black brush outlines '
            'with dry-brush edges, pale flat washes of indigo, celadon green, ochre and vermilion, '
            'cute round chibi proportions, calm and elegant, no glow, no sparkle, no blur'),
    'qinglv': ('Song-dynasty blue-green-and-gold (qinglv jinbi) flat vector illustration, malachite green, '
               'azurite blue, warm parchment and vermilion accents, crisp thin gold-ochre line outlines, '
               'flat layered paper-cut shapes, cute chibi proportions, no gradients, no glow'),
}

SPRITE = ('Single game sprite, full body, centered, simple readable silhouette, minimal detail, '
          'isolated on a fully transparent background, no ground shadow, no text, no frame, no border.')
ICON = ('Single small game icon object, centered, bold simple shape readable at 48 pixels, '
        'isolated on a fully transparent background, no circle frame, no text, no border.')

SUBJECTS = [
    ('bg-path', '1024x1536', None,
     'Vertical 2:3 mobile tower-defense battlefield background seen from behind the defender: one long, wide, straight '
     'mountain path of large pale warm stone slabs that recedes far up the image toward a small distant sect gate archway '
     '(blank plaque) and misty mountain peaks near the top; low stone balustrades, pine trees and rocks only along the far '
     'left and right edges; the path occupies the middle 80% of the width; the bottom 35% of the image is plain empty stone '
     'paving. No characters, no creatures, no text, no UI, no lettering anywhere.'),
    ('hero', '1024x1024', SPRITE,
     'A small young Taoist cultivator seen from behind (back view), white robe with celadon-green trim and cloud pattern, '
     'black hair in a bun with a jade hairpin and flowing green ribbon, right arm raised forward in a two-finger sword gesture, '
     'feet apart in a steady stance.'),
    ('en-crow', '1024x1024', SPRITE,
     'A small black crow demon flapping toward the viewer, front view, round body, spread wings, yellow beak, angry eyes. Plain, no ornaments.'),
    ('en-bat', '1024x1024', SPRITE,
     'A small grey-violet ghost bat flapping toward the viewer, front view, big pointed ears, tiny fangs, round body. Plain, no ornaments.'),
    ('en-golem', '1024x1024', SPRITE,
     'A chunky grey stone golem with green moss patches walking toward the viewer, front view, blocky rock body and huge fists, glowing-free yellow eyes, sturdy.'),
    ('en-banner', '1024x1024', SPRITE,
     'A small hooded ghost cultist floating toward the viewer, front view, pale face, holding a tall tattered soul-summoning banner pole with long white paper streamers.'),
    ('en-boss', '1024x1024', SPRITE,
     'A big mountain-lord demon boss: horned tiger-headed demon king in gold-trimmed dark armor, orange-red fur, holding a spiked iron club, front view, wide stance, intimidating yet cute.'),
    ('ic-sword', '1024x1024', ICON, 'A celadon jade flying sword pointing diagonally up with a small cloud wisp.'),
    ('ic-fire', '1024x1024', ICON, 'A stylized bright flame rising from a small square fire-array plate.'),
    ('ic-bell', '1024x1024', ICON, 'A jade-green bronze temple bell with a short cord on top.'),
    ('ic-greatsword', '1024x1024', ICON, 'A heavy broad mountain-splitting greatsword stabbed into cracked rocks.'),
    ('ic-thunder', '1024x1024', ICON, 'A zig-zag lightning bolt striking down from a small dark cloud.'),
    ('ic-pearl', '1024x1024', ICON, 'A pale blue wind-calming pearl with a swirl inside, resting on a small golden cloud base.'),
    ('ic-pipe', '1024x1024', ICON, 'A curved jade siphon pipe with a little stream of water spiralling out.'),
    ('ic-ladle', '1024x1024', ICON, 'A jade gourd ladle tipping out a small splash of water.'),
    ('ic-dantian', '1024x1024', ICON, 'A round golden elixir pill resting on a small pink lotus.'),
]

style = sys.argv[1]
for id, size, kind, subject in SUBJECTS:
    prompt = f'{STYLES[style]}. {kind + " " if kind else ""}{subject}'
    print(json.dumps({'id': id, 'size': size, 'transparent': kind is not None, 'prompt': prompt}, ensure_ascii=False))
