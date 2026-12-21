import test from 'node:test';
import assert from 'node:assert/strict';
import {newScene,STYLE_PRESETS} from './core.js';
import {VisualRenderer} from './visuals.js';
function fakeCanvas(){
 const noop=()=>{},ctx={createRadialGradient:()=>({addColorStop:noop}),fillRect:noop,save:noop,restore:noop,translate:noop,scale:noop,drawImage:noop,createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(frame){this.last=frame.data.slice();}};
 return {width:0,height:0,clientWidth:320,getContext:()=>ctx};
}
test('thermal liquid and fog produce varied animated fields and preserve the section presets',()=>{
 const currentDocument=globalThis.document;
 globalThis.document={createElement:()=>fakeCanvas()};
 try{
  for(const style of ['thermal','fog']){
   const preset=STYLE_PRESETS[style],renderer=new VisualRenderer(fakeCanvas()),scene={...newScene(0,8),style,primary:preset.primary,accent:preset.accent};
   const f={low:.5,mid:.3,high:.1,rms:.4,beat:.2};
   renderer.render(scene,f,2,{led:false},{width:320});
   const first=renderer.fieldCache.ctx.last;
   assert.ok(first&&new Set(first).size>35);
   renderer.render(scene,f,6,{led:false},{width:320});
   assert.notDeepEqual(renderer.fieldCache.ctx.last,first);
  }
 }finally{globalThis.document=currentDocument;}
});
