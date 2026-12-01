"""Prepare the four already-reviewed Mage packs offline, without new downloads.

Source PNGs are copied byte-for-byte. Wizard has no independent FX sheets: its
own baked Attack2 spell pixels are extracted non-destructively under CC0.
Originals stay in the historical/private source archive. No art export UI.
"""
from pathlib import Path
from hashlib import sha256
from collections import deque
import json
import shutil
from PIL import Image

GAME = Path(__file__).resolve().parents[1]
REVIEW = GAME/'archive/ranger-brawler-v0.10.0/public/art/review'
DEST = GAME/'public/art/mages'
DEST.mkdir(parents=True, exist_ok=True)
review = json.loads((REVIEW/'manifest.json').read_text())['candidates']

def clip(file, width, height, start, end, fps, loop=False):
    return dict(file=file,width=width,height=height,start=start,end=end,fps=fps,loop=loop)

def craft(id, name, spell, idle, jump, hurt, death, cast, cast_frames, cast_fps, release, effect, effect_height, travel_end, impact_start, impact_end, origin_x, cast_point):
    projectile = 'Charge_2.png' if id=='wanderer' else effect
    return dict(id=id,name=name,spellName=spell,creator='CraftPix',art=dict(width=128,height=128,origin=dict(x=origin_x,y=128),scale=1),
                castOffset=dict(x=cast_point[0]-origin_x,y=cast_point[1]-128),releaseFrame=release,
                animations=dict(idle=clip('Idle.png',128,128,0,idle-1,6,True),run=clip('Run.png',128,128,0,7,12,True),
                 jump=clip('Jump.png',128,128,2,4,12),fall=clip('Jump.png',128,128,5,6,8,True),
                 cast=clip(cast,128,128,0,cast_frames-1,cast_fps),hurt=clip('Hurt.png',128,128,0,hurt-1,12),death=clip('Dead.png',128,128,0,death-1,10),
                 projectile=clip(projectile,64,128 if id=='wanderer' else effect_height,1 if id=='wanderer' else 0,5 if id=='wanderer' else travel_end,12,True),
                 impact=clip(effect,64,effect_height,impact_start,impact_end,12)),
                missing=['No dedicated fall sheet: descending Jump cells 5–6 are used.','No respawn sheet: returns to Idle.'])

profiles = [
 craft('wanderer','Wanderer','Arcane Arrow',8,8,4,4,'Magic_arrow.png',6,12,3,'Charge_1.png',128,4,5,8,64,(80,93)),
 craft('fire','Fire','Fireball',7,9,3,6,'Fireball.png',8,16,5,'Charge.png',64,4,5,11,50,(89,95)),
 craft('lightning','Lightning','Lightning Bolt',7,8,3,5,'Light_ball.png',7,14,3,'Charge.png',64,4,5,8,50,(76,94)),
 dict(id='wizard',name='Wizard',spellName='Arcane Comet',creator='LuizMelo',art=dict(width=231,height=190,origin=dict(x=110,y=141),scale=.75),
      castOffset=dict(x=(176-110)*.75,y=(83-141)*.75),releaseFrame=5,
      animations=dict(idle=clip('Idle.png',231,190,0,5,6,True),run=clip('Run.png',231,190,0,7,12,True),
       jump=clip('Jump.png',231,190,0,1,8),fall=clip('Fall.png',231,190,0,1,8,True),
       cast=clip('Attack2.png',231,190,0,7,16),hurt=clip('Hit.png',231,190,0,3,12),death=clip('Death.png',231,190,0,6,10),
       projectile=clip('derived/SpellProjectile.png',96,96,0,2,12,True),impact=clip('derived/SpellImpact.png',96,96,0,2,12)),
      missing=['No independent projectile/impact in the source pack: its own Attack2 spell pixels are extracted under CC0.','No respawn sheet: returns to Idle.']),
]

def spell_mask(cell, minimum_x):
    colors={(255,255,255,255),(151,110,255,255),(113,74,212,255)}
    out=Image.new('RGBA',cell.size)
    for y in range(112):
        for x in range(minimum_x,231):
            pixel=cell.getpixel((x,y))
            if pixel in colors:out.putpixel((x,y),pixel)
    return out

def largest_component(mask):
    seen=set();largest=[]
    for y in range(mask.height):
        for x in range(mask.width):
            if (x,y) in seen or not mask.getpixel((x,y))[3]:continue
            queue=deque([(x,y)]);seen.add((x,y));points=[]
            while queue:
                p=queue.popleft();points.append(p)
                for n in [(p[0]-1,p[1]),(p[0]+1,p[1]),(p[0],p[1]-1),(p[0],p[1]+1)]:
                    if 0<=n[0]<mask.width and 0<=n[1]<mask.height and n not in seen and mask.getpixel(n)[3]:seen.add(n);queue.append(n)
            if len(points)>len(largest):largest=points
    out=Image.new('RGBA',mask.size)
    for p in largest:out.putpixel(p,mask.getpixel(p))
    return out

for profile in profiles:
    id=profile['id'];source_id='cc0-wizard' if id=='wizard' else id
    source=REVIEW/source_id
    original=next(value for value in review if value['id']==source_id)
    profile.update(licence=original['licence'],sourcePage=original['sourcePage'],downloadPage=original['downloadPage'],pack=original['pack'],health=100,cost=0,body=dict(width=28,height=60))
    dest=DEST/id;dest.mkdir(parents=True,exist_ok=True)
    if id=='wizard':
        (dest/'derived').mkdir(exist_ok=True)
        sheet=Image.open(source/'Attack2.png').convert('RGBA')
        for kind,frames in [('SpellProjectile',[3,4,5]),('SpellImpact',[5,6,7])]:
            output=Image.new('RGBA',(96*3,96))
            for i,frame in enumerate(frames):
                cell=sheet.crop((frame*231,0,(frame+1)*231,190))
                mask=spell_mask(cell,155 if kind=='SpellProjectile' else 160)
                if kind=='SpellProjectile':mask=largest_component(mask)
                bbox=mask.getbbox();assert bbox
                pixels=mask.crop(bbox)
                # Pure translation onto a stable effect pivot; no resizing,
                # interpolation, new colors, character/staff pixels or painting.
                assert pixels.width<=96 and pixels.height<=96
                output.paste(pixels,(i*96+(96-pixels.width)//2,(96-pixels.height)//2))
            output.save(dest/'derived'/f'{kind}.png')
        profile['derivedEffects']=dict(source='Attack2.png',sourceSha256=sha256((source/'Attack2.png').read_bytes()).hexdigest(),
             projectileFrames=[3,4,5],impactFrames=[5,6,7],recipe='RGBA spell-color mask; x>=155 travel / x>=160 impact, y<112. Largest connected spell component for travel; all masked dissipating pixels for impact. Centered without resampling in 96x96 cells.',
             colors=[[255,255,255,255],[151,110,255,255],[113,74,212,255]])
    files={}
    for state,spec in profile['animations'].items():
        path=dest/spec['file']
        if not spec['file'].startswith('derived/'):
            source_file=source/spec['file']
            if id=='wanderer' and spec['file']=='Charge_2.png':source_file=GAME/'archive/wanderer-v0.11.0/public/art/mage/Charge_2.png'
            shutil.copyfile(source_file,path)
        image=Image.open(path).convert('RGBA');w,h=image.size
        assert w%spec['width']==0 and h==spec['height'] and spec['end']<w//spec['width']
        assert image.getchannel('A').getextrema()==(0,255)
        spec.update(path=f'art/mages/{id}/{spec["file"]}',sheetFrames=w//spec['width'])
        if state in ['projectile','impact']:
            spec['origins']={}
            for frame in range(spec['start'],spec['end']+1):
                bbox=image.crop((frame*spec['width'],0,(frame+1)*spec['width'],h)).getbbox();assert bbox
                spec['origins'][str(frame)]=dict(x=(bbox[0]+bbox[2])/2/spec['width'],y=(bbox[1]+bbox[3])/2/h)
        files[spec['file']]=sha256(path.read_bytes()).hexdigest()
    profile['files']=files
    (dest/'manifest.json').write_text(json.dumps(profile,indent=2)+'\n',encoding='utf8')

(DEST/'manifest.json').write_text(json.dumps(dict(schemaVersion=1,verifiedOn='2026-11-16',cost=0,
 note='Four playable Mages, shared temporary Practice balance; no abilities. Source pixels preserved; Wizard FX derived from its own CC0 cast.',characters=profiles),indent=2)+'\n',encoding='utf8')
print('Prepared four reviewed Mage profiles and their own effects. Original art remains intact; no network or paid assets.')
