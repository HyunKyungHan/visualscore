import test from 'node:test';
import assert from 'node:assert/strict';
import {STEMS,stemDefaults,sanitizeStemAnalysis,stemLevelsAt,instrumentMods,envelopeFromAudio} from './stems.js';
import {demoProject,sanitizeProject,splitScene,serializeProject} from './core.js';
import {liveGpuBase,DEMO_GPU_ORIGIN} from './live.js';
const analysis={method:'demucs-6s',rate:20,duration:1,layers:Object.fromEntries(STEMS.map((k,i)=>[k,Array(20).fill(i*60)]))};
test('instrument levels preserve source identity and each scene has independent gains',()=>{
 const a=sanitizeStemAnalysis(analysis,1),levels=stemLevelsAt(a,.25),settings=stemDefaults();
 assert.equal(levels.drums,0);assert.equal(levels.guitar,120/255);
 settings.guitar.gain=0;settings.bass.gain=2;
 const m=instrumentMods(levels,settings,1);assert.equal(m.Motion,0);assert.ok(Math.abs(m.Scale-120/255)<1e-7);
 const p=demoProject(),split=splitScene(p.scenes,2);split.scenes[1].stemMix.drums.gain=0;assert.equal(split.scenes[0].stemMix.drums.gain,1);
});
test('analysis and exact four controls persist; invalid or mismatched data is dropped',()=>{
 const p=demoProject();p.duration=1;p.scenes=[{...p.scenes[0],end:1,stemMix:stemDefaults()}];p.stemAnalysis=analysis;p.scenes[0].stemMix.vocals={gain:.45,target:'Motion'};
 const restored=sanitizeProject(JSON.parse(serializeProject(p)));assert.deepEqual(restored.stemAnalysis,analysis);assert.deepEqual(restored.scenes[0].stemMix.vocals,{gain:.45,target:'Motion'});
 assert.equal(sanitizeStemAnalysis(analysis,2),null);
 assert.equal(sanitizeStemAnalysis({...analysis,layers:{...analysis.layers,guitar:[999]}},1),null);
});
test('named imported audio can create local 20 Hz envelopes',()=>{
 const audio={sampleRate:1000,length:1000,numberOfChannels:1,getChannelData:()=>Float32Array.from({length:1000},(_,i)=>i<500?0:.2)};
 const a=envelopeFromAudio(audio,1);assert.equal(a.length,20);assert.equal(a[4],0);assert.ok(a[16]>100);
});
test('GPU token is routed only to the trusted project or localhost',()=>{
 assert.equal(liveGpuBase(new URL('https://hyunkyunghan.github.io/visualscore/')),DEMO_GPU_ORIGIN+'/');assert.equal(liveGpuBase(new URL(DEMO_GPU_ORIGIN+'/')),DEMO_GPU_ORIGIN+'/');assert.equal(liveGpuBase(new URL('http://127.0.0.1:8787/')),'http://127.0.0.1:8787/');assert.throws(()=>liveGpuBase(new URL('https://evil.example/visualscore/')));assert.throws(()=>liveGpuBase(new URL('https://hyunkyunghan.github.io/stage-backdrop/')));
});
