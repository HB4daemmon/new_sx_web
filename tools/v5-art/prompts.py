"""V5 S2 clay art jobs: one isolated object per image, rendered as an edit of the S2 style plate.

python3 tools/v5-art/prompts.py            -> JSONL {id, size, transparent, prompt} on stdout
The id is the atlas frame name (mon/crow ...). Raw PNGs are named with '/' -> '__'.
"""
import json

STYLE = ("Use the supplied image ONLY as the style and material reference; do not copy its layout. "
         "Render ONE single isolated Chinese mobile game asset in EXACTLY the same 3D miniature collectible clay toy style: "
         "plump hand-sculpted matte polymer clay with fine velvety texture, translucent warm jade, satin gilding, "
         "soft skylight from top left, rounded bevels, subtle ambient occlusion, bright saturated cheerful colors. "
         "Seen from the same high top-down three-quarter camera as the reference board (about 55 degrees from above). "
         "No outline, no ink lines, no flat cel shading, no UI, no text, no logo, no glow halo, no particles, no cast shadow on the ground.")
ALPHA = ("Exactly one object, centered, filling about 80% of the frame, entire object visible with generous empty margins, nothing cropped. "
         "True transparent background (alpha), no backdrop, no floor, no scenery.")
BASE = ("The figure stands on a round white jade display base with a thin burnished gold rim and a small gold cloud scroll on its front, "
        "exactly like the white-and-gold monster bases in the reference; the base is a flat ellipse seen from above, centered at the bottom of the figure.")
FOE = ("It is an ENEMY demon: cute chibi proportions but clearly angry — furrowed V-shaped angry eyebrows, glowing red eyes, "
       "a small vermilion cinnabar seal mark on its chest and a tiny red tassel, so it reads as hostile at phone size.")
ALLY = "This is a friendly object of the player's side: no angry face, no red eyes, no white display base."

JOBS = []


def add(id, desc, size='1024x1024', alpha=True, style=True):
    JOBS.append({'id': id, 'size': size, 'transparent': alpha,
                 'prompt': ' '.join(filter(None, [STYLE if style else '', desc, ALPHA if alpha else '']))})


def mon(id, desc, base=BASE):
    add(f'mon/{id}', f'{desc} {base} {FOE}')


add('mon/crow', f'A proud upright chibi crow demon in RIGHT profile like the single crow in the reference, large bright golden yellow beak pointing right, '
    f'black feathers with sculpted blue-charcoal highlights, folded wings, short swept-back tail, tiny orange feet. {FOE} {BASE} '
    'The jade base is thin and SMALL: make the crow 1.6 times as tall as the diameter of its base. No accessories on the head.', '1024x1536')
add('mon/fox', f'A vivid orange chibi fox demon standing up, tall pointy ears, cream chest, white-tipped fluffy tail standing high on the left. '
    f'Face turned slightly to the right, looking forward. {FOE} {BASE} The ivory jade base is thin and SMALL, fox height including ears 1.6x the base diameter.', '1024x1536')
mon('bat', 'A round violet bat demon with wide spread purple wings and little fangs, HOVERING in the air above its base, held up by a short thin '
    'white jade post rising from the center of the base, exactly like the bats in the reference.')
add('mon/golem', f'Tall and imposing pale warm grey granite stone golem with a blocky head and clenched heavy fists like the golem in the upper left, '
    f'contrasting green moss and swirl carvings. {FOE} {BASE} The jade base is thin and SMALL, golem is 1.6 times as tall as the diameter of its base.', '1024x1536')
mon('mole', 'A chubby brown pangolin-mole burrowing demon (穿山妖) with tan scaly back plates, big pink nose and large digging claws, standing upright.')
mon('banner', 'A goofy little goblin banner-bearer demon in dark red robes and a black cap, both hands raising a tall pole with a crimson war banner '
    'with gold trim streaming to one side (blank banner, no writing).')
mon('boss', 'The Stone Puppet King boss: a huge imposing grey granite golem king with glowing cracks, a jagged gold crown, broad shoulders, '
    'moss and carved cloud swirls, fists on the ground.',
    BASE.replace('a round white jade display base', 'the LARGEST round white jade display base, very wide and two-tiered'))
add('mon/mole-under', 'A small rounded mound of freshly dug soft brown clay earth with a few loose pebbles, a little hole on top and cracks '
    'radiating from it, as if a burrowing creature is moving just underneath; a tiny red tassel tip pokes out of the soil. '
    'No creature visible, no base, no railing pieces, no jade, no stone blocks.')

ITEM = ('A magic artifact shown IN FLIGHT, flying horizontally from left to right (its front / tip points to the RIGHT edge of the image), '
        'seen from above at a slight angle, with no stand, no base and no motion trail.')
add('item/sword', f'{ITEM} A slim celestial flying sword: bright silver blade pointing right, gold cloud-shaped guard, jade hilt and a red tassel at the pommel, like the sword in the reference.', '1536x1024')
add('item/axe', f'{ITEM} A heavy mountain-splitting battle axe (开山斧): broad bronze-and-steel crescent blade with gold cloud inlay, short thick red-lacquered haft, blade leading on the right.', '1536x1024')
add('item/seal', 'A magic artifact shown in flight: a big square green jade imperial seal block with a carved crouching guardian lion knob on top, '
    'gold trim along the base edges, exactly like the jade seal in the reference. No stand, no motion trail.')
add('item/cone', f'{ITEM} A falling-star spike (落星锥): a long tapering golden-bronze cone spike with spiral grooves and a glowing pale blue star gem at its wide end, sharp tip pointing right.', '1536x1024')
add('item/gourd', 'A magic artifact shown in flight: a red and gold wind-fire calabash gourd (风火葫芦) with gold flame and cloud patterns, '
    'a gold stopper and red cord tassel, like the red gourd in the reference, tilted slightly. No flames coming out, no stand.')
add('item/thorn', f'{ITEM} One single short coiled section of green thorny bramble vine with sharp red-tipped thorns and a few little leaves, '
    'twisted into a compact horizontal coil, like the bramble barrier in the reference.', '1536x1024')
add('item/bell', 'A magic artifact shown in flight: a round bronze-gold temple bell with embossed cloud patterns and a red tassel hanging below, '
    'like the bell in the reference but tilted as if swinging through the air. No stand, no base.')
add('item/flag', f'{ITEM} A thunder-summoning flag (引雷旗): a short gold-tipped spear-like staff with a small indigo-and-gold triangular pennant '
    'embroidered with a gold lightning-cloud pattern (no characters), flying spear-first to the right.', '1536x1024')

add('prop/bell', f'A big bronze-gold temple bell standing on the bridge, embossed cloud patterns, red tassel, exactly like the big bell in the reference. '
    f'It sits on a low round celadon green jade plinth. {ALLY}')
add('prop/rock', 'A chunky rounded boulder of pale bridge stone with a few moss patches and small carved cloud swirls, a heavy obstacle stone '
    f'that fell onto the bridge, sitting directly on the ground (no base). {ALLY}')
add('prop/flag', 'A tall thunder-summoning flag (引雷旗) planted on the bridge: gold-tipped staff, indigo-and-gold triangular pennant with a gold '
    f'lightning-cloud pattern (no characters), standing upright in a small round celadon green jade plinth. {ALLY}', '1024x1536')

TILE = ('A single square game board tile seen STRAIGHT from directly above (orthographic top-down, no perspective), '
        'filling the ENTIRE square image edge to edge, no border, no frame.')
add('tile/floor', f'{TILE} Muted dusty rose-beige bridge paving (low saturation, sandstone color like the reference floor, not pink), exactly 2x2 square clay '
    'stone slabs with softly rounded bevelled edges and thin mortar gaps; the outer edges of the image are slab edges so identical tiles '
    'line up in a grid. Even flat lighting, no vignette, no petals, no objects.', alpha=False)
add('tile/ice', 'A single low flat pool of frozen water, naturally irregular oval outline, ice-blue translucent glossy surface with small white cracks, '
    'few tiny angular crystal ice shards sticking up at the back, frosty pale rim. No square tiles, no plinth.', '1024x1536')
add('tile/hole', 'A round broken pit punched through the stone bridge floor, seen from directly above: jagged cracked brick rim with a few loose '
    'pebbles around it and a deep dark hole in the middle, like the pit under the jade seal in the reference. The area outside the cracked rim is transparent.')
add('tile/fire', 'A single campfire-like burning impact crater like the one under the red gourd in the reference, no gourd. '
    'Tall luminous dancing yellow and orange flames rising from a low irregular OVAL patch of blackened earth with a few glowing lava fissures '
    'radiating outwards and scattered charred rocks. Flames face the viewer and rise high above the ground. No square, no tile, no wood, no plinth.', '1024x1536')
add('tile/thorn', 'A compact square patch of tangled green thorny bramble vines with sharp red-tipped thorns and small leaves lying on the ground, '
    'seen from above, like the bramble barrier in the reference. Outside the patch is transparent.')

WALL = ('ONE short straight section of the white stone bridge balustrade from the LEFT edge of the reference bridge, seen from directly '
        'above and slightly from the right (top-down board view): the railing runs PERFECTLY STRAIGHT and VERTICAL from the top edge to '
        'the bottom edge of the image, parallel to the image sides, no diagonal, no perspective convergence; you see the top of the rail '
        'and its carved inner face with celadon jade inlay panels, one round stone post cap at the top end; both ends cut flat so '
        'identical segments stack end to end. Only the railing, no bridge floor, no scenery.')
add('wall/intact', f'{WALL} Fully intact and clean.', '1024x1536')
add('wall/cracked', f'{WALL} Damaged: deep cracks across the stone, chipped corners, a few small chunks missing.', '1024x1536')
add('wall/broken', 'The ruined stump of the same white stone bridge balustrade section, seen from directly above and slightly from the right: '
    'only a low broken base remains, running PERFECTLY STRAIGHT and VERTICAL from the top edge to the bottom edge of the image with flat cut '
    'ends, jagged broken top, a few ivory rubble chunks and jade shards lying along it. No diagonal, no scenery.', '1024x1536')

add('hero', 'The little hero cultivator girl from the bottom left of the reference: round face, dark hair buns with a flower, red headband ribbons '
    'fluttering, ivory and celadon jade robe with cloud patterns, cheerful determined smile, holding a small blank red banner on a staff. '
    'She stands on a small round celadon green jade plinth (NOT a white base). Full body, front three-quarter view.', '1024x1536')
add('gate', 'The mountain sect gate building from the bottom of the reference: teal glazed tile roof with gold dragon ornaments, '
    'ivory walls, red lanterns, a carved wooden double door with a yin-yang emblem, a gold-framed plaque with the two Chinese characters 山门, '
    'cloud-scroll stone base and a few front steps. Front three-quarter view from above.', '1536x1024')
add('bg/sky', 'Portrait background painting for behind a long stone bridge: a dreamy sea of soft white and pastel pink clouds, '
    'distant misty karst mountains with waterfalls and pine trees, pink cherry blossom branches only at the far left and right edges, '
    'sunny pale blue sky, gentle depth. The whole CENTER of the image is only soft empty clouds (a bridge will be drawn on top). '
    'Scenery only: absolutely NO bell, NO objects, no artifacts, no bridge, no buildings, no characters, no monsters, no UI, no text.', '1024x1536', alpha=False)

if __name__ == '__main__':
    for job in JOBS:
        print(json.dumps(job, ensure_ascii=False))
