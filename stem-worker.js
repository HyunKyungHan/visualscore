import {STEMS,STEM_RATE,levelFromRms} from './stems.js?v=060';
const ORT_URL='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.min.mjs';
const MODEL_URL='https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/main/htdemucs_6s_fp16weights.onnx';
const SR=44100,N=343980,OVERLAP=Math.floor(N/4),STRIDE=N-OVERLAP,ROWS={drums:0,bass:1,guitar:4,vocals:3};
const emit=(type,data={})=>self.postMessage({type,...data});
self.onmessage=async ({data})=>{
 if(data.type!=='analyze')return;
 let session;
 try{
  emit('progress',{message:'Downloading Demucs model (~136 MB)…',progress:0});
  const ort=await import(ORT_URL);
  ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
  session=await ort.InferenceSession.create(MODEL_URL,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
  const {left,right,duration}=data,total=left.length,frames=Math.ceil(duration*STEM_RATE);
  const energy=Object.fromEntries(STEMS.map(k=>[k,new Float64Array(frames)])),weights=new Float64Array(frames);
  const numChunks=Math.max(1,Math.ceil(Math.max(0,total-N)/STRIDE)+1),chunk=new Float32Array(2*N);
  for(let c=0;c<numChunks;c++){
   const start=c*STRIDE,len=Math.min(N,total-start);chunk.fill(0);chunk.set(left.subarray(start,start+len));chunk.set(right.subarray(start,start+len),N);
   emit('progress',{message:'Separating instruments · '+(c+1)+' / '+numChunks,progress:c/numChunks});
   const input=new ort.Tensor('float32',chunk,[1,2,N]);
   const out=await session.run({mix:input}),tensor=out.stems;
   if(!tensor||tensor.data.length!==6*2*N)throw Error('Unexpected six-stem model output.');
   const a=tensor.data;
   // Weighted overlap energies per 50 ms: no full-size stem buffers needed for control envelopes.
   for(let j=0;j<len;j+=4){
    const fi=Math.min(frames-1,Math.floor((start+j)*STEM_RATE/SR)),w=Math.min(1,c?j/OVERLAP:1,c<numChunks-1?(N-1-j)/OVERLAP:1);
    if(w<=0)continue;weights[fi]+=w;
    for(const k of STEMS){const off=ROWS[k]*2*N;energy[k][fi]+=w*(a[off+j]**2+a[off+N+j]**2)*.5;}
   }
   input.dispose?.();tensor.dispose?.();
  }
  const layers=Object.fromEntries(STEMS.map(k=>[k,Array.from(energy[k],(e,i)=>Math.round(255*levelFromRms(Math.sqrt(e/Math.max(weights[i],1e-8)))))]));
  emit('done',{analysis:{method:'demucs-6s',rate:STEM_RATE,duration,layers}});
 }catch(e){emit('error',{message:e?.message||String(e)});}finally{try{await session?.release();}catch{}}
};
