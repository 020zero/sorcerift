import json,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]; path=root/'src/game/arena-layout.json'
def arena(name,floor):return {'name':name,'floorY':floor,'platforms':[],'spawns':[],'pickups':[],'landmarks':[]}
def add(a,id,x,y,w,h=32,material='stone',route='upper',name=None):a['platforms'].append(dict(id=id,name=name or id,x=x,y=y,width=w,height=h,route=route,material=material,kind='bridge' if material=='wood' else 'island' if route=='main' else 'ledge'))
def spawn(a,id,x):
 p=next(p for p in a['platforms'] if p['id']==id);a['spawns'].append(dict(x=x,y=p['y'],platformId=id))
def pack(a,id,x):
 p=next(p for p in a['platforms'] if p['id']==id);a['pickups'].append(dict(x=x-20,y=p['y']-40,width=40,height=40,platformId=id))
def skywood():
 a=arena('Arcane Skywood',1120)
 for id,x,w in [('W0',128,896),('WB',1152,384),('C0',1536,1536),('EB',3072,384),('E0',3584,896)]:add(a,id,x,1120,w,80 if id=='C0' else 96 if id in ['W0','E0'] else 32,route='main')
 for id,x,w in [('CL',1152,1152),('CR',2304,1152)]:add(a,id,x,1440,w,64,route='lower')
 add(a,'WL',1024,1280,128);add(a,'EL',3456,1280,128)
 for id,x,y,w in [('WG',384,992,384),('WR',576,864,384),('WT',384,736,384),('WU',960,864,384),('WM',1344,864,320),('WS',1664,736,256),('CH',1920,608,768),('CM',1920,864,768),('ES',2688,736,384),('EM',2944,864,320),('ER',3264,864,960),('EG',3712,992,384)]:add(a,id,x,y,w,48 if id=='CH' else 32,material='floating' if id=='CH' else 'stone')
 for id,x in [('W0',256),('E0',4352),('WR',800),('ER',3904),('CL',1536),('CR',3072)]:spawn(a,id,x)
 for id,x in [('C0',2304),('WU',1120),('CR',2816)]:pack(a,id,x)
 a['landmarks']=[dict(kind='tower',x=400,y=1120,width=544,height=512,name='Collapsed watchtower'),dict(kind='chapel',x=1920,y=608,width=768,height=288,name='Floating chapel'),dict(kind='battlement',x=3264,y=864,width=960,height=192,name='East battlements'),dict(kind='arcade',x=1536,y=1120,width=1536,height=320,name='Royal undercroft')];return a
def marsh():
 a=arena('Rune Marsh',1248)
 add(a,'W0',128,1184,1216,128,'earth','main');add(a,'C0',1472,1248,1664,96,'earth','main');add(a,'E0',3264,1184,1216,128,'earth','main')
 add(a,'CL',1152,1568,1088,64,'root','lower');add(a,'CR',2240,1568,1216,64,'root','lower');add(a,'WL',1344,1408,128,32,'root');add(a,'EL',3136,1408,128,32,'root')
 for id,x,y,w,mat in [('WG',640,1056,576,'root'),('WR',832,928,512,'wood'),('WM',1216,800,512,'root'),('UB',1728,800,448,'wood'),('SH',2176,800,576,'stone'),('EM',2816,800,384,'root'),('ER',3200,928,512,'wood'),('EG',3392,1056,576,'stone'),('CS',1600,1120,384,'root'),('RS',1984,1120,640,'stone'),('CE',2624,1120,256,'root'),('CB',1856,928,640,'root'),('FB',1472,672,320,'root')]:add(a,id,x,y,w,32,mat)
 for id,x in [('W0',256),('E0',4352),('WR',1056),('ER',3488),('CL',1664),('CR',2944)]:spawn(a,id,x)
 for id,x in [('C0',2304),('WR',1184),('CR',2464)]:pack(a,id,x)
 a['landmarks']=[dict(kind='ancient-tree',x=640,y=1184,width=960,height=640,name='Elder roots'),dict(kind='rune-stone',x=2080,y=1248,width=320,height=192,name='Ancient rune clearing'),dict(kind='shrine',x=3392,y=1184,width=704,height=416,name='Moss shrine'),dict(kind='root-tunnel',x=1472,y=1248,width=1664,height=320,name='Root hollow')];return a
def citadel():
 a=arena('Gothic Citadel',1152)
 for id,x,w in [('W0',128,1024),('C0',1280,2048),('E0',3456,1024)]:add(a,id,x,1152,w,96,route='main')
 add(a,'CL',896,1472,1408,64,'crypt','lower');add(a,'CR',2304,1472,1408,64,'crypt','lower');add(a,'WL',1152,1312,128);add(a,'EL',3328,1312,128)
 for id,x,y,w in [('WG',384,1024,512),('WR',576,896,512),('WT',384,768,512),('WB',1088,896,448),('BT',1536,896,1024),('EB',2560,896,640),('RH',2816,768,640),('EG',3712,1024,512),('ER',3456,896,512),('RT',3104,1024,352),('UC',1536,768,384),('CH',1792,640,768),('UR',2560,768,256)]:add(a,id,x,y,w,48 if id=='CH' else 32)
 for id,x in [('W0',256),('E0',4352),('WR',1024),('ER',3776),('CL',1536),('CR',3072)]:spawn(a,id,x)
 for id,x in [('C0',2304),('WR',896),('CR',2816)]:pack(a,id,x)
 a['landmarks']=[dict(kind='gothic-tower',x=384,y=1152,width=704,height=576,name='Broken west tower'),dict(kind='cathedral',x=2816,y=1152,width=1152,height=512,name='Cathedral hall'),dict(kind='crypt',x=1280,y=1152,width=2048,height=320,name='Lower crypt'),dict(kind='battlement',x=1536,y=896,width=1664,height=192,name='Defensive battlements')];return a
v=json.loads(path.read_text(encoding='utf-8'))
if 'maps' not in v:
 old={k:v[k] for k in ['platforms','spawns']};v['maps']={m:dict(name=m,floorY=1024,**old,pickups=[dict(x=1900,y=984,width=40,height=40)],landmarks=[]) for m in ['skywood','marsh','citadel']}
v['version']=2;v['world']={'width':4608,'height':1792,'gravity':1450};m=sys.argv[1];v['maps'][m]=globals()[m]();v['platforms']=v['maps']['skywood']['platforms'];v['spawns']=v['maps']['skywood']['spawns'];v['healthPack']=v['maps']['skywood']['pickups'][0];v['target']={'x':2376,'y':1060,'width':48,'height':54};v['minimumLandingWidth']=128;v['status']='Phase 10 map-aware connected arenas';path.write_text(json.dumps(v,indent=2)+'\n',encoding='utf-8');print('Authored',m,len(v['maps'][m]['platforms']),'surfaces /',len(v['maps'][m]['spawns']),'spawns')
