import test from 'node:test';
import assert from 'node:assert/strict';
import{demoProject,splitScene,resizeBoundary,mergeScene,fitScenes,sanitizeProject,serializeProject,suggestSections,sceneAt}from './core.js';
test('split preserves contiguous timeline coverage',()=>{let p=demoProject();let s=splitScene(p.scenes,3);assert.equal(s.scenes.length,5);assert.equal(s.scenes[0].end,3);assert.equal(s.scenes[1].start,3);assert.equal(sceneAt(s.scenes,3).id,s.selected);});
test('boundary resize is clamped and contiguous',()=>{let p=demoProject();let s=resizeBoundary(p.scenes,0,100);assert.equal(s[0].end,s[1].start);assert.ok(s[1].end-s[1].start>=.149);});
test('merge preserves duration',()=>{let p=demoProject();let s=mergeScene(p.scenes,p.scenes[0].id);assert.equal(s.scenes[0].start,0);assert.equal(s.scenes.at(-1).end,32);assert.equal(s.scenes.length,3);});
test('fit scales scene boundaries',()=>{let p=demoProject();let s=fitScenes(p.scenes,64);assert.equal(s[0].end,16);assert.equal(s.at(-1).end,64);});
test('metadata JSON strips session only blob URLs and validates project',()=>{let p=demoProject();p.scenes[0].asset={name:'test.mp4',type:'video',url:'blob:test'};let out=sanitizeProject(JSON.parse(serializeProject(p)));assert.equal(out.scenes[0].asset.url,null);assert.equal(out.scenes[0].asset.name,'test.mp4');assert.equal(out.scenes.length,4);});
test('rejects malformed boundaries and invalid schema',()=>{let p=demoProject();p.scenes[1].start=13;assert.throws(()=>sanitizeProject(p));assert.throws(()=>sanitizeProject({}));});
test('section suggestions preserve endpoints and ordered bounds',()=>{let b=suggestSections(Array.from({length:100},(_,i)=>i<50?.01:.6),30);assert.equal(b[0],0);assert.equal(b.at(-1),30);assert.ok(b.every((t,i)=>i===0||t>b[i-1]));});
test('twelve styles and display settings survive metadata round-trip',async()=>{const {STYLES,STYLE_PRESETS,sanitizeDisplay}=await import('./core.js');assert.equal(STYLES.length,12);assert.ok(STYLES.every(s=>/^#[0-9a-f]{6}$/i.test(STYLE_PRESETS[s].accent)));let p=demoProject();p.display={led:false,pitch:11,panelColumns:7,strength:.65};p.scenes[0].style='eclipse';let out=sanitizeProject(JSON.parse(serializeProject(p)));assert.deepEqual(out.display,p.display);assert.equal(out.scenes[0].style,'eclipse');assert.equal(sanitizeDisplay({pitch:100,strength:5}).pitch,20);delete p.display;assert.equal(sanitizeProject(p).display.led,true);});

test('panel cabinets have bounded counts and preserve legacy projects',async()=>{const {panelGridDimensions,sanitizeDisplay}=await import('./core.js');assert.deepEqual(panelGridDimensions(6),{cols:6,rows:3});assert.equal(panelGridDimensions(100).cols,12);assert.equal(sanitizeDisplay({led:true,pitch:8,strength:.48}).panelColumns,6);assert.deepEqual(demoProject().scenes.map(s=>s.name),['A','B','C','A′']);});
test('formal labels distinguish repetitions, variants, and different envelopes',async()=>{const {labelSections}=await import('./core.js');let peaks=[...Array(120).fill(.4),...Array(120).fill(.9),...Array(120).fill(.5),...Array(120).fill(.4)];assert.deepEqual(labelSections(peaks,[0,4,8,12,16]),['A','B','A′','A']);assert.deepEqual(labelSections([],[0,1,2,3]),['A','B','C']);});

test('legacy pop section names migrate and per-section media selection persists',()=>{
 const p=demoProject();['Intro','Verse','Chorus','Outro'].forEach((name,i)=>p.scenes[i].name=name);
 p.scenes[1].asset={name:'background.mp4',type:'video',url:'blob:test'};
 p.scenes[1].useMedia=false;
 const loaded=sanitizeProject(JSON.parse(serializeProject(p)));
 assert.deepEqual(loaded.scenes.map(s=>s.name),['A','B','C','A′']);
 assert.equal(loaded.scenes[1].asset.name,'background.mp4');
 assert.equal(loaded.scenes[1].useMedia,false);
});
