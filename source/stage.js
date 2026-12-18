/* Single-entry, unbounded real-time player for the supplied heart. */
(() => {
'use strict';
const canvas=document.getElementById('heart'), ctx=canvas.getContext('2d',{alpha:false});
const W=716,H=752,bytes=W*H*4, modelTag=document.getElementById('model');
const engineSource=document.getElementById('pulse-engine').textContent;
const introSource=document.getElementById('pulse-arrival').textContent;
const inlineWorker=`
let engine;
self.onmessage=({data:d})=>{
 if(d.model){engine=new Pulse(d.model);postMessage({ready:true});return;}
 const out=d.buffer?new Uint8ClampedArray(d.buffer):new Uint8ClampedArray(716*752*4);
 HeartArrival.render(engine,d.key/60,out);
 postMessage({key:d.key,buffer:out.buffer},[out.buffer]);
};`;
const decoded=Uint8Array.fromBase64?Uint8Array.fromBase64(modelTag.textContent.trim()):modelTag.textContent.trim();
const engine=new Pulse(decoded);
modelTag.remove();
const image=ctx.createImageData(W,H);
const START=Math.round(HeartArrival.BLACK*60), LOOK_AHEAD=9;
let origin=null, raf=0, next=START, last=START-1, active=true, slots=[], pool=[], elements=new Map(), blobUrl;
const dispose=(b)=>{if(b&&pool.length<slots.length+2)pool.push(b);};
function separate() {
 for(const z of slots)z.w.terminate();
 slots=[];elements.clear();pool=[];if(blobUrl){URL.revokeObjectURL(blobUrl);blobUrl=undefined;}
}
function submit() {
 if(!active||document.hidden||!slots.length||origin===null)return;
 const now=performance.now(), key=Math.max(START,Math.floor((now-origin)*.060));
 if(next<key-1)next=key-1;
 for(const z of slots){
  if(!z.ready||z.busy||next>key+LOOK_AHEAD)continue;
  const b=pool.pop(), k=next++;
  z.busy=true;z.w.postMessage({key:k,buffer:b},b?[b]:[]);
 }
}
function boot() {
 if(!('Worker'in window))return;
 try {
  const count=(navigator.hardwareConcurrency||4)>=8?3:2;
  blobUrl=URL.createObjectURL(new Blob([engineSource,introSource,inlineWorker],{type:'text/javascript'}));
  for(let i=0;i<count;i++){
   const w=new Worker(blobUrl), z={w,ready:false,busy:false};
   slots.push(z);
   w.onerror=separate;w.onmessageerror=separate;
   w.onmessage=({data:d})=>{
    if(d.ready){
     z.ready=true;
     if(slots.length&&slots.every(q=>q.ready)&&blobUrl){URL.revokeObjectURL(blobUrl);blobUrl=undefined;}
     submit();return;
    }
    z.busy=false;
    if(d.key>last&&d.key>=Math.floor((performance.now()-origin)*.060)-5)elements.set(d.key,d.buffer);
    else dispose(d.buffer);
    submit();
   };
   w.postMessage({model:engine.data});
  }
 }catch{separate();}
}
function visible(now){
 raf=0;
 if(!active||document.hidden)return;
 if(origin===null)origin=now;
 const t=Math.max(0,(now-origin)/1000);
 if(t<HeartArrival.BLACK){
  ctx.fillStyle='#000';ctx.fillRect(0,0,W,H);
 }else{
  const key=Math.floor(t*60+1e-6);
  let k=key;
  while(k>last&&k>=key-3&&!elements.has(k))k--;
  if(elements.has(k)&&k>last&&k>=key-3){
   const b=elements.get(k);
   ctx.putImageData(new ImageData(new Uint8ClampedArray(b),W,H),0,0);
   last=k;
   for(const [n,a] of elements)if(n<=k){dispose(a);elements.delete(n);}
  }else if(!slots.length||!slots.some(z=>z.ready)||(last<START&&key>START+3)||(key-last>11)){
   // Software/worker-late fallback still evaluates the same real-time curve.
   HeartArrival.render(engine,t,image.data);
   ctx.putImageData(image,0,0);
   last=key;
   for(const [n,a] of elements)if(n<=key){dispose(a);elements.delete(n);}
  }
 }
 submit();
 raf=requestAnimationFrame(visible);
}
function request(){if(active&&!raf&&!document.hidden)raf=requestAnimationFrame(visible);}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){if(raf)cancelAnimationFrame(raf);raf=0;}
 else {submit();request();}
});
window.addEventListener('pageshow',()=>{active=true;if(!slots.length)boot();request();});
window.addEventListener('pagehide',(e)=>{
 active=false;if(raf)cancelAnimationFrame(raf);raf=0;
 if(!e.persisted)separate();
});
ctx.fillStyle='#000';ctx.fillRect(0,0,W,H);
boot();
request();
})();
