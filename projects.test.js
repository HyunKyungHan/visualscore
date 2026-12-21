import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {demoProject,serializeProject} from './core.js';
import {captureProject,restoreProject,exportBundle,importBundle} from './projects.js';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
test('portable project preserves section labels, backgrounds, uploaded audio and active/inactive media',async()=>{
 const p=demoProject();p.name='Live set';p.scenes[1].name='B′';p.scenes[1].style='eclipse';
 p.scenes[0].asset={name:'art.png',type:'image',url:'blob:art'};p.scenes[0].useMedia=false;
 p.scenes[1].asset={name:'clip.mp4',type:'video',url:'blob:clip',generated:true};
 p.display.panelColumns=9;
 const audio=new Blob(['recorded audio'],{type:'audio/wav'}),art=new Blob(['artbytes'],{type:'image/png'}),clip=new Blob(['videobytes'],{type:'video/mp4'});
 const rec=await captureProject(p,{audio,selected:p.scenes[1].id,position:9,zoom:2,mix:45},async url=>url==='blob:art'?art:clip);
 assert.equal(rec.score.scenes[0].asset.url,null);
 const bundle=exportBundle(rec);const imported=await importBundle(bundle);
 assert.equal(await imported.audio.text(),'recorded audio');
 assert.equal(await imported.media[0].blob.text(),'artbytes');
 assert.equal(await imported.media[1].blob.text(),'videobytes');
 const loaded=restoreProject(imported,b=>`blob:restored-${b.type}`);
 assert.equal(loaded.score.name,'Live set');assert.equal(loaded.score.scenes[1].name,'B′');
 assert.equal(loaded.score.scenes[1].style,'eclipse');assert.equal(loaded.score.scenes[0].useMedia,false);
 assert.equal(loaded.score.scenes[0].asset.url,'blob:restored-image/png');
 assert.equal(loaded.score.scenes[1].asset.generated,true);
 assert.equal(loaded.score.display.panelColumns,9);
 assert.deepEqual(loaded.view,{selected:p.scenes[1].id,position:9,zoom:2,mix:45});
});
test('legacy JSON opens with its scene settings and no embedded media',async()=>{
 const p=demoProject();p.scenes[0].asset={name:'old.png',type:'image',url:'blob:old'};
 const r=restoreProject(await importBundle(new Blob([serializeProject(p)])));
 assert.equal(r.audio,null);assert.equal(r.media.length,0);assert.equal(r.score.scenes[0].asset.url,null);assert.equal(r.score.scenes[0].name,'A');
});
test('rejects truncated bundles, trailing bytes and invalid media references',async()=>{
 const r=await captureProject(demoProject());const bundle=exportBundle(r);
 await assert.rejects(importBundle(bundle.slice(0,bundle.size-1)));
 await assert.rejects(importBundle(new Blob([bundle,'extra'])));
 assert.throws(()=>exportBundle({...r,media:[{scene:'unknown',blob:new Blob(['x'])}]}));
});
test('save does not silently omit unreadable local media',async()=>{
 const p=demoProject();p.scenes[0].asset={name:'broken.png',type:'image',url:'blob:missing'};
 await assert.rejects(captureProject(p,{},async()=>{throw Error('Media unavailable');}),/Media unavailable/);
});

test('instrument envelopes and gains survive a portable project bundle',async()=>{
 const p=demoProject();p.stemAnalysis={method:'demucs-6s',rate:20,duration:p.duration,layers:Object.fromEntries(['drums','bass','guitar','vocals'].map((k,i)=>[k,Array(p.duration*20).fill(i*30)]))};
 p.scenes[0].stemMix.guitar={gain:.2,target:'Brightness'};
 const r=await captureProject(p);const copy=await importBundle(exportBundle(r));
 assert.deepEqual(copy.score.stemAnalysis,p.stemAnalysis);assert.deepEqual(copy.score.scenes[0].stemMix.guitar,{gain:.2,target:'Brightness'});
});
