/**
 * Generator plugin boundary for Phase 2. No model is bundled or called by MVP.
 * Implement generate({prompt, audio: File, reference?: File, signal?: AbortSignal})
 * and return {blob: Blob, mimeType: string}. Transport runs on an HTTPS GPU backend.
 */
export class HttpVideoGenerator {
 constructor(endpoint){this.endpoint=new URL(endpoint);if(this.endpoint.protocol!=='https:'&&!(this.endpoint.protocol==='http:'&&['localhost','127.0.0.1'].includes(this.endpoint.hostname)))throw new Error('Use HTTPS for a remote backend.');}
 async generate({prompt,audio,reference,signal}){const body=new FormData();body.append('prompt',prompt);if(audio)body.append('audio',audio);if(reference)body.append('reference',reference);const response=await fetch(this.endpoint,{method:'POST',body,signal});if(!response.ok)throw Error('Generation failed: HTTP '+response.status);const blob=await response.blob();if(!blob.type.startsWith('video/'))throw Error('Expected a video response.');return{blob,mimeType:blob.type};}
}
