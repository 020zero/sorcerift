import json,sys
from pathlib import Path
r=Path(__file__).resolve().parents[1]; old=json.loads((r/'archive/arenas/before-phase10/tactical-layout.json').read_text(encoding='utf-8')); data=json.loads((r/'src/game/tactical-layout.json').read_text(encoding='utf-8')); arenas=json.loads((r/'src/game/arena-layout.json').read_text(encoding='utf-8'));m=sys.argv[1];platforms={p['id']:p for p in arenas['maps'][m]['platforms']}
placements={'skywood':{'W0':304,'E0':4240,'WG':448,'EG':3904,'CL':1920,'CR':2640,'WR':848,'ER':4048},'marsh':{'W0':384,'E0':4224,'WG':704,'EG':3840,'CL':1920,'CR':2688,'WR':960,'ER':3328},'citadel':{'W0':304,'E0':4240,'WG':448,'EG':4096,'CL':1856,'CR':2752,'WR':928,'ER':3872}}
section=old['maps'][m]
for i,c in enumerate(section['covers']):
 c['platformId']=['W0','E0','WR','ER','WG','EG','CL','CR'][i]
 if m=='skywood' and i==5:c['platformId']='ER'
 p=platforms[c['platformId']];x=3696 if m=='skywood' and i==5 else placements[m][c['platformId']];y=p['y']-c['height'];dx=x-c['x'];dy=y-c['y'];c['x']=x;c['y']=y
 for part in c['parts']:part['x']+=dx;part['y']+=dy
for i,b in enumerate(section['bushes']):
 b['platformId']=['W0','E0','WG','EG','WR','ER','CL','CR'][i]
 p=platforms[b['platformId']];x=p['x']+p['width']*(.28 if i%2==0 else .72);b['hiding']=False;b['canopy']=None;b['zone']={'x':x-28,'y':p['y']-20,'width':56,'height':20}
 b['sprites']=b['sprites'][:1];b['sprites'][0]['x']=x;b['sprites'][0]['y']=p['y']
data['maps'][m]=section;(r/'src/game/tactical-layout.json').write_text(json.dumps(data,indent=2)+'\n',encoding='utf-8');print('Repositioned native cover and sparse decorative plants:',m)
