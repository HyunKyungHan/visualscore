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
