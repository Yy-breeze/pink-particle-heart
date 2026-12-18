/* Only entrance and background matte. The supplied renderer is not modified. */
(function (global) {
'use strict';
const BLACK=.500, FORM=.800, OPEN=.985, START_POSE=1.1224-.650;
const TAU=2*Math.PI,PI=Math.PI,sat=x=>Math.max(0,Math.min(1,x));
const q5=x=>{x=sat(x);return x*x*x*(10+x*(-15+6*x));};
const s=(x,a,b)=>q5((x-a)/(b-a));
const cx=351.3,cy=359.8,L=96;
const rim=[237.88920263042857,231.6392874059012,225.75470483084797,224.22271010490644,223.5387610167557,221.3890120384296,216.7806230443231,216.84714359862235,214.04388946223673,216.8154371335188,218.50871006511724,216.53223430380214,214.4763296305677,220.3026851046322,220.3313879965408,217.47335070294514,221.92963940434478,237.53885224768993,245.2649693701976,254.41598648429863,266.0673274737184,270.88563103798106,270.4500977661347,264.9093924667568,261.83636618014384,261.06253660459345,249.5777818871394,240.58670733004843,233.10459602741773,228.5482135170556,227.69445937576947,226.10699127980536,219.24134147091158,215.05721866595442,211.59143180280117,207.4630775154733,207.238394653385,207.96204742648865,209.71650213642812,208.9492007616169,211.89232930877142,222.25280157768316,224.9925896437365,225.35655471322667,225.18168153633906,228.73478424086883,230.70381896049298,231.42645644141902,233.33338823032844,240.74238794239142,248.55237343440746,253.93413393926775,258.2068286330818,260.9064708091923,261.42439059166037,258.9385318370901,257.1201817489676,253.34637896280745,254.91176097694523,252.24845003584946,245.23125034981965,236.9579052407323,240.87656454389008,236.21837721822317,223.48857120608906,215.76540839024122,206.44275327796774,193.35532542947374,180.8090130512705,162.5756331388749,156.53067075858655,154.1524388006622,150.9064911837916,147.2248650242838,153.1880852624666,166.0924102682384,182.77721755859957,200.36370407372644,213.18003628729076,226.66096925134664,238.28711359671684,246.25194592826733,248.7508820686162,252.49840967394098,249.9383940469723,251.67855174742522,257.7336718507081,265.1344766404989,262.02966123002204,251.9795823479309,252.81925239365665,254.94859326455372,258.41914139256477,258.8190961009163,256.88559070905785,247.23085460537675];
const inflow=elapsed=>(x,y,layer,sign)=>{
 const dx=x-cx,dy=y-cy, R=Math.hypot(dx,dy);let th=Math.atan2(dy,dx);if(th<0)th+=TAU;
 const k=(th/TAU*L+.002)%L,a=Math.floor(k), f=k-a;
 const guide=rim[a]*(1-f)+rim[(a+1)%L]*f;
 const shell=s(R/Math.max(48,guide),.56,.94);
 // Outer and inner lanes share the exact target silhouette for their azimuth.
 // Mirror the coarse reveal order at the vertical axis; only microtexture
 // varies across the lobes. No global angular spin, shear or left-to-right bend.
 const aX=Math.abs(dx);
 const side=dx<0?-1:1;
 const grain=.45*Math.sin(.185*aX+.211*dy+.98)+.35*Math.cos(.202*aX-.174*dy-.46)
           +.20*Math.sin(.157*x-.244*y+.64);
 const current=.52*Math.sin(.018*aX+.024*dy+.66)+.32*Math.cos(.025*aX-.021*dy)
              +.16*Math.sin(.039*dx+.011*dy);
 const path=.58*current+.42*grain;
 const delay=Math.max(0,.034+.108*(1-shell)+.012*(1-layer)+.029*path+.014*s(-dy,-60,145));
 const arrival=Math.min(.639,.614-.156*shell+.012*(1-layer)+.021*path+.018*s(-dy,-150,110)*(1-.45*shell));
 const u=sat((elapsed-delay)/Math.max(.082,arrival-delay));
 if(u<=0)return null;
 const f2=q5(u);
 if(f2>=1)return {x,y,gain:1};
 // Individually travel toward their native moving endpoints. Movement is
 // short and near radial with minute opposing curvature, not an affine morph.
 const dist=Math.min(78,Math.max(20,33+24*shell+18*grain+10*current));
 const rho=R+dist*(1-f2);
 const bow=side*(.011+.016*shell)*Math.sin(PI*f2)*(.54+.46*current);
 const theta=th+bow;
 const xx=cx+Math.cos(theta)*rho, yy=cy+Math.sin(theta)*rho;
 const shimmer=(.92+.08*s(grain,-.4,1));
 const visible=s(u,.14,.47);
 const light=(.27+.73*s(u,.29,.98))*(1-.22*(1-shell)*(1-f2));
 let gain=visible*light*(shimmer+(1-shimmer)*f2);
 if(sign<0)gain*=.92+.08*s(u,.5,.96);
 return {x:xx,y:yy,gain};
};

const W=716,H=752;
const matte=[0,0,0].map(()=>new Uint8Array(H));
for(let y=0;y<H;y++){
 const b=21.69-5.8*(1-Math.cos(Math.PI*sat((y-80)/640)))*.5;
 matte[0][y]=Math.round(b-.69);matte[1][y]=Math.round(b+.31);matte[2][y]=Math.round(b+7.31);
}
const opacity=Float32Array.from({length:256},(_,i)=>q5(i/25));
// The old neutral floor becomes true black. Actual bright particle RGB is
// retained; only the transition from the dimmest rays to the floor is matted.
function pureBlack(source,dest){
 for(let y=0,k=0;y<H;y++){
  const r=matte[0][y],g=matte[1][y],b=matte[2][y],end=k+W*4;
  for(;k<end;k+=4){
   const R=source[k],G=source[k+1],B=source[k+2];
   const p=Math.max(R-r,G-g,B-b,0);
   if(!p){dest[k]=0;dest[k+1]=0;dest[k+2]=0;}
   else if(p>=25){dest[k]=R;dest[k+1]=G;dest[k+2]=B;}
   else{const a=opacity[p];dest[k]=R*a;dest[k+1]=G*a;dest[k+2]=B*a;}
   dest[k+3]=255;
  }
 }
}
// Integral of two smooth velocity ramps with a gently held middle speed.
// Position, velocity and acceleration match at both ends; the live rate
// is exactly 1.0 as the last particles finish following the entrance.
const integral5=x=>x*x*x*x*(2.5+x*(-3+x));
function take(t,start,end,ramp,amount){
 const x=t-start,length=end-start;
 if(x<=0)return 0;
 if(x>=length)return amount;
 const v=amount/(length-ramp);
 if(x<ramp)return v*ramp*integral5(x/ramp);
 if(x>length-ramp)return amount-v*ramp*integral5((length-x)/ramp);
 return v*(x-.5*ramp);
}
function phaseSeconds(t){
 const elapsed=t-BLACK;
 if(elapsed>=FORM)return OPEN+elapsed-FORM;
 return START_POSE+elapsed-take(elapsed,.10,FORM,.15,START_POSE+FORM-OPEN);
}
function renderNative(engine,t){
 const elapsed=t-BLACK,seconds=phaseSeconds(t);
 if(t+1e-9>=BLACK+FORM){
  // Once assembled, the entrance hook is OFF. The original transport,
  // exposure, sharpness and absolute animation clock run normally.
  engine.entrance=null;
  return engine.at(seconds);
 }
 // Skip the old video transition's invisible lead-in. Still use its
 // unchanged per-point arc/order, and smoothly remove the lead as it settles.
 const approach=elapsed+.097*(1-s(elapsed,.004,.37))-take(elapsed,.24,.780,.14,.150);
 engine.entrance=inflow(approach);
 engine.transport(seconds,engine.phase(seconds),1);
 engine.entrance=null;
 const a=1-s(elapsed,.285,.772),light=engine.light,rose=engine.rose;
 for(let j=0;j<light.length;j++){
  const v=light[j],c=rose[j];
  if(v>0)light[j]=v/(1+a*.0013*v);
  else if(v<0)light[j]=v*(1-.26*a);
  if(c>0){
   const cap=.56*Math.max(0,light[j])+10;
   if(c>cap)rose[j]=c-.91*a*(c-cap);
  }
 }
 return engine.composite();
}
function render(engine,t,dest){
 if(t<BLACK){
  dest.fill(0);
  for(let i=3;i<dest.length;i+=4)dest[i]=255;
 }else pureBlack(renderNative(engine,t),dest);
 return dest;
}
global.HeartArrival={BLACK,FORM,OPEN,phaseSeconds,render,pureBlack,renderNative};
})(globalThis);
