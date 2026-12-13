"""Render the clay sources from the two approved style plates using the local imagegen CLI.

OPENAI_BASE_URL=... python tools/v4b-art/clay.py [source names ...]
Requires OPENAI_API_KEY, openai and the imagegen skill. Inspect the PNGs and
sheet dividers before running export_clay.py on a new batch.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'output/imagegen/v4b-clay'
CLI = Path(os.environ.get('CODEX_HOME', Path.home() / '.codex')) / 'skills/.system/imagegen/scripts/image_gen.py'
STYLE = """Use the supplied image as the sole design and material reference. Render a polished Chinese mobile game asset in EXACTLY this 3D miniature collectible vinyl toy style. Plump hand sculpted matte polymer clay, very fine velvety texture, translucent warm jade glaze, satin gilding, soft global skylight from top left, rounded bevels with subtle ambient occlusion. Bright saturated joyful colors. No outlines, no cartoon ink, no flat cel shading, no logo, no UI, no lettering unless explicitly requested."""
CUT = """True transparent alpha background, clean isolated silhouettes. No visible backdrop, no checkerboard, no floor, no drop shadows, no particles or detached decorations. Entire objects in frame including feet, separated by generous TRANSPARENT gutters on all sides, no cropping. Large readable at phone size."""
ROAD = """Empty portrait battlefield environment, remove all characters, UI, weapons and effects. Match perspective and composition exactly: one VERY broad straight quiet road of big warm ivory stone slabs filling center and lower 72%, vanishing point in top quarter. A few scattered petals, dappled shadows, ornaments only at far left and right edges. High sun, beautiful soft depth of field at horizon. Full bleed."""
HERO = """Keep the exact little round-faced boy cultivator with cocoa brown bun, red headband and trailing ribbons, ivory and celadon jade robe, short boots and gold ornaments in the reference. 2.5 heads tall."""
FUN = """Full body chubby collectible monsters in funny front view running toward us. Wildly exaggerated silly expressions, bulging asymmetrical googly eyes with tiny crossed pupils, giant open mouths, pink floppy tongues, little teeth, chaotic and hilariously ugly-cute. No hits, no spell effects, no beams."""
ICONS = """Simple thick colorful clay powerup icons as on the wheel in the reference, seen face on, very large bold compact silhouettes. Each one a standalone object WITHOUT the surrounding disc, labels or frame."""
# name -> reference, dimensions, transparency, composition
JOBS = {}


def add(name, desc, *, ref='ingame', size='1024x1536', alpha=False):
    JOBS[name] = (ref, size, alpha, ' '.join([STYLE, desc, CUT if alpha else '']))


def sheet(name, objects, prefix=ICONS, cols=3):
    rows = len(objects) // cols
    desc = f'One sprite sheet, exactly {cols} columns x {rows} rows of equally sized square cells on a regular grid without lines. One item centered in each cell. ' + prefix
    for i in range(rows):
        desc += f' Row {i+1}, left to right: ' + ' | '.join(objects[i * cols:(i + 1) * cols]) + '.'
    add(name, desc, size='1024x1024' if rows == cols else '1536x1024', alpha=True)


add('bg-dusk', ROAD + ' Retain the same sunny blue sky, teal roof yin-yang gate, red lanterns, pines, pink blossoms, distant mountains and waterfalls, white bridge railings. Extend the empty pavement to bottom edge.')
sheet('foes', ['EXACT crowned derpy orange tiger king from reference with necklace, red cape and raised club',
               'EXACT chunky mossy mushroom rock golem from reference with one enormous eye, one squinting eye, tongue out',
               'EXACT disheveled charcoal black crow from reference, yellow beak, wings spread, tongue out, red bandanna',
               'fluffy round violet bat flapping with big pink ears and little fangs'], FUN, 2)
add('hero', HERO + ' Extract ONLY this boy, one full body figurine in same active battle pose as reference, seen from his side, looking and pointing up and right making a magic hand gesture, shouting, wide running stance. No spell, no swords, no scenery.', ref='explore', size='1024x1024', alpha=True)
add('wheel', 'Extract JUST the big round jade wheel base from bottom of the reference as a single empty disc. PERFECT CIRCLE face-on orthographic view. Rich dark sea jade center, raised celadon green border, thick burnished gold outer rim, spaced gold diamond inlays and small gilded cloud curls around the rim, beveled thick lower edge. Fine matte grain, intricate sculpted antique jade. Completely blank green center. Remove ALL slots, icons, badges, characters, lotus, text and effects. One circular base ONLY.', size='1024x1024', alpha=True)
sheet('sockets', ['one empty small round wheel socket like bottom left in reference, warm cream clay blank center, thick celadon jade rim with four tiny gold clasps',
                  'same empty round socket but glowing vermilion red rim with an outer gold ring, ivory blank center',
                  'empty round central socket, deep teal jade blank center, raised beveled satin gold outer ring',
                  'blank small hexagonal level badge with raised deep turquoise face and gold bevel'],
      'Face-on orthographic perfectly round premium 3D game UI parts taken from bottom of reference. Absolutely NO icons, objects, characters, numbers, ornaments inside or text. All faces perfectly blank. ', 2)
sheet('arts', ['diagonal flying sword with jade blade tip upper right, curled celadon guard and jade hilt', 'orange red flame with yellow center', 'mint jade bell with gold bands',
               'massive silver greatsword pointing DOWN left with chunky gold guard and red gem', 'gold lightning bolt across lavender cloud', 'shiny round golden pearl sitting in pink lotus flower like center of reference'])
sheet('tools', ['translucent cyan orb on little white cloud stand', 'a bent jade pipe pouring turquoise water', 'golden gourd ladle with gold liquid',
                'round celadon incense burner on three legs with curling wisps', 'red square seal stamp with golden lion knob', 'dark indigo storm cloud with purple rim, no lightning'])
sheet('demons', ['jade-scaled green python dragon king coiled tail, stone crown, little horned nose and gold whiskers',
                 'mischievous shadow version of the boy in reference, charcoal robe crimson scarf black topknot, holding purple sword, devil horns and goofy evil grin',
                 'chubby orange fox demon bounding with three huge bushy white tipped tails and cheeky grin',
                 'goofy ghost sorcerer in indigo hood with pale teal face holding a tall red and white banner pole'], FUN, 2)
add('bg-cover', HERO + ' Portrait splash illustration, no UI. Delighted grin, gleefully surfing his jade flying sword toward the viewer, arms outstretched, red ribbons fluttering. Place entire boy in central 65% width middle half of frame with face at y=42%, feet at 65%. Leave TOP QUARTER open bright blue sky for title. Peach petals, golden swirls, soft white clouds, emerald karst peaks and miniature temples far below him.', ref='explore')
add('bg-cave', ROAD + ' Change setting to inside a magnificent turquoise geode grotto, huge softly glowing amethyst and blue crystal clusters ONLY along margins, glowing golden lanterns and jade pools, light pouring from distant arched cave exit. No buildings.')
add('bg-peak', ROAD + ' Change setting to celestial floating white jade bridge, ivory and gold balustrades above a vast sea of fluffy cream clouds in warm pink and golden morning sunlight, floating distant red roofed palaces, tall karst peaks and waterfalls. No gate.')
add('bg-map', 'Vertical TALL PORTRAIT 9:16 mobile game world map with a river running vertically from the top to the bottom. Full bleed birds eye aerial panorama looking DOWN at a beautiful miniature Chinese fantasy mountain landscape with winding teal rivers through lush green rounded karst mountain peaks, tiny pagodas, red maples, cheerful pines, wispy clouds, bridges and waterfalls. Keep center quiet. No people, no icons, no route, no markers.', ref='explore')
add('stories', 'Three independent wide scenic banners stacked vertically, EXACTLY equal thirds, edge to edge, no gutters. TOP: jolly plump old Chinese tea vendor in teal robe with snowy moustache and bun, rosy cheeks, pouring tea from clay pot in a sunny mountain tea shop. MIDDLE: big-eyed baby golden fawn with tiny golden antlers and jade scarf skipping in dappled magical forest. BOTTOM: quiet bamboo grove hot spring with tiny campfire and kettle beside a little red pavilion with green roof at golden sunset. No boy, no monsters.', ref='explore')
add('hero-cut', HERO + ' Full bleed wide horizontal cinematic extreme closeup attack cut-in, fierce grin and determined eyebrows, two fingers raised, face on left center, magic translucent green jade flying swords and golden speed lines toward right. Eyes and fingers in middle third of height for very wide crop.', ref='explore', size='1536x1024')
add('realms', HERO + ' Two full bleed independent scenes stacked vertically, EXACTLY equal halves, no gutters. TOP: boy centered hovering seated crosslegged, smiling peacefully with eyes closed on a lotus of teal jade chi, gathering spiralling mint light between palms, luminous turquoise mountains. BOTTOM: boy centered leaping with both hands raised in joy, huge golden pearl levitates above his head, heavenly golden clouds and radiant swirling golden energy in bright sunny sky.', ref='explore')
add('endings', HERO + ' Two full bleed wide horizontal banners stacked vertically, EXACTLY equal halves, no gutters. Face centered in each half. TOP: triumphant boy winking, soaring through clouds on a jade sword, sunny golden sky and red petals. BOTTOM: comic defeat pouting drenched soggy boy in rain with green lotus leaf on his head, puddles and temple behind.', ref='explore', size='1024x1024')
sheet('treasures', ['plump open jade treasure chest with red tassel overflowing with gold ingots',
                    'red Chinese fortune stick cylinder with thick gold bands, embossed single gold Chinese character 福 on front, filled with many bamboo sticks',
                    'single straight vertical narrow rounded light bamboo fortune stick with red painted tip',
                    'single flying jade sword pointing upper right, translucent glowing mint blade and curled green jade guard, like the flying sword in reference'],
      'Four independent miniature objects, straight on view, clean and readable.', 2)
sheet('relics1', ['open wooden case with two jade swords', 'bronze mirror with reflected ray', 'white crane feather piercing a cloud',
                  'looping red silk sword tassel with jade bead', 'open bamboo scroll with little sword emblem', 'bronze bell with yellow lightning bolt',
                  'jade pendant chime with red tassel', 'purple lightning orb in bronze claw mount', 'jade bangle wrapped in purple lightning'])
sheet('relics2', ['two jade channels pouring gold stream into each other', 'three interlocked jade chain rings', 'tiny arched stone bridge over water',
                  'bronze bell with three colored ribbons', 'three vermilion talisman slips fanned out', 'red drum with gold studs',
                  'red abacus with gold beads', 'grey stone guardian lion with paw on ball', 'small plump gold ingot'])
add('title-ink', 'Render ONLY four large Chinese title characters “随时修仙” in exactly one straight horizontal line, correct simplified Chinese. Plump playful bold dimensional lettering, embossed warm yellow-gold ceramic faces with ivory glints, teal jade bevels and deep turquoise extruded sides. Letters fill the width. No other text, no plaque, no artwork or embellishment.', size='1536x1024', alpha=True)


def render(name):
    ref, size, alpha, prompt = JOBS[name]
    output = OUT / f'{name}.png'
    if output.exists():
        return 0
    plate = ROOT / f'build/v4b-shots/style-{ref}/01-blindbox-3d.png'
    with (OUT / f'{name}.log').open('w') as log:
        result = subprocess.run([sys.executable, str(CLI), 'edit', '--model', 'gpt-image-2.6',
                                 '--image', str(plate), '--size', size, '--quality', 'high', '--no-augment',
                                 '--background', 'transparent' if alpha else 'opaque', '--output-format', 'png',
                                 '--prompt', prompt, '--out', str(output)], stdout=log, stderr=log)
    print('failed' if result.returncode else 'ok', name, flush=True)
    return result.returncode


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(int(os.getenv('JOBS', '4'))) as pool:
        sys.exit(int(any(list(pool.map(render, sys.argv[1:] or JOBS)))))
