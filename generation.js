// Browser adapter for a server-side A2V provider. No provider secret enters the client.
export function encodeAudioClip(buffer,start,end,maxSeconds=8){
 const sampleRate=24000,seconds=Math.min(maxSeconds,end-start,buffer.duration-start);
 if(!Number.isFinite(seconds)||seconds<1.999)throw Error('AI video requires at least two seconds of audio.');
 const count=Math.round(seconds*sampleRate),out=new ArrayBuffer(44+2*count),v=new DataView(out);
 const str=(offset,s)=>[...s].forEach((c,i)=>v.setUint8(offset+i,c.charCodeAt(0)));
 str(0,'RIFF');v.setUint32(4,out.byteLength-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sampleRate,true);v.setUint32(28,sampleRate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,count*2,true);
 const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i));
 for(let i=0;i<count;i++){
  const k=(start+i/sampleRate)*buffer.sampleRate,j=Math.floor(k),f=k-j;
  const value=channels.reduce((sum,c)=>sum+((c[j]||0)*(1-f)+(c[j+1]||0)*f),0)/channels.length;
  v.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,value))*32767),true);
 }
 return new Blob([out],{type:'audio/wav'});
}
async function dataUri(blob){return await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});}
export class HttpVideoGenerator{
 constructor(endpoint,token=''){
  try{this.endpoint=new URL(endpoint);}catch{throw Error('Enter a valid backend URL.');}
  if(this.endpoint.protocol!=='https:'&&!(this.endpoint.protocol==='http:'&&['localhost','127.0.0.1'].includes(this.endpoint.hostname)))throw Error('Use HTTPS for a remote backend.');
  if(this.endpoint.username||this.endpoint.password)throw Error('Use the separate token field.');
  this.endpoint.pathname=this.endpoint.pathname.replace(/\/$/,'')+'/';this.endpoint.search='';this.endpoint.hash='';this.token=token;
 }
 headers(){return this.token?{'Authorization':'Bearer '+this.token}:{};}
 async health(){
  let r;try{r=await fetch(new URL('api/health',this.endpoint),{headers:this.headers(),signal:AbortSignal.timeout(7000)});}catch{throw Error('Backend unreachable. Start the local proxy or enter its HTTPS URL.');}
  if(!r.ok)throw Error('Backend connection failed: HTTP '+r.status);
  const info=await r.json();if(info.model!=='fal-ai/ltx-2.3/audio-to-video')throw Error('Unexpected backend response.');return info;
 }
 async generate({prompt,audio,signal}){
  const body=JSON.stringify({prompt,audio_url:await dataUri(audio)});
  const r=await fetch(new URL('api/generate',this.endpoint),{method:'POST',headers:{'Content-Type':'application/json',...this.headers()},body,signal:signal||AbortSignal.timeout(600000)});
  if(!r.ok){let message='Generation failed: HTTP '+r.status;try{message=(await r.json()).error||message;}catch{}throw Error(message);}
  const blob=await r.blob();if(!blob.type.startsWith('video/')||!blob.size)throw Error('Backend did not return a video.');
  return {blob,mimeType:blob.type};
 }
}
