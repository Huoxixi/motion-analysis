// Teaching poses and fitted MPFB trainers adapted from 动作百科-白模精修.
// No anatomy layers, recorded joint tracks or videos are needed to render these poses.
import * as T from '/model-lib/three/build/three.module.min.js';
const V=T.Vector3,vec=(x,y,z)=>new V(x,y,z),clamp=(v,a,b)=>Math.min(Math.max(a,v),b);
const X=vec(1,0,0),Q=T.Quaternion,turn=r=>new Q().setFromAxisAngle(X,r)
const h0=vec(0,.892,-.003),k0=vec(0,.45,0),a0=vec(0,.068,-.004),s0=vec(0,1.392,-.002)
const toScene=p=>vec(-p.z,p.y,p.x)
const Y=vec(0,1,0);
function align(from,to){
 return new Q().setFromUnitVectors(from.clone().normalize(),to.clone().normalize())
}
const atSide=(p,x)=>vec(x,p.y,p.z)
const endpoints=(a,b)=>b.clone().sub(a)
function bindSpatial(m,set){
 set(0,m.waist,h0,m.hip);set(1,m.chest,m.l0,m.lumbar);set(2,m.head,m.n0,m.neck)
 for(const {sign,H,K,A,socket,knee,ankle,thigh,shin,foot,S,E,W,arm,elbow,wrist,upper,fore,hand} of m.limbs){
  const id=sign>0?3:13
  set(id,thigh,H,socket);set(id+1,shin,A,ankle);set(id+2,foot,A,ankle)
  const patella=thigh.clone().slerp(shin,.5)
  const flex=thigh.angleTo(shin)/2
  set(id+3,patella,K,knee.clone().add(vec(0,.003*flex,.006*flex).applyQuaternion(patella)))
  set(id+4,thigh.clone().slerp(m.waist,.55),H,socket)
  set(id+5,upper,S,arm);set(id+6,fore,E,elbow);set(id+7,hand,W,wrist)
  set(id+8,m.chest.clone().slerp(upper,.48),S,arm)
  set(id+9,upper.clone().slerp(fore,.49),E,elbow)
 }
}

// SQV-01..11, derived in verification/APP-squat-coach-review-20261216.json.
// Normalized ankle-to-hip excursion. Ascent is tabulated from standing too.
// These are animation controls for this mesh, never scoring thresholds.
const teachingProfile={
 down:[0,.2171,.5223,.8312,1],up:[0,.1933,.5284,.8756,1],
 shin:29.15,trunk:36.61,depth:-.0071
}
function teachingTravel(time,down,hold,up){
 const descending=time<=down
 if(!descending&&time<=down+hold)return 1
 const q=descending?time/down:1-(time-down-hold)/up
 if(q<=0)return 0
 if(q>=1)return 1
 const y=descending?teachingProfile.down:teachingProfile.up
 // Full extension is close to a straight-leg singularity. Start the
 // first interval more gently while preserving the quarter-phase knots.
 const x=q*4,i=Math.floor(x),u=i===0?x*x*(2-x):x-i
 // Monotone cubic with zero speed at the turnaround and the loop seam.
 const slope=j=>j===0||j===4?0:
  2*(y[j]-y[j-1])*(y[j+1]-y[j])/(y[j+1]-y[j-1])
 return y[i]+u*u*(3-2*u)*(y[i+1]-y[i])+u*(1-u)*((1-u)*slope(i)-u*slope(i+1))
}
function teachingRig(b){
 const H=atSide(h0,.095),K=atSide(k0,.139),A=atSide(a0,.178)
 const upper=H.distanceTo(K),lower=K.distanceTo(A)
 const rad=Math.PI/180,travel=Math.min(1,Math.max(0,b))
 // The sole is already turned out in the bind mesh. Aim each knee along
 // its own foot, retaining the small natural offset in the upright pose.
 const low=teachingProfile.depth*(H.y-A.y)
 const leg=t=>{
  const z=K.z+(lower*Math.sin(teachingProfile.shin*rad)+A.z-K.z)*t
  const x=K.x+(A.x-K.x+(z-A.z)*Math.tan(.36))*t
  const y=A.y+Math.sqrt(lower**2-(x-A.x)**2-(z-A.z)**2)
  const len=Math.sqrt(upper**2-(x-H.x)**2)
  const start=Math.atan2(K.z-H.z,H.y-K.y)
  const angle=start+t*(Math.acos(low/len)-start)
  return {knee:vec(x,y,z),hip:vec(0,y+len*Math.cos(angle),z-len*Math.sin(angle))}
 }
 // Solve for hip height, not a common fraction of every joint angle.
 const target=H.y+travel*(leg(1).hip.y-H.y)
 let lo=0,hi=1
 for(let i=0;i<22;i++){
  const m=(lo+hi)/2
  if(leg(m).hip.y>target)lo=m
  else hi=m
 }
 const t=travel===0||travel===1?travel:(lo+hi)/2
 const {hip,knee}=leg(t)
 const inclination=teachingProfile.trunk*rad*Math.sin(t*1.38)/Math.sin(1.38)
 const l0=vec(0,1.013,-.022),n0=vec(0,1.492,-.016)
 const waist=turn(.77*inclination),head=turn(.48*inclination)
 const lumbar=hip.clone().add(endpoints(h0,l0).applyQuaternion(waist))
 const span=endpoints(l0,s0),shift=endpoints(hip,lumbar).applyQuaternion(turn(-inclination))
 const chest=turn(inclination-Math.atan2(span.z,span.y)-Math.asin(shift.z/span.length()))
 const follow=p=>endpoints(l0,p).applyQuaternion(chest).add(lumbar)
 const shoulder=follow(s0),neck=follow(n0),limbs=[]
 const raise=Math.sin(t*Math.PI/2)**1.45
 for(const sign of [1,-1]){
  const socket=atSide(hip,H.x*sign),joint=atSide(knee,knee.x*sign),ankle=atSide(A,A.x*sign)
  const restHip=atSide(H,H.x*sign),restKnee=atSide(K,K.x*sign)
  const thigh=align(endpoints(restHip,restKnee),endpoints(socket,joint))
  const shin=align(endpoints(restKnee,ankle),endpoints(joint,ankle))
  // One illustrative arm option. Keep the hands in front of the knees.
  const S=atSide(s0,sign*.183),E=vec(.244*sign,1.117,-.011),W=vec(.291*sign,.884,.034)
  const arm=follow(S),u=.075+1.005*raise-.101*(1-raise),v=.18+1.89*raise+.049*(1-raise)
  const d1=vec(sign*(.122*(1-raise)+.06*raise),-Math.cos(u),Math.sin(u)).normalize()
  const d2=vec(sign*(-.036*(1-raise)-.43*raise),-Math.cos(v),Math.sin(v)).normalize()
  const elbow=arm.clone().addScaledVector(d1,S.distanceTo(E))
  const wrist=elbow.clone().addScaledVector(d2,E.distanceTo(W))
  const roll=(rest,direction,r)=>new Q().setFromAxisAngle(direction,r*sign).multiply(align(rest,direction))
  limbs.push({sign,H:restHip,K:restKnee,A:ankle,socket,knee:joint,ankle,thigh,shin,foot:new Q(),
   S,E,W,arm,elbow,wrist,upper:roll(endpoints(S,E),d1,.42),
   fore:roll(endpoints(E,W),d2,1.16),hand:roll(vec(.026*sign,-.146,.062),d2,1.005+.4*raise)})
 }
 return {hip,knee,waist,chest,head,l0,n0,lumbar,shoulder,neck,limbs}
}
const pi=Math.PI, cosine=Math.cos,sine=Math.sin;
const copy=(v,a)=>v.clone().applyQuaternion(a);
function legAim(a,b){
 const rot=turn(Math.atan2(b.z,b.y)-Math.atan2(a.z,a.y));
 const adj=align(copy(a,rot),b);return adj.multiply(rot)
}
function hinge(A,B,pole,L,R){
 const axis=endpoints(A,B),d=axis.length();axis.normalize();
 const along=(d*d+L*L-R*R)/(2*d),pc=pole.clone().addScaledVector(axis,-pole.dot(axis)).normalize();
 return A.clone().addScaledVector(axis,along).addScaledVector(pc,Math.sqrt(Math.max(0,L*L-along*along)))
}
const yawRad=(a)=>new Q().setFromAxisAngle(Y,a);
function palm(sign){
 const down=align(vec(.022*sign,-.145,.06),vec(0,0,1));
 const localN=vec(-.076*sign,.376,.923).applyQuaternion(down);
 const normal=vec(localN.x,localN.y,0).normalize();
 return align(normal,vec(0,-1,0)).multiply(down)
}
function posture(id,time){
 const push=id===1,plank=id===2,bridge=id===3,cat=id===4;
 const amount=(1-cosine(time*2*pi))*.5,curve=cat?sine(time*2*pi):0;
 const H=atSide(h0,.095),K=atSide(k0,.139),A=atSide(a0,.178),ul=H.distanceTo(K),ll=K.distanceTo(A);
 const l0=vec(0,1.013,-.022),n0=vec(0,1.492,-.016);
 let hip,theta,ank,feetRot,kne,headTurn,neckHeight=0;
 if(push||plank){
   ank=vec(0,.184,-.675);feetRot=.99;
   const sy=push?.547-.365*amount:.329;
   theta=Math.acos((sy-ank.y)/(ul+ll+.5));
   hip=ank.clone().add(copy(vec(0,ul+ll,0),turn(theta)));
   headTurn=theta-.018
 }else if(bridge){
   const shoulder=vec(0,.120-.019*amount,-.46);
   theta=-pi/2-(-.017+.397*amount);
   hip=shoulder.clone().sub(copy(endpoints(h0,s0),turn(theta)));
   ank=vec(0,.068,.413);feetRot=0;headTurn=-pi/2+.025;
 }else{
   hip=vec(0,.497,-.23);theta=1.51;headTurn=theta+.73*curve;
   kne=vec(0,.054,-.23);
   ank=vec(0,.078,-.23-Math.sqrt(ll*ll-.024*.024));feetRot=2.42;
 }
 const waist=turn(theta),chest=turn(theta),head=turn(headTurn);
 const pos=p=>hip.clone().add(copy(endpoints(h0,p),chest));
 const lumbar=pos(l0),neck=pos(n0),shoulder=pos(s0),limbs=[];
 if(bridge)neck.y=.082;
 const contacts=[];
 for(const sign of [1,-1]){
   const hh=atSide(H,sign*.095),kk=atSide(K,sign*.139),aa=atSide(A,sign*.178);
   const socket=atSide(hip,sign*.095),ankle=atSide(ank,sign*(bridge?.146:cat?.132:.087));
   let knee;
   if(cat)knee=atSide(kne,sign*.132);
   else if(bridge)knee=hinge(socket,ankle,vec(.043*sign,1,0),ul,ll)
   else knee=socket.clone().lerp(ankle,ul/(ul+ll))
   const thigh=legAim(endpoints(hh,kk),endpoints(socket,knee));
   const shin=legAim(endpoints(kk,aa),endpoints(knee,ankle));
   const foot=turn(feetRot).multiply(yawRad((bridge?-.2:-.36)*sign));
   const S=atSide(s0,sign*.183),E=vec(.244*sign,1.117,-.011),W=vec(.291*sign,.884,.034);
   const arm=atSide(shoulder,sign*.183);
   const L=S.distanceTo(E),R=E.distanceTo(W);
   let elbow,wrist;
   if(push){
     wrist=vec(.226*sign,.029,.586);
     elbow=hinge(arm,wrist,vec(.62*sign,0,-1),L,R)
   }else if(plank){
     elbow=vec(.186*sign,.047,arm.z);
     wrist=vec(.163*sign,.034,elbow.z+R-.002);
   }else if(bridge){
     elbow=vec(.236*sign,.055,arm.z+.273);
     wrist=vec(.266*sign,.028,elbow.z+.237)
   }else{
     wrist=vec(.187*sign,.031,arm.z+.01);elbow=arm.clone().lerp(wrist,L/(L+R));
   }
   const upper=legAim(endpoints(S,E),endpoints(arm,elbow));
   const fore=legAim(endpoints(E,W),endpoints(elbow,wrist));
   const hand=palm(sign);
    const twist=(q,axis,amount)=>q.multiply(new Q().setFromAxisAngle(axis.normalize(),sign*amount));
    twist(upper,endpoints(S,E),.91);
    twist(fore,endpoints(E,W),2.78);
   limbs.push({sign,H:hh,K:kk,A:aa,socket,ankle,knee,thigh,shin,foot,S,E,W,arm,elbow,wrist,upper,fore,hand});
   contacts.push([ankle.x,ankle.z+(bridge?.065:cat?-.156:.042),bridge?.51:.24,.21],[wrist.x,wrist.z+(bridge?-.078:.075),.32,.21]);
   if(bridge)contacts.push([arm.x,arm.z,.41,.32]);
   if(plank)contacts.push([elbow.x,elbow.z+.082,.49,.21]);
   if(cat)contacts.push([knee.x,knee.z-.03,.28,.21])
 }
 if(bridge)contacts.push([0,-.577,.49,.41],[0,.025,.55,(1-amount)*.51+.10]);
 return {hip,neck,head,waist,chest,lumbar,l0,n0,limbs,contacts,curve,amount,theta,shoulder}
}
const bodyVS=`

 attribute vec3 joints;
 attribute float armMask;
 uniform float which,woman,handY;
 uniform vec4 pads;
 varying float limb,altitude;
  attribute float zone; uniform float arch; varying float spot;
 attribute vec4 details;
 uniform mat4 bones[23];
 varying vec3 vN,viewPoint,rest;
 varying float ao,region,soft;
 void main(){
  vec2 w=details.xy/255.;
  mat4 skin=(1.-w.x-w.y)*bones[int(joints.x)]+w.x*bones[int(joints.y)]+w.y*bones[int(joints.z)];

  rest=position;limb=armMask;
  vec3 local=position;
  vec3 normal0=normal;
  // A soft grip at rest. The spread palm still bears weight in floor poses.
  if(which<.5 && armMask>.95 && local.y<.9){
    float side=sign(local.x);
    vec3 forward=normalize(vec3(.026*side,-.146,.062));
    vec3 inside=normalize(vec3(-.076*side,.376,.923));
    vec3 along=normalize(cross(inside,forward));
    vec3 offset=local-vec3(.291*side,.884,.034);
    float s=dot(offset,forward);
    float outwards=dot(offset,along)*side;
    float joint=max(0.,s-.084+.205*outwards);
    float curl=4.75;
    float a=joint*curl;
    local+=side*along*smoothstep(.014,.054,abs(outwards))*smoothstep(.011,.068,s)*(-.18*outwards);
    float depth=dot(offset,inside);
    local+=forward*((sin(a)-a)/curl-sin(a)*depth)+inside*((1.-cos(a))*(1./curl-depth));
    normal0+=forward*(dot(normal,forward)*(cos(a)-1.)-dot(normal,inside)*sin(a))
          +inside*(dot(normal,inside)*(cos(a)-1.)+dot(normal,forward)*sin(a));
  }


  vec4 worldPt=modelMatrix*skin*vec4(local,1.);
  // Contact flattens the last millimetres of a supporting surface.
  if(which>.5){
   if(armMask>.85&&local.y<.904){
    // Align the palm and the thumb pad before rolling the shorter fingers flat.
    float side=sign(local.x);
    vec3 dir=normalize(vec3(.022*side,-.145,.06));
    vec3 span=cross(dir,vec3(-.076*side,.376,.923));
    vec3 p=local-vec3(.291*side,.884,.034);
    float longitudinal=dot(p,dir);
    float lateral=dot(p,span)*side;
    float thumb=(1.-smoothstep(-.057,-.030,lateral)) * smoothstep(.0,.091,longitudinal);
    float pad=smoothstep(.002,.044,longitudinal);
    float tip=smoothstep(.094,.186,longitudinal+.036*smoothstep(.011,.055,lateral));
    float h=worldPt.y;
    float palm=h-.005*pad+.020*tip+(.0345-.003*woman)*thumb;
    palm-=.005*smoothstep(.016,.054,palm)*pad;
    worldPt.y=mix(h,palm+(0.0305-handY)*pad,armMask);
   }
   if(local.y<.26)worldPt.y+=pads.x*(1.-smoothstep(.095,.26,local.y));
   if(local.y>1.449)worldPt.y+=pads.y*smoothstep(1.449,1.54,local.y);
   if(local.y>1.01&&armMask>.76)worldPt.y+=pads.z*exp(-pow(abs((local.y-1.117)/.091),2.));
   if(local.y>.26&&local.y<.61)worldPt.y+=pads.w*exp(-pow(abs((local.y-.45)/.095),2.));
   if(which==3.){
    float upper=smoothstep(1.07,1.336,local.y)*(1.-smoothstep(1.411,1.484,local.y));
    worldPt.y-=upper*(.047+.012*woman)*(1.-smoothstep(.06,.21,worldPt.y));
   }
   if(worldPt.y<.003)worldPt.y=.0002+.0028*exp((worldPt.y-.003)/.0028);
  }
  altitude=worldPt.y;
  vec4 eye=viewMatrix*worldPt;


  spot=zone;
  if (abs(arch)>0.001){
    float t=clamp((position.y-.89)/.52,0.,1.);
    float fade=1.-smoothstep(.145,.233,abs(position.x));
    if(joints.x>7.9&&joints.x<13.||joints.x>17.9) fade=0.;
    eye+=modelViewMatrix*vec4(0.,.096*arch*sin(t*3.14159)*fade,0.,0.);
  }
  viewPoint=eye.xyz;
  vN=normalMatrix*mat3(skin)*normal0;
  ao=details.z/255.;
  region=mod(details.w,16.);
  soft=step(15.5,details.w);
  gl_Position=projectionMatrix*eye;
 }`;
 const bodyFS=`
 varying vec3 vN,viewPoint,rest;
 varying float ao,limb,altitude;
 uniform float woman;
 float stripe(float d,float w){
   float aa=max(fwidth(d)*.56,.0002);
   return (1.-smoothstep(w-aa,w+aa,abs(d)))*min(1.,w*2./aa);
 }
 // Shaded undercut and reflected light on the raised edge of the fabric.
 float hem(float d,float scale){
   return -.167*stripe(d+.0007*scale,.00112*scale)
          +.086*stripe(d-.0017*scale,.00135*scale)
          -.056*stripe(d-.0063*scale,.00075*scale);
 }
 void main(){
  vec3 n=normalize(vN);
  vec3 key=normalize(vec3(-.68,1.04,.62));
  float wrap=clamp(dot(n,key)*.5+.5,0.,1.);
  float diffuse=smoothstep(.018,.976,wrap);
  float sheen=pow(max(0.,dot(n,normalize(key+vec3(.0,0.,1.)))),14.);
  float rim=pow(max(0.,dot(n,normalize(vec3(.91,.45,-.28)))),3.);
  float fresnel=pow(1.-clamp(n.z,0.,1.),3.);
  float value=.455+.499*diffuse+.064*sheen+.37*rim;
  value+=.081*max(-n.y,0.)+.026*fresnel;
  value+=.025*max(0.,n.y);
  value-=.168*exp(-max(altitude,0.)*41.);
  value*=mix(.642,1.,ao);
  float x=abs(rest.x),y=rest.y,z=rest.z;
  bool arm=limb>.52;
  float edge=0.;
  float front=smoothstep(-.035,.048,z);
  float side=smoothstep(.04,.132,x);
  if(woman>.5){
    if(!arm&&y>1.138&&y<1.467){
      float collar=mix(length(vec2(x,(1.461-y)*.78))-.049,length(vec2(x,(1.444-y)*.68))-.068,front);
      float armhole=.086+.025*front+.090*(1.-smoothstep(1.238,1.36,y))-x;
      float finish=min(collar,min(armhole,(.33-limb)*.16));
      edge+=hem(finish,1.12)*smoothstep(1.226,1.258,y)*(1.-smoothstep(1.413,1.45,y));
      float band=y-(1.176+.005*exp(-pow(x/.041,2.))-.006*side);
      edge+=hem(band,1.11)-.072*stripe(band-.030,.0013);
      edge-=.054*stripe(x-.103+.028*smoothstep(1.20,1.36,y),.001)*smoothstep(1.21,1.24,y)*(1.-smoothstep(1.27,1.336,y))*front;
    }
    if(!arm&&y<1.1){
      float waist=1.057-.009*front+.009*exp(-pow(abs(x-.12)/.07,2.));
      edge+=hem(waist-y,1.17);
      float back=1.-smoothstep(-.09,.015,z);
      float band=waist-.076-y+(.017-.059*back)*(1.-smoothstep(.0,.156,x));
      edge-=.096*stripe(band,.0011)+.027*stripe(band-.003,.0006);
      float panel=z+.038-.04*smoothstep(.61,.94,y)+.04*smoothstep(.31,.48,y);
      edge-=.068*stripe(panel,.0012)*smoothstep(.132,.185,x)*smoothstep(.118,.17,y)*(1.-smoothstep(.954,.978,y));
      edge+=hem(y-.116,1.0);
    }
  }else{
    if(!arm){
     float collar=mix(length(vec2(x,(1.476-y)*1.46))-.069,length(vec2(x,(1.454-y)*1.18))-.077,smoothstep(-.028,.024,z));
     edge+=hem(collar,1.21)*(1.-smoothstep(1.426,1.457,y));
     edge+=hem(y-.96-.008*sin(18.*rest.x+.65)-.012*side,1.22)+hem(y+.065*x-.642-.042*z,1.21);
     edge-=.065*stripe(z+.016-.027*smoothstep(.685,.924,y),.0014)*smoothstep(.14,.174,x)*smoothstep(.64,.66,y)*(1.-smoothstep(.932,.945,y));
     float join=x-.048-.58*(1.448-y);
     edge-=.068*stripe(join,.0015)*smoothstep(.0,.008,collar)*smoothstep(1.242,1.31,y)*(1.-smoothstep(1.415,1.46,y));
    }else edge+=hem(y-1.226,1.2);
  }
  if(y<.049){
   float sole=y-.026-.012*smoothstep(.11,.17,z)-.005*(1.-smoothstep(-.059,.051,z));
   edge+=.82*hem(sole,.86)-.10*stripe(sole+.017,.0012);
   edge-=.07*stripe(fract((z+.22)*94.)-.5,.076)*(1.-smoothstep(.004,.013,y));
  }
  value+=edge;
  gl_FragColor=vec4(vec3(clamp(value,.225,.995)),1.);
 }`;
 const binary=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer;
 const xyz=s=>new T.BufferAttribute(Float32Array.from(new Int16Array(binary(s)),v=>v/15000),3);
 function make(item,f,uniforms){
  const geom=new T.BufferGeometry();
  const buf=(a,s,norm=false)=>new T.BufferAttribute(new Uint8Array(binary(a)),s,norm);
  const points=xyz(item.pose);
  geom.setAttribute('position',points);
  geom.setAttribute('armMask',buf(item.arm,1,true));
  const joints=buf(item.joints,3);
  const details=new T.BufferAttribute(new Uint8Array(points.count*4),4);
  const w=new Uint8Array(binary(item.weights));
  const ao=new Uint8Array(binary(item.ao));
  for(let i=0;i<points.count;i++)details.setXYZW(i,w[2*i],w[2*i+1],ao[i],0);
  geom.setAttribute('joints',joints);geom.setAttribute('details',details);
  geom.setAttribute('zone',new T.BufferAttribute(new Float32Array(points.count),1));
  geom.setIndex(new T.BufferAttribute(new Uint32Array(binary(item.faces)),1));
  geom.setAttribute('normal',new T.BufferAttribute(new Int8Array(binary(item.norm)),3,true));
  const mat=new T.ShaderMaterial({vertexShader:bodyVS,fragmentShader:bodyFS,uniforms:{...uniforms,woman:{value:+f},pads:{value:new T.Vector4()},handY:{value:0}}});
  const support=[];
  for(let i=0;i<points.count;i+=3){
   const y=points.getY(i),arm=geom.attributes.armMask.getX(i);
   const part=y<.113?0:y>1.505?1:arm>.9&&Math.abs(y-1.117)<.046?2:Math.abs(y-.45)<.071?3:-1;
   if(part>=0&&points.getX(i)>-.002)support.push([i,part]);
  }
  return {geom,mat,support};
 }
export function makeStudio(surf,labels){
function obj(geo,mat,parent,x,y,z){let o=new T.Mesh(geo,mat);o.position.set(x,y,z);parent.add(o);return o}
function shader(code,uni={}){
 return new T.ShaderMaterial({uniforms:uni,vertexShader:'varying vec2 UV; varying vec3 P; void main(){UV=uv;vec4 w=modelMatrix*vec4(position,1.);P=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',fragmentShader:'varying vec2 UV;varying vec3 P;float hash(vec2 p){return fract(sin(dot(p,vec2(41.35,187.76)))*1536.12);}'+code})
}
const shadowMat=shader('void main(){vec2 p=(UV-.5)*2.;float a=.22*exp(-dot(p,p)*3.8)+.20*exp(-dot(p,p)*13.);gl_FragColor=vec4(.068,.113,.185,a);}')
shadowMat.transparent=true;shadowMat.depthWrite=false
function sh(g,x,z,w,h,level=.002){let s=obj(new T.PlaneGeometry(w,h),shadowMat,g,x,level,z);s.rotation.x=-Math.PI/2;return s}
const world=new T.Scene(),cam=new T.PerspectiveCamera(37,1,.01,60);
const gl=new T.WebGLRenderer({canvas:surf,alpha:true,antialias:true});
gl.setPixelRatio(Math.min(2,window.devicePixelRatio||1));
 const bones=Array.from({length:23},()=>new T.Matrix4())
 const g=new T.Group();world.add(g)
 const uniforms={arch:{value:0},which:{value:0},bones:{value:bones}}
 const model=new T.Group();model.rotation.y=-Math.PI/2;g.add(model)
 const shadeGroup=new T.Group();g.add(shadeGroup)
 sh(shadeGroup,0,0,1.6,1.31)
 for(let side of [-1,1]){
  sh(shadeGroup,-.057,side*.197,.75,.30,.003)
  sh(shadeGroup,-.077,side*.207,.46,.171,.004)
  sh(shadeGroup,-.02,side*.176,.235,.117,.005)
  sh(shadeGroup,-.132,side*.235,.204,.14,.005)
 }
const shell=bones,models=new Map();
let body,active;
function select(figure,data){
  if(!models.has(figure))models.set(figure,make(data,figure==="female",uniforms));
  active=models.get(figure);
  if(body)model.remove(body);
  body=obj(active.geom,active.mat,model,0,0,0);body.frustumCulled=false;
}
 // Broad penumbra and a small grounded shadow follow the true shoe rotation.
 const shoeMat=shader(`
 void main(){
   vec2 p=(UV-.5)*vec2(.83,.48);
   float s=clamp((p.x+.08)/.16,0.,1.);
   float d=length(vec2(max(abs(p.x)-.078,0.),p.y))-(.043-.009*s);
   float a=.327*(1.-smoothstep(-.013,.026,d))+.215*exp(-max(d,0.)*24.);
   vec2 q=(p-vec2(.021,.013))*vec2(4.4,10.);
   a+=.149*exp(-dot(q,q));
   gl_FragColor=vec4(vec3(.12),min(.89,a));
 }`);
 shoeMat.transparent=true;shoeMat.depthWrite=false;
 const shades=shadeGroup.children;
 const soft=shader('void main(){vec2 p=(UV-.5)*2.;float a=.189*exp(-dot(p,p)*3.2);gl_FragColor=vec4(vec3(.19),a);}');
 soft.transparent=true;soft.depthWrite=false;
 const contacts=[-1,1].map(()=>{
   const node=obj(new T.PlaneGeometry(.83,.48),shoeMat,shadeGroup,0,.002,0);
   node.rotation.order='YXZ';node.rotation.x=-Math.PI/2;node.visible=false;return node;
 });
 function place(v){
  const active=v.id===0;
  for(let i=0;i<9;i++)shades[i].visible=i===0||!active;
  shades[0].material=active?soft:shadowMat;
  shades[0].scale.setScalar(active?1.36:1);
  for(const [i,s] of contacts.entries()){
    s.visible=active;
    if(!active)continue;
    const sign=i===0?-1:1,foot=uniforms.bones.value[sign>0?5:15];
    const at=vec(sign*.195,.0,.043).applyMatrix4(foot);
    const dir=vec(sign*Math.sin(.347),0,Math.cos(.347)).transformDirection(foot);
    s.position.set(-at.z,.0002,at.x);s.rotation.y=Math.atan2(dir.x,dir.z);
  }
 }
 // Sample the fitted surface against the floor in the current pose.
 // These offsets affect only demonstration clothing, never the recording.
 function seat(active){
   const mat=active.mat.uniforms, bones=uniforms.bones.value;
   const {position,joints,details}=active.geom.attributes;
   const height=(bone,x,y,z)=>{const e=bones[bone].elements;return e[1]*x+e[5]*y+e[9]*z+e[13]};
   const h=[1,1,1,1];
   for(const [i,part] of active.support){
     const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
     const a=details.getX(i)/255,b=details.getY(i)/255;
     const v=(1-a-b)*height(joints.getX(i),x,y,z)+a*height(joints.getY(i),x,y,z)+b*height(joints.getZ(i),x,y,z);
     if(v<h[part])h[part]=v;
   }
   mat.pads.value.set(...h.map(y=>.0006-Math.min(.028,Math.max(-.028,y))).map((a,i)=>h[i]>.021?0:a));
   mat.handY.value=height(10,.291,.884,.034);
 }
function render(v,m){
  uniforms.arch.value=m.curve||0;uniforms.which.value=v.id;
  bindSpatial(m,(i,r,a,b)=>{shell[i].makeRotationFromQuaternion(r);shell[i].setPosition(b.clone().sub(copy(a,r)))});
  place(v); if(v.id)seat(active);else active.mat.uniforms.pads.value.set(0,0,0,0);
  gl.render(world,cam);
}
const ground=shader('void main(){vec2 g=P.xz/.65;vec2 grid=abs(fract(g-.5)-.5)/fwidth(g);float line=1.-min(1.,min(grid.x,grid.y));float r=length(P.xz);float light=exp(-pow((P.z+.46*P.x-.5)*.65,2.));vec3 base=mix(vec3(.82,.875,.94),vec3(.962,.979,.993),light*.65+.25);base-=.032*line;float cir=1.-smoothstep(.002,.009,abs(r-.785));base+=cir*.054;gl_FragColor=vec4(base,1.-smoothstep(1.6,5.,r));}');
ground.transparent=true;ground.depthWrite=false;
const plane=obj(new T.PlaneGeometry(15,15),ground,world,0,-.003,0);plane.rotation.x=-Math.PI/2;plane.renderOrder=-10;
const groundMarks=new T.Group();world.add(groundMarks);
const shadows=Array.from({length:9},()=>sh(groundMarks,0,0,1,1));
const value=u=>teachingTravel(u*2,1,0,1);
const joints=u=>teachingRig(value(u)).limbs;
const tracks=Array.from({length:61},(_,i)=>joints(i/60));
let width=0,height=0
function draw(v){
 const w=surf.clientWidth,h=surf.clientHeight;if(!w||!h)return;
 if(w!==width||h!==height){gl.setSize(w,h,false);width=w;height=h}

 if(v.id){floorView(v,w,h);return}
 groundMarks.visible=false;shadeGroup.visible=true;
 const tilt=v.pitch*Math.PI/180,rot=(90-v.deg)*Math.PI/180;
 const focus=vec(-.09,.89,0),radius=4.1/v.zoom;
 cam.position.copy(focus).add(vec(-Math.sin(rot)*Math.cos(tilt),Math.sin(tilt),Math.cos(rot)*Math.cos(tilt)).multiplyScalar(radius));
 cam.aspect=w/h;const span=Math.max(2.30,1.65/cam.aspect)
 cam.fov=2*Math.atan(span/8.2)*180/Math.PI;cam.lookAt(focus);cam.updateProjectionMatrix();cam.updateMatrixWorld(true);
 render(v,teachingRig(value(v.u)));
 const proj=(limbs,key)=>{const p=toScene(limbs[cam.position.z>=0?0:1][key]).project(cam);return [w*(p.x+1)/2,h*(1-p.y)/2]};
 let lines='';
 const p=(a)=>a.map(n=>n.toFixed(1)).join(' '),color='#0963df',green='#007d72';
 function path(k,label,ink,side){
   const up=v.u>.5||(v.q===3&&v.u===.5);
   const tr=tracks.slice(up?30:0,up?61:31).map(l=>proj(l,k));
   const dot=proj(joints(v.u),k),[x,y]=dot;
   if(k==='knee'){
     const joint=joints(v.u),hip=proj(joint,'socket'),ankle=proj(joint,'ankle');
     const angle=a=>Math.atan2(a[1]-y,a[0]-x);
     const a=angle(hip),b=angle(ankle),r=Math.min(39,.43*Math.hypot(hip[0]-x,hip[1]-y),.43*Math.hypot(ankle[0]-x,ankle[1]-y));
     const pt=t=>p([x+r*Math.cos(t),y+r*Math.sin(t)]);
     const edge='M'+p(hip)+' L'+p(dot)+' L'+p(ankle);
     if(r>8&&Math.abs(Math.sin(rot))<.72&&v.pitch<38){
       const arc='M'+pt(a)+' A'+r+' '+r+' 0 0 '+(Math.sin(b-a)>0?1:0)+' '+pt(b);
       lines+='<path d="'+arc+' L'+p(dot)+'Z" fill="'+ink+'" fill-opacity=".23"/><path d="'+arc+'" stroke="'+ink+'" stroke-width="2.4" fill="none"/>';
     }
     lines+='<path d="'+edge+'" fill="none" stroke="white" stroke-width="5" stroke-linecap="round"/><path d="'+edge+'" fill="none" stroke="'+ink+'" stroke-width="2.7" stroke-linecap="round"/>';
     for(const t of [hip,ankle])lines+='<circle cx="'+t[0]+'" cy="'+t[1]+'" r="4" stroke="'+ink+'" stroke-width="2" fill="white"/>';
   }else{
     const d='M'+tr.map(p).join(' L');
     lines+='<path d="'+d+'" fill="none" stroke="white" stroke-width="4.8"/><path d="'+d+'" fill="none" stroke="'+ink+'" stroke-width="2.7" stroke-dasharray="4 4" stroke-linecap="round"/><circle cx="'+tr[0][0]+'" cy="'+tr[0][1]+'" r="4" stroke="'+ink+'" stroke-width="2" fill="white"/>';
   }
   let sign=side*(Math.sin(v.deg*Math.PI/180)<0?-1:1);
   if(Math.abs(Math.sin(v.deg*Math.PI/180))<.45)sign=x>w*.5?1:-1;
   if((sign>0?w-x:x)<68)sign*=-1
   // On short phones the video and reference share the width. Keep tags
   // outside the silhouette even when the camera is turned to the other side.
   const compact=w<212;
   const tx=compact?clamp(x,28,w-28):sign>0?w-39:39;
   const ty=compact?(k==='socket'?h-24:24):clamp(y+(k==='arm'||k==='socket'?-29:30),60,h-47);
   const end=compact?tx:tx-sign*20;
   lines+='<path d="M'+p(dot)+' L'+p([x+(end-x)*.63,ty])+' H'+end+'" fill="none" stroke="'+ink+'" stroke-width="1.5"/><circle cx="'+x+'" cy="'+y+'" r="14" fill="'+ink+'" opacity=".15"/><circle cx="'+x+'" cy="'+y+'" r="6.6" stroke="white" stroke-width="2.3" fill="'+ink+'"/><rect x="'+(tx-22)+'" y="'+(ty-14)+'" width="44" height="28" rx="14" fill="'+ink+'"/><text x="'+tx+'" y="'+(ty+5)+'" font-size="14" font-weight="600" text-anchor="middle" fill="white">'+label+'</text>'
 }
 if(v.q===2)path('knee','膝',green,-1);else path('socket','髋',color,1)
 if(v.q===3)path('arm','肩',green,-1)
 labels.innerHTML=lines;
}
function floorView(v,w,h){
 const id=v.id,m=posture(id,v.u),{limbs,amount:b,curve}=m;
 const tilt=v.pitch*pi/180,rot=(90-v.deg)*pi/180;
 const dir=vec(-sine(rot)*cosine(tilt),sine(tilt),cosine(rot)*cosine(tilt));
 const focus=vec([0,-.089,-.148,.105,-.064][id],[0,.31,.235,.252,.39][id],0);
 const span=[0,2.04,2.22,1.87,1.82][id]*Math.max(.765,Math.abs(cosine(rot))*.32+.68);
 cam.aspect=w/h;
 cam.position.copy(focus).addScaledVector(dir,5.2/v.zoom);
 const height=Math.max(span/cam.aspect,[0,1.1,1.12,1,1.26][id]+sine(tilt)*.68);
 cam.fov=2*Math.atan(height/10.4)*180/pi;cam.lookAt(focus);cam.updateProjectionMatrix();cam.updateMatrixWorld(true)
 shadeGroup.visible=false;groundMarks.visible=true;
 shadows.forEach((s,i)=>{
   const c=m.contacts[i];s.visible=!!c;if(c){s.position.set(-c[1],.002,c[0]);s.scale.set(c[2],c[3],1)}
 })
 render(v,m);
 const project=p=>{const t=toScene(p).project(cam);return [(t.x+1)*w*.5,(1-t.y)*h*.5]};
 const near=limbs[cam.position.z>=0?0:1],blue='#0860d7',teal='#007961',ink='#172b48';
 const f=n=>n.toFixed(2),P=t=>t.map(f).join(' ');
 let decor='';
 const line=(pts,col,dash='',weight=2.5)=>{
   const d='M'+pts.map(P).join('L');
   for(const [c,b] of [['#ffffffd9',weight+2.2],[col,weight]])decor+='<path d="'+d+'" fill="none" stroke="'+c+'" stroke-width="'+b+'" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="'+dash+'"/>';
 };
 const dot=(p,col,r=5)=>{decor+='<circle cx="'+p[0]+'" cy="'+p[1]+'" r="'+(r+4.5)+'" fill="'+col+'" opacity=".14"/><circle cx="'+p[0]+'" cy="'+p[1]+'" r="'+r+'" fill="'+col+'" stroke="white" stroke-width="2.1"/>'}
 const tag=(a,label,col,dx,dy)=>{
   const len=label.length*14+20, tx=clamp(a[0]+dx,len/2+9,w-len/2-9),ty=clamp(a[1]+dy,65,h-51);
   decor+='<path d="M'+P(a)+' L'+P([tx,ty])+'" stroke="'+col+'" stroke-width="1.4" fill="none"/><rect x="'+(tx-len/2)+'" y="'+(ty-14)+'" width="'+len+'" height="28" fill="'+col+'" rx="14"/><text text-anchor="middle" x="'+tx+'" y="'+(ty+5)+'" fill="white" font-size="14" font-weight="600">'+label+'</text>';dot(a,col)
 };
 const want=v.part, j=k=>project(near[k]),S=j('arm'),E=j('elbow'),W=j('wrist'),H=j('socket'),K=j('knee'),A=j('ankle');
 const r=sine(v.deg*pi/180)<0?-1:1;
 if(id===1&&want===0){
   for(const l of (v.pitch>42?limbs:[near])){
     const pts=Array.from({length:14},(_,i)=>project(posture(1,i/26).limbs[l.sign===1?0:1].elbow));
     line(pts,teal,'3 5',2);const p=project(l.elbow);line([project(l.arm),p,project(l.wrist)],blue,'',2);dot(project(l.wrist),blue,4);
     if(l===near||v.pitch>42)tag(p,'肘',blue,43*r,(v.pitch>42&&l.sign>0)?58:-62);
   }
 }else if(id===1||id===2){
   if(id===1||want===1){
     line([S,A],blue,'6 5');dot(S,blue);dot(A,blue);tag(H,'髋',teal,10*r,-69);tag(S,'肩',blue,-18*r,-58);
   }else if(want===0){
     line([S,E],blue,'4 4');line([E,W],teal);tag(S,'肩',blue,39*r,-55);tag(E,'肘',teal,50*r,51);dot(W,teal,4);
     const toe=project(near.ankle.clone().add(vec(0,-.18,.048)));
     if(Math.abs(sine(v.deg*pi/180))>.6)tag(toe,'脚尖',teal,-44*r,48);
   }else{
     const center=project(m.shoulder.clone().lerp(m.hip,.5));
     const mid=project(near.arm.clone().lerp(near.socket,.49));
     decor+='<ellipse cx="'+center[0]+'" cy="'+center[1]+'" rx="'+(34+b*15)+'" ry="'+(29+b*12)+'" fill="#1dbba424" stroke="#009c86" stroke-width="2" stroke-dasharray="5 5"/>';
     tag(mid,v.u<.5?'吸气':'呼气',teal,41,-75)
   }
 }else if(id===3){
   if(!want){
     line([S,K],blue,'5 4');dot(S,blue);dot(K,blue);
     const points=Array.from({length:17},(_,i)=>project(posture(id,i/32).limbs[near.sign>0?0:1].socket));
     line(points,teal,'2 4',2);tag(H,'髋',teal,55*r,-73);tag(K,'膝',blue,-45*r,-48)
   }else{
     let p=project(atSide(m.shoulder,.129*near.sign)),q=project(near.ankle.clone().add(vec(0,-.052,.01)));
     tag(p,'肩背',blue,0,-73);tag(q,'脚掌',teal,0,-71)
   }
 }else{
   if(!want){
     const pts=Array.from({length:22},(_,i)=>{
       const t=i/21,y=.901+.5*t,p=vec(.01,y,-.12+.016*cosine(2*pi*t)).sub(h0).applyQuaternion(m.chest).add(m.hip);
       p.y+=.097*curve*sine(t*pi);return project(p)
     });
     line(pts,curve<-.01?teal:blue,'',3);dot(pts[0],blue,3.8);dot(pts.at(-1),blue,3.8);tag(pts[10],Math.abs(curve)<.06?'回中':curve>0?'拱背':'舒展',curve<-.01?teal:blue,8,-63)
   }else{
     line([S,W],blue,'5 4');line([H,K],teal,'5 4');dot(S,blue);dot(H,teal);tag(W,'手掌',blue,-47*r,-47);tag(K,'膝',teal,49*r,-52)
   }
 }
 labels.innerHTML=decor;
}
return {draw,select,has:figure=>models.has(figure)};
}
