"""Measure opaque character pixels in every real animation frame, both facings.
The fixed all-pose envelope prevents casting or changing facing from revealing a
head/staff outside a body-sized hiding mask. Original artwork is read only.
"""
from pathlib import Path
from PIL import Image
from hashlib import sha256
import json
G=Path(__file__).resolve().parents[1];roster=json.loads((G/'public/art/mages/manifest.json').read_text());characters={}
for mage in roster['characters']:
 origin=mage['art']['origin'];scale=mage['art']['scale'];frames=[];radius=0;top=0;bottom=0
 for clip in ['idle','run','jump','fall','cast','hurt','death']:
  spec=mage['animations'][clip];p=G/'public'/spec['path'];image=Image.open(p).convert('RGBA')
  for index in range(spec['start'],spec['end']+1):
   box=image.crop((index*spec['width'],0,(index+1)*spec['width'],spec['height'])).getbbox()
   if not box:continue
   bounds=dict(left=(box[0]-origin['x'])*scale,top=(box[1]-origin['y'])*scale,right=(box[2]-origin['x'])*scale,bottom=(box[3]-origin['y'])*scale)
   radius=max(radius,abs(bounds['left']),abs(bounds['right']));top=min(top,bounds['top']);bottom=max(bottom,bounds['bottom'])
   frames.append(dict(clip=clip,index=index,path=spec['path'],sha256=sha256(p.read_bytes()).hexdigest(),**bounds))
 characters[mage['id']]=dict(left=-radius,top=top,right=radius,bottom=bottom,frames=frames)
maximum=dict(left=min(p['left'] for p in characters.values()),top=min(p['top'] for p in characters.values()),right=max(p['right'] for p in characters.values()),bottom=max(p['bottom'] for p in characters.values()))
(G/'src/game/mage-visibility.json').write_text(json.dumps(dict(version='0.15.1',characters=characters,maximum=maximum),indent=2)+'\n',encoding='utf8')
print('Measured complete character envelopes:',{k:{p:v for p,v in a.items() if p!='frames'} for k,a in characters.items()})
