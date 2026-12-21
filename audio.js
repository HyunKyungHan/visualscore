import {STEMS,levelFromRms} from './stems.js?v=060';
import {clamp} from './core.js?v=060';
export class AudioEngine{
 constructor(){this.ctx=null;this.analyser=null;this.buffer=null;this.source=null;this.media=null;this.micStream=null;this.startedAt=0;this.offset=0;this.playing=false;this.freq=null;this.time=null;this.peaks=[];this.lastLow=0;this.lastBeat=0;this.tempo=null;this.mode='file';this.channels=null;this.splitter=null;}
 async init(){if(!this.ctx){const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error('Web Audio is not supported.');this.ctx=new AC();this.analyser=this.ctx.createAnalyser();this.analyser.fftSize=2048;this.analyser.smoothingTimeConstant=.72;this.freq=new Uint8Array(this.analyser.frequencyBinCount);this.time=new Float32Array(this.analyser.fftSize);}await this.ctx.resume();}
 makeDemo(duration=32){
  const sr=this.ctx.sampleRate,buffer=this.ctx.createBuffer(1,Math.round(sr*duration),sr),out=buffer.getChannelData(0),tau=2*Math.PI;
  for(let i=0;i<out.length;i++){
   const t=i/sr,beat=t%.5,bar=t%2,phase=t%.25;let section=Math.min(3,Math.floor(t/8)),intensity=[.44,.62,1,.36][section];
   const kick=Math.sin(tau*(48*beat+18*(1-Math.exp(-beat*24))))*Math.exp(-beat*25);
   const hat=(Math.sin(tau*6273*t)*Math.sin(tau*9921*t))*Math.exp(-phase*64)*.08;
   const notes=[55,65.406,73.416,49];const f=notes[Math.floor(t/2)%4];
   const bass=(Math.sin(tau*f*t)+.3*Math.sin(tau*f*2*t))*Math.exp(-beat*4)*.16;
   const melody=[2,3,4,3,5,4,3,2][Math.floor(t*4)%8];
   const pad=Math.sin(tau*f*melody*t)*(.8+.2*Math.sin(tau*.4*t))*.036*Math.exp(-phase*4);
   const fade=Math.min(1,t/.08,(duration-t)/.15);out[i]=clamp((kick*.4+hat+bass+pad)*intensity*fade,-1,1);
  }return buffer;
 }
 computePeaks(buffer){const samples=buffer.getChannelData(0),n=2000,size=Math.max(1,Math.floor(samples.length/n));return Array.from({length:n},(_,i)=>{let sq=0,count=0;for(let j=i*size;j<Math.min(samples.length,(i+1)*size);j+=Math.max(1,Math.floor(size/120))){sq+=samples[j]**2;count++;}return Math.sqrt(sq/Math.max(1,count));});}
 async loadDemo(duration=32){await this.init();this.stop();this.stopMic();this.buffer=this.makeDemo(duration);this.peaks=this.computePeaks(this.buffer);this.tempo=120;this.offset=0;return this.buffer.duration;}
 async loadFile(file){await this.init();const decoded=await this.ctx.decodeAudioData(await file.arrayBuffer());if(decoded.duration<.3)throw Error('Audio must be at least 0.3 seconds.');this.stop();this.stopMic();this.buffer=decoded;this.peaks=this.computePeaks(decoded);this.tempo=this.estimateTempo(decoded);this.offset=0;return decoded.duration;}
 estimateTempo(buffer){
  const sample=buffer.getChannelData(0),sr=buffer.sampleRate,hop=Math.max(1,Math.floor(sr*.02)),n=Math.min(5000,Math.floor(sample.length/hop));if(n<150)return null;
  let prev=0;const env=[];for(let k=0;k<n;k++){let sum=0;for(let j=k*hop;j<(k+1)*hop;j+=8)sum+=Math.abs(sample[j]||0);const e=sum/(hop/8);env.push(Math.max(0,e-prev));prev=e;}
  let best=0,bestLag=0;const sumSq=env.reduce((a,b)=>a+b*b,0);if(sumSq<1e-8)return null;for(let lag=15;lag<=50;lag++){let corr=0;for(let j=lag;j<n;j++)corr+=env[j]*env[j-lag];if(corr>best){best=corr;bestLag=lag;}}return bestLag&&best/sumSq>.05?Math.round(60/(bestLag*hop/sr)):null;
 }
 get position(){return this.playing&&this.mode==='file'?Math.min(this.buffer?.duration||0,this.offset+this.ctx.currentTime-this.startedAt):this.offset;}
 async play(){await this.init();if(this.playing||!this.buffer||this.mode==='mic')return;const s=this.ctx.createBufferSource();s.buffer=this.buffer;s.connect(this.analyser);this.analyser.connect(this.ctx.destination);this.source=s;if(this.offset>=this.buffer.duration-.01)this.offset=0;this.startedAt=this.ctx.currentTime;this.playing=true;s.onended=()=>{if(this.source===s){this.offset=this.buffer.duration;this.playing=false;this.source=null;}};s.start(0,this.offset);}
 pause(){const p=this.position;if(this.source){this.source.onended=null;try{this.source.stop();}catch{}this.source.disconnect();this.source=null;}this.playing=false;this.offset=p;}
 stop(){this.pause();this.offset=0;}
 async seek(t){const was=this.playing;this.pause();this.offset=clamp(t,0,this.buffer?.duration||t);if(was)await this.play();}
 async startMic({multichannel=false}={}){
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Microphone access requires HTTPS or localhost.');
  await this.init();const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,...(multichannel?{channelCount:{ideal:4}}:{})},video:false});this.pause();this.stopMic();this.analyser.disconnect();this.micStream=stream;this.media=this.ctx.createMediaStreamSource(stream);this.media.connect(this.analyser);this.mode='mic';
  const count=stream.getAudioTracks()[0]?.getSettings()?.channelCount||0;
  if(multichannel&&count>=4){this.splitter=this.ctx.createChannelSplitter(count);this.media.connect(this.splitter);this.channels={};
   STEMS.forEach((k,i)=>{const a=this.ctx.createAnalyser();a.fftSize=1024;this.splitter.connect(a,i);this.channels[k]={analyser:a,data:new Float32Array(a.fftSize)};});}
  return {count,separated:!!this.channels};
 }
 stopMic(){if(this.splitter){this.splitter.disconnect();this.splitter=null;}if(this.channels){for(const c of Object.values(this.channels))c.analyser.disconnect();this.channels=null;}if(this.media){this.media.disconnect();this.media=null;}if(this.micStream){this.micStream.getTracks().forEach(t=>t.stop());this.micStream=null;}this.mode='file';}
 features(){
  if(!this.analyser||(!this.playing&&this.mode!=='mic'))return {low:0,mid:0,high:0,rms:0,beat:0};
  this.analyser.getByteFrequencyData(this.freq);this.analyser.getFloatTimeDomainData(this.time);
  const bin=this.ctx.sampleRate/this.analyser.fftSize,avg=(a,b)=>{let sum=0,n=0;for(let i=Math.max(1,Math.floor(a/bin));i<Math.min(this.freq.length,Math.ceil(b/bin));i++){sum+=this.freq[i]/255;n++;}return n?sum/n:0;};
  const low=avg(35,250),mid=avg(250,2200),high=avg(2200,11000),rms=Math.sqrt(this.time.reduce((s,x)=>s+x*x,0)/this.time.length);
  const now=performance.now();let beat=0;if(low-this.lastLow>.075&&now-this.lastBeat>170){beat=1;this.lastBeat=now;}this.lastLow=low;
  let stems=null;if(this.channels){stems={};for(const k of STEMS){const c=this.channels[k];c.analyser.getFloatTimeDomainData(c.data);stems[k]=levelFromRms(Math.sqrt(c.data.reduce((a,v)=>a+v*v,0)/c.data.length));}}
  return{low,mid,high,rms,beat,stems};
 }
}
