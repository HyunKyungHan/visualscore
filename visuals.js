import {clamp} from './core.js';
const tau=Math.PI*2;
const hex=(h,a=1)=>{const n=parseInt(h.slice(1),16);return 'rgba('+[(n>>16)&255,(n>>8)&255,n&255,a].join(',')+')';};
const hash=s=>[...s].reduce((a,c)=>(a*31+c.charCodeAt(0))|0,0)>>>0;
function random(seed){return()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};}
export class VisualRenderer{
 constructor(canvas){this.canvas=canvas;this.ctx=canvas.getContext('2d',{alpha:false});this.media=null;this.assetURL=null;this.smooth={low:0,mid:0,high:0,rms:0,beat:0};this.seq=0;}
 setAsset(asset){if((asset?.url||null)===this.assetURL)return;this.assetURL=asset?.url||null;if(this.media?.tagName==='VIDEO'){this.media.pause();this.media.removeAttribute('src');this.media.load();}this.media=null;if(!this.assetURL)return;if(asset.type==='video'){let v=document.createElement('video');v.src=asset.url;v.muted=true;v.loop=true;v.playsInline=true;v.autoplay=true;v.play().catch(()=>{});this.media=v;}else{let im=new Image();im.src=asset.url;this.media=im;}}
 render(s,features,t){
  if(!s)return;const c=this.canvas,g=this.ctx;
  // Render at a bounded 16:9 resolution, scale smoothly on any screen.
  const vw=Math.max(320,Math.min(1280,Math.round((c.clientWidth||960)*(devicePixelRatio||1))));let w=vw,h=Math.round(w*9/16);if(c.width!==w||c.height!==h){c.width=w;c.height=h;}const cx=w/2,cy=h/2;
  for(const k in this.smooth)this.smooth[k]=this.smooth[k]*.82+(features[k]||0)*.18;
  let f=this.smooth,mod={Motion:0,Brightness:0,Particles:0,Scale:0};for(const b of ['low','mid','high']){let target=s.mapping?.[b];if(target in mod)mod[target]+=f[b]*s.reactivity;}
  const motion=s.motion*(1+mod.Motion*.9),scale=1+mod.Scale*.21,brightness=clamp(.55+mod.Brightness*.6+f.rms*.5,.3,1.4),density=mod.Particles,variation=s.variation;
  const clock=t*(.28+motion*.55),seed=hash(s.motif||s.id),rnd=random(seed);
  g.globalCompositeOperation='source-over';g.fillStyle='#05080f';g.fillRect(0,0,w,h);
  const bg=g.createRadialGradient(cx,cy*.85,0,cx,cy,Math.max(w,h)*.7);bg.addColorStop(0,hex(s.primary,.42));bg.addColorStop(.55,hex(s.primary,.12));bg.addColorStop(1,'#04070c');g.fillStyle=bg;g.fillRect(0,0,w,h);
  this.setAsset(s.asset);
  if(this.media&&(this.media.complete||this.media.readyState>=2)){let mw=this.media.videoWidth||this.media.naturalWidth,mh=this.media.videoHeight||this.media.naturalHeight;if(mw&&mh){const a=Math.max(w/mw,h/mh);g.save();g.globalAlpha=.87;g.drawImage(this.media,(w-mw*a)/2,(h-mh*a)/2,mw*a,mh*a);g.restore();g.fillStyle='rgba(3,7,12,.20)';g.fillRect(0,0,w,h);}}
  g.save();g.translate(cx,cy);g.scale(scale,scale);g.globalCompositeOperation='screen';g.lineCap='round';
  if(s.style==='nebula'){
   for(let j=0;j<10;j++){let phase=rnd()*tau+clock*(j%2?.11:-.14),rad=h*(.07+rnd()*.30),x=Math.cos(phase)*w*.18,y=Math.sin(phase*1.55)*h*.19,grad=g.createRadialGradient(x,y,0,x,y,rad*(1+variation*.6));grad.addColorStop(0,hex(j%3?s.primary:s.accent,.17*brightness));grad.addColorStop(.3,hex(j%3?s.primary:s.accent,.12*brightness));grad.addColorStop(1,hex(s.primary,0));g.fillStyle=grad;g.fillRect(x-rad*2,y-rad*2,rad*4,rad*4);}
   for(let j=0;j<23;j++){g.beginPath();let angle=j*.20+clock*.09;for(let i=0;i<95;i++){const q=(i/94)*tau;let r=h*(.09+.19*i/94)*(1+f.low*.22),a=q*1.35+angle;let x=Math.cos(a)*r*1.52,y=Math.sin(a)*r*.49+Math.sin(q*3+clock+j*.15)*h*.035*variation; if(i===0)g.moveTo(x,y);else g.lineTo(x,y);}g.strokeStyle=hex(j%4?s.primary:s.accent,(.08+j/400)*brightness);g.lineWidth=1.2;g.stroke();}
  }else if(s.style==='ribbons'){
   for(let j=0;j<18;j++){g.beginPath();for(let i=0;i<130;i++){const x=(i/129-.5)*w*1.12,phase=i*.065+clock+j*.15,y=Math.sin(phase)*h*(.12+variation*.065)+Math.cos(i*.038-clock*.6+j*.31)*h*.11+(j-9)*h*.017; if(!i)g.moveTo(x,y);else g.lineTo(x,y);}g.strokeStyle=hex(j%4?s.primary:s.accent,(.13+j/150)*brightness);g.lineWidth=1.4+j*.08;g.stroke();}
  }else if(s.style==='orbit'){
   for(let j=0;j<12;j++){g.save();g.rotate(j*.261+clock*.055);g.beginPath();for(let i=0;i<=125;i++){let a=i/125*tau,r=h*(.09+j*.014)*(1+Math.sin(a*5+clock+j*.3)*variation*.13);let x=Math.cos(a)*r*1.65,y=Math.sin(a)*r*.6; if(!i)g.moveTo(x,y);else g.lineTo(x,y);}g.strokeStyle=hex(j%3?s.accent:s.primary,.2*brightness);g.lineWidth=1.4;g.stroke();g.restore();}
  }else if(s.style==='terrain'){
   for(let j=0;j<26;j++){g.beginPath();let z=j/25;for(let i=0;i<100;i++){let x=(i/99-.5)*w*(.32+z*.91),y=h*(-.18+z*.62)+Math.sin(i*.13+clock+j*.21)*h*(.04+z*.07)*(1+variation*.5)+Math.cos(i*.053-clock*.6)*h*.06;if(!i)g.moveTo(x,y);else g.lineTo(x,y);}g.strokeStyle=hex(j%4?s.primary:s.accent,(.08+z*.49)*brightness);g.lineWidth=.8+z;g.stroke();}
  }
  // Motif seed repeats across recurring scenes; motion and density respond to audio.
  const count=140+Math.round(150*density+50*variation);
  for(let i=0;i<count;i++){const px=(rnd()-.5)*w,py=(rnd()-.5)*h,r=rnd(),speed=.1+rnd()*.2;let x=px+Math.sin(clock*speed+i)*h*.06,y=py+Math.cos(clock*speed+i*.8)*h*.04;g.beginPath();g.arc(x,y,.45+r*r*2.1*(.6+variation),0,tau);g.fillStyle=hex(i%5?s.accent:s.primary,(.14+r*.48)*brightness);g.fill();}
  g.restore();g.globalCompositeOperation='source-over';let vignette=g.createRadialGradient(cx,cy,h*.19,cx,cy,w*.62);vignette.addColorStop(0,'#00000000');vignette.addColorStop(1,'#020407aa');g.fillStyle=vignette;g.fillRect(0,0,w,h);
 }
}
