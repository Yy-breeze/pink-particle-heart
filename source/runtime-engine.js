/*
 * Pulse / 微光 • sparse light-field player
 * Coordinates are quarter-pixel positions, not RGB values. No image, sprite,
 * video decoder, downloaded font, framework or network request is used.
 * Exposes the same pure JS renderer in a browser and in the comparison exporter.
 */
(function(root){
'use strict';
const W=716,H=752,N=W*H,TAU=2*Math.PI,clamp=(x,l,h)=>x<l?l:x>h?h:x;
const core=[[.52,.52],[.72,.72],[.93,.93],[1.15,1.15],[1.42,1.42],[1.82,1.82],[2.5,2.5],[3.45,3.45],
  ...Array(4).fill([1.14,.62]),...Array(4).fill([1.78,.85])];
const mist=[[.85,.85],[1.20,1.20],[1.58,1.58],[1.96,1.96],[2.45,2.45],[3.1,3.1],[4.2,4.2],[6.2,6.2],
  ...Array(4).fill([1.95,1.04]),...Array(4).fill([3,1.55])];
function brushBank(pair, blend=0, narrow=.70){
 const kernels=[];
 for(let k=0;k<16;k++)for(let p=0;p<16;p++){
  let oldMass=0,newMass=0;const narrowValues=[];
  const [a,b]=pair[k],theta=k>=8?Math.PI*(k%4)/4:0,cs=Math.cos(theta),sn=Math.sin(theta),r=Math.ceil(2.95*a)+1,
    dx=p%4*.25,dy=(p>>2)*.25,offset=[],weight=[];
  for(let v=-r;v<=r;v++)for(let u=-r;u<=r;u++){
   const x=u-dx,y=v-dy,xp=(x*cs+y*sn)/a,yp=(y*cs-x*sn)/b,g=Math.exp(-.5*(xp*xp+yp*yp));
   if(g<.014)continue;
   const tight=Math.pow(g,1/(narrow*narrow));
   offset.push(u+v*W);weight.push(g);narrowValues.push(tight);
   oldMass+=g;newMass+=tight;
  }
  if(blend>0)for(let n=0;n<weight.length;n++)weight[n]=(1-blend)*weight[n]+blend*narrowValues[n]*(oldMass/newMass);
  kernels.push({offset:new Int32Array(offset),weight:new Float32Array(weight)});
 }
 return kernels;
}
const oldBanks=[brushBank(core),brushBank(mist)];
const crispBanks=[brushBank(core,.42,.70),brushBank(mist,.09,.78)];
function stamp(a,b,x,y,k,power){
 const at=(x>>2)+(y>>2)*W, brush=b[(k<<4)+(x&3)+((y&3)<<2)],d=brush.offset,g=brush.weight;
 for(let j=0;j<d.length;j++)a[at+d[j]]+=g[j]*power;
}
function deBase64(s){
 const b=atob(s),v=new Uint8Array(b.length);
 for(let i=0;i<v.length;i++)v[i]=b.charCodeAt(i);
 return v;
}
function parse(bytes){
 if(typeof bytes==='string')bytes=deBase64(bytes);
 if(bytes instanceof ArrayBuffer)bytes=new Uint8Array(bytes);
 const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const code=dv.getUint32(0);
 if(code!==0x504c5336&&code!==0x504c5337&&code!==0x504c5338&&code!==0x504c5339)throw Error('Invalid pulse data');
 const h=dv.getUint32(4,true),len=dv.getUint32(8,true),poses=dv.getUint32(12,true);
 const m=JSON.parse(new TextDecoder().decode(bytes.subarray(16,16+h)));
 m.knots[m.knots.length-1]=m.period;
 const p=new Uint8Array(bytes.subarray(16+h,16+h+len));
 const rayStart=16+h+len;
 const rayLen=poses*m.ang*m.q.length*2,rays=bytes.subarray(rayStart,rayStart+rayLen);
 let inertia=null,ret=null,refill=null;
 if(code>=0x504c5337){
  const [first,last,from,to,accel,intensity]=m.inertia,k=rayStart+rayLen;
  const jets=(to-from)*6,j=k+jets;
  if(j>bytes.length)throw Error('Incomplete inertia data');
  inertia={first,last,from,accel,intensity,data:new Int8Array(bytes.buffer,bytes.byteOffset+k,jets)};
  if(code>=0x504c5338){
   const [left,right,start,offset]=m.continuousReturn;
   const k=j+offset[3];
   if(k>bytes.length)throw Error('Incomplete return track');
   const p=new Uint8Array(bytes.subarray(j,k));
   ret={left,right,start,offset,p,xy:new Uint16Array(p.buffer),vel:new Int8Array(p.buffer)};
   if(code===0x504c5339){
    const [left,right,start,end,offset]=m.continuousRefill;
    if(bytes.length-k!==offset[3])throw Error('Incomplete refilling track');
    const p=new Uint8Array(bytes.subarray(k));
    refill={left,right,start,end,offset,p,xy:new Uint16Array(p.buffer),vel:new Int8Array(p.buffer)};
   }
  }
 }
 const steps=m.q.length, stride=m.ang*steps;
 if(rays.length!==poses*stride*2||m.timing.length!==poses||m.knots.length!==poses+1)throw Error('Incomplete pulse data');
 const radii=new Float32Array(poses*stride),mean=new Float32Array(stride);
 for(let i=0;i<radii.length;i++){radii[i]=(rays[2*i]+256*rays[2*i+1])*.25;mean[i%stride]+=radii[i]/poses;}
 mean.set(m.mean);return {m,p,poses,steps,stride,radii,mean,inertia,ret,refill,xy:new Uint16Array(p.buffer),vel:new Int8Array(p.buffer)};
}
const bg=new Float32Array(H);
for(let y=0;y<H;y++)bg[y]=21.69-5.8*(1-Math.cos(Math.PI*clamp((y-80)/640,0,1)))*.5;
// Optional procedural study: no fitted particle coordinates, only motion-field
// quantiles (120 directions × 11 radial ranks) and an editable random seed.
function seededCloud(engine,seconds,seed,radii,e){
 const banks=engine.sharp?crispBanks:oldBanks;
 const {m,stride,steps,mean}=engine.data,base=0,light=engine.light,rose=engine.rose;
 light.fill(0);rose.fill(0);
 let state=seed|0;
 function rand(){state=(Math.imul(state,1664525)+1013904223)|0;return (state>>>0)/4294967296;}
 const te=e.reduce((a,b)=>a+b,0);
 const n=13600,petal=new Float32Array(m.ang+1);
 for(let i=0;i<m.ang;i++)petal[i+1]=petal[i]+e[i]/te;
 const angle=TAU/m.ang,t=seconds*TAU/3.7333333333333334,density=te*100/n;
 for(let i=0;i<n;i++){
  const ray=rand(),rank=rand(),phase=rand()*TAU;
  let lo=0,hi=m.ang;
  while(hi-lo>1){const mid=(lo+hi)>>1;if(ray<petal[mid])hi=mid;else lo=mid;}
  const v=lo+(ray-petal[lo])/(petal[hi]-petal[lo]),q=(v-.5+m.ang)%m.ang,
    theta=v*angle,sector=Math.floor(q)*steps,next=(sector+steps)%stride,u=q%1;
  let j=0;while(j<steps-1&&m.q[j]<rank)j++;
  const i0=Math.max(j-1,0),i1=j;
  function R(h){
   const a=sector+h,b=next+h,b0=mean[a]+u*(mean[b]-mean[a]);
   return b0+engine.amplitude*(radii[base+a]+u*(radii[base+b]-radii[base+a])-b0);
  }
  let r;
  if(rank<m.q[0])r=R(0)*Math.sqrt(rank/m.q[0]);
  else if(rank>m.q[steps-1])r=R(steps-1)+rand()*21;
  else r=R(i0)+(rank-m.q[i0])/(m.q[i1]-m.q[i0])*(R(i1)-R(i0));
  const shell=rank>.85?2.7:1,rnd=rand();
  const x=Math.round((352+r*Math.cos(theta)+shell*Math.sin(phase+t))*4),y=Math.round((360+r*Math.sin(theta)+shell*Math.cos(phase+t))*4);
  if(x<84||x>2780||y<84||y>2920)continue;
  const k=rnd<.14?2:rnd<.37?3:rnd<.49?4:rnd<.7?8+(rand()*4|0):12+(rand()*4|0);
  const energy=density*(.42+1.16*rand())*(.87+.22*Math.sin(phase+t));
  const haze=4;
  stamp(light,banks[0],x,y,k,Math.min(250,energy*1.22/(TAU*core[k][0]*core[k][1])));
  stamp(rose,banks[1],x,y,haze,energy*1.07/(TAU*mist[haze][0]*mist[haze][1]));
 }
}

// One local contraction, calibrated to the original model. No phase warp.
const inwardData={"A":1.2540656553532616,"B":1.4,"ref":[[[185.1400283311,-34.3337372005,-2691.7331229603],[184.6986247455,-62.2425336706,-2604.3885216819],[184.0419195754,-80.3154503801,-1598.8075405374],[183.2516640786,-91.9716773606,-946.8466312886],[182.3863107377,-96.0491576946,140.6537440883],[181.5294750271,-90.5186035173,1034.7506287906],[180.7365658084,-84.7487699106,194.6663973197],[179.9664079164,-84.7489200313,-262.4688881747],[179.1692633651,-91.5192658424,-1243.0210308011],[178.2686797014,-106.9540524441,-1748.5265524812],[177.2311282877,-119.3398074923,-942.8318312085],[176.1164693283,-123.2905726812,239.4901543939],[175.0239069069,-113.6427102446,1964.2398887613],[174.0904574488,-89.5127970329,3053.9227538264],[173.4027551476,-61.9736355895,2725.4304014023],[172.9456158169,-38.5565017485,2485.0455727203],[172.6983568571,-15.4503957917,2604.7966009241]],[[157.6661377613,-62.3642975093,4663.492168796],[157.1814708715,-58.4346506396,-4824.3228043037],[156.3260802258,-135.0832344302,-9360.0010477368],[154.7370028313,-204.802250349,-4366.8774991017],[152.7854610791,-212.5331740277,2626.9971951298],[151.0381057337,-162.3032728311,8222.8406544326],[149.9041926117,-86.8503830035,7577.6410154127],[149.2646063837,-71.1381001675,-3990.7698566878],[148.3039727364,-155.230164854,-14192.0865320571],[146.1764416488,-321.5724270984,-20140.233173771],[142.4249144263,-496.0996165662,-16554.6541800785],[137.3250607603,-606.6474977737,-6286.6894561514],[131.7104090048,-605.4301278048,6302.1089351001],[126.6283609295,-487.7984637321,20042.4111124444],[123.1046780627,-287.489107399,20124.9178230029],[121.2662751519,-120.3950210301,16802.1593048206],[120.8484548617,27.4418392227,15784.116940032]]],"guard":[0.019,0.02],"r0":185.14002833113398,"r1":172.69835685714298,"l0":157.66613776126985,"l1":120.848454861652,"accel":0.032,"decel":0.072,"v0":-48,"v1":-14,"lightV0":-43,"lightA0":-2000,"lightV1":12,"lightA1":19500};
const soft=x=>x<=0?0:x>=1?1:x*x*x*(10+x*(-15+6*x));
const intSoft=x=>x*x*x*x*(2.5+x*(-3+x));
function curve6(u,dt,p,v,a,q,w,b){
 const z=1-u,f=soft(u);
 return p+(q-p)*f + (v*u*z*z*z*(1+3*u) - w*u*u*u*z*(4-3*u))*dt
              + .5*u*u*z*z*(a*z+b*u)*dt*dt;
}
function inwardMoment(t,A,B,samples){
 const dt=(B-A)/(samples.length-1),s=Math.min(Math.floor((t-A)/dt),samples.length-2);
 return curve6(clamp((t-A-s*dt)/dt,0,1),dt,...samples[s],...samples[s+1]);
}
function inwardPulse(t){
 const {A,B,ref,guard,r0,r1,l0,l1,accel,decel,v0,v1,lightV0,lightA0,lightV1,lightA1}=inwardData;
 if(t<=A||t>=B)return null;
 const elapsed=t-A,length=B-A,left=length-elapsed;
 // The primitive of a C2 velocity ramp. A single inward stroke, not two
 // nested ease-in/ease-out strokes; net travel is the original endpoint delta.
 const cruise=(r1-r0-.5*(v0*accel+v1*decel))/(length-.5*(accel+decel));
 let commute;
 if(elapsed<accel){
  commute=v0*elapsed+(cruise-v0)*accel*intSoft(elapsed/accel);
 }else if(left<decel){
  commute=r1-r0-v1*left-(cruise-v1)*decel*intSoft(left/decel);
 }else{
  commute=.5*accel*(v0+cruise)+cruise*(elapsed-accel);
 }
 const join=soft(elapsed/guard[0])*soft(left/guard[1]);
 const light=curve6(elapsed/length,length,l0,lightV0,lightA0,l1,lightV1,lightA1);
 return {r:1+join*((r0+commute)/inwardMoment(t,A,B,ref[0])-1),
   l:1+join*(light/inwardMoment(t,A,B,ref[1])-1)};
}

class Pulse{
 static width=W;static height=H;static fps=60;static frames=84;static period=1.4;
 constructor(input,options={}){
  this.data=input && input.m && input.xy && input.vel ? input : parse(input);
  this.light=new Float32Array(N);this.rose=new Float32Array(N);
  this.rgba=new Uint8ClampedArray(N*4);
  this.amplitude=1;this.exposure=1;this.saturation=1;this.transparent=false;this.overlay=null;
  this.seed=null;this.sharp=true;this.lastPose=-1;this.options(options);
 }
 options(opts={}){
  for(const [name,l,h] of [['amplitude',0,1.8],['exposure',0,2],['saturation',0,2]])if(Number.isFinite(opts[name]))this[name]=clamp(opts[name],l,h);
  if(typeof opts.sharp==='boolean')this.sharp=opts.sharp;
  if('seed' in opts)this.seed=Number.isFinite(opts.seed)?opts.seed|0:null;
  if(typeof opts.transparent==='boolean')this.transparent=opts.transparent;
  if('overlay' in opts)this.overlay=typeof opts.overlay==='function'?opts.overlay:null;
  return this;
 }
 // Quantile-preserving radial deformation: moves the core and outside dust by
 // different amounts. At amplitude = 1 no warp is applied; zero = mean envelope.
 warp(pose,x,y){
  const {m,steps,stride,radii,mean}=this.data;
  const u=x-352*4,v=y-360*4,r=Math.sqrt(u*u+v*v)*.25;
  const q=((Math.atan2(v,u)/TAU+1)*m.ang-.5+m.ang)%m.ang,base=Math.floor(q)*steps,nxt=(base+steps)%stride,
    t=q%1,s=pose*stride;
  let lo=0,ref=0;
  for(let j=0;j<steps;j++){
   const hi=radii[s+base+j]*(1-t)+radii[s+nxt+j]*t,b=mean[base+j]*(1-t)+mean[nxt+j]*t;
   if(r<=hi){ref+=(b-ref)*clamp((r-lo)/Math.max(.1,hi-lo),0,1);lo=r;break;}
   ref=b;lo=hi;
  }
  return 1+(this.amplitude-1)*(lo-ref)/Math.max(r,1);
 }
 // Quintic Hermite, with identical position, velocity and acceleration on
 // either side of a measured pose. Where fitted inertia is present use the
 // two additional acceleration Hermite terms rather than flat acceleration.
 // Only the envelope phase is periodic. "seconds" is an unwrapped clock.
 phase(seconds){
  const m=this.data.m,knots=m.knots,P=m.period;
  const t=seconds-P*Math.floor(seconds/P);let i=0;
  const ret=this.seed===null?this.data.ret:null;
  if(ret&&t>=ret.start){
   const dt=P-ret.start,u=clamp((t-ret.start)/dt,0,1);
   const f=u*u*u*(10+u*(-15+6*u));
   // Local support for inherited endpoint tangents; true velocity is the
   // original slope at the joins but it does not jerk a point off its path.
   const span=.44,z=clamp(u/span,0,1),y=clamp((1-u)/span,0,1);
   const tangent=q=>q*(1-q)**3*(1+3*q);
   return {i:ret.left,f,dt,u,ret:true,va:12*dt*span*tangent(z),vb:-12*dt*span*tangent(y)};
  }
  const refill=this.seed===null?this.data.refill:null;
  if(refill&&t>=refill.start&&t<refill.end){
   const dt=refill.end-refill.start,u=clamp((t-refill.start)/dt,0,1);
   // Integral of a C2 velocity ramp. Retain a gentle forward drift during
   // refilling instead of easing to a stop before the unchanged full pose.
   const rise=.38,V=1/(1-rise*.5);
   const primitive=q=>q*q*q*q*(2.5+q*(-3+q));
   const move=u<rise?V*rise*primitive(u/rise):V*(u-rise*.5);
   // Broad relaxation keeps the accumulated particle trajectories in one
   // direction. Short C2 tangent corrections join the earlier light-point
   // settling and the unchanged full pose, rather than adding another pulse.
   const a=.12,b=.23,z=clamp(u/a,0,1),y=clamp((1-u)/b,0,1);
   const tangent=q=>q*(1-q)**3*(1+3*q),end=b*tangent(y);
   // Transfer the coarse forward velocity into the original per-point
   // terminal tangent instead of slowing twice near the full pose.
   const f=move+V*end;
   return {i:refill.left,f,dt,u,refill:true,va:12*dt*a*tangent(z),vb:-12*dt*end};
  }
  while(i+1<knots.length-1&&t>=knots[i+1])i++;
  const dt=knots[i+1]-knots[i],u=clamp((t-knots[i])/dt,0,1),c=u*u*u;
  const f=c*(10+u*(-15+6*u));
  // Velocities in the compiled model are signed multiples of 3 px/s.
  const h0=u+c*(-6+u*(8-3*u)),h1=c*(-4+u*(7-3*u)),v=1-u;
  return {i,f,dt,u,va:h0*dt*12,vb:h1*dt*12,
    inward:this.data.inertia?inwardPulse(t):null,
    da:2*dt*dt*u*u*v*v*v,db:2*dt*dt*c*v*v,ia:h0*dt,ib:h1*dt};
 }
 // The optical *profiles* share a moving centre. No crossfading of images,
 // no blurred trail and no extra frame inserted at the period boundary.
 transport(seconds,phase,drift=1){
  const {i,f,va,vb,da,db,ia,ib,inward,ret:inReturn,refill:inRefill}=phase,w=1-f;
  const {m,inertia,ret,refill}=this.data,bridge=inReturn?ret:inRefill?refill:null;
  const {p,xy,vel}=bridge||this.data,sub=bridge?bridge.offset:m.offset[i],bank=this.sharp?crispBanks:oldBanks;
  const alter=this.amplitude!==1,next=bridge?bridge.right:(i+1)%m.timing.length,hook=this.overlay;
  const residual=!bridge&&inertia&&i>=inertia.first&&i<inertia.last;
  const jet=residual?inertia.data:null;
  const ca=residual?da*inertia.accel:0,cb=residual?db*inertia.accel:0;
  const ea=residual?ia*inertia.intensity:0,eb=residual?ib*inertia.intensity:0;
  const dilation=inward?1+(inward.r-1)*this.amplitude:1,lum=inward?inward.l:1;
  const clockA=seconds*5.387,clockB=seconds*7.193,clockC=seconds*11.193;
  this.light.fill(0);this.rose.fill(0);
  for(let l=0;l<3;l++){
   const layer=l===2?1:0,target=layer?this.rose:this.light,kernels=bank[layer];
   const factor=l===0?1.25:l===1?-1:1,begin=sub[l],end=sub[l+1];
   for(let k=begin;k<end;k+=16){
    const j=k>>1,x0=xy[j],y0=xy[j+1],x1=xy[j+2],y1=xy[j+3];
    let x=x0+(x1-x0)*f+vel[k+8]*va+vel[k+10]*vb,
        y=y0+(y1-y0)*f+vel[k+9]*va+vel[k+11]*vb;
    let dn=0;
    if(jet){
     const h=((k>>4)-inertia.from)*6;
     x+=ca*jet[h]+cb*jet[h+2];y+=ca*jet[h+1]+cb*jet[h+3];
     dn=ea*jet[h+4]+eb*jet[h+5];
    }
    // Move the existing light points, not the canvas. The same correction
    // follows real coordinates in the core, blockers and soft halo.
    if(dilation!==1){x=1408+(x-1408)*dilation;y=1440+(y-1440)*dilation;}
    const qx=x-1408,qy=y-1440;
    // A continuous advected field, evaluated at a sub-pixel point, not at a
    // frame ID. Equal positions share the same local field across layer changes.
    // Three unrelated frequencies continue even when the envelope wraps.
    const edge=clamp((qx*qx+qy*qy-380000)*.00000155,0,1);
    const gain=drift*(.52+1.04*edge);
    const ax=Math.sin(.0151*x+.0069*y+clockA);
    const by=Math.sin(.0119*y-.0057*x+clockB);
    const glint=Math.sin(.03713*x+.02473*y+clockC);
    if(alter){
     const r=this.warp(i,x0,y0)-1,s=this.warp(next,x1,y1)-1;
     x+=w*(x0-1408)*r+f*(x1-1408)*s;
     y+=w*(y0-1440)*r+f*(y1-1440)*s;
    }
    x+=gain*(ax+.37*by);y+=gain*(by-.37*ax);
    const pw=factor*lum*(1+drift*(.016*glint+.008*ax*by));
    let v0=w*p[k+14]*pw,v1=f*p[k+15]*pw,k0=p[k+12]&15,k1=p[k+13]&15;
    if(dn){
     const base=v0+v1;
     // Old brush/size interpolation is unchanged. Only the total optical
     // coefficient advances with the trajectory instead of restarting.
     const gain=1+dn*pw/base;
     v0*=gain;v1*=gain;
    }
    // Optional path only during the one-time entrance.
    if(this.entrance){
     const q=this.entrance(x*.25,y*.25,layer,factor);
     if(!q || q.gain<.0001)continue;
     x=q.x*4; y=q.y*4; v0*=q.gain; v1*=q.gain;
    }
    if(hook){
     const q=hook({x:x*.25,y:y*.25,intensity:v0+v1,profile:f<.5?k0:k1,layer,pose:i,index:(k-begin)>>4});
     if(q===false)continue;
     if(q){x=q.x*4;y=q.y*4;v0=q.intensity;v1=0;k0=k1=clamp(q.profile|0,0,15);}
    }
    x=Math.round(x);y=Math.round(y);
    if(x<80||x>(W-21)*4||y<80||y>(H-21)*4)continue;
    if(k0===k1)stamp(target,kernels,x,y,k0,v0+v1);
    else{
     if(v0)stamp(target,kernels,x,y,k0,v0);
     if(v1)stamp(target,kernels,x,y,k1,v1);
    }
   }
  }
 }
 synthetic(seconds,phase){
  const {m,radii,steps,stride}=this.data;
  const {i,f}=phase,j=(i+1)%m.timing.length;
  const r=this.synthR||(this.synthR=new Float32Array(stride));
  const e=this.synthE||(this.synthE=new Float32Array(m.ang));
  for(let z=0;z<stride;z++)r[z]=radii[stride*i+z]*(1-f)+radii[stride*j+z]*f;
  for(let z=0;z<e.length;z++)e[z]=m.energy[i][z]*(1-f)+m.energy[j][z]*f;
  seededCloud(this,seconds,this.seed,r,e);
 }
 composite(){
  const out=this.rgba,l=this.light,c=this.rose,exposure=this.exposure,saturation=this.saturation;
  for(let y=0;y<H;y++){
   const base=bg[y];
   for(let i=y*W,end=i+W;i<end;i++){
    const j=i<<2,p=c[i];
    if(p===0&&l[i]===0){
      if(this.transparent){out[j]=out[j+1]=out[j+2]=out[j+3]=0;}
      else {out[j]=base-.69;out[j+1]=base+.31;out[j+2]=base+7.31;out[j+3]=255;}
      continue;
    }
    const v=base-Math.min(p*.47,base-2)+l[i]*exposure;
    const chroma=p*saturation-1,g=v-.31*chroma,blue=7-Math.min(3.8,p*.14)+.129*p*saturation+.011*l[i];
    if(this.transparent){
     const alpha=clamp(Math.max(0,(g+chroma-base+.69)/235,(g-base-.31)/234,(g+blue-base-7.31)/227)*1.18,0,1);
     if(alpha<.003){out[j]=out[j+1]=out[j+2]=out[j+3]=0;continue;}
     out[j]=base-.69+(g+chroma-base+.69)/alpha;out[j+1]=base+.31+(g-base-.31)/alpha;
     out[j+2]=base+7.31+(g+blue-base-7.31)/alpha;out[j+3]=alpha*255;
    }else{
     out[j]=g+chroma;out[j+1]=g;out[j+2]=g+blue;out[j+3]=255;
    }
   }
  }
  return out;
 }
 at(seconds,drift=1){
  const phase=this.phase(seconds);
  if(this.seed===null)this.transport(seconds,phase,drift);
  else this.synthetic(seconds,phase);
  this.lastPose=phase.i;
  return this.composite();
 }
 frame(f){return this.at(f/Pulse.fps);}
}
if(typeof module!=='undefined'&&module.exports)module.exports=Pulse;else root.Pulse=Pulse;
})(globalThis);
