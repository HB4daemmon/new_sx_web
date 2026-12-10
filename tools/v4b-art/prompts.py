"""Prompt set for the V4-B「墨焰聚灵」demo art (bold ink-comic guofeng, dusk battlefield so VFX pop).
Usage: python3 prompts.py > prompts.jsonl   (one JSON row per asset: id, size, transparent, prompt)"""
import json

STYLE = ('Bold Chinese guofeng manhua game art: thick confident black ink brush-stroke outlines with tapered ends, '
         'two-tone hard cel shading, crisp hard edges, saturated high-contrast colors (jade green, cinnabar red, '
         'burnished gold, deep indigo, bone white), cute chunky chibi proportions with big heads, dynamic and punchy, '
         'no soft glow, no airbrush blur, no photorealism')
SPRITE = ('Single game sprite, full body, centered, strong readable silhouette, simple design with few ornaments, '
          'isolated on a fully transparent background, no ground shadow, no text, no frame, no border.')
ICON = ('Single game skill icon object, centered, chunky simple shape readable at 40 pixels, '
        'isolated on a fully transparent background, no circle frame, no text, no border.')

SUBJECTS = [
    ('bg-dusk', '1024x1536', None,
     'Vertical 2:3 mobile tower-defense battlefield background seen from behind the defender at dusk: one long, very wide, '
     'straight mountain stairway path of large slate-blue stone slabs that recedes far up the image to a small dark sect gate '
     'archway with two red lanterns near the top, silhouetted jagged mountain peaks against a deep indigo-to-amber sunset sky, '
     'a big pale moon; low stone balustrades with small glowing paper lanterns and dark pine trees only along the far left and '
     'right edges; the path occupies the middle 80% of the width; the bottom 35% of the image is plain dark empty stone paving '
     'with no objects. Moody but clear, low detail on the path. No characters, no creatures, no text, no UI, no lettering.'),
    ('hero', '1024x1024', SPRITE,
     'A young chibi Taoist swordsman seen from behind (back view, slightly turned), white and jade-green robe with flowing sleeves, '
     'black hair in a high topknot with a long red ribbon whipping in the wind, right arm thrust forward in a two-finger sword-gesture, '
     'wide heroic stance.'),
    ('hero-cut', '1536x1024', SPRITE,
     'Dynamic close-up bust of the same young chibi Taoist swordsman facing the viewer, fierce determined eyes, mouth open shouting, '
     'red hair ribbon and sleeves whipping, two fingers raised before his face in a sword seal, jade spirit-sword hovering behind him. '
     'Wide horizontal composition, character on the left half.'),
    ('en-crow', '1024x1024', SPRITE,
     'A small black crow demon diving toward the viewer, front view, round body, wings spread wide, sharp yellow beak, red angry eyes.'),
    ('en-bat', '1024x1024', SPRITE,
     'A small purple ghost bat flapping toward the viewer, front view, huge pointed ears, tiny white fangs, glowing-free yellow eyes, round body.'),
    ('en-golem', '1024x1024', SPRITE,
     'A chunky dark stone golem stomping toward the viewer, front view, blocky cracked rock body with bronze talisman bands, '
     'huge boulder fists, small fierce yellow eyes, heavy and armored.'),
    ('en-banner', '1024x1024', SPRITE,
     'A hooded ghost sorcerer floating toward the viewer, front view, pale blue face with red eyes, tattered black robe, '
     'holding a tall soul-summoning banner pole with long white and red paper streamers.'),
    ('en-fox', '1024x1024', SPRITE,
     'A nimble red fox demon spirit with three tails running on all fours toward the viewer, front view, sly grin, bright orange fur with white tips.'),
    ('en-boss', '1024x1024', SPRITE,
     'A huge mountain-lord demon boss: muscular tiger-headed demon king in heavy black-and-gold armor, orange fur with black stripes, '
     'roaring, holding a giant spiked iron mace, front view, wide powerful stance, intimidating yet cute chibi.'),
    ('ic-sword', '1024x1024', ICON, 'A jade-green flying sword pointing diagonally up-right with a white wind streak.'),
    ('ic-fire', '1024x1024', ICON, 'A fierce red-orange flame burst rising from a small bronze octagonal array plate.'),
    ('ic-bell', '1024x1024', ICON, 'A jade-green bronze temple bell with gold bands and a red cord.'),
    ('ic-greatsword', '1024x1024', ICON, 'A massive broad mountain-splitting greatsword with a gold guard stabbed into cracked rock.'),
    ('ic-thunder', '1024x1024', ICON, 'A thick golden zig-zag lightning bolt striking down out of a small dark indigo cloud.'),
    ('ic-pearl', '1024x1024', ICON, 'A pale cyan wind-calming pearl with a white swirl inside, on a small golden cloud base.'),
    ('ic-pipe', '1024x1024', ICON, 'A curved jade siphon pipe with a spiral stream of green spirit water flowing out.'),
    ('ic-ladle', '1024x1024', ICON, 'A jade gourd ladle tipping out a splash of shining gold liquid.'),
    ('ic-dantian', '1024x1024', ICON, 'A round golden elixir pill with a red swirl, resting on a small pink lotus.'),
    ('ic-seal', '1024x1024', ICON, 'A small square cinnabar-red paper talisman seal tag with a bold black brush swirl mark (no readable characters).'),
    # ---- 方案 B P3 additions: act backgrounds, route map, new foes, new art icons, relic icons ----
    ('bg-cave', '1024x1536', None,
     'Vertical 2:3 mobile tower-defense battlefield background, same camera as a long stairway seen from behind the defender: '
     'one very wide straight path of worn dark stone slabs receding up the image into the mouth of a huge ancient demon cave '
     'with carved stone fangs around the entrance near the top, blue-green ghost-fire torches on stone pillars only along the far '
     'left and right edges, hanging roots, deep teal and indigo night palette with a few amber embers; the path occupies the middle '
     '80% of the width; the bottom 35% of the image is plain dark empty stone paving with no objects. No characters, no creatures, no text, no UI.'),
    ('bg-peak', '1024x1536', None,
     'Vertical 2:3 mobile tower-defense battlefield background, same camera as a long stairway seen from behind the defender: '
     'a very wide straight stair path of dark grey-violet storm-lit stone slabs receding up the image to a small floating stone altar on a cloud summit near the top, '
     'night scene under a dramatic heavenly-tribulation sky of swirling dark indigo ink clouds with purple and gold lightning cracks, dark sea of clouds and '
     'distant needle peaks on both sides; overall dark and moody like a dusk battlefield so bright effects pop; the path occupies the middle 80% of the width; '
     'the bottom 35% of the image is plain empty dark stone paving with no objects. No characters, no creatures, no text, no UI.'),
    ('bg-map', '1024x1536', None,
     'Vertical 2:3 hanging-scroll ink landscape used as a route-map background, dark aged paper tone (deep warm charcoal, not white), '
     'three stacked zones from bottom to top: a mountain sect gate with stone stairs and pines at the bottom, a misty river canyon '
     'with an ancient cave mouth in the middle, cloud-wrapped needle peaks under a stormy sky with a faint golden halo at the top; '
     'very low contrast and sparse so that markers drawn on top stay readable, large calm empty areas along the vertical center. '
     'No characters, no text, no seals, no UI, no frame.'),
    ('en-caveking', '1024x1024', SPRITE,
     'A huge ancient cave demon king boss: a horned jade-scaled python-dragon demon rising up with a cracked stone crown, '
     'glowing amber eyes, two clawed arms, coiled thick tail, moss and stone armor plates, front view, menacing yet cute chibi.'),
    ('en-heartdemon', '1024x1024', SPRITE,
     'The inner-demon mirror of a young chibi Taoist swordsman: same topknot and flowing robe but made of black ink and swirling smoke, '
     'glowing cinnabar-red eyes, sly smile, holding a black ink sword, front view facing the viewer, wisps trailing off the hem.'),
    ('fx-cloud', '1024x1024', ICON,
     'A single heavy dark indigo storm cloud puff object (just the cloud, no person, no character, no face, no figure), '
     'ink comic style, compact rounded lumpy shape with a thin purple-gold lightning rim along its bottom edge.'),
    ('ic-stamp', '1024x1024', ICON, 'A heavy square bronze seal stamp with a lion knob handle, slamming down with a small dust ring.'),
    ('ic-censer', '1024x1024', ICON, 'A small round jade incense burner on three legs with three curling teal smoke wisps rising.'),
    ('rl-splitSword', '1024x1024', ICON, 'An open wooden sword case with one jade sword and its translucent twin shadow blade rising out.'),
    ('rl-prism', '1024x1024', ICON, 'A round bronze mirror with a white light beam bouncing off it at an angle.'),
    ('rl-pierceFeather', '1024x1024', ICON, 'A long white crane feather piercing straight through a small cloud puff.'),
    ('rl-whirlTassel', '1024x1024', ICON, 'A red silk sword tassel with a jade bead, spiraling in a loop.'),
    ('rl-swordManual', '1024x1024', ICON, 'A half-torn ancient bamboo-slip sword manual with tiny sword shapes flying out (no readable characters).'),
    ('rl-thunderBell', '1024x1024', ICON, 'A small bronze hand bell with a crackling lightning zig-zag coming from its mouth.'),
    ('rl-chimeJade', '1024x1024', ICON, 'A jade chime pendant with tassel and visible sound ripple arcs.'),
    ('rl-thunderCore', '1024x1024', ICON, 'A glowing purple lightning orb held in a small bronze claw mount.'),
    ('rl-arcRing', '1024x1024', ICON, 'A jade bangle ring wrapped in small crackling purple electric arcs with a few red embers.'),
    ('rl-twinChannel', '1024x1024', ICON, 'Two short jade water channels pouring a gold spirit stream into each other in an S shape.'),
    ('rl-chainClasp', '1024x1024', ICON, 'Three interlocking jade rings forming a short chain.'),
    ('rl-bridge', '1024x1024', ICON, 'A tiny arched stone bridge with a teal spirit stream flowing over it.'),
    ('rl-triBell', '1024x1024', ICON, 'A bronze bell with three ribbons hanging below it: jade green, gold, cinnabar red.'),
    ('rl-volley', '1024x1024', ICON, 'Object only, no person, no hands: three cinnabar-red paper talisman tags with black brush swirls (no readable characters) flying side by side in a fan formation, white speed streaks behind them.'),
    ('rl-quakeDrum', '1024x1024', ICON, 'A red war drum with gold studs and a white shockwave ring bursting from it.'),
    ('rl-abacus', '1024x1024', ICON, 'A small red-jade abacus with gold beads, one bead glowing.'),
    ('rl-stoneLion', '1024x1024', ICON, 'A chunky grey stone guardian lion sitting with a paw on a ball, with a faint jade shield arc.'),
]

for id, size, kind, subject in SUBJECTS:
    prompt = f'{STYLE}. {kind + " " if kind else ""}{subject}'
    print(json.dumps({'id': id, 'size': size, 'transparent': kind is not None, 'prompt': prompt}, ensure_ascii=False))
