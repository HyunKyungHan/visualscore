import {stemDefaults,sanitizeStemMix,sanitizeStemAnalysis} from './stems.js?v=060';
// Pure score operations shared by the editor and tests.
export const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
export const uid=()=>globalThis.crypto?.randomUUID?.()??Math.random().toString(36).slice(2);
export const STYLE_PRESETS={
 nebula:{label:'Nebula',primary:'#4533da',accent:'#ff94e7',prompt:'Luminous violet cosmic dust, magenta and blue clouds, cinematic nebula'},
 ribbons:{label:'Silk',primary:'#8438bb',accent:'#ffb9db',prompt:'Flowing gauzy silk ribbons, pastel pink and purple light'},
 orbit:{label:'Solar rings',primary:'#e15c28',accent:'#ffd8a1',prompt:'Glowing golden solar rings, warm amber light, deep space'},
 terrain:{label:'Horizon',primary:'#157d8c',accent:'#79fbd6',prompt:'Turquoise glowing wireframe landscape, distant dark horizon'},
 aurora:{label:'Aurora',primary:'#136996',accent:'#92ffe1',prompt:'Flowing turquoise aurora curtains against a midnight sky'},
 bloom:{label:'Bloom',primary:'#a32467',accent:'#ffcade',prompt:'Abstract luminous organic pink petals unfolding in darkness'},
 liquid:{label:'Liquid',primary:'#173fc8',accent:'#9cecff',prompt:'Iridescent liquid metal, rippling electric blue and cyan'},
 tunnel:{label:'Tunnel',primary:'#5e24b5',accent:'#ff91e9',prompt:'Neon purple geometric tunnel with a luminous vanishing point'},
 prism:{label:'Prism',primary:'#c1448b',accent:'#ffdf8b',prompt:'Refracted golden light through faceted violet crystal'},
 kaleido:{label:'Kaleidoscope',primary:'#186bba',accent:'#fa97e8',prompt:'Symmetrical fractal cyan and pink mandala, fine geometric filaments'},
 waves:{label:'Tides',primary:'#146eaa',accent:'#ecfff6',prompt:'Ocean waves made of fine white and electric blue light'},
 thermal:{label:'Thermal liquid',primary:'#143cff',accent:'#ff386c',prompt:'Full-screen abstract thermal infrared liquid, organic flowing blue cyan green yellow and red heatmap, smooth fluid forms, subtle fine scan lines, no text'},
 fog:{label:'Fog light',primary:'#344c92',accent:'#c7dbf9',prompt:'Soft atmospheric colored fog, drifting haze and broad diffuse pools of blue and pale light, slow volumetric light shafts, dark cinematic stage'},
 noir:{label:'Noir grain',primary:'#26282e',accent:'#d9d5c8',prompt:'Black and white 16mm film grain, drifting chiaroscuro shadows, dim analog concert footage texture, austere high contrast, empty abstract scene'},
 ink:{label:'Ink wash',primary:'#292e38',accent:'#d1c5af',prompt:'Organic black ink spreading through off-white paper and smoke, grainy monochrome fluid art, restrained post-rock concert backdrop'},
 dusk:{label:'Velvet dusk',primary:'#37253e',accent:'#d08878',prompt:'Soft defocused lens bokeh, dusky rose and deep violet light leaks, dreamy shoegaze band stage, subtle film texture'},
 feedback:{label:'Tape feedback',primary:'#30383a',accent:'#c99554',prompt:'Analog video feedback, distressed monochrome CRT texture and warm amber highlights, subtly warped scanlines, experimental rock stage'},
 embers:{label:'Embers',primary:'#5a231e',accent:'#e9ad72',prompt:'Sparse burnt-orange embers slowly floating in dark smoky air, gritty warm cinema, dramatic alternative rock stage'},
 rain:{label:'Rain window',primary:'#243f54',accent:'#9eb5be',prompt:'Rain streaks on dark fogged glass, desaturated slate blue, cinematic reflections and slow movement, melancholic indie rock stage'},
 eclipse:{label:'Eclipse',primary:'#a84b20',accent:'#ffe1b4',prompt:'Dark solar eclipse with a luminous amber corona'}
};
export const STYLES=Object.keys(STYLE_PRESETS);
export const DEFAULT_DISPLAY={led:true,pitch:8,panelColumns:6,strength:.7};
export function panelGridDimensions(columns=DEFAULT_DISPLAY.panelColumns){const cols=clamp(Math.round(columns)||DEFAULT_DISPLAY.panelColumns,3,12);return {cols,rows:Math.max(2,Math.round(cols*9/16))};}
export function sanitizeDisplay(raw){return {led:typeof raw?.led==='boolean'?raw.led:DEFAULT_DISPLAY.led,pitch:Number.isFinite(raw?.pitch)?clamp(Math.round(raw.pitch),3,20):DEFAULT_DISPLAY.pitch,panelColumns:panelGridDimensions(raw?.panelColumns).cols,strength:Number.isFinite(raw?.strength)?clamp(raw.strength,0,.85):DEFAULT_DISPLAY.strength};}
export const TARGETS=['None','Motion','Brightness','Particles','Scale'];
export const newScene=(start,end,name='Scene')=>({id:uid(),name,start,end,style:'nebula',primary:STYLE_PRESETS.nebula.primary,accent:STYLE_PRESETS.nebula.accent,motif:'',prompt:'',motion:.8,reactivity:1.1,variation:.4,mapping:{low:'Scale',mid:'Motion',high:'Particles'},stemMix:stemDefaults(),asset:null,useMedia:true});
export function demoProject(){
 const specs=[['A',0,8,'noir','#26282e','#d9d5c8','First light','Black and white film grain and slow drifting chiaroscuro shadows',.55,.65,.2],['B',8,16,'ink','#292e38','#d1c5af','First light','Organic black ink drifting through warm off-white smoke',.75,.9,.3],['C',16,24,'embers','#5a231e','#e9ad72','Solar bloom','Burnt orange sparks drifting through dark smoky air',1.3,1.45,.65],['A′',24,32,'dusk','#37253e','#d08878','First light','Dreamy dusky rose light leaks and defocused violet bokeh',.5,.6,.2]];
 return {version:1,name:'Afterimage',duration:32,audioName:'Demo sequence',demo:true,stemAnalysis:null,display:sanitizeDisplay(),scenes:specs.map(([name,start,end,style,primary,accent,motif,prompt,motion,reactivity,variation])=>({...newScene(start,end,name),style,primary,accent,motif,prompt,motion,reactivity,variation}))};
}
export function sceneAt(scenes,t){return scenes.find(s=>t>=s.start&&t<s.end)??scenes.at(-1);}
export function splitScene(scenes,t){
 const i=scenes.findIndex(s=>t>s.start+.15&&t<s.end-.15);if(i<0)return null;
 const a=scenes[i],b={...a,id:uid(),name:/^[A-Z]+′?$/.test(a.name)?a.name.replace(/′$/,'')+'′':a.name+' 2',start:t,mapping:{...a.mapping},stemMix:sanitizeStemMix(a.stemMix)};
 return {scenes:[...scenes.slice(0,i),{...a,end:t},b,...scenes.slice(i+1)],selected:b.id};
}
export function resizeBoundary(scenes,i,t){
 if(i<0||i>=scenes.length-1)return scenes;
 t=clamp(t,scenes[i].start+.15,scenes[i+1].end-.15);
 return scenes.map((s,j)=>j===i?{...s,end:t}:j===i+1?{...s,start:t}:s);
}
export function mergeScene(scenes,id){
 const i=scenes.findIndex(s=>s.id===id);if(scenes.length<2||i<0)return null;
 const j=i===0?1:i-1,merged={...scenes[j],start:Math.min(scenes[i].start,scenes[j].start),end:Math.max(scenes[i].end,scenes[j].end)};
 return {scenes:scenes.filter(s=>s.id!==id).map(s=>s.id===merged.id?merged:s),selected:merged.id};
}
export function setSceneRange(scenes,id,start,end){
 const i=scenes.findIndex(s=>s.id===id);if(i<0)return scenes;
 let next=resizeBoundary(scenes,i-1,start);return resizeBoundary(next,i,end);
}
export function fitScenes(scenes,duration){const old=scenes.at(-1)?.end||1;return scenes.map((s,i)=>({...s,start:s.start/old*duration,end:i===scenes.length-1?duration:s.end/old*duration}));}
export function formatTime(t){t=Math.max(0,Number(t)||0);const mins=Math.floor(t/60),secs=Math.floor(t%60),dec=Math.floor((t*10)%10);return String(mins).padStart(2,'0')+':'+String(secs).padStart(2,'0')+'.'+dec;}
export function sanitizeProject(raw){
 if(!raw||raw.version!==1||!Number.isFinite(raw.duration)||raw.duration<=.3||!Array.isArray(raw.scenes)||!raw.scenes.length||raw.scenes.length>512)throw Error('Invalid VisualScore project.');
 const duration=raw.duration,ids=new Set();let prev=0;
 const oldNames=/^(Intro|Verse|Chorus|Bridge|Outro)$/i,legacy=raw.scenes.every(item=>oldNames.test(item?.name||'')),legacyMap=new Map();
 const scenes=raw.scenes.map((item,i)=>{
  if(!item||!Number.isFinite(item.start)||!Number.isFinite(item.end)||Math.abs(item.start-prev)>.015||item.end<=item.start||item.end>duration+.015)throw Error('Invalid scene boundaries.');
  const id=typeof item.id==='string'&&!ids.has(item.id)?item.id:uid();ids.add(id);const base=newScene(prev,item.end);
  let name=String(item.name||'Section').slice(0,40);
  if(legacy){const key=name.toLowerCase();if(!legacyMap.has(key))legacyMap.set(key,String.fromCharCode(65+legacyMap.size));name=legacyMap.get(key);if(raw.demo&&key==='outro'&&legacyMap.has('intro'))name='A′';}
  const s={...base,id,name,useMedia:item.useMedia!==false,end:i===raw.scenes.length-1?duration:item.end,style:STYLES.includes(item.style)?item.style:'nebula',motif:String(item.motif||'').slice(0,60),prompt:String(item.prompt||'').slice(0,1000)};
  for(const k of ['primary','accent'])if(/^#[0-9a-f]{6}$/i.test(item[k]))s[k]=item[k];
  for(const [k,max] of [['motion',2],['reactivity',2],['variation',1]])if(Number.isFinite(item[k]))s[k]=clamp(item[k],0,max);
  for(const k of ['low','mid','high'])if(TARGETS.includes(item.mapping?.[k]))s.mapping[k]=item.mapping[k];
  s.stemMix=sanitizeStemMix(item.stemMix,TARGETS);
  if(item.asset?.name)s.asset={name:String(item.asset.name).slice(0,180),type:item.asset.type==='video'?'video':'image',url:null};
  prev=item.end;return s;
 });
 if(Math.abs(prev-duration)>.015)throw Error('Score does not cover the full duration.');
 return {version:1,name:String(raw.name||'Untitled').slice(0,60),duration,stemAnalysis:sanitizeStemAnalysis(raw.stemAnalysis,duration),display:sanitizeDisplay(raw.display),demo:raw.demo===true,audioName:String(raw.audioName||'No audio').slice(0,180),scenes};
}
export function serializeProject(p){return JSON.stringify({...p,scenes:p.scenes.map(s=>({...s,asset:s.asset?{name:s.asset.name,type:s.asset.type}:null}))},null,2);}
export function suggestSections(peaks,duration,max=5){
 // Change-point heuristic over relative local RMS. Not semantic structure detection.
 if(!peaks?.length||duration<1)return [0,duration];
 const bins=Math.min(512,peaks.length),values=Array.from({length:bins},(_,i)=>Math.sqrt(Math.max(0,peaks[Math.floor(i*peaks.length/bins)])));
 const width=Math.max(2,Math.round(bins*1.3/duration)),candidates=[];
 for(let i=width;i<bins-width;i++){
  const pre=values.slice(i-width,i).reduce((a,b)=>a+b,0)/width,post=values.slice(i,i+width).reduce((a,b)=>a+b,0)/width;
  candidates.push({time:i/bins*duration,score:Math.abs(post-pre)});
 }
 candidates.sort((a,b)=>b.score-a.score);const picked=[0,duration],minGap=Math.min(6,Math.max(1,duration/8));
 for(const c of candidates)if(picked.length<max+1&&c.score>.035&&picked.every(t=>Math.abs(t-c.time)>minGap))picked.push(c.time);
 if(picked.length===2){const n=Math.min(4,Math.max(1,Math.floor(duration/4)));for(let i=1;i<n;i++)picked.push(duration*i/n);}
 return picked.sort((a,b)=>a-b);
}

// Approximate formal labels based on similarity of RMS envelopes. Boundaries remain
// the original change-point heuristic; this does not identify musical themes.
export function labelSections(peaks,boundaries){
 const duration=boundaries.at(-1)||1, templates=[],n=12,scale=Math.max(.000001,...(peaks||[]));
 const alphabet=i=>{let out='',k=i+1;while(k){k--;out=String.fromCharCode(65+k%26)+out;k=Math.floor(k/26);}return out;};
 return boundaries.slice(0,-1).map((start,i)=>{
  const end=boundaries[i+1],length=end-start;
  if(!peaks?.length)return alphabet(i);
  const profile=Array.from({length:n},(_,j)=>{
   const l=clamp(Math.floor((start+length*j/n)/duration*peaks.length),0,peaks.length-1),r=clamp(Math.ceil((start+length*(j+1)/n)/duration*peaks.length),l+1,peaks.length);
   return Math.sqrt(peaks.slice(l,r).reduce((sum,x)=>sum+Math.max(0,x)**2,0)/Math.max(1,r-l))/scale;
  });
  let nearest=null,dist=Infinity;
  for(const t of templates){
   const energy=Math.sqrt(profile.reduce((sum,v,j)=>sum+(v-t.profile[j])**2,0)/n);
   const lengthCost=.22*Math.abs(Math.log(length/t.length)),d=energy+lengthCost;
   if(d<dist){dist=d;nearest=t;}
  }
  if(nearest&&dist<=.19)return nearest.label+(dist<=.065?'':'′');
  const label=alphabet(templates.length);templates.push({label,profile,length});return label;
 });
}
