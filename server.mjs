// Optional local A2V server. Node 20+, no dependencies. Run with FAL_KEY in environment.
// A remote deployment MUST set BACKEND_TOKEN and use HTTPS via a trusted reverse proxy.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,join} from 'node:path';
import {timingSafeEqual} from 'node:crypto';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
export const MODEL='fal-ai/ltx-2.3/audio-to-video';
const QUEUE='https://queue.fal.run/';
const ROOT=dirname(fileURLToPath(import.meta.url));
const MAX_BODY=650_000,MAX_VIDEO=100_000_000;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const err=(message,status=400)=>Object.assign(new Error(message),{status});
export function validateInput(body){
 const prompt=typeof body?.prompt==='string'?body.prompt.trim():'';
 if(!prompt||prompt.length>1000)throw err('Prompt must contain 1–1000 characters.');
 if(typeof body.audio_url!=='string'||!/^data:audio\/wav;base64,[A-Za-z0-9+/]+={0,2}$/.test(body.audio_url))throw err('Expected a WAV audio clip.');
 const wav=Buffer.from(body.audio_url.split(',')[1],'base64');
 if(wav.length<44||wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,16)!=='WAVEfmt '||wav.toString('ascii',36,40)!=='data'||wav.readUInt32LE(16)!==16||wav.readUInt16LE(20)!==1||wav.readUInt16LE(22)!==1||wav.readUInt32LE(24)!==24000||wav.readUInt16LE(34)!==16||wav.readUInt32LE(40)!==wav.length-44||wav.readUInt32LE(4)!==wav.length-8)throw err('Expected 24kHz mono 16-bit PCM WAV.');
 const duration=(wav.length-44)/48000;if(duration<1.999||duration>8.001)throw err('Audio duration must be 2–8 seconds.');
 return {prompt,audio_url:body.audio_url,aspect_ratio:'16:9'};
}
function queueUrl(value){const u=new URL(value);if(u.origin!=='https://queue.fal.run')throw err('Provider returned an invalid queue URL.',502);return u;}
export async function generateWithFal(input,key,{fetcher=fetch,wait=sleep,timeout=540000}={}){
 const headers={'Authorization':'Key '+key,'Content-Type':'application/json'};
 const call=async(url,options={})=>{const r=await fetcher(url,{...options,headers,redirect:'error',signal:AbortSignal.timeout(60000)});if(!r.ok)throw err('fal.ai returned HTTP '+r.status+'. Check your account, credits, and request.',502);return r.json();};
 const job=await call(QUEUE+MODEL,{method:'POST',body:JSON.stringify(input)});
 const statusURL=queueUrl(job.status_url),responseURL=queueUrl(job.response_url);
 const deadline=Date.now()+timeout;let completed=false;
 while(Date.now()<deadline){await wait(2500);const status=await call(statusURL);if(status.status==='COMPLETED'){completed=true;break;}if(!['IN_QUEUE','IN_PROGRESS'].includes(status.status))throw err('Unexpected provider status: '+status.status,502);}
 if(!completed)throw err('Generation timed out. The provider job may still be running and may incur charges.',504);
 const result=await call(responseURL),url=new URL(result.video?.url);
 if(url.protocol!=='https:'||!(url.hostname==='fal.media'||url.hostname.endsWith('.fal.media')))throw err('Unexpected video host returned by provider.',502);
 const video=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(90000)});
 if(!video.ok)throw err('Could not download generated video.',502);
 const size=Number(video.headers.get('content-length')||0),type=video.headers.get('content-type')||'';
 if(size>MAX_VIDEO||!type.startsWith('video/'))throw err('Invalid or oversized video returned by provider.',502);
 return video;
}
export function createServer({key=process.env.FAL_KEY||'',token=process.env.BACKEND_TOKEN||'',origin=process.env.ALLOWED_ORIGIN||'https://hyunkyunghan.github.io',generate=generateWithFal}={}){
 let busy=false;
 const secureEqual=(a,b)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
 const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
 const files=new Set(['index.html','stage.html','style.css','app.js','audio.js','core.js','visuals.js','generation.js','live.js','projects.js']);
 const types={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8'};
 return http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  const requestOrigin=req.headers.origin||'',localOrigins=['http://127.0.0.1:8787','http://localhost:8787'],local=!requestOrigin||localOrigins.includes(requestOrigin);
  const url=new URL(req.url,'http://localhost'),api=url.pathname.startsWith('/api/');
  try{
   if(api){
    if(requestOrigin&&!local&&!(token&&requestOrigin===origin))return json(res,403,{error:'Origin not allowed. Use the local studio or configure BACKEND_TOKEN and ALLOWED_ORIGIN.'});
    if(requestOrigin){res.setHeader('Access-Control-Allow-Origin',requestOrigin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');if(local||token)res.setHeader('Access-Control-Allow-Private-Network','true');}
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    if(token&&!secureEqual(req.headers.authorization||'','Bearer '+token))return json(res,401,{error:'Backend token required.'});
    if(req.method==='GET'&&url.pathname==='/api/health')return json(res,200,{ready:!!key,model:MODEL});
    if(req.method!=='POST'||url.pathname!=='/api/generate')return json(res,404,{error:'Unknown endpoint.'});
    if(!key)return json(res,503,{error:'Set FAL_KEY on the backend.'});
    if(busy)return json(res,429,{error:'A generation is already running. Try again later.'});
    if(!(req.headers['content-type']||'').startsWith('application/json'))return json(res,415,{error:'Expected JSON.'});
    busy=true;
    try{
     let n=0,chunks=[];for await(const chunk of req){n+=chunk.length;if(n>MAX_BODY)throw err('Audio request too large.',413);chunks.push(chunk);}
     let parsed;try{parsed=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw err('Invalid JSON.');}
     const input=validateInput(parsed),video=await generate(input,key);
     const reader=Readable.fromWeb(video.body);let bytes=0;reader.on('data',chunk=>{bytes+=chunk.length;if(bytes>MAX_VIDEO)reader.destroy(new Error('Video exceeded size limit.'));});
     res.writeHead(200,{'Content-Type':'video/mp4','Cache-Control':'no-store'});await pipeline(reader,res);
    }finally{busy=false;}
    return;
   }
   const pathname=url.pathname==='/'?'index.html':url.pathname.slice(1),base=pathname.replace(/^src\//,'');
   if(!['GET','HEAD'].includes(req.method)||!files.has(base)||!(pathname===base||pathname==='src/'+base))return json(res,404,{error:'Not found.'});
   let data;try{data=await readFile(join(ROOT,pathname));}catch{try{data=await readFile(join(ROOT,base));}catch{data=await readFile(join(ROOT,'src',base));}}
   res.writeHead(200,{'Content-Type':types[base.split('.').at(-1)],'Cache-Control':'no-cache'});res.end(req.method==='HEAD'?undefined:data);
  }catch(e){if(res.headersSent){res.destroy();return;}json(res,e.status||502,{error:e.status?e.message:'Backend request failed. Check the proxy log.'});console.error('VisualScore backend:',e.status||502,e.name);}
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const host=process.env.HOST||'127.0.0.1';
 if(!['127.0.0.1','localhost','::1'].includes(host)&&!process.env.BACKEND_TOKEN)throw Error('BACKEND_TOKEN is required for non-local binding.');
 const port=Number(process.env.PORT||8787);
 createServer().listen(port,host,()=>console.log('VisualScore: http://'+host+':'+port+' · AI '+(process.env.FAL_KEY?'configured':'disabled (FAL_KEY missing)')));
}
