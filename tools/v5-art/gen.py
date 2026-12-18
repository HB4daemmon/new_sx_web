"""Render the V5 S2 clay sources as edits of the style plate (gpt-image-2.6 via the inlite gateway).

OPENAI_API_KEY=... python3 tools/v5-art/gen.py [frame-id regex]   (see run.sh)
Raw PNGs -> output/imagegen/v5/<id with / as __>.png (git-ignored). Existing files are skipped;
delete one to re-render it. JOBS (default 2) limits concurrency, the gateway often 504s at peak.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os, re, subprocess, sys, time

sys.path.insert(0, str(Path(__file__).parent))
from prompts import JOBS

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(os.environ.get('OUT', ROOT / 'output/imagegen/v5'))
REF = Path(os.environ.get('REF', Path(__file__).parent / 'ref/s2-jade-gold.jpg'))
CLI = Path(os.environ.get('CODEX_HOME', Path.home() / '.codex')) / 'skills/.system/imagegen/scripts/image_gen.py'
TRIES = int(os.environ.get('TRIES', '4'))


def render(job):
    out = OUT / (job['id'].replace('/', '__') + '.png')
    if out.exists() and out.stat().st_size:
        return 0
    cmd = [sys.executable, str(CLI), 'edit', '--model', 'gpt-image-2.6', '--image', str(REF), '--size', job['size'],
           '--quality', 'high', '--no-augment', '--background', 'transparent' if job['transparent'] else 'opaque',
           '--output-format', 'png', '--prompt', job['prompt'], '--out', str(out), '--force']
    for attempt in range(1, TRIES + 1):
        with open(out.with_suffix('.log'), 'w') as log:
            code = subprocess.run(cmd, stdout=log, stderr=log).returncode
        if code == 0 and out.exists():
            print('ok', job['id'], flush=True)
            return 0
        print(f'retry {attempt}/{TRIES}', job['id'], flush=True)
        time.sleep(15 * attempt)
    print('FAIL', job['id'], flush=True)
    return 1


if __name__ == '__main__':
    os.environ.setdefault('OPENAI_BASE_URL', 'https://cli.inlite.cn/v1')
    OUT.mkdir(parents=True, exist_ok=True)
    pick = re.compile(sys.argv[1]) if len(sys.argv) > 1 else None
    jobs = [j for j in JOBS if not pick or pick.search(j['id'])]
    with ThreadPoolExecutor(int(os.getenv('JOBS', '2'))) as pool:
        sys.exit(int(any(list(pool.map(render, jobs)))))
