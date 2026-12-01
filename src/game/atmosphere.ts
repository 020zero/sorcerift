import type Phaser from 'phaser';
import {arenaFor} from './config';
import {noise,polygon,sceneryTexture} from './masonryArt';
import type {MapId} from './maps';

const profiles={
 skywood:{wisps:0xd0b6ff,low:0xa0b9fc,glow:0xa691ed,mote:0xd7b4f3,bank:'#302754',drift:18},
 marsh:{wisps:0x9fc4c8,low:0xabd2bc,glow:0x83c09f,mote:0xb5dc9f,bank:'#243c42',drift:12},
 citadel:{wisps:0xb3aad9,low:0xa8a8d4,glow:0xb292d5,mote:0xcbbdeb,bank:'#29233f',drift:9},
} as const;

// Depths 1.4 and 5.5 sit behind platform caps (7), pickup art (8), Mages (10) and spells (13).
const bands=[
 {x:.28,y:.43,width:.82,height:.19,depth:-6.8,alpha:.39,flow:1.0},
 {x:.76,y:.57,width:.96,height:.22,depth:-3.2,alpha:.43,flow:-1.0},
 {x:.17,y:.72,width:.80,height:.20,depth:1.4,alpha:.36,flow:.85},
 {x:.70,y:.87,width:1.14,height:.18,depth:5.5,alpha:.26,flow:-.7},
] as const;

function gradient(c:CanvasRenderingContext2D,x:number,y:number,r:number,flat:number,opacity:number){
 c.save();
 c.translate(x,y);
 c.scale(1,flat);
 const shade=c.createRadialGradient(0,0,0,0,0,r);
 shade.addColorStop(0,'rgba(233,236,255,'+opacity+')');
 shade.addColorStop(.48,'rgba(226,230,252,'+(opacity*.51)+')');
 shade.addColorStop(1,'rgba(216,224,251,0)');
 c.fillStyle=shade;
 c.fillRect(-r,-r,r*2,r*2);
 c.restore();
}

function horizon(c:CanvasRenderingContext2D,w:number,h:number,map:MapId){
 const base=Math.round(h*.82);
 const bank=profiles[map].bank;
 const line:[number,number][]=[[0,base]];
 for(let x=12;x<w;x+=12){
  line.push([x,base-5-Math.round(Math.sin(x/w*Math.PI)**2*(map==='marsh'?19:13))-Math.round(noise(x*177)*7)]);
 }
 line.push([w,base],[w,h],[0,h]);
 polygon(c,line,bank);
 for(let px=22,i=0;px<w-30;px+=43+Math.floor(noise(i*239+97)*34),i++){
  const hp=16+Math.floor(noise(i*3701+91)*54),y=base-12;
  if(map==='marsh'){
   const crown=y-hp,spread=14+i%3*4,lean=i%2?7:-5;
   polygon(c,[[px-4,y],[px+lean-4,crown+9],[px+lean-9,crown+14],[px-spread,crown+19],[px-spread,crown+12],[px-9,crown+2],[px+8,crown],[px+spread,crown+9],[px+spread,crown+15],[px+lean+4,crown+11],[px+7,y]],bank);
   c.fillStyle=bank;
   c.fillRect(px+lean-9,crown+13,2,20);
   c.fillRect(px+lean+8,crown+13,2,25);
  }else if(map==='citadel'){
   const tw=9+i%3*3,roof=y-hp;
   polygon(c,[[px-tw,y],[px-tw,roof+11],[px-3,roof+11],[px,roof-7],[px+3,roof+9],[px+tw,roof+9],[px+tw,y]],bank);
   c.fillStyle=bank;
   c.fillRect(px+tw,y-12,25,20);
   c.fillRect(px+tw+8,y-18,5,10);
   c.fillRect(px+tw+21,y-19,5,10);
  } else {
   const top=y-hp*.62;
   polygon(c,[[px-12,y],[px-12,top+9],[px-7,top+7],[px-7,top],[px+9,top],[px+8,top+5],[px+5,y]],bank);
   c.fillStyle=bank;
   c.fillRect(px+6,y-10,22,13);
  }
 }
}

export function makeAtmosphere(scene:Phaser.Scene,map:MapId){
 const profile=profiles[map];
 const mistKey=sceneryTexture(scene,'atmosphere:wisp',576,144,(c,w,h)=>{
  gradient(c,w*.20,h*.56,w*.23,.26,.62);
  gradient(c,w*.35,h*.40,w*.23,.21,.62);
  gradient(c,w*.53,h*.54,w*.27,.19,.68);
  gradient(c,w*.73,h*.45,w*.25,.23,.50);
  gradient(c,w*.84,h*.59,w*.15,.20,.30);
 });
 const glowKey=sceneryTexture(scene,'atmosphere:glow',144,100,(c,w,h)=>gradient(c,w/2,h/2,w/2,.67,.88));
 scene.textures.get(mistKey).setFilter(0); // Phaser 3 LINEAR. Only soft atmospheric textures use interpolation.
 scene.textures.get(glowKey).setFilter(0);
 const horizonKey=sceneryTexture(scene,'atmosphere:horizon:'+map,1152,260,(c,w,h)=>horizon(c,w,h,map));
 const distant=scene.add.tileSprite(0,0,2,2,horizonKey).setOrigin(0).setDepth(-4.2).setAlpha(map==='skywood'?.19:map==='marsh'?.30:.34).setTileScale(2);
 const wisps=bands.map((layer,i)=>scene.add.image(0,0,mistKey).setDepth(layer.depth).setTint(i<2?profile.wisps:profile.low));
 const motes=scene.add.graphics().setDepth(5.6);
 const sprays=[{x:1047,y:452,size:160},{x:656,y:489,size:100},{x:1278,y:665,size:122}].map(a=>({
  ...a, image:scene.add.image(0,0,mistKey).setTint(0xb6dbff).setDepth(-6.9),
 }));
 const beacons=arenaFor(map).landmarks
  .filter(l=>['chapel','shrine','cathedral','rune-stone'].includes(l.kind))
  .map(l=>{
   const x=l.x+l.width*.5,y=l.y-l.height+(l.kind==='rune-stone'?100:74);
   return {x,y,image:scene.add.image(x,y,glowKey).setTint(profile.glow).setDepth(2.1).setDisplaySize(145,92)};
  });
 const mobile=scene.scale.width<=900||matchMedia('(pointer: coarse)').matches;
 let reduced=false,adaptive=false,load=0,timer=0,moteCount=0,wispCount=0,lastReduced=false;

 return {
  animate(dt:number,clock:number,light:boolean,sky:Phaser.GameObjects.Image){
   const view=scene.cameras.main.worldView,zoom=scene.cameras.main.zoom;
   const w=scene.scale.width/zoom,h=scene.scale.height/zoom;
   reduced=light;
   load+=(Number(dt>28)-load)*.035;
   adaptive=load>.24;
   if(distant.width!==w || distant.height!==Math.min(220,h*.38))distant.setSize(w,Math.min(220,h*.38));
   distant.setPosition(view.x,view.y+h-distant.height+4);
   distant.tilePositionX=view.x*(map==='skywood'?.17:map==='marsh'?.26:.21);
   wispCount=0;
   for(const [i,band] of bands.entries()){
    const image=wisps[i],visible=light?i===1||i===3:!adaptive||i!==2;
    image.setVisible(visible);
    if(!visible)continue;
    wispCount++;
    const drift=light?0:Math.sin(clock/8500+i*1.8)*profile.drift*(1+i*.41)*band.flow;
    const stagger=Math.sin(view.x/780+i*1.7)*w*.05;
    const strength=map==='marsh'?1.09:map==='citadel'?.92:1;
    image.setPosition(view.x+w*band.x+drift+stagger,view.y+h*band.y)
     .setDisplaySize(w*band.width,h*band.height)
     .setAlpha((light?band.alpha*.57:band.alpha)*strength);
   }
   const sprayCount=light||adaptive?0:mobile?2:3;
   for(const [i,{image,x,y,size}] of sprays.entries()){
    const fx=sky.x+x*sky.scaleX,fy=sky.y+y*sky.scaleY;
    const visible=i<sprayCount&&fx>view.x-140&&fx<view.x+w+140&&fy>view.y-48&&fy<view.y+h+48;
    image.setVisible(visible);
    if(visible)image.setPosition(fx,fy).setDisplaySize(size*sky.scaleX,(29+i*3)*sky.scaleY)
     .setAlpha(.25+Math.sin(clock/1500+i)*.055);
   }
   for(const [i,{image,x,y}] of beacons.entries()){
    const visible=x>view.x-80&&x<view.x+w+80&&y>view.y-80&&y<view.y+h+80;
    image.setVisible(visible);
    if(visible)image.setAlpha((.35)+(light?0:Math.sin(clock/1050+i*2)*.065));
   }
   timer+=dt;
   if(lastReduced!==light || timer>=(mobile||adaptive?66:40)){
    timer=0;
    motes.clear();
    moteCount=light?0:adaptive?3:mobile?7:11;
    const period=w+75;
    for(let i=0;i<moteCount;i++){
     const phase=(i*.61803398875)%1;
     const x=view.x+(((phase*period-view.x*.27+clock*(.003+i%3*.003))%period)+period)%period-37;
     const y=view.y+h*(.24+(i*73%100)*.006)+Math.sin(clock/1600+i*2.4)*13;
     const flash=.46+Math.sin(clock/960+i*3.8)*.20;
     motes.fillStyle(profile.mote,flash).fillRect(Math.round(x),Math.round(y),i%4?2:3,2);
    }
   }
   lastReduced=light;
  },
  destroy(){distant.destroy();motes.destroy();for(const image of wisps)image.destroy();for(const spray of sprays)spray.image.destroy();for(const light of beacons)light.image.destroy();},
  get objectCount(){return 2+wisps.length+sprays.length+beacons.length;},
  get metrics(){return {reduced,adaptive,wisps:wispCount,motes:moteCount,fogX:wisps[1].x,mistAlpha:wisps[1].alpha};},
 };
}

