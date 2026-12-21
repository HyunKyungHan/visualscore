// Local project library and portable bundles. No network requests except reading local Blob URLs.
import {sanitizeProject,serializeProject,clamp} from './core.js?v=060';
const DB='visualscore-projects',STORE='projects',MAGIC='VSCORE1\n',MAX_MANIFEST=4*1024*1024;
const bad=()=>Error('Invalid VisualScore project file.');
export async function captureProject(project,{id=crypto.randomUUID(),audio=null,selected=null,position=0,zoom=1,mix=85}={},readBlob=async url=>{
 if(!url.startsWith('blob:'))throw Error('Only local media can be saved.');
 const r=await fetch(url);if(!r.ok)throw Error('Could not read attached media.');return r.blob();
}){
 const score=sanitizeProject(JSON.parse(serializeProject(project)));
 const tasks=project.scenes.filter(s=>s.asset?.url).map(async s=>{
  const {id,asset}=s;const blob=await readBlob(asset.url);
  if(!(blob instanceof Blob)||!blob.size)throw Error('Could not save '+asset.name);
  return {scene:id,blob,generated:!!asset.generated};
 });
 const media=await Promise.all(tasks);
 return {version:1,id,updated:Date.now(),score,audio:audio instanceof Blob?audio:null,media,
  view:{selected,position:clamp(Number(position)||0,0,score.duration),zoom:clamp(Number(zoom)||1,1,5),mix:clamp(Number(mix)||0,0,100)}};
}
function checkRecord(r){
 if(!r||r.version!==1||!Array.isArray(r.media)||r.media.length>512)throw bad();
 const score=sanitizeProject(r.score),scenes=new Map(score.scenes.map(s=>[s.id,s])),seen=new Set();
 for(const m of r.media){if(!m||!scenes.get(m.scene)?.asset||seen.has(m.scene)||!(m.blob instanceof Blob)||!m.blob.size)throw bad();seen.add(m.scene);}
 if(r.audio!==null&&!(r.audio instanceof Blob))throw bad();
 return {...r,score,view:{selected:scenes.has(r.view?.selected)?r.view.selected:score.scenes[0].id,position:clamp(Number(r.view?.position)||0,0,score.duration),zoom:clamp(Number(r.view?.zoom)||1,1,5),mix:clamp(Number(r.view?.mix??85)||0,0,100)}};
}
export function restoreProject(record,makeURL=blob=>URL.createObjectURL(blob)){
 const r=checkRecord(record),score=r.score;
 for(const m of r.media){const s=score.scenes.find(s=>s.id===m.scene);s.asset={...s.asset,url:makeURL(m.blob),generated:!!m.generated};}
 return {...r,score};
}
function database(){
 return new Promise((resolve,reject)=>{
  if(!globalThis.indexedDB){reject(Error('Local project storage is not available. Export a project file instead.'));return;}
  const req=indexedDB.open(DB,1);
  req.onupgradeneeded=()=>req.result.createObjectStore(STORE,{keyPath:'id'});
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  req.onblocked=()=>reject(Error('Project storage is blocked. Close older VisualScore tabs and retry.'));
 });
}
async function transaction(mode,work){
 const db=await database();
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,mode);let result;
  tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(tx.error||Error('Project storage failed.'));
  const req=work(tx.objectStore(STORE));req.onsuccess=()=>{result=req.result;};req.onerror=()=>reject(req.error);
 });}finally{db.close();}
}
export const saveRecord=r=>transaction('readwrite',s=>s.put(checkRecord(r)));
export const readRecord=id=>transaction('readonly',s=>s.get(id));
export const listRecords=async()=> (await transaction('readonly',s=>s.getAll())).map(r=>({id:r.id,name:r.score.name,updated:r.updated,duration:r.score.duration,sections:r.score.scenes.length,media:r.media.length,hasAudio:!!r.audio||r.score.demo})).sort((a,b)=>b.updated-a.updated);
export const removeRecord=id=>transaction('readwrite',s=>s.delete(id));
// Binary bundle: 8-byte magic, little-endian manifest size, JSON manifest, Blob slices.
// No base64 overhead and no server upload. Existing metadata JSON files remain importable.
export function exportBundle(record){
 const r=checkRecord(record),parts=[],descriptor=(blob)=>{parts.push(blob);return {size:blob.size,type:blob.type};};
 const manifest={version:1,score:r.score,view:r.view,audio:r.audio?descriptor(r.audio):null,media:r.media.map(m=>({scene:m.scene,generated:!!m.generated,...descriptor(m.blob)}))};
 const encoded=new TextEncoder().encode(JSON.stringify(manifest));if(encoded.length>MAX_MANIFEST)throw Error('Project metadata is too large.');
 const header=new Uint8Array(12);header.set(new TextEncoder().encode(MAGIC));new DataView(header.buffer).setUint32(8,encoded.length,true);
 return new Blob([header,encoded,...parts],{type:'application/octet-stream'});
}
export async function importBundle(file){
 const bytes=await file.slice(0,12).arrayBuffer();
 if(new TextDecoder().decode(bytes.slice(0,8))!==MAGIC){
  if(file.size>MAX_MANIFEST)throw bad();const score=sanitizeProject(JSON.parse(await file.text()));
  return {version:1,id:crypto.randomUUID(),updated:Date.now(),score,audio:null,media:[],view:{}};
 }
 if(bytes.byteLength!==12)throw bad();
 const len=new DataView(bytes).getUint32(8,true);if(!len||len>MAX_MANIFEST||12+len>file.size)throw bad();
 const m=JSON.parse(await file.slice(12,12+len).text());if(m?.version!==1||!Array.isArray(m.media)||m.media.length>512)throw bad();
 let offset=12+len;
 function readBlob(d){
  if(!d||!Number.isSafeInteger(d.size)||d.size<=0||offset+d.size>file.size||typeof d.type!=='string'||d.type.length>120)throw bad();
  const b=file.slice(offset,offset+d.size,d.type);offset+=d.size;return b;
 }
 const audio=m.audio?readBlob(m.audio):null,media=m.media.map(d=>({scene:d.scene,generated:d.generated===true,blob:readBlob(d)}));
 if(offset!==file.size)throw bad();
 return checkRecord({version:1,id:crypto.randomUUID(),updated:Date.now(),score:m.score,view:m.view,audio,media});
}
