"""Import only used approved environment PNGs. Never use promotional previews as game terrain.
Source ZIPs remain in the private work area; no source archive, PSD, demo code,
NPC, music or paid Gothic Plus content is shipped. Atlas edits are deterministic
native-pixel cropping/packing; source images remain unchanged.
"""
from pathlib import Path
from PIL import Image
from hashlib import sha256
import json,shutil
GAME=Path(__file__).resolve().parents[1]
WORK=GAME.parents[1]/'work/environment-integration'
DEST=GAME/'public/art/environments';DEST.mkdir(parents=True,exist_ok=True)
profiles={}
def digest(path):return sha256(path.read_bytes()).hexdigest()
def profile(id,tile,sky,edge,ambient,source,licence):
 p=dict(id=id,available=True,tileSize=tile,sky=sky,edge=edge,ambient=ambient,source=source,licence=licence,cost=0,backgrounds=[],props=[],files={},originals={},derivations=[])
 profiles[id]=p;(DEST/id).mkdir(exist_ok=True);return p
def copy(p,source,name):
 target=DEST/p['id']/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source,target)
 p['files'][name]=digest(target);p['originals'][name]=dict(path=source.relative_to(WORK).as_posix(),sha256=digest(source))
def atlas(p,tiles):
 size=p['tileSize'];out=Image.new('RGBA',(size*3,size))
 for i,(source,box) in enumerate(tiles):
  im=Image.open(source).convert('RGBA');cell=im.crop(box);assert cell.size==(size,size);out.paste(cell,(i*size,0))
  p['derivations'].append(dict(file='terrain.png',frame=i,source=source.relative_to(WORK).as_posix(),sourceSha256=digest(source),crop=box))
 path=DEST/p['id']/'terrain.png';out.save(path);p['files']['terrain.png']=digest(path)
craft=dict(name='CraftPix Freebie Products',url='https://craftpix.net/file-licenses/',commercial=True,modification=True,attributionRequired=False,standaloneRedistribution=False)
cc0=dict(name='CC0 1.0 Universal',url='https://creativecommons.org/publicdomain/zero/1.0/',commercial=True,modification=True,attributionRequired=False)
sw=WORK/'extracted/swamp';p=profile('marsh',32,0x34494e,0xbac876,0xa7d7a7,'https://craftpix.net/freebies/free-swamp-game-tileset-pixel-art/',craft)
copy(p,sw/'2 Background/Background.png','preview.png')
for i,factor in enumerate([0,.10,.22,.38,.52],1):
 name=f'background-{i}.png';copy(p,sw/f'2 Background/Layers/{i}.png',name);p['backgrounds'].append(dict(file=name,factor=factor,scale=2,alpha=1 if i==1 else .7))
atlas(p,[(sw/f'1 Tiles/Tile_0{i}.png',(0,0,32,32)) for i in [1,2,3]])
for name,src,role,scale,alpha in [('tree-1.png','Trees/1.png','tree',1.2,.85),('tree-2.png','Trees/2.png','tree',1.3,.85),('willow.png','Willows/3.png','tree',1.25,.7),('stone.png','Stones/1.png','stone',.7,.95),('ridge.png','Ridges/4.png','stone',.6,.9)]:
 copy(p,sw/f'3 Objects/{src}',name);p['props'].append(dict(file=name,role=role,scale=scale,alpha=alpha))
copy(p,sw/'4 Animated objects/Rune.png','rune.png');p['animation']=dict(file='rune.png',width=16,height=16,frames=4,fps=6)
p['archiveSha256']=digest(WORK/'sources/swamp-original.zip')
goth=WORK/'extracted/gothic/GothicVania-town-files/PNG/environment';p=profile('citadel',16,0x49314b,0xb89991,0xb79ed8,'https://ansimuz.itch.io/gothicvania-town',cc0)
copy(p,goth/'layers/background.png','preview.png')
for name,factor,alpha in [('background',0,1),('middleground',.22,.65)]:
 file=name+'.png';copy(p,goth/f'layers/{file}',file);p['backgrounds'].append(dict(file=file,factor=factor,scale=3,alpha=alpha))
atlas(p,[(goth/f'layers/sliced-tileset/{name}.png',(0,9,16,25)) for name in ['ground','ground-b','ground']])
for name,src,role,scale,alpha in [('church.png','chuch.png','building',1.3,.55),('house.png','house-b.png','building',1.2,.55),('lamp.png','street-lamp.png','lamp',1,.85),('stonework.png','well.png','stone',.75,.85)]:
 copy(p,goth/f'props-sliced/{src}',name);p['props'].append(dict(file=name,role=role,scale=scale,alpha=alpha))
copy(p,goth/'layers/sliced-tileset/wall-b.png','pillar.png');p['props'].append(dict(file='pillar.png',role='pillar',scale=2,alpha=.6))
p['archiveSha256']=digest(WORK/'sources/gothic-original.zip')
sky=WORK/'extracted/skywood'
if not (sky/'PNG/Tileset.png').exists():raise RuntimeError('The exact approved Skywood source archive is required')
p=profile('skywood',32,0x748ca3,0xc8d781,0xa4ddf5,'https://craftpix.net/freebies/free-platformer-game-tileset-pixel-art/',craft)
copy(p,sky/'PNG/Background/x32/Full_bgx32.png','preview.png')
for name,factor,alpha in [('Skyx32',0,1),('Clouds_x32',.08,.8),('Flora1x32',.18,.6),('Flora2x32',.4,.68)]:
 file=name+'.png';copy(p,sky/f'PNG/Background/x32/{file}',file);p['backgrounds'].append(dict(file=file,factor=factor,scale=1.6,alpha=alpha))
atlas(p,[(sky/'PNG/Tileset.png',(x,0,x+32,32)) for x in [192,224,256]])
for name,box,role,scale,alpha in [('tree-1.png',(512,0,608,160),'tree',1.2,.8),('tree-2.png',(448,160,544,320),'tree',1.2,.8),('crystal.png',(1040,128,1088,192),'stone',.7,.9)]:
 source=sky/'PNG/Objects.png';image=Image.open(source).convert('RGBA').crop(box);path=DEST/'skywood'/name;image.save(path);p['files'][name]=digest(path);p['props'].append(dict(file=name,role=role,scale=scale,alpha=alpha));p['derivations'].append(dict(file=name,source=source.relative_to(WORK).as_posix(),sourceSha256=digest(source),crop=box))
copy(p,sky/'PNG/Flying_stone.png','floating-crystal.png');p['animation']=dict(file='floating-crystal.png',width=160,height=128,frames=6,fps=1000/150,scale=.3)
p['animationSource']='TILED_files/aaa.tmx: Flying_stone sequence advances five 32px columns per 150ms, six complete 160x128 frames.'
p['archiveSha256']=digest(WORK/'sources/skywood-original.zip')
for p in profiles.values():
 background=Image.open(DEST/p['id']/p['backgrounds'][-1]['file']).convert('RGBA')
 colors=[background.getpixel((x,background.height-1)) for x in range(background.width)]
 colors=[c for c in colors if c[3]>128]
 rgb=[round(sum(c[i] for c in colors)/len(colors)) for i in range(3)]
 p['horizonColor']=(rgb[0]<<16)|(rgb[1]<<8)|rgb[2]
 for prop in p['props']:
  image=Image.open(DEST/p['id']/prop['file']).convert('RGBA');box=image.getbbox();assert box
  prop['origin']=dict(x=(box[0]+box[2])/2/image.width,y=box[3]/image.height)
manifest=dict(version='0.14.0',scope='Used, approved game assets only; all three themes share the approved geometry.',environments={id:profiles[id] for id in ['skywood','marsh','citadel']})
(DEST/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf8')
print('Prepared approved profiles:',{id:(p['available'],len(p['files'])) for id,p in profiles.items()})
