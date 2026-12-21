import test from 'node:test';
import assert from 'node:assert/strict';
import {usableFrame,compositeFrame,MAX_FRAME_AGE} from './live.js';
test('only current-scene, fresh result frames are used',()=>{
 const f={scene:'A',receivedAt:10000,image:{}};
 assert.equal(usableFrame(f,'A',11000),true);
 assert.equal(usableFrame(f,'B',11000),false);
 assert.equal(usableFrame(f,'A',10000+MAX_FRAME_AGE+1),false);
 assert.equal(usableFrame(null,'A',11000),false);
});
test('neural compositing mixes valid frames and ignores stale frames',()=>{
 let draws=0,alpha=0;const ctx={save(){},restore(){},drawImage(){draws++;alpha=this.globalAlpha;}};
 const canvas={width:800,height:450,getContext(){return ctx;}};
 assert.equal(compositeFrame(canvas,{scene:'A',receivedAt:2000,image:{}},'A',.85,2100),true);
 assert.equal(draws,1);assert.equal(alpha,.85);
 assert.equal(compositeFrame(canvas,{scene:'A',receivedAt:2000,image:{}},'B',.85,2100),false);
 assert.equal(draws,1);
});
import {estimateShift,transitionProgress,neuralOpacity,TemporalCompositor} from './live.js';
test('temporal easing starts and ends smoothly; stale AI gently fades',()=>{
 assert.equal(transitionProgress(100,100,1000),0);
 assert.equal(transitionProgress(600,100,1000),.5);
 assert.equal(transitionProgress(1100,100,1000),1);
 assert.equal(neuralOpacity(0,.65),.65);
 assert.ok(neuralOpacity(3300,.65)>0&&neuralOpacity(3300,.65)<.65);
 assert.equal(neuralOpacity(MAX_FRAME_AGE,.65),0);
});
test('small known translations are motion compensated; flat frames do not invent motion',()=>{
 const w=48,h=27,a=Float32Array.from({length:w*h},(_,i)=>((i*43+(Math.floor(i/w)**2)*19)%251));
 const b=new Float32Array(a.length);
 for(let y=0;y<h;y++)for(let x=1;x<w;x++)b[y*w+x]=a[y*w+x-1];
 const motion=estimateShift(a,b,w,h);
 assert.ok(Math.abs(motion.x-1/w)<.000001);
 assert.equal(motion.y,0);
 assert.deepEqual(estimateShift(new Float32Array(w*h),new Float32Array(w*h),w,h),{x:0,y:0});
});
test('temporal compositor uses two keyframes, never draws a wrong scene and clears stale data',()=>{
 let drawCalls=0;
 function fakeCanvas(){
  return {width:0,height:0,getContext(){return {save(){},restore(){},clearRect(){},drawImage(){drawCalls++},getImageData(){return {data:new Uint8ClampedArray(48*27*4)}}}}};
 }
 const prior=globalThis.document;globalThis.document={createElement:fakeCanvas};
 try{
  const t=new TemporalCompositor(),c=fakeCanvas();
  c.width=800;c.height=450;
  const first={scene:'A',receivedAt:1000,image:{}},next={scene:'A',receivedAt:2000,image:{}};
  assert.equal(t.draw(c,first,'A',.65,{},0,1000),false);
  assert.equal(t.draw(c,first,'A',.65,{},.5,1500),true);
  assert.equal(t.draw(c,next,'A',.65,{},1,2000),true);
  assert.equal(t.hasPrevious,true);
  assert.equal(t.draw(c,next,'B',.65,{},1.5,2500),false);
  assert.equal(t.source,null);
  assert.ok(drawCalls>0);
 }finally{globalThis.document=prior;}
});
import {sectionProgress,SectionCompositor,SECTION_TRANSITION_MS} from './live.js';
test('section transition blends continuously and finishes even without the next GPU frame',()=>{
 assert.equal(sectionProgress(0,false),0);
 assert.equal(sectionProgress(SECTION_TRANSITION_MS,false),1);
 assert.equal(sectionProgress(700,true),.72);
 assert.equal(sectionProgress(1100,true),.72);
 assert.equal(sectionProgress(2150,true),1);
 assert.equal(sectionProgress(1250,true,1000)>.72,true);
 assert.equal(sectionProgress(1550,true,1000),1);
});
test('section compositor retains last displayed frame during direct changes and quick seeks',()=>{
 const calls=[];
 function c(){return {width:512,height:288,getContext(){return {save(){},restore(){},drawImage(source){calls.push({source,alpha:this.globalAlpha})}}}}}
 const prev=globalThis.document;globalThis.document={createElement:c};
 try{
  const canvas=c(),blend=new SectionCompositor();
  assert.equal(blend.draw(canvas,'A',0),false);
  assert.equal(blend.draw(canvas,'B',1000,{neural:true}),true);
  assert.equal(calls.at(-2).alpha,1);
  assert.equal(blend.draw(canvas,'B',1700,{neural:true}),true);
  assert.ok(Math.abs(calls.at(-2).alpha-.28)<.001);
  assert.equal(blend.draw(canvas,'C',1800,{neural:true}),true);
  assert.equal(calls.at(-2).alpha,1);
  assert.equal(blend.draw(canvas,'C',3950,{neural:true}),false);
  assert.equal(blend.started,null);
 }finally{globalThis.document=prev}
});
