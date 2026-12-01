"""Prepare used tactical art from the already licensed local original packs.
No downloads or generated paintings. Native crops/tiles and transparent trim only.
C uses existing Swamp foliage with a runtime muted tint; its masonry/crates are CC0.
"""
from pathlib import Path
from PIL import Image
from hashlib import sha256
import json
G=Path(__file__).resolve().parents[1]; W=G.parents[1]/'work/environment-integration';D=G/'public/art/tactics';D.mkdir(exist_ok=True)
assets={};craft={'name':'CraftPix Freebie Products','url':'https://craftpix.net/file-licenses/','commercial':True,'modification':True,'standaloneRedistribution':False};cc0={'name':'CC0 1.0 Universal','url':'https://creativecommons.org/publicdomain/zero/1.0/','commercial':True,'modification':True}
def sha(p):return sha256(p.read_bytes()).hexdigest()
def shape(im):
 # Conservative native alpha bands follow visible stone/wood, including slopes.
 rows=[];a=im.getchannel('A');step=2
 for y in range(0,im.height,step):
  h=min(step,im.height-y);solid=[x for x in range(im.width) if all(a.getpixel((x,yy))>=200 for yy in range(y,y+h))];runs=[]
  for x in solid:
   if runs and x==runs[-1][1]+1:runs[-1][1]=x
   else:runs.append([x,x])
  for left,right in runs:
   if right-left<1:continue
   previous=next((r for r in rows if r['x']==left and r['width']==right-left+1 and r['y']+r['height']==y),None)
   if previous:previous['height']+=h
   else:rows.append(dict(x=left,y=y,width=right-left+1,height=h))
 return rows

def add(key,source,kind,crop=None,tiles=None):
 original=Image.open(source).convert('RGBA')
 if tiles:
  im=Image.new('RGBA',(tiles['width'],tiles['height']))
  for x,y,box in tiles['cells']:im.paste(original.crop(box),(x,y))
 else:im=original.crop(crop) if crop else original.copy()
 trim=im.getbbox();assert trim;im=im.crop(trim);filename=key+'.png';im.save(D/filename)
 is_gothic='gothic' in str(source);assets[key]=dict(file=filename,width=im.width,height=im.height,sha256=sha(D/filename),kind=kind,parts=shape(im) if kind=='cover' else [],source=dict(path=source.relative_to(W).as_posix(),sha256=sha(source),url='https://ansimuz.itch.io/gothicvania-town' if is_gothic else ('https://craftpix.net/freebies/free-swamp-game-tileset-pixel-art/' if 'swamp' in str(source) else 'https://craftpix.net/freebies/free-platformer-game-tileset-pixel-art/')),licence=cc0 if is_gothic else craft,crop=crop,tiles=tiles,trim=trim)
 return key
sky=W/'extracted/skywood/PNG';sw=W/'extracted/swamp/3 Objects';goth=W/'extracted/gothic/GothicVania-town-files/PNG/environment'
for name,box in [('small',(736,144,784,176)),('dense',(672,256,736,320)),('leafy',(736,256,800,320))]:add('skywood-bush-'+name,sky/'Objects.png','bush',box)
for name,n in [('small',1),('dense',5),('leafy',6)]:add('marsh-bush-'+name,sw/f'Bushes/{n}.png','bush')
def stone_tiles(width,height,boxes):
 return dict(width=width,height=height,cells=[(x,y,boxes[(x//32+y//32)%len(boxes)][:2]+(boxes[(x//32+y//32)%len(boxes)][0]+min(32,width-x),boxes[(x//32+y//32)%len(boxes)][1]+min(32,height-y))) for y in range(0,height,32) for x in range(0,width,32)])
boxes=[(32,96),(96,96),(128,96),(192,224)]
for name,width,height in [('wall',64,64),('pillar',32,80),('low-wall',64,32)]:add('skywood-'+name,sky/'Tileset.png','cover',tiles=stone_tiles(width,height,boxes))
for name,path in [('stone','Stones/1.png'),('pillar','Stones/2.png'),('log','Ridges/3.png')]:add('marsh-'+name,sw/path,'cover')
add('citadel-crate',goth/'props-sliced/crate.png','cover')
add('citadel-wall',goth/'layers/sliced-tileset/wall-b.png','cover',tiles={'width':32,'height':32,'cells':[(x,y,(0,0,16,16)) for y in [0,16] for x in [0,16]]})
add('citadel-pillar',goth/'layers/sliced-tileset/wall-b.png','cover',tiles={'width':16,'height':40,'cells':[(0,y,(0,0,16,min(16,40-y))) for y in [0,16,32]]})
(D/'manifest.json').write_text(json.dumps(dict(version='0.15.1',cost=0,assets=assets),indent=2)+'\n',encoding='utf8')
platforms=json.loads((G/'src/game/arena-layout.json').read_text())['platforms'];P={p['id']:p for p in platforms}
profiles={'skywood':{'bush':'skywood','scales':[1.3,1.3,1.35],'covers':[('skywood-wall',1),('skywood-wall',.75),('skywood-pillar',1),('skywood-low-wall',1)]},'marsh':{'bush':'marsh','scales':[1.5,1.65,2.2],'covers':[('marsh-stone',1),('marsh-stone',.8),('marsh-pillar',1),('marsh-log',.75)]},'citadel':{'bush':'marsh','scales':[1.5,1.65,2.2],'covers':[('citadel-crate',1.7),('citadel-wall',1.5),('citadel-pillar',2),('citadel-crate',.85)]}}
layouts={}
for mapid,profile in profiles.items():
 bushes=[];covers=[]
 for pair,(pid,cx,variant) in enumerate([('W0',288,'small'),('W0',784,'leafy'),('C0',1632,'dense'),('WG',1296,'dense'),('WL',1376,'leafy'),('CR',1776,'small'),('WS',320,'leafy')]):
  if pair not in [0,1,3,6]:continue
  for side in [0,1]:
   mirror={'W0':'E0','WG':'EG','WL':'EL','CR':'CR','C0':'C0','WS':'ES'};floor=P[mirror[pid] if side else pid];x=3840-cx if side else cx
   specs=[(variant,0,profile['scales'][['small','dense','leafy'].index(variant)])]
   if variant!='small':specs+=[('small',-36 if not side else 36,profile['scales'][0]),('dense',28 if not side else -28,profile['scales'][1]*.72)]
   sprites=[]
   for n,(v,dx,scale) in enumerate(specs):sprites.append(dict(asset=profile['bush']+'-bush-'+v,x=x+dx,y=floor['y'],scale=scale,flip=bool(side^(n%2)),front=n==0))
   height=assets[sprites[0]['asset']]['height']*sprites[0]['scale'];width=assets[sprites[0]['asset']]['width']*sprites[0]['scale']
   sprites=sprites[:1]
   hiding=False
   zone=dict(x=x-36,y=floor['y']-12,width=72,height=14) if hiding else dict(x=x-width*.42,y=floor['y']-height*.9,width=width*.84,height=height*.9)
   canopy=dict(x=x-100,y=floor['y']-86,width=200,height=88) if hiding else None
   bushes.append(dict(id=f'bush-{pair}-{side}',platformId=floor['id'],variant=variant,hiding=hiding,canopy=canopy,sprites=sprites,zone=zone,tint=0xb8afb8 if mapid=='citadel' else 0xffffff))
 for pair,(pid,cx) in enumerate([('W0',416),('C0',1552),('WG',1168),('CL',1696)]):
  asset,scale=profile['covers'][pair];a=assets[asset]
  for side in [0,1]:
   floor=P[{'W0':'E0','C0':'C0','WG':'EG','CL':'CL'}[pid] if side else pid];x=3840-cx if side else cx;left=x-a['width']*scale/2;top=floor['y']-a['height']*scale;id=f'cover-{pair}-{side}'
   parts=[dict(x=left+(a['width']-p['x']-p['width'] if side else p['x'])*scale,y=top+p['y']*scale,width=p['width']*scale,height=p['height']*scale,coverId=id) for p in a['parts']]
   covers.append(dict(id=id,platformId=floor['id'],asset=asset,x=left,y=top,width=a['width']*scale,height=a['height']*scale,scale=scale,flip=bool(side),parts=parts))
 layouts[mapid]=dict(bushes=bushes,covers=covers)
(G/'src/game/tactical-layout.json').write_text(json.dumps(dict(version='0.15.1',maps=layouts),indent=2)+'\n',encoding='utf8')
print('Prepared',len(assets),'licensed native tactical PNGs;', {id:(len(p['bushes']),len(p['covers']),sum(len(c['parts']) for c in p['covers'])) for id,p in layouts.items()})
