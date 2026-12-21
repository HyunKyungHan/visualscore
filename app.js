import {STEMS,STEM_LABELS,STEM_RATE,STEM_MAX_SECONDS,stemDefaults,stemLevelsAt,sanitizeStemAnalysis,resampleStereo,envelopeFromAudio} from './stems.js?v=060';
import {demoProject,sceneAt,splitScene,mergeScene,setSceneRange,resizeBoundary,fitScenes,clamp,formatTime,sanitizeProject,serializeProject,suggestSections,labelSections,panelGridDimensions,newScene,TARGETS,STYLE_PRESETS,STYLES} from './core.js?v=060';
import {AudioEngine} from './audio.js?v=060';
import {VisualRenderer} from './visuals.js?v=060';
import {HttpVideoGenerator,encodeAudioClip} from './generation.js?v=060';
import {LiveGPU,TemporalCompositor,SectionCompositor} from './live.js?v=060';
import {captureProject,restoreProject,saveRecord,readRecord,listRecords,removeRecord,exportBundle,importBundle} from './projects.js?v=060';
const $=id=>document.getElementById(id),audio=new AudioEngine(),renderer=new VisualRenderer($('preview'));
let project=demoProject(),selected=project.scenes[0].id,mode='studio',position=0,hasAudio=false,zoom=1,stageWindow=null,drag=null,toastTimer=null,lastTick=performance.now(),frames=0,fpsTime=lastTick,stageChannel=null,previewEpoch=performance.now();
let liveAnchor=0,liveRunning=false,aiBusy=false;
let stemWorker=null,stemBusy=false,stemEpoch=0;
let audioFile=null,projectId=null,savedSignature=JSON.stringify(project),savedAudio=null,projectBusy=false,audioLoading=false;
const temporal=new TemporalCompositor(),sectionBlend=new SectionCompositor();
const gpu=new LiveGPU({
 status:text=>{$('liveGpuStatus').textContent=text;if(text.startsWith('GPU error'))$('liveGpuToggle').checked=false;},
 onFrame:message=>{if(stageChannel&&stageWindow&&!stageWindow.closed)stageChannel.postMessage(message);}
});
$('liveGpuToggle').onchange=async()=>{
 if(!$('liveGpuToggle').checked){gpu.stop();return;}
 try{await gpu.enable($('liveGpuToken').value);}catch(e){gpu.stop();$('liveGpuToggle').checked=false;$('liveGpuStatus').textContent=e.message;toast(e.message);}
};
$('liveGpuMix').oninput=()=>{$('liveGpuMixValue').textContent=$('liveGpuMix').value+'%';};

$('aiUrl').value=location.hostname==='127.0.0.1'&&location.port==='8787'?location.origin:'http://127.0.0.1:8787';
for(const style of STYLES){
 const preset=STYLE_PRESETS[style],b=document.createElement('button'),c=document.createElement('canvas'),name=document.createElement('span');
 b.type='button';b.className='style-option';b.dataset.style=style;b.title=preset.label;name.textContent=preset.label;c.setAttribute('aria-hidden','true');
 b.append(c,name);$('styleGrid').append(b);
 const r=new VisualRenderer(c);r.render({...newScene(0,8),style,primary:preset.primary,accent:preset.accent,motif:style},{low:.3,mid:.3,high:.25,rms:.3},3,{led:false},{width:200});
}
function refreshDisplay(){
 const d=project.display;$('ledToggle').checked=d.led;$('ledPitch').value=d.panelColumns;$('ledStrength').value=d.strength;
 const {cols,rows}=panelGridDimensions(d.panelColumns);$('ledPitchValue').textContent=cols+'×'+rows;$('ledStrengthValue').textContent=Math.round(d.strength*100)+'%';
 $('ledPitch').disabled=$('ledStrength').disabled=!d.led;
}
for(const [id,key] of [['ledToggle','led'],['ledPitch','panelColumns'],['ledStrength','strength']])$(id).oninput=e=>{project.display[key]=key==='led'?e.target.checked:Number(e.target.value);refreshDisplay();setStatus('LED display updated');};
function aiState(message,ready=false){$('aiStatus').textContent=message;$('aiStatus').classList.toggle('ready',ready);$('aiBadge').textContent=ready?'AI READY':'AI OPTIONAL';}
function generator(){return new HttpVideoGenerator($('aiUrl').value,$('aiToken').value);}
$('aiTest').onclick=async()=>{try{aiState('Connecting…');const health=await generator().health();aiState(health.ready?'Ready':'Key required',health.ready);$('aiHint').textContent=health.ready?'Backend ready. Generate a selected scene.':'Set FAL_KEY on the proxy and restart.';}catch(e){aiState('Not connected');$('aiHint').textContent=e.message;}};
$('aiGenerate').onclick=async()=>{
 if(aiBusy||projectBusy||audioLoading)return;
 aiBusy=true;$('aiGenerate').disabled=true;
 if(audio.mode==='mic'){toast('Switch to Studio and choose recorded audio.');aiBusy=false;$('aiGenerate').disabled=false;return;}
 const scene=selectedScene(),owner=project;
 if(scene.end-scene.start<2){toast('Choose a scene at least 2 seconds long.');aiBusy=false;$('aiGenerate').disabled=false;return;}
 try{
  const gen=generator(),health=await gen.health();
  if(!health.ready){aiState('Key required');throw Error('Start the backend with FAL_KEY first.');}
  aiState('Ready',true);
  if(!confirm('Generate an AI video? The first 2–8 seconds of this scene and its prompt will go to your configured backend and fal.ai. Provider fees may apply.'))return;
  aiBusy=true;$('aiGenerate').disabled=true;$('aiGenerate').textContent='Generating…';$('aiHint').textContent='Generating '+scene.name+' · this may take several minutes.';
  if(!await ensureAudio()||!audio.buffer)throw Error('Import the original audio first.');
  const clip=encodeAudioClip(audio.buffer,scene.start,scene.end),prompt=scene.prompt.trim()||STYLE_PRESETS[scene.style].prompt;
  const result=await gen.generate({prompt,audio:clip});
  if(project!==owner||!owner.scenes.some(s=>s.id===scene.id))throw Error('Generation finished, but the original scene was removed. No media was attached.');
  const target=owner.scenes.find(s=>s.id===scene.id);const old=target.asset?.url;if(old&&!owner.scenes.some(s=>s.id!==target.id&&s.asset?.url===old))URL.revokeObjectURL(old);
  target.useMedia=true;target.asset={name:target.name.replace(/[^a-z0-9_-]/gi,'-')+'-ai.mp4',type:'video',url:URL.createObjectURL(result.blob),generated:true};
  await selectScene(target.id,true);setStatus('AI video attached');$('aiHint').textContent='Generated video attached. Save the project or download the clip.';toast('AI video generated and attached.');
 }catch(e){$('aiHint').textContent=e.message;toast(e.message); }
 finally{aiBusy=false;$('aiGenerate').disabled=false;$('aiGenerate').textContent='✦ Generate scene video';renderInspector();}
};
$('downloadAsset').onclick=()=>{const asset=selectedScene().asset;if(!asset?.generated||!asset.url)return;const a=document.createElement('a');a.href=asset.url;a.download=asset.name;a.click();};
const BAND_PRESETS=['noir','ink','dusk','embers','rain','feedback'];
const dummyPeaks=Array.from({length:2000},(_,i)=>(.10+.25*Math.abs(Math.sin(i*.26))*Math.abs(Math.sin(i*.037)))*[.55,.8,1.2,.55][Math.min(3,Math.floor(i/500))]);
const selectedScene=()=>project.scenes.find(s=>s.id===selected)||project.scenes[0];
const current=()=>mode==='live'&&audio.mode==='mic'?selectedScene():sceneAt(project.scenes,position);
function toast(message){if($('projectLibrary').open){$('libraryNotice').textContent=message;$('libraryNotice').hidden=false;} $('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3400);}
const STEM_COLORS={drums:'#e59b62',bass:'#65b6be',guitar:'#9aca84',vocals:'#c294df'};
function refreshStemStatus(){
 $('separateStems').disabled=stemBusy||audio.mode==='mic';$('importStems').disabled=stemBusy||audio.mode==='mic';
 if(!stemBusy)$('stemStatus').textContent=project.stemAnalysis?(project.stemAnalysis.method==='demucs-6s'?'Demucs analysis saved':'Imported stem envelopes')+' · 4 layers ready':'HTDemucs · 6-stem analysis';
}
function renderStemRows(s){
 const rows=$('stemRows');rows.replaceChildren();s.stemMix??=stemDefaults();
 for(const k of STEMS){
  const r=document.createElement('div');r.className='stem-row';r.style.setProperty('--stem-color',STEM_COLORS[k]);
  const l=document.createElement('label');l.className='stem-label';l.textContent=STEM_LABELS[k];l.htmlFor='gain-'+k;
  const slider=document.createElement('div');slider.className='stem-slider';const i=document.createElement('input');i.type='range';i.id='gain-'+k;i.min=0;i.max=2;i.step=.05;i.value=s.stemMix[k].gain;i.setAttribute('aria-label',STEM_LABELS[k]+' visual strength');
  const o=document.createElement('output');o.textContent=s.stemMix[k].gain.toFixed(2)+'×';slider.append(i,o);
  i.oninput=()=>{s.stemMix[k].gain=Number(i.value);o.textContent=Number(i.value).toFixed(2)+'×';setStatus('Instrument strength edited');};
  const sel=document.createElement('select');sel.setAttribute('aria-label',STEM_LABELS[k]+' visual target');for(const t of TARGETS){const opt=document.createElement('option');opt.value=t;opt.textContent=t;sel.append(opt);}sel.value=s.stemMix[k].target;sel.onchange=()=>{s.stemMix[k].target=sel.value;setStatus('Instrument target edited');};
  const meter=document.createElement('div');meter.className='stem-meter';const bar=document.createElement('i');bar.id='stem-level-'+k;meter.append(bar);r.append(l,slider,sel,meter);rows.append(r);
 }
}
function updateStemMeters(levels,source){
 const label={mix:'Mix only · band mapping',recorded:'Recorded instrument layers',mixer:'Live isolated mixer channels',reference:'Recorded reference · not live isolation'}[source];
 if($('stemSource').textContent!==label)$('stemSource').textContent=label;
 for(const k of STEMS){const bar=$('stem-level-'+k);if(bar)bar.style.width=Math.round((levels?.[k]||0)*100)+'%';}
}
function endStemWork(message){
 ++stemEpoch;stemWorker?.terminate();stemWorker=null;stemBusy=false;$('cancelStems').hidden=true;$('stemProgress').hidden=true;refreshStemStatus();
 if(message)$('stemStatus').textContent=message;
}
$('cancelStems').onclick=()=>endStemWork('Separation cancelled.');
$('separateStems').onclick=async()=>{
 if(!readyToStore()||audio.mode==='mic')return;
 if(!await ensureAudio())return;
 if(!audio.buffer||project.duration>STEM_MAX_SECONDS){toast('Choose a reference song up to 30 minutes.');return;}
 if(!confirm('Analyze locally with HTDemucs. The first run downloads a ~136 MB model; separation may take several minutes and substantial memory. Your audio stays in this browser. Continue?'))return;
 audio.pause();stemBusy=true;const epoch=++stemEpoch;$('cancelStems').hidden=false;$('stemProgress').hidden=false;$('stemProgress').value=0;$('stemStatus').textContent='Preparing audio…';refreshStemStatus();
 try{
  const pcm=await resampleStereo(audio.buffer);if(!stemBusy||epoch!==stemEpoch)return;
  stemWorker=new Worker(new URL('./stem-worker.js?v=060',import.meta.url),{type:'module'});
  const worker=stemWorker,owner=project;
  worker.onmessage=({data})=>{
   if(worker!==stemWorker||project!==owner)return;
   if(data.type==='progress'){$('stemStatus').textContent=data.message;$('stemProgress').value=data.progress;}
   else if(data.type==='done'){const a=sanitizeStemAnalysis(data.analysis,owner.duration);if(!a){endStemWork('Invalid analysis result.');return;}owner.stemAnalysis=a;endStemWork('Demucs analysis ready · 4 layers');setStatus('Instrument analysis complete');toast('Instrument layers ready. Save project to keep them.');}
   else if(data.type==='error'){endStemWork('Separation failed: '+data.message);toast('Separation failed. You can import separated stems instead.');}
  };
  worker.onerror=e=>{endStemWork('Separation worker failed: '+(e.message||'browser limitation'));};
  const left=pcm.getChannelData(0).slice(),right=pcm.getChannelData(1).slice();worker.postMessage({type:'analyze',left,right,duration:owner.duration},[left.buffer,right.buffer]);
 }catch(e){endStemWork('Separation failed: '+e.message);}
};
$('importStems').onclick=()=>{if(readyToStore()&&audio.mode!=='mic')$('stemInput').click();};
$('stemInput').onchange=async e=>{
 const files=Array.from(e.target.files);e.target.value='';if(!files.length||!readyToStore())return;
 if(!await ensureAudio())return;
 const owner=project;if(owner.duration>STEM_MAX_SECONDS){toast('Reference song exceeds 30 minutes.');return;}
 const matched=Object.fromEntries(STEMS.map(k=>[k,files.find(f=>new RegExp('(^|[^a-z])'+k.replace(/s$/,'s?')+'([^a-z]|$)','i').test(f.name))]));
 if(STEMS.some(k=>!matched[k])){toast('Select all four named stems: drums, bass, guitar, vocals.');return;}
 stemBusy=true;refreshStemStatus();
 try{const layers={};for(const k of STEMS){$('stemStatus').textContent='Reading '+STEM_LABELS[k]+'…';const decoded=await audio.ctx.decodeAudioData(await matched[k].arrayBuffer());if(Math.abs(decoded.duration-owner.duration)>.25)throw Error(STEM_LABELS[k]+' length does not match reference song.');layers[k]=envelopeFromAudio(decoded,owner.duration);}
  owner.stemAnalysis=sanitizeStemAnalysis({method:'imported-stems',duration:owner.duration,rate:STEM_RATE,layers},owner.duration);endStemWork('Imported · 4 layers ready');setStatus('Imported instrument envelopes');toast('Instrument layers ready. Save project to keep them.');
 }catch(err){endStemWork('Import failed: '+err.message);}
};
function setStatus(s){$('timelineStatus').textContent=s;}
function sceneLabel(s){return s.name||'Scene';}
function refresh(){
 $('projectName').value=project.name;$('duration').textContent=formatTime(project.duration);$('sceneCount').textContent=project.scenes.length+' scene'+(project.scenes.length===1?'':'s');$('audioName').textContent=project.audioName;
 $('audioMeta').textContent=audio.mode==='mic'?'Live microphone input':hasAudio?(audio.tempo?'Estimated '+audio.tempo+' BPM':'Audio loaded')+' · '+formatTime(project.duration):project.demo?'Synthetic rehearsal · 120 BPM':'Re-import audio to play';
 $('sourceHint').textContent=audio.mode==='mic'?'Microphone is not routed to speakers.':'Audio stays local unless you generate AI video.';
 $('mic').textContent=audio.mode==='mic'?'●  Disable live input':'●  Enable live input';$('mic').classList.toggle('live-on',audio.mode==='mic');
 $('studioMode').classList.toggle('seg-active',mode==='studio');$('liveMode').classList.toggle('seg-active',mode==='live');$('previewStatus').textContent=mode==='live'?'Live mode':'Preview';
 $('autoScenes').disabled=!hasAudio&&!project.demo;$('split').disabled=mode==='live';$('addScene').disabled=mode==='live';
 renderList();renderInspector();renderTimeline();updateTime();refreshDisplay();refreshStemStatus();
}
function renderList(){
 const list=$('sceneList');list.replaceChildren();
 for(const [i,s] of project.scenes.entries()){
  const b=document.createElement('button');b.className='scene-item'+(s.id===selected?' selected':'');b.setAttribute('aria-label','Select '+sceneLabel(s));
  const thumb=document.createElement('span');thumb.className='scene-thumb';thumb.style.setProperty('--primary',s.primary);thumb.style.setProperty('--accent',s.accent);
  const copy=document.createElement('span');copy.className='scene-item-copy';const name=document.createElement('strong');name.textContent=sceneLabel(s);const time=document.createElement('span');time.textContent=formatTime(s.start).slice(0,-2)+' – '+formatTime(s.end).slice(0,-2);copy.append(name,time);
  const index=document.createElement('span');index.className='scene-index';index.textContent=String(i+1).padStart(2,'0');b.append(thumb,copy,index);b.onclick=()=>selectScene(s.id,true);list.append(b);
 }
}
function applyStyle(style){
 const s=selectedScene(),preset=STYLE_PRESETS[style];if(!preset)return;
 Object.assign(s,{style,primary:preset.primary,accent:preset.accent,prompt:preset.prompt,useMedia:false});
 renderList();renderInspector();renderTimeline();setStatus('Background assigned to '+s.name);
}
function renderTimelineEditor(){
 const s=selectedScene(),select=$('timelineBackground');$('timelineSectionName').value=s.name;
 select.replaceChildren();
 for(const style of STYLES){const option=document.createElement('option');option.value=style;option.textContent=STYLE_PRESETS[style].label;select.append(option);}
 if(s.asset){const o=document.createElement('option');o.value='media';o.textContent='Attached '+s.asset.type+(s.asset.url?'':' (relink required)');select.append(o);}
 select.value=s.asset&&s.useMedia!==false?'media':s.style;
 $('timelineRemoveMedia').disabled=!s.asset;
 $('timelineAssetHint').textContent=s.asset?s.asset.name+(s.useMedia===false?' · saved, inactive':''):'';
}
$('timelineSectionName').onchange=()=>{const s=selectedScene(),v=$('timelineSectionName').value.trim();if(v)s.name=v;renderList();renderInspector();renderTimeline();setStatus('Section label edited');};
$('timelineSectionName').onkeydown=e=>{if(e.key==='Enter')e.target.blur();};
$('timelineBackground').onchange=()=>{const v=$('timelineBackground').value;if(v==='media'){selectedScene().useMedia=true;renderList();renderInspector();renderTimeline();setStatus('Media background selected');}else applyStyle(v);};
$('timelineUpload').onclick=()=>$('assetInput').click();
$('timelineRemoveMedia').onclick=()=>removeMedia();
function renderInspector(){
 const s=selectedScene(),i=project.scenes.indexOf(s);$('sceneNumber').textContent=String(i+1).padStart(2,'0');
 for(const [id,k] of [['sceneName','name'],['primaryColor','primary'],['accentColor','accent'],['motif','motif'],['prompt','prompt'],['motion','motion'],['reactivity','reactivity'],['variation','variation']])$(id).value=s[k];
 $('start').value=s.start.toFixed(1);$('end').value=s.end.toFixed(1);$('start').disabled=i===0;$('end').disabled=i===project.scenes.length-1;
 for(const b of document.querySelectorAll('.style-option'))b.classList.toggle('active',b.dataset.style===s.style);
 $('motionValue').textContent=s.motion.toFixed(2)+'×';$('reactValue').textContent=s.reactivity.toFixed(2)+'×';$('variationValue').textContent=Math.round(s.variation*100)+'%';
 $('assetName').textContent=s.asset?(s.asset.url?s.asset.name:s.asset.name+' · relink required'):'Optional background media';$('clearAsset').disabled=!s.asset;$('deleteScene').disabled=project.scenes.length<2;
 $('downloadAsset').hidden=!s.asset?.generated||!s.asset.url;
 renderStemRows(s);
 const rows=$('mappingRows');rows.replaceChildren();for(const [b,label] of [['low','Low'],['mid','Mid'],['high','High']]){const row=document.createElement('div');row.className='mapping';const l=document.createElement('label');l.textContent=label;l.htmlFor='map-'+b;const sel=document.createElement('select');sel.id='map-'+b;for(const target of TARGETS){const o=document.createElement('option');o.textContent=target;o.value=target;sel.append(o);}sel.value=s.mapping[b];sel.onchange=()=>{selectedScene().mapping[b]=sel.value;setStatus('Mapping edited');};row.append(l,sel);rows.append(row);}
}
function drawWave(){
 const c=$('waveform'),r=c.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);c.width=Math.max(1,Math.floor(r.width*dpr));c.height=42*dpr;const g=c.getContext('2d'),w=c.width,h=c.height,p=audio.peaks.length?audio.peaks:(project.demo?dummyPeaks:[]),max=Math.max(.001,...p),n=Math.floor(w/(3*dpr));g.clearRect(0,0,w,h);g.fillStyle='#729b6c';for(let i=0;i<n;i++){const a=p[Math.floor(i/n*p.length)]||0,amp=clamp(a/max,0,1)*h*.46;g.fillRect(i*3*dpr,h/2-amp,1.6*dpr,Math.max(1,amp*2));}
 g.fillStyle='#52634f';g.fillRect(0,h/2,w,.5*dpr);
}
function renderTimeline(){
 renderTimelineEditor();
 const duration=project.duration,track=$('timelineCanvas');track.style.width=zoom*100+'%';$('zoomLabel').textContent=Math.round(zoom*100)+'%';$('ruler').replaceChildren();
 const interval=[.5,1,2,5,10,15,30,60,120,300].find(x=>duration/x<=9*zoom)||Math.ceil(duration/(9*zoom));for(let t=0;t<=duration+.0001;t+=interval){const tick=document.createElement('span');tick.className='tick';tick.style.left=t/duration*100+'%';tick.textContent=formatTime(t).slice(0,-2);$('ruler').append(tick);}
 for(const id of ['sceneTrack','reactionTrack','motifTrack'])$(id).replaceChildren();
 project.scenes.forEach((s,i)=>{
  const left=s.start/duration*100+'%',width=(s.end-s.start)/duration*100+'%';
  const b=document.createElement('div');b.className='timeline-block'+(s.id===selected?' selected':'');b.dataset.scene=s.id;b.style.left=left;b.style.width=width;b.style.background='linear-gradient(105deg,'+s.primary+', '+s.primary+'bb)';b.tabIndex=0;b.setAttribute('role','button');b.setAttribute('aria-label','Select scene '+sceneLabel(s));
  const label=document.createElement('span');label.className='block-name';label.textContent=sceneLabel(s);const bg=document.createElement('span');bg.className='block-bg';bg.textContent=s.asset&&s.useMedia!==false?s.asset.name:STYLE_PRESETS[s.style].label;const title=document.createElement('span');title.className='block-title';title.append(label,bg);
  const dur=document.createElement('span');dur.className='block-duration';dur.textContent=(s.end-s.start).toFixed(1)+'s';b.append(title,dur);b.title=sceneLabel(s)+' · '+bg.textContent;
  if(i<project.scenes.length-1){const h=document.createElement('span');h.className='handle';h.title='Drag to resize scene boundary';h.addEventListener('pointerdown',e=>{e.stopPropagation();e.preventDefault();drag={index:i};document.body.style.cursor='ew-resize';});b.append(h);}
  b.onclick=e=>{e.stopPropagation();if(!drag)selectScene(s.id,true);};b.onkeydown=e=>{if(e.key==='Enter')selectScene(s.id,true);};$('sceneTrack').append(b);
  for(const [trackId,cls,text] of [['reactionTrack','',Math.round(s.reactivity*100)+'% · '+s.mapping.low],['motifTrack',' motif',s.motif||'—']]){const p=document.createElement('div');p.className='pattern-block'+cls+(s.id===selected?' selected':'');p.style.left=left;p.style.width=width;p.textContent=text;p.onclick=e=>{e.stopPropagation();selectScene(s.id,false);};$(trackId).append(p);}
 });drawWave();updateTime();
}
function updateTime(){const p=clamp(position,0,project.duration);$('currentTime').textContent=formatTime(p);$('playhead').style.left=(p/project.duration*100)+'%';$('currentScene').textContent=sceneLabel(current()).toUpperCase();}
async function ensureAudio(){
 if(hasAudio)return true;
 if(!project.demo){toast('Re-import the project audio first.');return false;}
 await audio.loadDemo(project.duration);hasAudio=true;project.audioName='Demo sequence';refresh();return true;
}
async function seek(t){position=clamp(t,0,project.duration);if(audio.mode==='mic'){liveAnchor=performance.now()-position*1000;}else if(hasAudio)await audio.seek(position);updateTime();}
async function selectScene(id,jump){selected=id;if(jump){const s=selectedScene();await seek(s.start);}renderList();renderInspector();renderTimeline();}
async function togglePlay(){
 try{
  if(audio.mode==='mic'){liveRunning=!liveRunning;if(liveRunning)liveAnchor=performance.now()-position*1000;}
  else{if(!await ensureAudio())return;if(audio.playing){audio.pause();position=audio.position;}else{await audio.seek(position);await audio.play();}}
 }catch(e){toast(e.message);}
}
async function switchMode(next){if(next===mode)return;mode=next;if(next==='studio'&&audio.mode==='mic'){audio.stopMic();liveRunning=false;}refresh();}
async function toggleMic(){
 if(audio.mode==='mic'){audio.stopMic();liveRunning=false;refresh();setStatus('Live input stopped');return;}
 try{const mic=await audio.startMic({multichannel:$('multiChannel').checked});mode='live';liveRunning=true;liveAnchor=performance.now()-position*1000;refresh();setStatus('Microphone active');toast(mic.separated?'4 mixer channels active · instruments isolated.':$('multiChannel').checked?'Fewer than 4 input channels available · using mixed audio.':'Live input enabled. Cue scenes manually.');}catch(e){toast('Microphone: '+e.message);}
}
function patchScene(k,v,redraw=true){const s=selectedScene();s[k]=v;if(redraw){renderList();renderTimeline();}setStatus('Scene edited');}
function split(){if(mode==='live'){toast('Switch to Studio to edit the score.');return;}const result=splitScene(project.scenes,position);if(!result){toast('Move the playhead inside a scene first.');return;}project.scenes=result.scenes;selected=result.selected;refresh();setStatus('Scene split');}
function jump(step){const i=project.scenes.indexOf(mode==='live'&&audio.mode==='mic'?selectedScene():current());const s=project.scenes[clamp(i+step,0,project.scenes.length-1)];selectScene(s.id,true);}
$('upload').onclick=()=>$('audioInput').click();$('audioInput').onchange=async e=>{const file=e.target.files[0];if(!file)return;if(!readyToStore()){e.target.value='';return;}try{audioLoading=true;const duration=await audio.loadFile(file);audioFile=file;project.stemAnalysis=null;project.scenes=fitScenes(project.scenes,duration);project.audioName=file.name;project.demo=false;project.duration=duration;hasAudio=true;position=0;mode='studio';liveRunning=false;refresh();setStatus('Audio imported');toast('Audio loaded. Edit your scenes or suggest sections.');}catch(err){toast('Could not decode audio: '+err.message);}finally{audioLoading=false;}e.target.value='';};
$('mic').onclick=toggleMic;$('play').onclick=togglePlay;$('previous').onclick=()=>jump(-1);$('next').onclick=()=>jump(1);$('restart').onclick=()=>seek(0);$('studioMode').onclick=()=>switchMode('studio');$('liveMode').onclick=()=>switchMode('live');
$('projectName').oninput=e=>{project.name=e.target.value;setStatus('Project renamed');};$('split').onclick=split;$('addScene').onclick=split;
$('autoScenes').onclick=()=>{if(project.scenes.some(s=>s.asset)) {toast('Remove media layers before suggesting new sections.');return;}if(!confirm('Replace the current scene layout with suggested sections?'))return;const peaks=audio.peaks.length?audio.peaks:dummyPeaks,boundaries=suggestSections(peaks,project.duration),names=labelSections(peaks,boundaries);project.scenes=boundaries.slice(0,-1).map((t,i)=>({...newScene(t,boundaries[i+1],names[i]),style:BAND_PRESETS[(names[i].charCodeAt(0)-65)%BAND_PRESETS.length],motif:names[i].replace(/′$/,''),primary:STYLE_PRESETS[BAND_PRESETS[(names[i].charCodeAt(0)-65)%BAND_PRESETS.length]].primary,accent:STYLE_PRESETS[BAND_PRESETS[(names[i].charCodeAt(0)-65)%BAND_PRESETS.length]].accent}));selected=project.scenes[0].id;refresh();setStatus('Suggested sections (energy heuristic)');toast('Sections proposed from audio energy and envelope similarity. Adjust labels or boundaries manually.');};
$('deleteScene').onclick=()=>{const result=mergeScene(project.scenes,selected);if(result){project.scenes=result.scenes;selected=result.selected;refresh();setStatus('Scene merged');}};
for(const [id,k] of [['sceneName','name'],['motif','motif'],['prompt','prompt']])$(id).oninput=e=>patchScene(k,e.target.value,k!=='prompt');
for(const [id,k] of [['primaryColor','primary'],['accentColor','accent']])$(id).oninput=e=>patchScene(k,e.target.value);
for(const [id,k,out] of [['motion','motion','motionValue'],['reactivity','reactivity','reactValue'],['variation','variation','variationValue']])$(id).oninput=e=>{const v=Number(e.target.value);patchScene(k,v,k==='reactivity');$(out).textContent=k==='variation'?Math.round(v*100)+'%':v.toFixed(2)+'×';};
for(const b of document.querySelectorAll('.style-option'))b.onclick=()=>applyStyle(b.dataset.style);
for(const id of ['start','end'])$(id).onchange=()=>{project.scenes=setSceneRange(project.scenes,selected,Number($('start').value),Number($('end').value));refresh();};
$('timelineCanvas').addEventListener('pointerdown',e=>{if(e.target.closest('.timeline-block,.pattern-block')||drag)return;const r=$('timelineCanvas').getBoundingClientRect();seek((e.clientX-r.left)/r.width*project.duration);});
window.addEventListener('pointermove',e=>{if(!drag)return;const r=$('timelineCanvas').getBoundingClientRect();project.scenes=resizeBoundary(project.scenes,drag.index,(e.clientX-r.left)/r.width*project.duration);renderTimeline();});
function stopDrag(){if(drag){drag=null;document.body.style.cursor='';renderList();renderInspector();setStatus('Boundary adjusted');}}
window.addEventListener('pointerup',stopDrag);window.addEventListener('pointercancel',stopDrag);
$('zoomIn').onclick=()=>{zoom=clamp(zoom*1.25,1,5);renderTimeline();};$('zoomOut').onclick=()=>{zoom=clamp(zoom/1.25,1,5);renderTimeline();};
$('addAsset').onclick=()=>$('assetInput').click();$('assetInput').onchange=e=>{const file=e.target.files[0];if(!file)return;if(!file.type.startsWith('image/')&&!file.type.startsWith('video/')){toast('Choose an image or video file.');return;}const old=selectedScene().asset?.url;if(old&&!project.scenes.some(s=>s.id!==selected&&s.asset?.url===old))URL.revokeObjectURL(old);selectedScene().useMedia=true;selectedScene().asset={name:file.name,type:file.type.startsWith('video/')?'video':'image',url:URL.createObjectURL(file)};renderInspector();renderTimeline();toast('Media background assigned.');e.target.value='';};
function removeMedia(){const s=selectedScene(),url=s.asset?.url;if(s.asset?.generated&&!confirm('Remove the generated video from this section? Save or export a copy first if you want to keep it.'))return;s.asset=null;s.useMedia=false;if(url&&!project.scenes.some(s=>s.asset?.url===url))URL.revokeObjectURL(url);renderInspector();renderTimeline();}
$('clearAsset').onclick=removeMedia;
const signature=()=>JSON.stringify(project);
function isDirty(){return signature()!==savedSignature||audioFile!==savedAudio;}
function mayReplace(){return !isDirty()||confirm('There are unsaved project changes. Open another project without saving them?');}
function readyToStore(){if(projectBusy||audioLoading||aiBusy||stemBusy){toast('Wait for the current audio, generation or project operation to finish.');return false;}return true;}
function saveInfo(record){const missing=record.score.scenes.filter(s=>s.asset).length-record.media.length;return record.media.length+' media · '+(record.audio?'audio included':record.score.demo?'demo audio':'audio not included')+(missing?' · '+missing+' media to relink':'');}
function saveOptions(id){return {id,audio:audioFile,selected,position,zoom,mix:Number($('liveGpuMix').value)};}
async function saveCurrent(copy=false){
 if(!readyToStore())return;
 const owner=project,id=copy||!projectId?crypto.randomUUID():projectId,originalSignature=signature(),source=audioFile;
 const snapshot={...project,name:project.name.trim()||'Untitled'};
 if(copy){const name=prompt('Name for the saved copy',snapshot.name+' copy');if(name===null)return;snapshot.name=name.trim().slice(0,60)||'Untitled copy';}
 projectBusy=true;$('save').disabled=true;$('saveScore').disabled=true;$('saveCopy').disabled=true;
 try{
  const record=await captureProject(snapshot,saveOptions(id));await saveRecord(record);
  if(project===owner){projectId=id;if(signature()===originalSignature){project.name=snapshot.name;$('projectName').value=project.name;savedSignature=signature();savedAudio=source;}else{savedSignature=originalSignature;savedAudio=source;}}
  setStatus('Saved locally · '+new Date(record.updated).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}));toast('Project saved · '+saveInfo(record));
  if($('projectLibrary').open)await refreshLibrary();
 }catch(e){toast('Save failed: '+e.message+'. Export a project file as backup.');setStatus('Save failed · use Export project file');}
 finally{projectBusy=false;$('save').disabled=false;$('saveScore').disabled=false;$('saveCopy').disabled=false;}
}
async function replaceProject(record,storedId=null){
 const next=restoreProject(record);
 try{if(next.audio)await audio.loadFile(next.audio);else{audio.stop();audio.stopMic();audio.buffer=null;audio.peaks=[];audio.tempo=null;}}
 catch(e){for(const s of next.score.scenes)if(s.asset?.url)URL.revokeObjectURL(s.asset.url);throw Error('Saved audio could not be decoded: '+e.message);}
 for(const s of project.scenes)if(s.asset?.url)URL.revokeObjectURL(s.asset.url);
 gpu.stop();$('liveGpuToggle').checked=false;project=next.score;audioFile=next.audio;hasAudio=!!next.audio;projectId=storedId;
 selected=next.view.selected;position=next.view.position;zoom=next.view.zoom;mode='studio';liveRunning=false;
 $('liveGpuMix').value=next.view.mix;$('liveGpuMix').oninput();if(hasAudio)await audio.seek(position);
 savedSignature=storedId?signature():null;savedAudio=audioFile;
 refresh();setStatus(storedId?'Saved project opened':'Imported project · save to keep it');
 const missing=project.scenes.filter(s=>s.asset&&!s.asset.url).length;
 toast('Project opened'+(!project.demo&&!hasAudio?' · relink audio':'')+(missing?' · '+missing+' media to relink':''));
 if($('projectLibrary').open)$('projectLibrary').close();
}
async function refreshLibrary(){
 const list=$('savedProjectList');list.replaceChildren();
 const message=text=>{const p=document.createElement('p');p.className='saved-project-empty';p.textContent=text;list.append(p);};
 try{
  const records=await listRecords();
  if(!records.length){message('No saved projects yet. Save your current score to reuse it here.');return;}
  for(const r of records){
   const row=document.createElement('div');row.className='saved-project-row';
   const info=document.createElement('div');info.className='saved-project-info';const name=document.createElement('strong');name.textContent=r.name+(r.id===projectId?' · current':'');const details=document.createElement('small');
   details.textContent=formatTime(r.duration).slice(0,-2)+' · '+r.sections+' sections · '+r.media+' media · '+new Date(r.updated).toLocaleString();info.append(name,details);
   const open=document.createElement('button');open.className='button secondary';open.textContent='Open';open.setAttribute('aria-label','Open '+r.name);open.onclick=async()=>{
    if(!readyToStore()||!mayReplace())return;projectBusy=true;
    try{const record=await readRecord(r.id);if(!record)throw Error('Project no longer exists.');await replaceProject(record,r.id);}catch(e){toast(e.message);}finally{projectBusy=false;}
   };
   const remove=document.createElement('button');remove.className='icon-button';remove.textContent='×';remove.setAttribute('aria-label','Delete '+r.name);remove.onclick=async()=>{
    if(!readyToStore()||!confirm('Delete the saved copy of “'+r.name+'” from this browser? Exported files are not affected.'))return;
    projectBusy=true;try{await removeRecord(r.id);if(projectId===r.id){projectId=null;savedSignature=null;}await refreshLibrary();}catch(e){toast(e.message);}finally{projectBusy=false;}
   };row.append(info,open,remove);list.append(row);
  }
 }catch(e){message('Local library unavailable: '+e.message+'. You can still export and import files.');}
}
$('save').onclick=()=>saveCurrent();$('saveScore').onclick=()=>saveCurrent();$('saveCopy').onclick=()=>saveCurrent(true);
$('open').onclick=()=>{$('libraryNotice').hidden=true;$('projectLibrary').showModal();refreshLibrary();};
$('closeLibrary').onclick=()=>$('projectLibrary').close();
$('importProject').onclick=()=>{if(readyToStore())$('projectInput').click();};
$('exportProject').onclick=async()=>{
 if(!readyToStore())return;projectBusy=true;
 try{
  const record=await captureProject(project,saveOptions(crypto.randomUUID())),blob=exportBundle(record),a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=(project.name.trim()||'visualscore').replace(/[\\/:*?"<>|]/g,'-')+'.visualscore';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);setStatus('Portable project exported');toast('Project exported · '+saveInfo(record));
 }catch(e){toast('Export failed: '+e.message);}finally{projectBusy=false;}
};
$('projectInput').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f||!readyToStore()||!mayReplace())return;projectBusy=true;try{await replaceProject(await importBundle(f));}catch(err){toast(err.message);}finally{projectBusy=false;}};
$('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if($('previewContainer').requestFullscreen)await $('previewContainer').requestFullscreen();else toast('Fullscreen unavailable. Use Stage output.');}catch(e){toast(e.message);}};
$('stage').onclick=()=>{if(stageWindow&&!stageWindow.closed){stageWindow.focus();return;}if(!('BroadcastChannel'in window)){toast('Stage window is unsupported; use Fullscreen.');return;}const token=crypto.randomUUID();stageChannel?.close();stageChannel=new BroadcastChannel('visualscore-'+token);stageWindow=window.open('./stage.html?v=060#'+token,'visualscore-stage','popup,width=1280,height=720');if(!stageWindow){stageChannel.close();stageChannel=null;toast('Allow pop-ups or use Fullscreen Preview.');}else toast('Stage output opened in a separate window.');};
window.addEventListener('keydown',e=>{if($('projectLibrary').open||e.target.matches('input,textarea,select,button')||e.metaKey||e.ctrlKey)return;if(e.code==='Space'){e.preventDefault();togglePlay();}else if(e.key==='ArrowLeft'){e.preventDefault();jump(-1);}else if(e.key==='ArrowRight'){e.preventDefault();jump(1);}});
new ResizeObserver(()=>drawWave()).observe($('timelineScroll'));
function tick(now){
 if(audio.mode==='mic'){if(liveRunning)position=clamp((now-liveAnchor)/1000,0,project.duration);}else if(hasAudio&&audio.playing)position=audio.position;else if(hasAudio&&audio.position>=project.duration-.01&&audio.offset>=project.duration-.01)position=project.duration;
 const f=audio.features(),s=current(),mix=Number($('liveGpuMix').value)/100;
 const recorded=project.stemAnalysis;
 let source='mix';
 if(f.stems)source='mixer';
 else if(recorded&&audio.mode==='mic'&&$('referenceStems').checked){f.stems=stemLevelsAt(recorded,position);source='reference';}
 else if(recorded&&audio.mode==='file'){f.stems=audio.playing?stemLevelsAt(recorded,position):Object.fromEntries(STEMS.map(k=>[k,0]));source='recorded';}
 updateStemMeters(f.stems,source);

 const clock=(now-previewEpoch)/1000;
 let aiReady=false;
 if(gpu.enabled){
  renderer.render(s,f,clock,{...project.display,led:false});
  const prompt=(s.prompt.trim()||STYLE_PRESETS[s.style].prompt)+', abstract concert visuals, cinematic, no lettering';
  gpu.tick($('preview'),s,prompt,now);
  aiReady=temporal.draw($('preview'),gpu.frame,s.id,mix,f,clock);
  $('engineTag').textContent=aiReady?'LIVE AI · SMOOTH':'GPU WAITING · PROCEDURAL';
 }else{
  temporal.reset();
  renderer.render(s,f,clock,{...project.display,led:false});
  $('engineTag').textContent=s.asset?.generated&&s.useMedia!==false?'AI VIDEO + LIVE FX':s.asset?.url&&s.useMedia!==false?'MEDIA + LIVE FX':'PROCEDURAL ENGINE';
 }
 const sectionTransition=sectionBlend.draw($('preview'),s.id,now,{neural:gpu.enabled,ready:aiReady});
 renderer.led(renderer.ctx,$('preview').width,$('preview').height,project.display);
 if(sectionTransition)$('engineTag').textContent='SECTION TRANSITION';
 $('play').textContent=(audio.playing||liveRunning)?'Ⅱ':'▶';$('play').setAttribute('aria-label',(audio.playing||liveRunning)?'Pause':'Play');$('meter').style.setProperty('--meter',Math.min(100,f.rms*250)+'%');$('levelDb').textContent=f.rms>.00001?Math.round(20*Math.log10(f.rms))+' dB':'−∞ dB';updateTime();
 if(stageChannel&&stageWindow&&!stageWindow.closed&&now-lastTick>30){stageChannel.postMessage({type:'frame',scene:s,features:f,display:project.display,neuralEnabled:gpu.enabled,neuralMix:mix,t:clock});lastTick=now;}
 frames++;if(now-fpsTime>1000){$('fps').textContent=Math.round(frames*1000/(now-fpsTime))+' FPS';frames=0;fpsTime=now;}
 requestAnimationFrame(tick);
}
refresh();requestAnimationFrame(tick);
