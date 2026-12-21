import {instrumentMods,STEMS} from './stems.js?v=060';
import {clamp,DEFAULT_DISPLAY,panelGridDimensions} from './core.js?v=060';
const tau=Math.PI*2;
const hex=(h,a=1)=>{const n=parseInt(h.slice(1),16);return 'rgba('+[(n>>16)&255,(n>>8)&255,n&255,clamp(a,0,1)].join(',')+')';};
const hash=s=>[...s].reduce((a,c)=>(a*31+c.charCodeAt(0))|0,0)>>>0;
function random(seed){return()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};}
function path(g,n,fn){g.beginPath();for(let i=0;i<=n;i++){let [x,y]=fn(i/n,i);i?g.lineTo(x,y):g.moveTo(x,y);}}
function glow(g,x,y,r,color,alpha){let gr=g.createRadialGradient(x,y,0,x,y,Math.max(1,r));gr.addColorStop(0,hex(color,alpha));gr.addColorStop(.35,hex(color,alpha*.35));gr.addColorStop(1,hex(color,0));g.fillStyle=gr;g.fillRect(x-r,y-r,r*2,r*2);}
function stroke(g,color,alpha,width){g.strokeStyle=hex(color,alpha);g.lineWidth=width;g.stroke();}
// Adapted from the MIT-licensed stage-backdrop thermal and haze shaders.
// CPU value-noise fallback retains the visual language without requiring WebGL.
const mix=(a,b,t)=>a+(b-a)*t;
const fract=x=>x-Math.floor(x);
const smoothstep=(a,b,v)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);};
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);
const noiseGrid=new Float32Array(256*256);
for(let y=0;y<256;y++)for(let x=0;x<256;x++){let a=fract(x*123.34),b=fract(y*456.21),d=a*(a+45.32)+b*(b+45.32);noiseGrid[y*256+x]=fract((a+d)*(b+d));}
function valueNoise(x,y){
 const i=Math.floor(x),j=Math.floor(y),u=x-i,v=y-j,a=i&255,b=j&255,c=(i+1)&255,d=(j+1)&255;
 return mix(mix(noiseGrid[b*256+a],noiseGrid[b*256+c],u*u*(3-2*u)),mix(noiseGrid[d*256+a],noiseGrid[d*256+c],u*u*(3-2*u)),v*v*(3-2*v));
}
function fbm(x,y){let sum=0,amp=.5;for(let k=0;k<5;k++){sum+=amp*valueNoise(x,y);const nx=1.6*x-1.2*y;y=1.2*x+1.6*y;x=nx;amp*=.5;}return sum;}
const heatLUT=Array.from({length:512},(_,i)=>{
 const t=i/511,stops=[[0,.02,0,.25],[.18,0,.25,1],[.36,0,.95,.85],[.52,.35,1,.1],[.68,1,.9,0],[.84,1,.12,.08],[1,1,.35,.85]];
 let j=1;while(j<stops.length-1&&t>stops[j][0])j++;
 const l=stops[j-1],r=stops[j],u=smoothstep(j===6?.86:l[0],r[0],t);return [mix(l[1],r[1],u),mix(l[2],r[2],u),mix(l[3],r[3],u)];
});
function drawAtmospheric(renderer,s,g,w,h,clock,f,mod,brightness){
 const thermal=s.style==='thermal',bandStyle=['noir','ink','dusk'].includes(s.style),key=s.style+':'+s.primary+':'+s.accent;
 const now=globalThis.performance?.now()??Date.now();
 let cache=renderer.fieldCache;
 if(!cache){const c=document.createElement('canvas');c.width=144;c.height=81;const q=c.getContext('2d',{alpha:false});cache=renderer.fieldCache={canvas:c,ctx:q,frame:q.createImageData(c.width,c.height),key:null,time:-Infinity};}
 const {canvas,ctx,frame}=cache;
 if(cache.key!==key||now-cache.time>=32||Math.abs(clock-(cache.clock??clock))>.24){
  const W=canvas.width,H=canvas.height,pix=frame.data,p=rgb(s.primary),a=rgb(s.accent),third=a.map((v,i)=>mix(v,p[i],.25)*.6),bg=[.024,.028,.055];
  const t=clock*.7,energy=clamp(f.rms*s.reactivity+mod.Brightness*.25,0,1),kick=clamp(f.low*s.reactivity+f.beat*.25,0,1);
  const dens=clamp(.55+mod.Particles*.12+(s.variation-.4)*.18,.25,.88),intensity=clamp(brightness*(.82+energy*.18),.72,1.16);
  const lights=Array.from({length:3},(_,i)=>[Math.sin(clock*.11+i*2.1)*.55,Math.cos(clock*.09+i*1.7)*.22+.04,[p,a,third][i]]);
  let i=0;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
   const px=(x+.5-W/2)/H,py=(H/2-y-.5)/H;let r,b,gr;
   if(thermal){
    const qx=px/1.1,qy=py/1.1,wx=fbm(qx*1.8+t*.18,qy*1.8+t*.18),wy=fbm(qx*1.8+6-t*.15,qy*1.8+2-t*.15);
    const n=fbm(qx*1.2+wx*1.6,qy*1.2+wy*1.6),v=smoothstep(.2-.2*dens,.45,n)*(.75+.35*energy)*(1+.35*kick);
    const c=heatLUT[Math.round(clamp(n*2.1-.4+.15*Math.sin(t*.5),0,1)*511)],shade=1-.26*Math.exp(-Math.abs(fract(py/.25*4)-.5)*50);
    const op=clamp(v,0,1),gain=shade*intensity;
    r=mix(bg[0],c[0],op)*gain;gr=mix(bg[1],c[1],op)*gain;b=mix(bg[2],c[2],op)*gain;
   }else if(bandStyle){
    const n=fbm(px*(s.style==='ink'?3:2.4)+clock*.05,py*2.6-clock*.035);
    const v=fbm(px*3.1+1.8*n,py*3.1+1.8*n+clock*.035);
    const edge=px*px*.52+py*py*1.4,grain=(noiseGrid[((y*19+Math.floor(clock*8))&255)*256+((x*37)&255)]-.5)*.10;
    let amount;
    if(s.style==='noir')amount=smoothstep(.29,.7,v+.10*Math.sin(px*4+clock*.2))*.79+grain;
    else if(s.style==='ink')amount=smoothstep(.36,.57,v+.045*Math.sin(px*8+py*3+clock*.12))*.81+grain*.65;
    else amount=smoothstep(.19,.75,n+.17*Math.sin(px*2-clock*.12))*.7+grain*.35;
    const k=clamp(amount*(.8+energy*.34)*(1-.27*edge),0,.92),shade=(.55+intensity*.42);
    r=mix(p[0]*.26,a[0],k)*shade;gr=mix(p[1]*.26,a[1],k)*shade;b=mix(p[2]*.26,a[2],k)*shade;
   }else{
    r=bg[0]*.5;gr=bg[1]*.5;b=bg[2]*.5;
    for(const [lx,ly,c] of lights){const d=((px-lx)*.75)**2+(py-ly)**2,k=Math.exp(-d*5)*(.55+.35*energy);r+=c[0]*k;gr+=c[1]*k;b+=c[2]*k;}
    const shaft=(.5+.5*Math.sin(px*4+clock*.2+Math.sin(px*2.3-clock*.13)*2))**8*smoothstep(-.7,.5,py)*.22*(.4+energy);
    r+=mix(a[0],1,.35)*shaft;gr+=mix(a[1],1,.35)*shaft;b+=mix(a[2],1,.35)*shaft;
    const n=(.88+.24*fbm(px*1.6+clock*.04,py*1.6))*intensity*.78;r*=n;gr*=n;b*=n;
   }
   pix[i++]=Math.round(clamp(r,0,1)*255);pix[i++]=Math.round(clamp(gr,0,1)*255);pix[i++]=Math.round(clamp(b,0,1)*255);pix[i++]=255;
  }
  ctx.putImageData(frame,0,0);cache.time=now;cache.clock=clock;cache.key=key;
 }
 g.save();g.globalCompositeOperation='source-over';g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';g.drawImage(canvas,-w/2,-h/2,w,h);g.restore();
}

export class VisualRenderer{
 constructor(canvas){this.canvas=canvas;this.ctx=canvas.getContext('2d',{alpha:false});this.media=null;this.assetURL=null;this.smooth={low:0,mid:0,high:0,rms:0,beat:0};this.ledCache=null;this.smoothStems=Object.fromEntries(STEMS.map(k=>[k,0]));}
 setAsset(asset){if((asset?.url||null)===this.assetURL)return;this.assetURL=asset?.url||null;if(this.media?.tagName==='VIDEO'){this.media.pause();this.media.removeAttribute('src');this.media.load();}this.media=null;if(!this.assetURL)return;if(asset.type==='video'){let v=document.createElement('video');v.src=asset.url;v.muted=true;v.loop=true;v.playsInline=true;v.autoplay=true;v.play().catch(()=>{});this.media=v;}else{let im=new Image();im.src=asset.url;this.media=im;}}
 led(g,w,h,display){
  if(!display?.led||!display.strength)return;
  const pitch=Math.max(3,Math.round(display.pitch*w/960)),key=pitch+':'+w;
  if(this.ledCache?.key!==key){
   const tile=document.createElement('canvas');tile.width=tile.height=pitch;const q=tile.getContext('2d'),gap=Math.max(1,Math.round(pitch*.15));
   q.fillStyle='#000';q.fillRect(0,0,pitch,gap);q.fillRect(0,0,gap,pitch);
   q.fillStyle='rgba(255,255,255,.18)';q.fillRect(gap,gap,Math.max(1,pitch-gap-1),1);
   q.fillStyle='rgba(0,0,0,.28)';q.fillRect(pitch-1,gap,1,pitch-gap);q.fillRect(gap,pitch-1,pitch-gap,1);
   this.ledCache={key,pattern:g.createPattern(tile,'repeat')};
  }
  // Fine LED pixels sit inside larger tiled cabinets. Module seams align with the output edges.
  g.save();g.globalAlpha=display.strength*.20;g.fillStyle=this.ledCache.pattern;g.fillRect(0,0,w,h);
  const {cols,rows}=panelGridDimensions(display.panelColumns),seam=Math.max(2,Math.round(w*.0035));
  g.globalAlpha=display.strength;g.fillStyle='#000';
  for(let i=1;i<cols;i++)g.fillRect(Math.round(i*w/cols-seam/2),0,seam,h);
  for(let j=1;j<rows;j++)g.fillRect(0,Math.round(j*h/rows-seam/2),w,seam);
  // Subtle raised edge to read as separate physical display modules.
  g.globalAlpha=display.strength*.35;g.fillStyle='#a4b5c8';
  for(let i=1;i<cols;i++)g.fillRect(Math.round(i*w/cols+seam/2),0,1,h);
  for(let j=1;j<rows;j++)g.fillRect(0,Math.round(j*h/rows+seam/2),w,1);
  g.globalAlpha=display.strength*.6;g.strokeStyle='#000';g.lineWidth=seam;g.strokeRect(0,0,w,h);
  g.restore();
 }
 render(s,features,t,display=DEFAULT_DISPLAY,opts={}){
  if(!s)return;const c=this.canvas,g=this.ctx;
  const w=opts.width||Math.max(320,Math.min(1280,Math.round((c.clientWidth||960)*(globalThis.devicePixelRatio||1)))),h=Math.round(w*9/16),cx=w/2,cy=h/2;
  if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
  for(const k in this.smooth)this.smooth[k]=this.smooth[k]*.80+(features[k]||0)*.20;
  const f=this.smooth,mod={Motion:0,Brightness:0,Particles:0,Scale:0};
  if(features.stems){
   for(const k of STEMS)this.smoothStems[k]=.82*this.smoothStems[k]+.18*(features.stems[k]||0);
   Object.assign(mod,instrumentMods(this.smoothStems,s.stemMix,s.reactivity));
  }else{
   for(const k of STEMS)this.smoothStems[k]*=.82;
   for(const b of ['low','mid','high']){let target=s.mapping?.[b];if(target in mod)mod[target]+=f[b]*s.reactivity;}
  }
  for(const k in mod)mod[k]=clamp(mod[k],0,2.5);
  const motion=s.motion*(1+mod.Motion*.9),scale=1+mod.Scale*.24,brightness=clamp(.85+mod.Brightness*.3+f.rms*.4,.5,1.4),density=mod.Particles,variation=s.variation,clock=t*(.24+motion*.48),seed=hash(s.motif||s.id),rnd=random(seed),p=s.primary,a=s.accent;
  g.globalCompositeOperation='source-over';g.fillStyle='#060910';g.fillRect(0,0,w,h);
  glow(g,cx,cy,w*.68,p,.44);
  this.setAsset(s.useMedia===false?null:s.asset);
  const mediaReady=this.media&&(this.media.complete||this.media.readyState>=2);
  if(mediaReady){let mw=this.media.videoWidth||this.media.naturalWidth,mh=this.media.videoHeight||this.media.naturalHeight;if(mw&&mh){let k=Math.max(w/mw,h/mh);g.save();g.translate(cx,cy);g.scale(scale,scale);g.globalAlpha=.98;g.drawImage(this.media,-mw*k/2,-mh*k/2,mw*k,mh*k);g.restore();g.fillStyle=hex(p,.08+mod.Brightness*.08);g.fillRect(0,0,w,h);}}
  g.save();g.translate(cx,cy);g.scale(scale,scale);g.globalCompositeOperation='screen';g.lineCap='round';g.lineJoin='round';
  if(mediaReady)g.globalAlpha=.40;
  if(['thermal','fog','noir','ink','dusk'].includes(s.style)){
   drawAtmospheric(this,s,g,w,h,clock,f,mod,brightness);
  }else if(s.style==='nebula'){
   for(let j=0;j<17;j++){let q=rnd()*tau+clock*(j%2?.14:-.1),r=h*(.08+rnd()*.37),x=Math.cos(q)*w*.27,y=Math.sin(q*1.55)*h*.25;glow(g,x,y,r,j%3?p:a,.48*brightness);}
   for(let j=0;j<30;j++){let phase=j*.16+clock*.11;path(g,100,(u)=>{let q=u*tau*1.7+phase,r=h*(.04+.31*u);return[Math.cos(q)*r*1.6,Math.sin(q)*r*.57+Math.sin(q*3+clock+j*.15)*h*.06*variation];});stroke(g,j%4?p:a,.15*brightness,1.0);}
  }else if(s.style==='ribbons'||s.style==='aurora'){
   let aur=s.style==='aurora';
   for(let j=0;j<6;j++){let x=Math.sin(clock*.1+j)*w*.24,y=(j-3)*h*.1;glow(g,x,y,h*.36,j%2?p:a,.29);}
   for(let j=0;j<46;j++){let q=(j-23)/46;path(g,105,(u,i)=>{let x=(u-.5)*w*1.24,v=u*9+clock;return[x,Math.sin(v+j*.023)*h*(aur?.17:.13)+Math.cos(u*5-clock*.65+j*.06)*h*.15+q*h*(aur?.48:.38)+(aur?Math.sin(u*18+clock+j*.1)*h*.05:0)];});stroke(g,j%5?a:p,(.09+Math.sin(j/46*Math.PI)*.35)*brightness,aur?1.8:2.25);}
  }else if(s.style==='orbit'){
   glow(g,0,0,h*.49,p,.7);glow(g,0,0,h*.13,a,.79);
   for(let j=0;j<22;j++){g.save();g.rotate(j*.14+clock*.045);path(g,132,u=>{let q=u*tau,r=h*(.12+j*.009)*(1+Math.sin(q*5+clock+j*.3)*variation*.16);return[Math.cos(q)*r*1.92,Math.sin(q)*r*.69];});stroke(g,j%4?a:p,(.17+j/100)*brightness,j%6===0?2.5:1.2);g.restore();}
  }else if(s.style==='terrain'||s.style==='waves'){
   let waves=s.style==='waves';glow(g,0,-h*.22,h*.44,a,.23);
   for(let j=0;j<37;j++){let z=j/36;path(g,110,u=>{let x=(u-.5)*w*(waves?1.15:.52+z*.88),y=h*(-.30+z*.84)+Math.sin(u*12+clock+j*.24)*h*(.04+z*.09)*(1+variation*.4)+Math.cos(u*6-clock*.7+j*.11)*h*.075;return[x,y];});stroke(g,j%6===0?a:p,(.17+z*.56)*brightness,.9+z*1.6);}
  }else if(s.style==='bloom'||s.style==='kaleido'){
   let kale=s.style==='kaleido',n=kale?8:5;
   glow(g,0,0,h*.45,p,.55);
   for(let j=0;j<42;j++){let k=(j+1)/42,phase=clock*.18+j*.035;path(g,180,u=>{let q=u*tau,r=h*(.026+k*.34)*(1+(kale?.33:.39)*Math.cos(n*q+phase)+.12*Math.sin((n*2+1)*q-clock*.4));return[Math.cos(q+phase*.3)*r*(kale?1.2:1.3),Math.sin(q+phase*.3)*r];});stroke(g,j%6===0?a:p,(.09+k*.39)*brightness,j%7===0?2.1:1.0);}
   glow(g,0,0,h*.10,a,.8);
  }else if(s.style==='liquid'){
   for(let j=0;j<7;j++){let q=clock*.31+j*tau/7;glow(g,Math.sin(q)*w*.27,Math.cos(q*1.3+j)*h*.25,h*.45,j%2?p:a,.49);}
   for(let j=0;j<42;j++){let v=j/42;path(g,128,u=>{let x=(u-.5)*w*1.18,z=u*8+clock*.65;return[x,h*((v-.5)*.97+Math.sin(z+v*7)*.12+Math.sin(z*2-v*9+clock*.35)*.065+Math.cos(z*3.2+v*4)*.035)];});stroke(g,j%5===0?a:p,.22+Math.sin(v*Math.PI)*.32,j%6===0?2.2:1.25);}
  }else if(s.style==='tunnel'){
   const n=6,phase=clock*.3;
   glow(g,0,0,h*.35,a,.47);
   for(let j=0;j<24;j++){let z=(j/24+phase*.11)%1,r=h*(.015+z*z*.92);path(g,n,u=>{let q=u*tau+clock*.11+z*1.8;return[Math.cos(q)*r*1.5,Math.sin(q)*r];});g.closePath();stroke(g,j%4?a:p,z*.62+.07,z*3+1);}
   for(let j=0;j<n;j++){path(g,48,u=>{let q=j*tau/n+clock*.11+u*1.8,r=h*u*u*.92;return[Math.cos(q)*r*1.5,Math.sin(q)*r];});stroke(g,a,.23,1.2);}
  }else if(s.style==='prism'){
   for(let j=0;j<19;j++){let z=j/19,q=j*2.399+clock*.12,r=h*(.04+z*.53),x=Math.cos(q)*r*1.65,y=Math.sin(q)*r;g.save();g.translate(x,y);g.rotate(q+clock*.13);g.beginPath();g.moveTo(0,-r*.55);g.lineTo(r*.42,r*.35);g.lineTo(-r*.45,r*.35);g.closePath();let gr=g.createLinearGradient(-r,0,r,0);gr.addColorStop(0,hex(p,.04));gr.addColorStop(.45,hex(j%3?a:p,.37));gr.addColorStop(1,hex(a,.03));g.fillStyle=gr;g.fill();stroke(g,j%3?a:p,.54,1.3);g.restore();}
  }else if(s.style==='feedback'){
   glow(g,0,-h*.05,h*.62,p,.56);
   for(let j=0;j<40;j++){let k=j/39,phase=j*.24+clock*.15;path(g,120,u=>{const r=h*(.025+k*.61),q=u*tau;return[Math.cos(q+phase)*r*1.66+Math.sin(q*3+phase)*r*.08,Math.sin(q+phase)*r*.59+Math.sin(q*5+clock)*h*.012];});g.closePath();stroke(g,j%7===0?a:p,(.08+.21*(1-k))*brightness,1.2+j%4*.4);}
   g.globalCompositeOperation='source-over';g.fillStyle='#00000026';for(let y=-h/2;y<h/2;y+=4)g.fillRect(-w/2,y,w,1);g.globalCompositeOperation='screen';
  }else if(s.style==='embers'){
   for(let j=0;j<6;j++)glow(g,Math.sin(clock*.13+j)*w*.28,h*.35+Math.cos(j+clock*.14)*h*.11,h*.38,p,.28);
   for(let j=0;j<90+Math.round(density*28);j++){const x=(rnd()-.5)*w,sp=.045+rnd()*.10,v=fract(rnd()+clock*sp),y=h*(.5-v),r=.5+rnd()*1.8,fade=Math.sin(Math.PI*v);const xx=x+Math.sin(v*7+j)*w*.025;glow(g,xx,y,r*5,j%5?a:p,.2*fade);g.fillStyle=hex(a,clamp(fade*.65*brightness,0,.8));g.beginPath();g.arc(xx,y,r,0,tau);g.fill();}
  }else if(s.style==='rain'){
   for(let j=0;j<9;j++)glow(g,Math.sin(j*1.73+clock*.08)*w*.45,Math.cos(j*2.12)*h*.43,h*(.12+rnd()*.27),j%3?p:a,.12);
   for(let j=0;j<145;j++){const x=(rnd()-.5)*w,r=rnd(),v=fract(rnd()+clock*(.06+.12*r)),y=h*(v-.5),len=h*(.026+r*.1);g.beginPath();g.moveTo(x,y);g.lineTo(x-w*.017*r,y+len);stroke(g,a,(.034+r*.22)*brightness,.7+r*1.2);}
  }else if(s.style==='eclipse'){
   let r=h*.30;for(let j=0;j<9;j++)glow(g,Math.cos(j/9*tau)*r,Math.sin(j/9*tau)*r,h*.21,j%3?p:a,.48);
   for(let j=0;j<30;j++){path(g,150,u=>{let q=u*tau,v=r*(1+.012*j+.04*Math.sin(q*13+clock+j*.18)+.025*Math.sin(q*27-clock));return[Math.cos(q)*v,Math.sin(q)*v];});stroke(g,j%5?a:p,.10+(30-j)*.009,j%5===0?2:1);}
   g.globalCompositeOperation='source-over';g.fillStyle='#08080e';g.beginPath();g.arc(0,0,r*.95,0,tau);g.fill();g.globalCompositeOperation='screen';
  }
  const count=['thermal','fog','noir','ink','dusk','embers','rain','feedback'].includes(s.style)?0:opts.width?42:100+Math.round(100*density+40*variation);
  for(let i=0;i<count;i++){const px=(rnd()-.5)*w,py=(rnd()-.5)*h,r=rnd(),speed=.1+rnd()*.2;let x=px+Math.sin(clock*speed+i)*h*.055,y=py+Math.cos(clock*speed+i*.8)*h*.04;g.beginPath();g.arc(x,y,.4+r*r*2.2*(.6+variation),0,tau);g.fillStyle=hex(i%5?a:p,(.16+r*.45)*brightness);g.fill();}
  g.restore();g.globalCompositeOperation='source-over';
  let vignette=g.createRadialGradient(cx,cy,h*.25,cx,cy,w*.67);vignette.addColorStop(0,'#00000000');vignette.addColorStop(1,'#02040788');g.fillStyle=vignette;g.fillRect(0,0,w,h);
  this.led(g,w,h,display);
 }
}
