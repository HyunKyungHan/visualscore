// Instrument envelope format: 20 Hz, 8-bit levels, local analysis only.
export const STEMS=['drums','bass','guitar','vocals'];
export const STEM_LABELS={drums:'Drums',bass:'Bass',guitar:'Guitar',vocals:'Vocals'};
export const STEM_TARGETS={drums:'Brightness',bass:'Scale',guitar:'Motion',vocals:'Particles'};
export const STEM_RATE=20,STEM_MAX_SECONDS=1800;
export const stemDefaults=()=>Object.fromEntries(STEMS.map(k=>[k,{gain:1,target:STEM_TARGETS[k]}]));
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function sanitizeStemMix(value,targets=['None','Motion','Brightness','Particles','Scale']){
 return Object.fromEntries(STEMS.map(k=>[k,{gain:Number.isFinite(value?.[k]?.gain)?clamp(value[k].gain,0,2):1,target:targets.includes(value?.[k]?.target)?value[k].target:STEM_TARGETS[k]}]));
}
export function sanitizeStemAnalysis(value,duration){
 if(value==null)return null;
 if(!['demucs-6s','imported-stems'].includes(value.method)||value.rate!==STEM_RATE||!Number.isFinite(value.duration)||Math.abs(value.duration-duration)>.25||duration>STEM_MAX_SECONDS)return null;
 const n=Math.ceil(value.duration*STEM_RATE);
 if(!n||n>STEM_RATE*STEM_MAX_SECONDS)return null;
 const layers={};
 for(const k of STEMS){const a=value.layers?.[k];if(!Array.isArray(a)||a.length!==n||!a.every(v=>Number.isInteger(v)&&v>=0&&v<=255))return null;layers[k]=a.slice();}
 return {method:value.method,rate:STEM_RATE,duration:value.duration,layers};
}
export const levelFromRms=rms=>clamp(1-Math.exp(-Math.max(0,rms)*8),0,1);
export function stemLevelsAt(analysis,t){
 if(!analysis)return null;
 return Object.fromEntries(STEMS.map(k=>{const a=analysis.layers[k],x=clamp(t*analysis.rate,0,a.length-1),i=Math.floor(x),p=x-i;return [k,((a[i]||0)*(1-p)+(a[Math.min(i+1,a.length-1)]||0)*p)/255];}));
}
// Independent instrument modulators; never call the frequency-band estimates "stems".
export function instrumentMods(levels,settings,multiplier=1){
 const mods={Motion:0,Brightness:0,Particles:0,Scale:0};
 if(!levels)return mods;
 for(const k of STEMS){const {gain,target}=settings?.[k]??stemDefaults()[k];if(target in mods)mods[target]+=clamp(Number(levels[k])||0,0,1)*clamp(gain,0,2)*multiplier;}
 return mods;
}
export function envelopeFromAudio(buffer,duration){
 const n=Math.ceil(duration*STEM_RATE),result=new Array(n).fill(0),sr=buffer.sampleRate,channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i));
 for(let f=0;f<n;f++){const start=Math.floor(f*sr/STEM_RATE),end=Math.min(buffer.length,Math.floor((f+1)*sr/STEM_RATE));let ss=0,count=0;for(let j=start;j<end;j+=4)for(const channel of channels){ss+=channel[j]**2;count++;}result[f]=Math.round(levelFromRms(Math.sqrt(ss/Math.max(1,count)))*255);}
 return result;
}
// Worker receives resampled local PCM; only model weights are downloaded from the network.
export async function resampleStereo(buffer){
 const context=new OfflineAudioContext(2,Math.ceil(buffer.duration*44100),44100),source=context.createBufferSource();source.buffer=buffer;source.connect(context.destination);source.start();return context.startRendering();
}
