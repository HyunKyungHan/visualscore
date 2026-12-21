// Local streaming client: one frame in flight, no queue, no microphone audio upload.
export const FRAME_WIDTH=512,FRAME_HEIGHT=288,MAX_FRAME_AGE=4500;
export function usableFrame(frame,sceneId,now=Date.now()){
 return !!frame&&frame.scene===sceneId&&now-frame.receivedAt<=MAX_FRAME_AGE;
}
export function compositeFrame(canvas,frame,sceneId,mix,now=Date.now()){
 if(!usableFrame(frame,sceneId,now))return false;
 const ctx=canvas.getContext('2d');ctx.save();ctx.globalCompositeOperation='source-over';
 ctx.globalAlpha=Math.min(1,Math.max(0,mix));ctx.drawImage(frame.image,0,0,canvas.width,canvas.height);ctx.restore();return true;
}
// Compositor for slow neural keyframes. This does NOT fabricate new model outputs:
// motion-compensated dissolves and audio-reactive camera movement run at display FPS.
const clamp01=v=>Math.max(0,Math.min(1,v));
export const smoothstep=v=>{v=clamp01(v);return v*v*(3-2*v);};
export function transitionProgress(now,started,duration){
 return smoothstep((now-started)/Math.max(1,duration));
}
export function neuralOpacity(age,mix){
 return clamp01(mix)*(1-smoothstep((age-2200)/(MAX_FRAME_AGE-2200)));
}
// Estimate small global translation using luma SAD. Reject weak or ambiguous matches.
// Input is downsampled to a tiny grid once per AI frame, not every display frame.
export function estimateShift(previous,current,w,h){
 let best=Infinity,zero=Infinity,bx=0,by=0;
 for(let dy=-2;dy<=2;dy++)for(let dx=-3;dx<=3;dx++){
  let loss=0,count=0;
  for(let y=3;y<h-3;y++)for(let x=4;x<w-4;x++){
   loss+=Math.abs(previous[y*w+x]-current[(y+dy)*w+x+dx]);count++;
  }
  loss/=Math.max(1,count);
  if(!dx&&!dy)zero=loss;
  if(loss<best){best=loss;bx=dx;by=dy;}
 }
 if(!Number.isFinite(zero)||zero<2||best>zero*.88)return {x:0,y:0};
 return {x:Math.max(-.035,Math.min(.035,bx/w)),y:Math.max(-.035,Math.min(.035,by/h))};
}
function surface(w,h){
 const c=document.createElement('canvas');c.width=w;c.height=h;return c;
}
function luma(c,mini){
 const ctx=mini.getContext('2d',{willReadFrequently:true});
 ctx.drawImage(c,0,0,mini.width,mini.height);
 const pixels=ctx.getImageData(0,0,mini.width,mini.height).data, v=new Float32Array(mini.width*mini.height);
 for(let i=0;i<v.length;i++)v[i]=.2126*pixels[i*4]+.7152*pixels[i*4+1]+.0722*pixels[i*4+2];
 return v;
}
function shifted(ctx,source,w,h,dx,dy,alpha=1,zoom=1.09){
 ctx.globalAlpha=alpha;
 const sw=w*zoom,sh=h*zoom;
 ctx.drawImage(source,(w-sw)/2+dx*w,(h-sh)/2+dy*h,sw,sh);
}
export class TemporalCompositor{
 constructor(){
  this.previous=surface(FRAME_WIDTH,FRAME_HEIGHT);this.current=surface(FRAME_WIDTH,FRAME_HEIGHT);
  this.layer=surface(FRAME_WIDTH,FRAME_HEIGHT);this.small=surface(48,27);
  this.reset();
 }
 reset(){
  this.key=null;this.source=null;this.started=0;this.duration=720;this.hasPrevious=false;
  this.hasLayer=false;this.motion={x:0,y:0};this.bass=0;this.energy=0;this.lastDraw=0;
 }
 adopt(frame,now){
  const same=this.key===frame.scene&&this.source!==null;
  const elapsed=same?Math.max(180,frame.receivedAt-this.source.receivedAt):800;
  if(same){
   const ctx=this.previous.getContext('2d');
   // Snapshot the latest composed layer if a new keyframe interrupts a dissolve.
   // Otherwise copy the old keyframe, avoiding cumulative image scaling.
   const transitioning=this.hasPrevious&&transitionProgress(now,this.started,this.duration)<.995;
   ctx.drawImage(transitioning&&this.hasLayer?this.layer:this.current,0,0);
  }
  this.current.getContext('2d').drawImage(frame.image,0,0,FRAME_WIDTH,FRAME_HEIGHT);
  this.motion={x:0,y:0};
  if(same)try{
   this.motion=estimateShift(luma(this.previous,this.small),luma(this.current,this.small),this.small.width,this.small.height);
  }catch{} // A cross-dissolve remains available if readback is unsupported.
  this.hasPrevious=same;this.hasLayer=false;this.key=frame.scene;this.source=frame;this.started=now;
  this.duration=Math.max(450,Math.min(1400,elapsed*.92));
 }
 draw(canvas,frame,sceneId,mix,features={},t=0,now=Date.now()){
  if(!usableFrame(frame,sceneId,now)){
   if(this.key!==null)this.reset();
   return false;
  }
  if(frame!==this.source)this.adopt(frame,now);
  const p=transitionProgress(now,this.started,this.duration),dt=this.lastDraw?Math.min(100,Math.max(0,now-this.lastDraw)):16;
  this.lastDraw=now;
  const f=1-Math.exp(-dt/140);
  this.bass+=(clamp01((features.low||0)*1.3)-this.bass)*f;
  this.energy+=(clamp01((features.rms||0)*2)-this.energy)*f;
  const w=FRAME_WIDTH,h=FRAME_HEIGHT,g=this.layer.getContext('2d');
  g.save();g.clearRect(0,0,w,h);g.globalCompositeOperation='source-over';
  // Opposing warps meet halfway. Blending on a separate opaque canvas preserves AI mix.
  if(this.hasPrevious&&p<1){
   shifted(g,this.previous,w,h,this.motion.x*p,this.motion.y*p,1);
   shifted(g,this.current,w,h,-this.motion.x*(1-p),-this.motion.y*(1-p),p);
  }else shifted(g,this.current,w,h,0,0,1);
  g.restore();this.hasLayer=true;
  const ctx=canvas.getContext('2d'),alpha=neuralOpacity(now-frame.receivedAt,mix)*(this.hasPrevious?1:smoothstep((now-this.started)/500));
  if(alpha<=0)return false;
  // Continuous camera movement follows the same audio features as the procedural layer.
  const clock=Number.isFinite(t)?t:0,zoom=1.025+.05*this.bass+.015*this.energy;
  ctx.save();ctx.globalCompositeOperation='source-over';
  shifted(ctx,this.layer,canvas.width,canvas.height,.007*Math.sin(clock*.65),.007*Math.cos(clock*.47),alpha,zoom);
  ctx.restore();return true;
 }
}

// Section-level transition operates on the complete pre-LED composition, not just AI.
// Preserve the last shown image when A becomes B and let B animate immediately.
export const SECTION_TRANSITION_MS=1050;
export function sectionProgress(elapsed,neural,readyAt=null){
 if(!neural)return smoothstep(elapsed/SECTION_TRANSITION_MS);
 // The majority of the new section arrives on time; a small outgoing tail bridges
 // the first GPU keyframe without postponing the score or the audio.
 const lead=smoothstep(elapsed/700)*.72;
 const tailStart=Math.max(700,Math.min(1600,readyAt??1600));
 return Math.min(1,lead+.28*smoothstep((elapsed-tailStart)/550));
}
export class SectionCompositor{
 constructor(){
  this.last=surface(FRAME_WIDTH,FRAME_HEIGHT);
  this.outgoing=surface(FRAME_WIDTH,FRAME_HEIGHT);
  this.reset();
 }
 reset(){this.scene=null;this.hasLast=false;this.started=null;this.readyAt=null;this.neural=false;}
 draw(canvas,sceneId,now,{neural=false,ready=false}={}){
  if(!sceneId||!canvas.width||!canvas.height)return false;
  if(this.scene!==sceneId){
   if(this.hasLast){
    this.outgoing.getContext('2d').drawImage(this.last,0,0,FRAME_WIDTH,FRAME_HEIGHT);
    this.started=now;this.readyAt=ready?0:null;this.neural=neural;
   }
   this.scene=sceneId;
  }
  let active=false;
  if(this.started!==null){
   const elapsed=Math.max(0,now-this.started);
   if((ready||!neural)&&this.readyAt===null)this.readyAt=elapsed;
   const p=sectionProgress(elapsed,this.neural,this.readyAt);
   if(p<1){
    const ctx=canvas.getContext('2d');
    ctx.save();ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1-p;
    // Never blend the LED seams: the panel mask is applied once after this step.
    ctx.drawImage(this.outgoing,0,0,canvas.width,canvas.height);ctx.restore();
    active=true;
   }else this.started=null;
  }
  // The next boundary starts from exactly the last visible pre-LED composite.
  // This also handles seeks and quick successive A → B → C transitions.
  this.last.getContext('2d').drawImage(canvas,0,0,FRAME_WIDTH,FRAME_HEIGHT);
  this.hasLast=true;
  return active;
 }
}

// The demo is intentionally restricted to the project's Pages origin and its own AWS URL.
export const DEMO_GPU_ORIGIN='https://cqwa3mdfpj5weovdpb6fggvkqy0haxwr.lambda-url.us-east-1.on.aws';
export function liveGpuBase(loc){
 if(loc.origin===DEMO_GPU_ORIGIN)return DEMO_GPU_ORIGIN+'/';
 if(loc.origin==='https://hyunkyunghan.github.io'&&(loc.pathname==='/visualscore'||loc.pathname.startsWith('/visualscore/')))return DEMO_GPU_ORIGIN+'/';
 if(['127.0.0.1','localhost','::1','[::1]'].includes(loc.hostname))return loc.origin+'/';
 throw Error('Open VisualScore on its official GitHub Pages or AWS demo, or use your private localhost tunnel.');
}
export class LiveGPU{
 constructor({status=()=>{},onFrame=()=>{}}={}){
  this.status=status;this.onFrame=onFrame;this.enabled=false;this.inFlight=false;this.epoch=0;
  this.frame=null;this.lastSend=0;this.lastReceived=0;this.controller=null;this.scene=null;this.token="";this.engine='';
  this.capture=document.createElement('canvas');this.capture.width=FRAME_WIDTH;this.capture.height=FRAME_HEIGHT;
 }
 async enable(token){
  this.base=liveGpuBase(location);
  const epoch=++this.epoch;
  this.status('Connecting to GPU…');
  if(!token.trim())throw Error('Enter your private GPU access token.');
  this.token=token.trim();
  const r=await fetch(new URL('api/live/health',this.base),{headers:{Authorization:'Bearer '+this.token},signal:AbortSignal.timeout(5000)});
  if(r.status===401)throw Error('GPU access token is incorrect.');
  if(!r.ok)throw Error('GPU backend is not available. Check that the demo endpoint is running or that your local server is started.');
  const h=await r.json();
  if(h.service!=='visualscore-live'||h.mock)throw Error('Expected the real VisualScore GPU service.');
  if(epoch!==this.epoch)return false;
  this.enabled=true;this.engine=h.engine;this.status(h.status==='ready'?'GPU ready · waiting for frame':'GPU loading on first frame…');return true;
 }
 stop(){
  this.enabled=false;++this.epoch;this.controller?.abort();this.controller=null;
  this.frame?.image?.close?.();this.frame=null;this.lastReceived=0;this.scene=null;this.status('Off · procedural');
 }
 tick(canvas,scene,prompt,now){
  if(!this.enabled)return;
  const key=scene.id+'|'+prompt;
  if(this.scene!==key){
   this.scene=key;
   this.frame?.image?.close?.();this.frame=null;
  }
  // Bound upload overhead and do not submit while GPU is processing a previous frame.
  if(this.inFlight||now-this.lastSend<100)return;
  this.lastSend=now;
  const ctx=this.capture.getContext('2d');ctx.drawImage(canvas,0,0,FRAME_WIDTH,FRAME_HEIGHT);
  const image=this.capture.toDataURL('image/jpeg',.78),epoch=this.epoch,sceneId=scene.id;
  this.inFlight=true;const controller=new AbortController();this.controller=controller;
  this.request({image,prompt,scene:sceneId},key,epoch,controller);
 }
 async request(payload,key,epoch,controller){
  const start=performance.now();
  let timer=setTimeout(()=>controller.abort(),600000);
  try{
   const response=await fetch(new URL('api/live/frame',this.base),{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+this.token},body:JSON.stringify(payload),signal:controller.signal
   });
   if(!response.ok){
    let detail='HTTP '+response.status;try{detail=(await response.json()).detail||detail;}catch{}
    if(response.status===429){this.status('GPU busy · waiting');this.lastSend=performance.now()+500;return;}
    throw Error(detail);
   }
   if(!response.headers.get('content-type')?.startsWith('image/'))throw Error('GPU did not return a frame.');
   const blob=await response.blob();
   if(!this.enabled||epoch!==this.epoch||key!==this.scene)return;
   const bitmap=await createImageBitmap(blob);
   if(!this.enabled||epoch!==this.epoch||key!==this.scene){bitmap.close();return;}
   const receivedAt=Date.now(),fps=this.lastReceived?1000/Math.max(1,receivedAt-this.lastReceived):0;
   this.lastReceived=receivedAt;this.frame?.image?.close?.();
   this.frame={image:bitmap,scene:payload.scene,receivedAt};
   this.status((this.engine==='streamdiffusion'?'StreamDiffusion':'LCM')+' · '+(fps?fps.toFixed(1)+ ' keyframes/s · ':'')+Math.round(performance.now()-start)+' ms RTT');
   this.onFrame({type:'ai-frame',blob,scene:payload.scene,receivedAt});
  }catch(e){
   if(this.enabled&&epoch===this.epoch){this.stop();this.status('GPU error · '+(e.name==='AbortError'?'request timed out':e.message));}
  }finally{
   clearTimeout(timer);this.inFlight=false;if(this.controller===controller)this.controller=null;
  }
 }
}
