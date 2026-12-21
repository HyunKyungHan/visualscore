import {clamp,DEFAULT_DISPLAY,panelGridDimensions} from './core.js?v=040';
const tau=Math.PI*2;
const hex=(h,a=1)=>{const n=parseInt(h.slice(1),16);return 'rgba('+[(n>>16)&255,(n>>8)&255,n&255,clamp(a,0,1)].join(',')+')';};
const hash=s=>[...s].reduce((a,c)=>(a*31+c.charCodeAt(0))|0,0)>>>0;
function random(seed){return()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};}
function path(g,n,fn){g.beginPath();for(let i=0;i<=n;i++){let [x,y]=fn(i/n,i);i?g.lineTo(x,y):g.moveTo(x,y);}}
function glow(g,x,y,r,color,alpha){let gr=g.createRadialGradient(x,y,0,x,y,Math.max(1,r));gr.addColorStop(0,hex(color,alpha));gr.addColorStop(.35,hex(color,alpha*.35));gr.addColorStop(1,hex(color,0));g.fillStyle=gr;g.fillRect(x-r,y-r,r*2,r*2);}
function stroke(g,color,alpha,width){g.strokeStyle=hex(color,alpha);g.lineWidth=width;g.stroke();}
export class VisualRenderer{
 constructor(canvas){this.canvas=canvas;this.ctx=canvas.getContext('2d',{alpha:false});this.media=null;this.assetURL=null;this.smooth={low:0,mid:0,high:0,rms:0,beat:0};this.ledCache=null;}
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
  for(const b of ['low','mid','high']){let target=s.mapping?.[b];if(target in mod)mod[target]+=f[b]*s.reactivity;}
  const motion=s.motion*(1+mod.Motion*.9),scale=1+mod.Scale*.24,brightness=clamp(.85+mod.Brightness*.3+f.rms*.4,.5,1.4),density=mod.Particles,variation=s.variation,clock=t*(.24+motion*.48),seed=hash(s.motif||s.id),rnd=random(seed),p=s.primary,a=s.accent;
  g.globalCompositeOperation='source-over';g.fillStyle='#060910';g.fillRect(0,0,w,h);
  glow(g,cx,cy,w*.68,p,.44);
  this.setAsset(s.useMedia===false?null:s.asset);
  const mediaReady=this.media&&(this.media.complete||this.media.readyState>=2);
  if(mediaReady){let mw=this.media.videoWidth||this.media.naturalWidth,mh=this.media.videoHeight||this.media.naturalHeight;if(mw&&mh){let k=Math.max(w/mw,h/mh);g.save();g.translate(cx,cy);g.scale(scale,scale);g.globalAlpha=.98;g.drawImage(this.media,-mw*k/2,-mh*k/2,mw*k,mh*k);g.restore();g.fillStyle=hex(p,.08+mod.Brightness*.08);g.fillRect(0,0,w,h);}}
  g.save();g.translate(cx,cy);g.scale(scale,scale);g.globalCompositeOperation='screen';g.lineCap='round';g.lineJoin='round';
  if(mediaReady)g.globalAlpha=.40;
  if(s.style==='nebula'){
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
  }else if(s.style==='eclipse'){
   let r=h*.30;for(let j=0;j<9;j++)glow(g,Math.cos(j/9*tau)*r,Math.sin(j/9*tau)*r,h*.21,j%3?p:a,.48);
   for(let j=0;j<30;j++){path(g,150,u=>{let q=u*tau,v=r*(1+.012*j+.04*Math.sin(q*13+clock+j*.18)+.025*Math.sin(q*27-clock));return[Math.cos(q)*v,Math.sin(q)*v];});stroke(g,j%5?a:p,.10+(30-j)*.009,j%5===0?2:1);}
   g.globalCompositeOperation='source-over';g.fillStyle='#08080e';g.beginPath();g.arc(0,0,r*.95,0,tau);g.fill();g.globalCompositeOperation='screen';
  }
  const count=opts.width?42:100+Math.round(100*density+40*variation);
  for(let i=0;i<count;i++){const px=(rnd()-.5)*w,py=(rnd()-.5)*h,r=rnd(),speed=.1+rnd()*.2;let x=px+Math.sin(clock*speed+i)*h*.055,y=py+Math.cos(clock*speed+i*.8)*h*.04;g.beginPath();g.arc(x,y,.4+r*r*2.2*(.6+variation),0,tau);g.fillStyle=hex(i%5?a:p,(.16+r*.45)*brightness);g.fill();}
  g.restore();g.globalCompositeOperation='source-over';
  let vignette=g.createRadialGradient(cx,cy,h*.25,cx,cy,w*.67);vignette.addColorStop(0,'#00000000');vignette.addColorStop(1,'#02040788');g.fillStyle=vignette;g.fillRect(0,0,w,h);
  this.led(g,w,h,display);
 }
}
