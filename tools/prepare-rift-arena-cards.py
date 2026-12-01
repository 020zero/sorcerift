"""Refresh gallery previews from real gameplay captures; preserve prior originals."""
from pathlib import Path
from PIL import Image
import json,hashlib,shutil
ROOT=Path(__file__).resolve().parents[1]
CAPTURES=(ROOT/'../../work/arena-theme/arena-captures').resolve()
ARCHIVE=ROOT/'archive/ui/arenas';HISTORY=ARCHIVE/'before-rift-2026-11-24'
DEST=ROOT/'public/art/ui/arena-cards';HISTORY.mkdir(parents=True,exist_ok=True)
hashfile=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
for name in ['skywood.png','marsh.png','citadel.png','provenance.json']:
 if (ARCHIVE/name).exists() and not (HISTORY/name).exists():shutil.copyfile(ARCHIVE/name,HISTORY/name)
records=json.loads((CAPTURES/'capture-record.json').read_text(encoding='utf-8'))
for r in records:
 source=CAPTURES/(r['id']+'.png');image=Image.open(source).convert('RGB');output=DEST/(r['id']+'.webp')
 assert image.size==(1000,850)
 image.save(output,lossless=True,quality=100,method=6)
 assert image.tobytes()==Image.open(output).convert('RGB').tobytes()
 shutil.copyfile(source,ARCHIVE/source.name)
 r.update(originalSha256=hashfile(source),previewSha256=hashfile(output),previewFile=str(output.relative_to(ROOT)).replace('\\','/'),source='Actual Practice canvas with the 24 November moonlit-rift artwork; HUD hidden only for capture')
(ARCHIVE/'provenance.json').write_text(json.dumps({'origin':'Actual running Practice screenshots of the moonlit-rift theme. Generated environment and retained original-asset rights are recorded in ASSETS.md. Earlier captures are preserved in before-rift-2026-11-24/.','captures':records},indent=2),encoding='utf-8')
print('Refreshed three actual-game gallery cards; previous captures preserved.')
