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
export class LiveGPU{
 constructor({status=()=>{},onFrame=()=>{}}={}){
  this.status=status;this.onFrame=onFrame;this.enabled=false;this.inFlight=false;this.epoch=0;
  this.frame=null;this.lastSend=0;this.lastReceived=0;this.controller=null;this.scene=null;this.token="";this.engine='';
  this.capture=document.createElement('canvas');this.capture.width=FRAME_WIDTH;this.capture.height=FRAME_HEIGHT;
 }
 async enable(token){
  if(!['127.0.0.1','localhost','::1','[::1]'].includes(location.hostname))throw Error('Open the private GPU studio through your localhost SSH tunnel.');
  const epoch=++this.epoch;
  this.status('Connecting to GPU…');
  if(!token.trim())throw Error('Enter the GPU access token from the server terminal.');
  this.token=token.trim();
  const r=await fetch(new URL('api/live/health',document.baseURI),{headers:{Authorization:'Bearer '+this.token},signal:AbortSignal.timeout(5000)});
  if(r.status===401)throw Error('GPU access token is incorrect.');
  if(!r.ok)throw Error('GPU backend is not available. Start live_server.py and open the forwarded port.');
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
   const response=await fetch(new URL('api/live/frame',document.baseURI),{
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
   this.status((this.engine==='streamdiffusion'?'StreamDiffusion':'LCM')+' · '+(fps?fps.toFixed(1)+' fps · ':'')+Math.round(performance.now()-start)+' ms RTT');
   this.onFrame({type:'ai-frame',blob,scene:payload.scene,receivedAt});
  }catch(e){
   if(this.enabled&&epoch===this.epoch){this.stop();this.status('GPU error · '+(e.name==='AbortError'?'request timed out':e.message));}
  }finally{
   clearTimeout(timer);this.inFlight=false;if(this.controller===controller)this.controller=null;
  }
 }
}
