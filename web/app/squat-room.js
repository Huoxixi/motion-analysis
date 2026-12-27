export function startRoom(THREE,raw,sample,startWithReplay=document.documentElement.hasAttribute('data-start-replay')){
const ico={
back:'<path d="M15 4 7 12 15 20"/>',
next:'<path d="m9 5 7 7-7 7"/>',
down:'<path d="m5 9 7 7 7-7"/>',
more:'<g fill="currentColor" stroke="none"><circle cx="4.5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19.5" cy="12" r="1.8"/></g>',
play:'<path d="M5.5 4Q5.5 1.8 7.5 3L21 10.8Q23 12 21 13.2L7.5 21Q5.5 22.2 5.5 20Z" fill="currentColor" stroke="none"/>',
expand:'<path d="M4 9V5q0-1 1-1h4M15 4h4q1 0 1 1v4M4 15v4q0 1 1 1h4m6 0h4q1 0 1-1v-4"/>',
video:'<rect x="1.5" y="5" width="14.5" height="14" rx="3.6" fill="currentColor" stroke="none"/><path d="M18 9 22 6q1-1 1 1v10q0 2-1 1l-4-3Z" stroke="none" fill="currentColor"/>',
photos:'<rect x="3" y="3" width="18" height="18" rx="4.2"/><circle cx="9" cy="9" r="1.7"/><path d="m3.8 18 5-5 3.1 2.8L16 11.6q1-1 2 0l3 3"/>',
clock:'<circle cx="12" cy="13.7" r="8.3"/><path d="M9.8 2h4.4M12 10v4l2.8 1.2M18 7.5l2-2.2"/>',
phone:'<rect x="5.5" y="2" width="13" height="20" rx="3.2"/><path d="M10.5 18.8h3"/>',
lock:'<rect x="4.7" y="10.1" width="14.6" height="11" rx="2.6"/><path d="M7.6 10V7a4.4 4.4 0 0 1 8.8 0v3M12 14.4v2.2"/>',
history:'<path d="M3 5.5v5h5M3.5 10a8.6 8.6 0 1 1 2 8M12 7v5l3 2"/>',
book:'<path d="M6 4Q6 2.5 8 2.5h8q2 0 2 1.5v17l-6-4-6 4Z"/>',
rotate:'<path d="M19 7c-2-3-7-4-11-2a8 8 0 1 0 12 9M19 2v6h-6"/>',
sound:'<path d="M3 9h4l5-4v14l-5-4H3zM16 9q2.2 3 0 6M19 6q4.5 6 0 12"/>',
wave:'<path d="M3 10v4M7.5 6v12M12 2v20M16.5 7v10M21 10v4"/>',
flip:'<path d="M2 8h19m-5-5 5 5M22 16H3l5 5"/>',
gear:'<path d="M3 7h12m4 0h2M21 17H9M5 17H3"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',
arrow:'<path d="M3 12h17m-6-6 6 6-6 6"/>',
eye:'<path d="M2 12q10-15 20 0-10 15-20 0Z"/><circle cx="12" cy="12" r="3"/>',
repeat:'<path d="M20 7H8a6 6 0 1 0 0 12h8M15 2l5 5-5 5"/>',
head:'<path d="M12 3 4 6v6q0 6 8 10 8-4 8-10V6Z"/><path d="m8.5 12.4 2.3 2.3 4.7-5"/>'
}
const ic=(k,n=20,color='currentColor',w=1.85)=>'<svg width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="none" stroke="'+color+'" stroke-width="'+w+'" stroke-linejoin="round" stroke-linecap="round">'+ico[k]+'</svg>'

Object.assign(ico,{
grid:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
pause:'<g stroke="none" fill="currentColor"><rect x="5" y="3" width="5" height="18" rx="1.5"/><rect x="14" y="3" width="5" height="18" rx="1.5"/></g>',
prev:'<path d="M5 5v14"/><path d="m20 5-11 7 11 7z" fill="currentColor"/>',skip:'<path d="M19 5v14"/><path d="m4 5 11 7-11 7z" fill="currentColor"/>',
close:'<path d="m6 6 12 12M6 18 18 6"/>',
circle:'<path d="M3 11V9a3 3 0 0 1 3-3h14m-3-3 3 3-3 3M21 13v2a3 3 0 0 1-3 3H4m3 3-3-3 3-3"/>',
spark:'<path d="M10 3c1 7 2.5 9 8 10-6 1-7 3-8 9-1-6-2-8-8-9C8 12 9 10 10 3Z"/><path d="M19 2v6m-3-3h6"/>',
library:'<path d="M3 4q5-2 9 1 4-3 9-1v15q-5-2-9 1-4-3-9-1Zm9 1v15"/>',
sheet:'<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M7 16v-3m5 3V7m5 9v-6"/>',
target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
body:'<circle cx="12" cy="4" r="2"/><path d="m3 8 9 1 9-1m-9 1v5m-5 7 5-7 5 7"/>',
shrink:'<path d="M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5"/>',
tick:'<path d="m4 12 5 5L20 6"/>',
layers:'<path d="m2 7 10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5"/>'
})

ico.orbit='<path d="M18.5 8.1c2.2.9 3.5 2.2 3.5 3.9 0 3.2-4.4 5.5-10 5.5S2 15.2 2 12s4.4-5.5 10-5.5h2.5M11 3.3l3.5 3.2-3.5 3.3"/><circle cx="12" cy="12.7" r="1.6" fill="currentColor" stroke="none"/>'


const T=THREE,V=T.Vector3,vec=(x,y,z)=>new V(x,y,z)
const el=q=>document.getElementById(q),clamp=(v,a,b)=>Math.min(Math.max(a,v),b)
const win=el('stage'),surf=el('space')
const gl=new T.WebGLRenderer({canvas:surf,antialias:true,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'})
gl.setPixelRatio(Math.min(2,window.devicePixelRatio||1));gl.outputColorSpace=T.SRGBColorSpace
const world=new T.Scene(),cam=new T.PerspectiveCamera(49,1,.025,38)
world.background=new T.Color('#ecf3fd')
const hemi=new T.HemisphereLight(0xf7faff,0xe0d6c6,1.9);world.add(hemi)
const light=new T.DirectionalLight(0xffffff,1.8);light.position.set(4,6,-1);world.add(light)
const boxg=new T.BoxGeometry()
function obj(geo,mat,parent,x,y,z){let o=new T.Mesh(geo,mat);o.position.set(x,y,z);parent.add(o);return o}
const materials={}
function mat(c){return typeof c==='object'?c:materials[c]|| (materials[c]=new T.MeshLambertMaterial({color:c}))}
function cube(g,x,y,z,w,h,d,c){let o=obj(boxg,mat(c),g,x,y,z);o.scale.set(w,h,d);return o}
function shader(code,uni={}){
 return new T.ShaderMaterial({uniforms:uni,vertexShader:'varying vec2 UV; varying vec3 P; void main(){UV=uv;vec4 w=modelMatrix*vec4(position,1.);P=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',fragmentShader:'varying vec2 UV;varying vec3 P;float hash(vec2 p){return fract(sin(dot(p,vec2(41.35,187.76)))*1536.12);}'+code})
}
const boards=shader([
 'void main(){vec2 p=P.xz;float row=floor(p.y*6.4);float plank=fract(p.y*6.4);float x=(p.x+1.78*hash(vec2(row,3.)))*.5;float board=floor(x);',
 'float grain=.009*hash(vec2(floor(p.x*2.+sin(p.y*118.)),floor(p.y*218.)))+.009*sin(p.y*166.+sin(p.x*3.+row)*1.4);',
 'float V=hash(vec2(row,board));float j=1.-smoothstep(.0,.025,min(plank,1.-plank));float h=1.-smoothstep(.0,.002,min(fract(x),1.-fract(x)));',
 'vec3 c=mix(vec3(.741,.697,.636),vec3(.862,.816,.746),V*.52+.3)+grain-.037*j-.044*h;',
 'float t=p.y-.54*p.x;float stripe=smoothstep(.02,.17,abs(fract((t+.15)*.53)-.5));',
 'float beam=1.-smoothstep(2.6,3.8,abs(t));float windowSide=smoothstep(-3.6,3.,p.x);',
 'c+=beam*stripe*windowSide*vec3(.139,.139,.135);c+=.068*smoothstep(-2.,2.,-p.y);',
 'c*=1.-.16*exp(-max(0.,4.35-max(abs(p.x),abs(p.y)))*4.);',
 'float mark=abs(abs(p.y)-1.45); float paint=1.-smoothstep(.008,.015,mark);c=mix(c,vec3(.97,.984,1.),paint*.84);',
 'float dash=1.-smoothstep(.005,.01,abs(abs(p.y)-1.39));c=mix(c,vec3(.62,.70,.79),dash*.65);',
 'c=mix(c,vec3(.78,.84,.91),.15);gl_FragColor=vec4(c,1.);}'].join('\n'))
const tiles=obj(new T.PlaneGeometry(9,9),boards,world,0,-.001,0);tiles.rotation.x=-Math.PI/2
const windowMat=shader([
 'void main(){vec2 p=UV;vec3 col=mix(vec3(.953,.977,1.),vec3(.627,.792,.975),smoothstep(.18,1.,p.y));',
 'float blocks=0.;for(int i=0;i<19;i++){float k=float(i);float x=hash(vec2(k,2.));float ht=.085+hash(vec2(k,15.))*.27;float d=max(abs(p.x-x)-.018-hash(vec2(k,8.))*.021,p.y-ht);blocks=max(blocks,1.-smoothstep(-.003,.012,d));}',
 'float trees=0.;for(int i=0;i<24;i++){float k=float(i);float x=hash(vec2(k,14.));float ht=hash(vec2(k,22.))*.17;float d=length(vec2((p.x-x)*2.3,p.y-ht))-.09;trees=max(trees,1.-smoothstep(-.015,.025,d));}',
 'col=mix(col,vec3(.79,.868,.941),blocks*.78);col=mix(col,vec3(.64,.78,.743)+.035*sin(p.x*61.),trees*.73);',
 'col=mix(col,vec3(1.),.10+.22*(1.-p.x));gl_FragColor=vec4(col,1.);}'].join('\n'))
const wallMat=shader('void main(){vec3 c=mix(vec3(.595,.683,.773),vec3(.87,.907,.945),.49*UV.y+.5*UV.x); c-=.097*exp(-UV.y*19.);gl_FragColor=vec4(c,1.);}')
const shadowMat=shader('void main(){vec2 p=(UV-.5)*2.;float a=.22*exp(-dot(p,p)*3.8)+.20*exp(-dot(p,p)*13.);gl_FragColor=vec4(.068,.113,.185,a);}')
shadowMat.transparent=true;shadowMat.depthWrite=false
function sh(g,x,z,w,h,level=.002){let s=obj(new T.PlaneGeometry(w,h),shadowMat,g,x,level,z);s.rotation.x=-Math.PI/2;return s}
function orb(g,x,y,z,r,col){return obj(new T.SphereGeometry(r,32,22),mat(col),g,x,y,z)}
function pole(g,x,y,z,r,h,col){return obj(new T.CylinderGeometry(r,r,h,22),mat(col),g,x,y,z)}
function roll(g,x,y,z,r,w,col){let o=pole(g,x,y,z,r,w,col);o.rotation.z=Math.PI*.5;return o}
for(let i=0;i<4;i++){
 let wall=new T.Group();world.add(wall);wall.rotation.y=i*Math.PI*.5
 obj(new T.PlaneGeometry(8.82,4.6),wallMat,wall,0,2.3,-4.4)
 cube(wall,0,.067,-4.359,8.8,.134,.08,'#98a4b3')
 cube(wall,0,.153,-4.355,8.8,.025,.083,'#eff3f8')
 cube(wall,0,3.57,-4.25,8.81,.24,.3,'#e9edf3')
 cube(wall,0,3.43,-4.22,8.8,.032,.31,new T.MeshBasicMaterial({color:0xf6fcff}))
 if(i===0||i===3){
  const center=i===0?-1.2:.5, width=i===0?5.45:6.82
  obj(new T.PlaneGeometry(width,2.88),windowMat,wall,center,1.87,-4.32)
  for(let j=0;j<=5;j++)cube(wall,center-width/2+width*j/5,1.87,-4.256,.057,2.94,.099,'#f7f8fa')
  for(let y of [.427,2.57,3.3])cube(wall,center,y,-4.245,width+.07,.056,.13,'#eff5fd')
  cube(wall,center,.403,-4.2,width+.18,.081,.22,'#e4eaf0')
 }
 if(i===0||i===2){
  let start=i===0?1.7:-4.24,qty=i===0?24:20
  cube(wall,start+qty*.047-.047,1.79,-4.28,qty*.094,3.23,.08,'#887862')
  for(let j=0;j<qty;j++)cube(wall,start+j*.094,1.79,-4.185,.068,3.23,.125,j%3===0?'#d4b598':'#e5c9a8')
  let px=i===0?2.64:-3.12
  cube(wall,px,.44,-3.8,2.3,.074,.49,'#dbc2a1')
  for(let s of [-1,1])cube(wall,px+s*.935,.225,-3.8,.053,.45,.41,'#6f7986')
  sh(wall,px,-3.8,3.39,1.18)
  for(let j=0;j<3;j++)cube(wall,px+.55,.50+j*.062,-3.8,.56,.057,.35,['#526880','#7893be','#e7f0fc'][j])
 }
 if(i===0||i===1){
  let a=i===0?-2.72:1.09
  for(let j=0;j<3;j++){
    const y=[1.05,.89,.72][j],xx=a+j*.202
    pole(wall,xx,y/2,-3.955,.094,y,['#30466e','#6182b7','#94abcd'][j])
    pole(wall,xx,y,-3.955,.04,.014,'#152334');sh(wall,xx,-3.94,.62,.57)
  }
  orb(wall,a-.58,.403,-3.54,.403,'#5a79a4');sh(wall,a-.58,-3.54,1.43,1.22)
 }
 if(i===1||i===2){
   let edge=i===1?-.58:1.14
   for(let y of [.945,1.89]){
   cube(wall,edge,y,-4.232,4.3,.055,.088,'#b0977b')
   for(let k of [-1,0,1])cube(wall,edge+k*1.84,y-.086,-4.306,.048,.195,.14,'#71849e')
   }
   for(let k=0;k<3;k++)cube(wall,edge-1.49+k*.28,2.68,-4.37,.14,.58,.035,['#3666ae','#6f99cb','#f6fafc'][k]).rotation.z=-.34
 }
}
cube(world,0,4.16,0,9,.16,9,'#dce4ed')
for(let j=-3;j<=3;j+=2)cube(world,j,4.05,0,.055,.014,8.8,new T.MeshBasicMaterial({color:0xffffff}))


// Écorché adaptation. Source and changes are visible in the layer sheet.
// BodyParts3D © The Database Center for Life Science / Z-Anatomy by Gauthier
// Kervyn / Écorché by Charleeh. Derived meshes licensed CC BY-SA 4.0.
const groups3D={}
const headLength=new DataView(raw).getUint32(0,true)
const anatomyMeta=JSON.parse(new TextDecoder().decode(new Uint8Array(raw,4,headLength)))
if(anatomyMeta.format!=='SQ-A1')throw Error('Unknown anatomy format')
let scan=headLength+4, layer='body', highlight=0, deepOnly=false
for(const block of anatomyMeta.layers){
 const count=block.vertices
 const data=new Uint8Array(raw,scan,count*16)
 const signed=new Int8Array(raw,scan,count*16)
 const rest=new Int16Array(raw,scan,count*8)
 const geo=new T.BufferGeometry()
 const coords=new Float32Array(count*3),normals=new Int8Array(count*3)
 const slots=new Uint8Array(count*3),influence=new Uint8Array(count*4)
 for(let i=0;i<count;i++){
  const offset=16*i
  for(let j=0;j<3;j++){
   coords[i*3+j]=rest[8*i+j]/10000
   normals[i*3+j]=signed[offset+6+j]
   slots[i*3+j]=data[offset+10+j]
  }
  influence[i*4]=data[offset+13]
  influence[i*4+1]=data[offset+14]
  influence[i*4+2]=data[offset+9]
  influence[i*4+3]=data[offset+15]
  // The shell bridges both thighs. Fade the medial seam to the pelvis
  // before abduction so adjacent vertices cannot follow opposite legs.
  if(block.name==='body'&&coords[3*i+1]>.599&&Math.abs(coords[3*i])<.095){
   const smooth=x=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x)}
   const w=smooth((coords[3*i+1]-.599)/.225)*smooth(1-Math.abs(coords[3*i])/.095)
   const weights=[255-influence[4*i]-influence[4*i+1],influence[4*i],influence[4*i+1]]
   let delta=0
   for(let j=0;j<3;j++)if([3,7,13,17].includes(slots[3*i+j])){
    const transfer=Math.round(weights[j]*w)
    weights[j]-=transfer;delta+=transfer
   }
   if(delta){
    let p=[0,1,2].find(j=>slots[3*i+j]===0)
    if(p===undefined){p=weights.indexOf(Math.min(...weights));slots[3*i+p]=0}
    weights[p]+=delta
    influence[4*i]=weights[1];influence[4*i+1]=weights[2]
   }
  }
 }
 scan+=16*count
 const faces=new (block.indexSize===2?Uint16Array:Uint32Array)(raw,scan,block.triangles*3)
 scan=(scan+faces.byteLength+3)&~3
 geo.setAttribute('position',new T.BufferAttribute(coords,3))
 geo.setAttribute('normal',new T.BufferAttribute(normals,3,true))
 geo.setAttribute('joints',new T.BufferAttribute(slots,3))
 geo.setAttribute('details',new T.BufferAttribute(influence,4))
 geo.setIndex(new T.BufferAttribute(faces,1))
 groups3D[block.name]=geo
}
const X=vec(1,0,0),Q=T.Quaternion,turn=r=>new Q().setFromAxisAngle(X,r)
const h0=vec(0,.892,-.003),k0=vec(0,.45,0),a0=vec(0,.068,-.004),s0=vec(0,1.392,-.002)
const toScene=p=>vec(-p.z,p.y,p.x)
// Recorded frames store absolute bearings. Remove the rest-mesh offsets
// before rotating the fixed-length limb chains about the planted ankles.
// The first seven fields remain the measured projection. A complete MHR70
// track supplies 18 additional vectors, interpolated at the same video time.
// Positions use the white model's coordinates: +X left, +Y up, +Z forward.
const hasDepth=f=>f?.length===61
const Y=vec(0,1,0),Z=vec(0,0,1)
function axes(lateral,vertical){
 const up=vertical.clone().normalize()
 const forward=lateral.clone().cross(up).normalize()
 const left=up.clone().cross(forward).normalize()
 return new Q().setFromRotationMatrix(new T.Matrix4().makeBasis(left,up,forward))
}
function align(from,to){
 return new Q().setFromUnitVectors(from.clone().normalize(),to.clone().normalize())
}
const atSide=(p,x)=>vec(x,p.y,p.z)
const endpoints=(a,b)=>b.clone().sub(a)
function spatialRig(f){
 const v=i=>vec(...f.slice(7+3*i,10+3*i)),dir=i=>v(i).normalize()
 const hip=v(0),trunk=dir(2),chestAxis=dir(3)
 const lower=Y.clone().lerp(trunk,.59).normalize()
 const lateral=dir(1)
 const waist=axes(lateral,lower.addScaledVector(lateral,-lower.dot(lateral)))
 const l0=vec(0,1.013,-.022),n0=vec(0,1.492,-.016)
 const pelvisShift=endpoints(h0,l0).applyQuaternion(waist)
 const chestSpan=endpoints(l0,s0)
 const aim=trunk.clone().multiplyScalar(.5).sub(pelvisShift).normalize()
 const chest=axes(chestAxis,aim).multiply(turn(-Math.atan2(chestSpan.z,chestSpan.y)))
 const head=axes(dir(5),dir(4).cross(dir(5))).multiply(turn(-.31))
 const limbs=[]
 for(let side=0;side<2;side++){
  const sign=side?-1:1,base=6+side*6
  const H=atSide(h0,sign*.095),K=atSide(k0,sign*.139),A=atSide(a0,sign*.178)
  const hipDelta=endpoints(h0,H).applyQuaternion(waist)
  const ankle=v(base+1)
  const u=H.distanceTo(K),l=K.distanceTo(A)
  const dx=hip.x+hipDelta.x-ankle.x,dz=hip.z+hipDelta.z-ankle.z
  // Lower the shared pelvis only if a fixed-length chain is out of reach.
  hip.y=Math.min(hip.y,ankle.y-hipDelta.y+Math.sqrt(Math.max(0,(u+l-.001)**2-dx*dx-dz*dz)))
  limbs.push({sign,base,H,K,A,hipDelta,ankle,u,l})
 }
 const lumbar=hip.clone().add(pelvisShift)
 const follow=p=>endpoints(l0,p).applyQuaternion(chest).add(lumbar)
 const shoulder=follow(s0),neck=follow(n0)
 for(const limb of limbs){
  const {base,sign,H,K,A,hipDelta,ankle,u,l}=limb
  const socket=hip.clone().add(hipDelta)
  const line=endpoints(socket,ankle),distance=line.length()
  line.normalize()
  const along=(u*u-l*l+distance*distance)/(2*distance)
  const pole=dir(base)
  pole.addScaledVector(line,-pole.dot(line))
  // Stabilize near extension where a vanishing pole can flip the knee.
  const front=Z.clone().applyQuaternion(waist)
  front.addScaledVector(line,-front.dot(line)).normalize()
  pole.addScaledVector(front,Math.max(0,.13-pole.length())+.015).normalize()
  const knee=socket.clone().addScaledVector(line,along)
    .addScaledVector(pole,Math.sqrt(Math.max(0,u*u-along*along)))
  const thigh=align(endpoints(H,K),endpoints(socket,knee))
  const shin=align(endpoints(K,A),endpoints(knee,ankle))
  const toes=dir(base+2)
  const foot=new Q().setFromAxisAngle(Y,Math.atan2(toes.x,toes.z)-sign*.36)
  const S=atSide(s0,sign*.183),E=vec(.244*sign,1.117,-.011),W=vec(.291*sign,.884,.034)
  const arm=follow(S),d1=dir(base+3),d2=dir(base+4),palm=dir(base+5)
  const elbow=arm.clone().addScaledVector(d1,S.distanceTo(E))
  const wrist=elbow.clone().addScaledVector(d2,E.distanceTo(W))
  const roll=(rest,direction,r)=>new Q().setFromAxisAngle(direction,r*sign).multiply(align(rest,direction))
  const upper=roll(endpoints(S,E),d1,.46)
  const fore=roll(endpoints(E,W),d2,1.16)
  // Palm direction comes from this wrist and its four metacarpal bases.
  // The white mesh has a rigid hand. Limit convergence, keeping the wrists.
  const handAim=d2.clone().lerp(palm,.72).normalize()
  const minGap=.045
  handAim.x=sign*Math.max(handAim.x*sign,Math.min(.42,(minGap-sign*wrist.x)/.17))
  handAim.normalize()
  const hand=roll(vec(.026*sign,-.146,.062),handAim,1.30)
  Object.assign(limb,{socket,knee,thigh,shin,foot,S,E,W,arm,elbow,wrist,upper,fore,hand})
 }
 return {hip,waist,chest,head,l0,n0,lumbar,shoulder,neck,limbs}
}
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
  const arm=follow(S),u=.075+1.005*raise,v=.18+1.89*raise
  const d1=vec(sign*(.24-.18*raise),-Math.cos(u),Math.sin(u)).normalize()
  const d2=vec(sign*(.08-.51*raise),-Math.cos(v),Math.sin(v)).normalize()
  const elbow=arm.clone().addScaledVector(d1,S.distanceTo(E))
  const wrist=elbow.clone().addScaledVector(d2,E.distanceTo(W))
  const roll=(rest,direction,r)=>new Q().setFromAxisAngle(direction,r*sign).multiply(align(rest,direction))
  limbs.push({sign,H:restHip,K:restKnee,A:ankle,socket,knee:joint,ankle,thigh,shin,foot:new Q(),
   S,E,W,arm,elbow,wrist,upper:roll(endpoints(S,E),d1,.42),
   fore:roll(endpoints(E,W),d2,1.16),hand:roll(vec(.026*sign,-.146,.062),d2,1.3)})
 }
 return {hip,knee,waist,chest,head,l0,n0,lumbar,shoulder,neck,limbs}
}
function motion(b,f){
 if(!f)return teachingRig(b)
 if(hasDepth(f))return spatialRig(f)
 const shin=turn(f[1]-Math.atan2(k0.z-a0.z,k0.y-a0.y))
 const thigh=turn(f[2]-Math.atan2(h0.z-k0.z,h0.y-k0.y))
 const knee=k0.clone().sub(a0).applyQuaternion(shin).add(a0)
 const hip=h0.clone().sub(k0).applyQuaternion(thigh).add(knee)
 const l0=vec(0,1.013,-.022),n0=vec(0,1.492,-.016)
 const waist=turn(.65*f[3])

 // Solve the two torso links for the observed hip-to-shoulder bearing.
 const local=l0.clone().sub(h0).applyQuaternion(turn(-.35*f[3]))
 const upper=s0.clone().sub(l0)
 const lean=f[3]-Math.asin(local.z/upper.length())-Math.atan2(upper.z,upper.y)
 const chest=turn(lean)
 const lumbar=l0.clone().sub(h0).applyQuaternion(waist).add(hip)
 const follow=p=>p.clone().sub(l0).applyQuaternion(chest).add(lumbar)
 return {shin,thigh,hip,knee,waist,chest,l0,n0,lumbar,neck:follow(n0),shoulder:follow(s0)}
}
function rig(b,f){
 const m=motion(b,f)
 if(m.limbs){
  const a=m.limbs[0]
  return {root:toScene(m.hip),knee:toScene(a.knee),arm:toScene(a.arm),ankle:toScene(a.ankle),neck:toScene(m.neck),limbs:m.limbs}
 }
 return {root:toScene(m.hip),knee:toScene(m.knee),arm:toScene(m.shoulder),ankle:toScene(a0),neck:toScene(m.neck)}
}
function moveBody(b,bones,fm){
 const m=motion(b,fm)
 const set=(id,rotation,from,to)=>{
  const matrix=bones[id]
  matrix.makeRotationFromQuaternion(rotation)
  matrix.setPosition(to.clone().sub(from.clone().applyQuaternion(rotation)))
 }
 if(m.limbs){bindSpatial(m,set);return m}
 set(0,m.waist,h0,m.hip)
 set(1,m.chest,m.l0,m.lumbar)
 set(2,turn(fm[6]),m.n0,m.neck)
 const raise=Math.sin(b*Math.PI*.5)
 for(const sign of [1,-1]){
  const id=sign>0?3:13
  set(id,m.thigh,h0,m.hip)
  set(id+1,m.shin,a0,a0)
  bones[id+2].identity()
  const patella=m.shin.clone().slerp(m.thigh,.5)
  const cap=m.knee.clone().add(vec(0,.003*b,.006*b).applyQuaternion(patella))
  set(id+3,patella,k0,cap)
  set(id+4,m.thigh.clone().slerp(m.waist,.55),h0,m.hip)
  const S=vec(.183*sign,1.392,-.002),E=vec(.244*sign,1.117,-.011),W=vec(.291*sign,.884,.034)
  const upper=E.clone().sub(S),lower=W.clone().sub(E)
  const u=fm[4],f=fm[5]
  // Shoulder width, transverse reach and hand roll are visual assumptions.
  const inward=Math.min(1,Math.max(0,(f-u-.35)/.84))
  const d1=vec(sign*.08,-Math.cos(u),Math.sin(u)).setLength(upper.length())
  const d2=vec(sign*(-.16-.46*inward),-Math.cos(f),Math.sin(f)).setLength(lower.length())
  const shoulder=m.shoulder.clone();shoulder.x=S.x
  const elbow=shoulder.clone().add(d1),wrist=elbow.clone().add(d2)
  const swing=(src,dst,roll)=>new Q().setFromAxisAngle(dst.clone().normalize(),roll*sign)
   .multiply(new Q().setFromUnitVectors(src.clone().normalize(),dst.clone().normalize()))
  const upperRot=swing(upper,d1,.36+.17*raise)
  const lowerRot=swing(lower,d2,1.21+.19*raise)
  set(id+5,upperRot,S,shoulder);set(id+6,lowerRot,E,elbow)
  set(id+7,swing(lower,d2,1.37+.06*raise),W,wrist)
  set(id+8,m.chest.clone().slerp(upperRot,.48),S,shoulder.clone().add(vec(0,.011*b,.014*b)))
  set(id+9,upperRot.clone().slerp(lowerRot,.49),E,elbow)
 }
}


const atlasVertex=`
 attribute vec3 joints;
 attribute vec4 details;
 uniform mat4 bones[23];
 varying vec3 vN,viewPoint,rest;
 varying float ao,region,soft;
 void main(){
  vec2 w=details.xy/255.;
  mat4 skin=(1.-w.x-w.y)*bones[int(joints.x)]+w.x*bones[int(joints.y)]+w.y*bones[int(joints.z)];
  rest=position;
  vec4 eye=modelViewMatrix*skin*vec4(position,1.);
  viewPoint=eye.xyz;
  vN=normalMatrix*mat3(skin)*normal;
  ao=details.z/255.;
  region=mod(details.w,16.);
  soft=step(15.5,details.w);
  gl_Position=projectionMatrix*eye;
 }`
const atlasFragment=`
 varying vec3 vN,viewPoint,rest;
 varying float ao,region,soft;
 uniform float ghost,alpha,kind,choice,picking,mode;
 void main(){
  if(kind>3.5 && rest.y<1.482)discard;
  if(kind>.5 && kind<3.5 && mode>.5 && rest.y>1.484)discard;
  if(picking>.5){gl_FragColor=vec4(region/255.,0.,0.,1.);return;}
  vec3 trueNormal=normalize(cross(dFdx(viewPoint),dFdy(viewPoint)));
  vec3 n=normalize(mix(normalize(vN),trueNormal,(kind<.5||kind>3.5)?.055:.10));
  vec3 light=normalize(vec3(-.66,.89,.60));
  float lambert=dot(n,light);
  float tone=smoothstep(-.74,1.,lambert*.84+.19*n.y);
  float rim=pow(max(0.,dot(n,normalize(vec3(.84,.5,-.32)))),3.);
  float edge=pow(1.-max(0.,n.z),3.);
  vec3 rgb=mix(vec3(.36,.424,.515),vec3(.988,.987,.975),tone);
  float gloss=pow(max(0.,dot(n,normalize(light+vec3(0.,0.,1.)))),16.);
  rgb+=.065*gloss-.06*edge-.04*max(-n.y,0.);
  rgb+=vec3(.33,.34,.36)*rim;
  if(kind<.5){
   float h=rest.y+.095*abs(rest.x);
   float shorts=(1.-smoothstep(.985,.989,rest.y))*smoothstep(.668,.672,h)*(1.-smoothstep(.220,.233,abs(rest.x)));
   float seam=1.-smoothstep(.0006,.0028,min(abs(h-.679),abs(rest.y-.972)));
   rgb=mix(rgb,rgb*vec3(.78,.83,.89)+vec3(.055,.047,.034)-.07*seam,shorts);
  }else if(kind<1.5){
   rgb=mix(rgb*vec3(1.012,1.0,.973),rgb*vec3(.64,.799,.96),soft);
  }else if(kind<3.5){
   rgb*=kind<2.5?vec3(.803,.863,.935):vec3(.961,.978,1.);
  }
  if(choice>.5&&kind<3.5&&kind>.5){
   if(abs(region-choice)<.5)rgb=mix(vec3(.03,.21,.58),vec3(.29,.725,1.),tone)+.10*rim;
   else rgb*=.91;
  }
  rgb*=pow(ao,.78);
  rgb=mix(rgb,vec3(.015,.405,.99)*(.64+.52*tone),ghost);
  gl_FragColor=vec4(rgb,alpha);
 }`
function puppet(second){
 const bones=Array.from({length:23},()=>new T.Matrix4())
 const g=new T.Group();world.add(g)
 const uniforms={bones:{value:bones},ghost:{value:0},alpha:{value:1},choice:{value:0},picking:{value:0},mode:{value:0}}
 const model=new T.Group();model.rotation.y=-Math.PI/2;g.add(model)
 const meshes=['body','bones','deep','muscle','body'].map((label,index)=>{
  const mat=new T.ShaderMaterial({uniforms:{...uniforms,kind:{value:index}},vertexShader:atlasVertex,fragmentShader:atlasFragment,transparent:second})
  const m=obj(groups3D[label],mat,model,0,0,0)
  m.frustumCulled=false
  return m
 })
 const body=meshes[0],skin=body.material
 const shadeGroup=new T.Group();g.add(shadeGroup)
 sh(shadeGroup,0,0,1.6,1.31)
 for(let side of [-1,1]){
  sh(shadeGroup,-.057,side*.197,.75,.30,.003)
  sh(shadeGroup,-.077,side*.207,.46,.171,.004)
  sh(shadeGroup,-.02,side*.176,.235,.117,.005)
  sh(shadeGroup,-.132,side*.235,.204,.14,.005)
 }
 const markers=new T.Group();g.add(markers)
 const dotMat=new T.MeshBasicMaterial({color:'#0065d3',depthTest:false,transparent:true,opacity:.99})
 const linkMat=new T.MeshBasicMaterial({color:'#268cff',depthTest:false,transparent:true,opacity:.9})
 const points=Array.from({length:14},()=>orb(markers,0,0,0,.020,dotMat))
 const links=Array.from({length:14},()=>pole(markers,0,0,0,.006,1,linkMat))
 points.forEach(m=>m.renderOrder=6);links.forEach(m=>m.renderOrder=5)
 const up=vec(0,1,0)
 function bend(b,outline=false,frame){
  const solved=moveBody(b,bones,frame)
  const show=[layer==='body',layer!=='body',layer==='muscle',layer==='muscle'&&!deepOnly,layer==='muscle']
  uniforms.choice.value=highlight;uniforms.mode.value=layer==='muscle'?1:0
  meshes.forEach((m,i)=>{
   m.visible=show[i]
   m.material.depthTest=m.material.depthWrite=!second||!s.overlay
   m.material.transparent=second&&s.overlay
   m.renderOrder=second&&s.overlay?4:0
  })
  markers.visible=outline
  if(outline){
   let pts=[],edges=[]
   if(solved){
    for(const l of solved.limbs){
     const toe=vec(.178*l.sign+.055*l.sign,.028,.146).applyMatrix4(bones[l.sign>0?5:15])
     pts.push(...[toe,l.ankle,l.knee,l.socket,l.arm,l.elbow,l.wrist].map(toScene))
    }
    edges=[[3,10],[4,11]]
    for(const start of [0,7])for(let i=0;i<6;i++)edges.push([start+i,start+i+1])
   }else{
    const r=rig(b,frame)
    for(const sign of [-1,1])pts.push(vec(r.ankle.x,r.ankle.y,sign*.168),vec(r.knee.x,r.knee.y,sign*.139),vec(r.root.x,r.root.y,.095*sign),vec(r.arm.x,r.arm.y,.183*sign))
    edges=[[0,1],[1,2],[2,3],[4,5],[5,6],[6,7],[2,6]]
   }
   points.forEach((p,i)=>{p.visible=!!pts[i];if(p.visible)p.position.copy(pts[i])})
   links.forEach((p,i)=>p.visible=!!edges[i])
   edges.forEach(([a,b],i)=>{
    let v=pts[b].clone().sub(pts[a]);links[i].position.copy(pts[a]).lerp(pts[b],.5);links[i].scale.y=v.length();links[i].quaternion.setFromUnitVectors(up,v.normalize())
   })
  }
 }
 return {g,body,bend,shadeGroup,skin,model,uniforms,meshes}
}
const mine=puppet(false),ref=puppet(true)
const trajectory=Array.from({length:41},(_,i)=>{let p=rig(i/40).root;p.z=.095;return p})
const trace=new T.Line(new T.BufferGeometry().setFromPoints(trajectory),new T.LineDashedMaterial({color:0x0264e8,depthTest:false,transparent:true,dashSize:.028,gapSize:.014}))
trace.computeLineDistances();trace.renderOrder=8;mine.g.add(trace)
const traceDot=orb(mine.g,0,0,0,.022,new T.MeshBasicMaterial({color:0x0264e8,transparent:true,depthTest:false}));traceDot.renderOrder=9


// Camera motion has its own clock. 0 = front, 90 = left side, 180 = rear.
let spin=0, direction=1, rpm=18, dial=false, host='', reportData=null, isPublic=true, active=1, pickMetric=1
let embedded=false, visible=true
let atTime=0, leftIndex=0, rightIndex=1, hasStudio=false
const degree=n=>((n%360)+360)%360
const bearing=()=>degree(Math.round(90-yaw*180/Math.PI))
function setBearing(v){
 stopSpin();yaw=(90-degree(v))*Math.PI/180;dirty=true;labelCamera()
}
function setDial(on){
 dial=on;el('angleDock').hidden=!on
 win.classList.toggle('editCam',on)
 el('app').classList.toggle('editCamera',on)
 if(on){
 el('angleDock').innerHTML='<div class="between"><span>环绕角度　<b id="dialAngle"></b></span>'+btn('dial','完成','blue')+'</div>'+
 '<div class="dials">'+btn('yaw:-1','−','','逆向一度')+'<input id="azimuth" aria-label="水平角度" type="range" min="0" max="359" step="1">'+btn('yaw:1','+','','顺向一度')+'</div>'+
 '<div class="options">'+[['front','正面'],['side','左侧'],['rear','背面'],['other','右侧'],['home','初始']].map(([v,l])=>btn('view:'+v,l)).join('')+'</div>'+
 '<div class="dials">'+btn('tilt:-1','−','','降低一度')+'<input id="pitch" type="range" min="-5" max="72" step="1" aria-label="俯仰角度">'+btn('tilt:1','+','','升高一度')+'</div>'+
 '<div class="autoRow"><b id="tiltVal"></b>'+btn('flipSpin','换向')+btn('spinSpeed','','','自动环绕速度')+btn('spin','自动环绕')+'</div>'
 el('azimuth').oninput=e=>setBearing(+e.target.value)
 el('pitch').oninput=e=>setTilt(+e.target.value)
 }
 labelCamera()
}
function setTilt(d){pitch=clamp(d,-5,72)*Math.PI/180;dirty=true;labelCamera()}
function stopSpin(){if(spin!==0){spin=0;labelCamera()}}
function labelCamera(){
 const deg=bearing(),tilt=Math.round(pitch*180/Math.PI)
 if(el('camAngle')){
 el('camAngle').textContent=deg+'°'
 el('camArrow').style.transform='rotate('+deg+'deg)'
 }
 if(dial&&el('dialAngle')){
 el('azimuth').value=deg;el('pitch').value=tilt
 el('dialAngle').textContent=deg+'°';el('tiltVal').textContent='俯仰 '+tilt+'°'
 el('angleDock').querySelector('[data-do="spinSpeed"]').textContent=rpm+'°/秒'
 el('angleDock').querySelector('[data-do="flipSpin"]').textContent=direction===1?'顺转':'逆转'
 el('angleDock').querySelectorAll('[data-do^="view:"]').forEach((b,i)=>b.classList.toggle('on',[0,90,180,270,35][i]===deg))
 }
 el('app').querySelectorAll('[data-do="spin"]').forEach(b=>{
 if(b.dataset.running===String(spin))return
 b.dataset.running=spin
 b.innerHTML=ic(spin?'pause':'orbit',17)+(spin?'停止环绕':'自动环绕')
 b.classList.toggle('moving',!!spin)
 b.setAttribute('aria-pressed',String(!!spin))
 })
}
function cameraUI(){
 el('camera').innerHTML=btn('dial','<svg id="camArrow" width="18" height="18" viewBox="0 0 24 24"><path d="M12 2 20 21 12 17 4 21Z" fill="white"/></svg><span id="camAngle"></span>'+ic('down',12),'angle frost','选择任意镜头角度与俯仰')+btn('spin','自动环绕','spin frost')+btn('reset',ic('expand',15)+'全身','homeCam frost','恢复初始全身视角')
 labelCamera()
}
function orbitCommand(k,v){
 switch(k){
 case 'dial':setDial(!dial);break
 case 'yaw':setBearing(bearing()+(+v));break
 case 'tilt':setTilt(Math.round(pitch*180/Math.PI)+(+v));break
 case 'spin':spin=spin?0:1;labelCamera();if(spin&&dial)setDial(false);break
 case 'spinSpeed':rpm=rpm===18?36:rpm===36?9:18;labelCamera();break
 case 'flipSpin':direction*=-1;labelCamera();break
 default:return false
 }
 return true
}


const A=[2,1.5,1.9,.90,2.1,2,1.6,null,null,1.9],B=[2,2.1,1.9,2,2.1,1.9,1.6,2,null,1.9]
const labels=['髋','膝','踝','肩'],btn=(action,label,css='',hint='')=>'<button data-do="'+action+'" class="'+css+'"'+(hint?' aria-label="'+hint+'" title="'+hint+'"':'')+'>'+label+'</button>'
const fmt=t=>t.toFixed(2)
let browse='A';let s={mode:'lesson',set:'A',rep:4,t:0,playing:false,loop:true,speed:1,down:2,hold:0,up:1,amount:100,overlay:false,skeleton:false,ghost:.45,storage:1,ref:'A',part:'',synced:false,goal:'pulse',back:null,config:'general'}
let yaw=.967,pitch=.146,zoom=1,offset=0,wide=false,dirty=true,previous=0,stack=[],toastId,menuPlaying=false
function toast(t){clearTimeout(toastId);el('toast').textContent=t;el('toast').hidden=false;toastId=setTimeout(()=>el('toast').hidden=true,2250)}
const values=()=>s.set==='A'?A:B, actual=()=>values()[s.rep-1]
const personal=()=>s.mode==='personalTempo'
const isPair=()=>['personalTempo','sequence','compare','observedPair','measuredPair','adjust'].includes(s.mode)
const isMine=()=>['review','compare','adjust'].includes(s.mode)
const isDemo=()=>!isMine()
const group=()=>s.set+' 组 · 第 '+s.rep+' 次'
const match=()=>actual()>1.8&&actual()<2.2
// Replay an uninterrupted run at its source timestamps. The two actors share
// the same camera, but never the same source of rotation data by default.
const sequence=()=>s.mode==='sequence'
const runFor=p=>reportData?.runs?.[p?.run]
const recording=()=>dual()&&!runFor(records()[peer])?null:(live()||sequence()?runFor(playingClip()):null)
const startTime=()=>sequence()?recording().frames[0][0]:playingClip().start
const sourceTime=()=>startTime()+Math.min(s.t,sequence()?timing().end:playingClip().end-playingClip().start)
const runClips=()=>records().filter(p=>p.complete&&runFor(p)===recording())
const readClip=()=>sequence()?loadedPose().clip:live()?playingClip():null
function frameAt(frames,time,step=0){
 const eps=step?.00051:1e-7
 let lo=0,hi=frames.length-1
 while(lo<hi){
  const i=(lo+hi)>>1
  if(frames[i][0]<time-eps)lo=i+1
  else hi=i
 }
 const right=frames[lo]
 if(step)return frames[clamp(lo+(step<0?-1:right[0]<=time+eps?1:0),0,frames.length-1)]
 if(lo===0||right[0]<=time+1e-7)return right
 const left=frames[lo-1],t=(time-left[0])/(right[0]-left[0])
 return left.map((x,k)=>x+t*(right[k]-x))
}
function loadedPose(){
 const run=recording()
 if(!run)return null
 const time=sourceTime(), frame=frameAt(run.frames,time)
 const clip=sequence()?runClips().find(p=>time>=p.start&&time<=p.end):playingClip()
 const [down,up]=clip?ticks(clip):[0,0]
 if(personal()){
  const b=timing().b
  const adjusted=tempoSource(clip,s.t,b)
  return {frame,clip,time,refTime:s.t,comparison:frameAt(run.frames,adjusted)}
 }
 const refTime=sequence()?(clip?(time<=(clip.turn??clip.low)?2*(time-clip.start)/down:2+(time-(clip.turn??clip.low))/up):0):phaseTime(s.t)
 const peerClip=dual()?records()[peer]:null
 const other=runFor(peerClip)
 const comparison=other?frameAt(other.frames,peerClip.start+refTime):null
 const demo=pose(refTime,dual()?timing().b:2,0,dual()?timing().u2:1)
 return {frame,clip,time,refTime,comparison,demo}
}
const flexWeight=f=>clamp((f[1]-f[2])/1.94,0,1)
let tracedKey=null
function tracePath(data){
 const key=data?.clip||recording()||null
 if(tracedKey===key)return
 tracedKey=key
 let points=trajectory
 if(data){
  const {clip}=data,frames=recording().frames
  const slice=clip?frames.filter(f=>f[0]>=clip.start&&f[0]<=clip.end):frames
  points=slice.map(f=>{const p=rig(flexWeight(f),f).root;if(!hasDepth(f))p.z=.095;return p})
 }
 trace.geometry.dispose()
 trace.geometry=new T.BufferGeometry().setFromPoints(points)
 trace.computeLineDistances()
}
function followClip(p,all,now){
 if(!runFor(p))return
 const keep=!!recording(),angle=[yaw,pitch,zoom,offset]
 chooseClip(p.i)
 playSelected()
 if(!all)openPair('observedPair')
 else mode('sequence',now-runFor(p).frames[0][0])
 s.synced=true
 s.t=clamp(now-startTime(),0,timing().end)
 if(keep)[yaw,pitch,zoom,offset]=angle
 else {setBearing(bilateral()?42:p.side==='右'?288:72);pitch=.101}
 labelCamera();render()
}
const bilateral=()=>!!recording()?.spatial
function jointBends(frame){
 const angle=(a,b,c)=>endpoints(a,b).angleTo(endpoints(b,c))*180/Math.PI
 const m=spatialRig(frame)
 return m.limbs.map(l=>[angle(l.socket,l.knee,l.ankle),angle(l.arm,l.elbow,l.wrist)])
}
function twoSidedValues(frame,demo,clip){
 const [left,right]=jointBends(frame)
 const flex=(a,b)=>a.angleTo(b)*180/Math.PI
 const m=motion(demo)
 const l=m.limbs[0]
 const reference=[flex(endpoints(l.socket,l.knee),endpoints(l.knee,l.ankle)),flex(endpoints(l.arm,l.elbow),endpoints(l.elbow,l.wrist))]
 const deg=x=>x.toFixed(1)+'°'
 return [0,1].flatMap(i=>[deg(left[i]),deg(right[i]),clip?deg(reference[i]):'—'])
}
function teachingEntry(){
 return rows(row('teachingBasis','library','教学参考怎么来的','11 位教练 · 视频与取样时刻'))
}
function teachingBasis(){
 const sources=[
  ['Mat Forzaglia','Runner’s World · 0.00–1.73 秒','a6'],
  ['Ian Finestein','Runner’s World · 0.25–2.92 秒','w0'],
  ['Dennys Lozada','Bicycling · 0.00–1.93 秒','ma14'],
  ['Jess Movold','Runner’s World · 0.67–2.20 秒 · 深蹲幅度对照','pr2'],
  ['Charlee Atkins','Women’s Health · 0.50–1.92 秒','d2'],
  ['Chelsey Wilkens','Women’s Health · 0.42–1.92 秒','d3'],
  ['Ariel Belgrave','Women’s Health · 0.08–1.75 秒','wh12'],
  ['LaToya 与 Julius','SELF · 57.39–59.39 秒 · 双人热身','vd0'],
  ['Jess Sims 与 Selena Watkins','SELF · 93.64–95.64 秒 · 双人热身','vd2'],
  ['同组教练 · 另一节课','SELF · 77.54–83.54 秒 · 复核膝与足的方向','vd3'],
  ['Ebenezer Samuel 与 Brett Williams','Men’s Health · 24.30–29.70 秒 · 复核停顿与手位','mh9']
 ]
 const urls={"a6":"https://runnersworldonline.com.au/6-beginner-bodyweight-exercises-new-runners/","w0":"https://www.runnersworld.com/training/a71601498/squat-variations-for-runners/","ma14":"https://www.bicycling.co.za/training/workouts/these-at-home-cardio-workouts-require-zero-equipment/","pr2":"https://www.runnersworld.com/training/a27912041/functional-training/","d2":"https://www.womenshealthmag.com/fitness/a19904135/types-of-squats/","d3":"https://www.womenshealthmag.com/fitness/g29760851/20-minute-squat-workout/","wh12":"https://www.womenshealthmag.com/fitness/g42268457/28-day-workout-challenge-bodyweight-lower-body/","vd0":"https://www.self.com/video/watch/20-minute-hiit-full-body-workout-with-cool-down-no-equipment-at-home","vd2":"https://www.self.com/video/watch/this-jump-and-twist-cardio-workout-will-have-you-breaking-a-sweat","vd3":"https://www.self.com/video/watch/a-strength-building-leg-workout-that-will-work-your-entire-body-too","mh9":"https://www.menshealth.com/fitness/a37144799/air-squats-how-to/"}
 return ['教学参考',paper('自重双脚深蹲 · 待教练复核','观察脚跟位置、膝盖朝向和髋肩起落。手位、站距和舒适深度因人而异。右侧数值仅描述白模，不用于判分。')+
 paper('11 位教练，9 段主要示范','7 人的完整蹲起用于提取节奏变化。6 人的侧面或斜侧面用于估计低位姿势，两组有重合。另有 1 人的深蹲幅度较大，单列对照。末尾 2 段补充视频只用于复核。')+
 paper('如何比较','先按阶段对齐低位，再转到侧面看髋膝关系。参考动作采用 2 秒下降、1 秒起身，方便观察。录像的动作和原始用时保持独立。')+
 title('查看原教学视频')+small('点姓名打开来源页。时间从对应动作短片或整节跟练开头算起。')+
 sources.map(([name,info,k])=>paper('<a href="'+urls[k]+'" target="_blank" rel="noopener noreferrer" style="color:var(--blue,#007aff)">'+name+' ↗</a>',info)).join('')]
}
function spatialInfo(){
 return ['双侧三维还原',
 teachingEntry()+
 (readClip()?rows(row('frameDetail','sheet','查看原报告的侧拍读数',scope())):'')+
 rows(row('skeleton','layers',s.skeleton?'隐藏关节连线':'显示关节连线','分别查看两侧肩肘腕和髋膝踝、足尖'),row('focusPanel','body','人体结构','白模、肌肉、骨骼'))+
 paper('左右肢体各自驱动','沿用同一原片的人物框，用 InstantHMR 与 MHR70 逐帧估计三维关节。左右手臂、掌部、膝和足各有独立方向。两脚在这段深蹲中按支撑约束处理，使用各自的踝位和脚尖朝向。')+
 paper('读数来自当前白模','按人物自身的左右显示膝和肘的屈曲角，伸直记作 0°。示范列来自教学模型。原报告使用侧拍平面投影，两套角度分开查看。')+
 paper('观察范围','同一人物连续 '+recording().frames.length+' 帧，至原片 '+fmt(recording().frames.at(-1)[0])+' 秒。单机位的远侧关节、手掌朝向和空间深度含估计，手指保持白模手形。不能据此判定左右失衡或脚底受力。')+
 rows(row('sourceInfo','sheet','原方法与录像来源'),row('attribution','body','模型署名与许可'))]
}

function replayStatus(data){
 const {clip,time,frame,demo}=data
 const ph=clip?getStage(time-clip.start,ticks(clip)[0],0,ticks(clip)[1]):'连续回放'
 const phase=clip?'第 '+(clip.i+1)+' 段 · '+ph:'连续回放'
 const refPhase=clip?getStage(data.refTime,2,0,1):'未对齐'
 if(personal()){
  const {a,b,u}=timing()
  el('phase').innerHTML='第 '+(clip.i+1)+' 段'+ic('down',13)+'<small>原片 '+fmt(time)+' 秒</small>'
  el('keys').innerHTML='<span class="frost">原动作 · '+getStage(s.t,a,0,u)+'</span><span class="frost">模拟 · '+getStage(s.t,b,0,u)+'</span>'
  return
 }
 const info=sequence()?phase:s.synced?'阶段同步':'原速对比'
 el('phase').innerHTML=info+ic('down',13)+'<small>原片 '+fmt(time)+' 秒</small>'
 const label=bilateral()?'双侧还原':s.overlay?'录像':'录像还原'
 el('keys').innerHTML='<span class="frost">'+label+' · '+(clip?ph:'连续')+'</span><span class="frost">'+(clip?'教学参考 · '+refPhase:'示范暂停')+'</span>'
 const base=rig(demo)
 const tilt=Math.atan2(base.root.x-base.arm.x,base.arm.y-base.root.y)
 const flex=Math.abs(Math.atan2(base.ankle.x-base.knee.x,base.knee.y-base.ankle.y)-Math.atan2(base.knee.x-base.root.x,base.root.y-base.knee.y))
 const deg=r=>(Math.abs(r)*180/Math.PI).toFixed(2)+'°'
 const values=hasDepth(frame)?twoSidedValues(frame,demo,clip):[deg(frame[1]-frame[2]),clip?deg(flex):'—',deg(frame[3]),clip?deg(tilt):'—']
 for(const node of document.querySelectorAll('[data-pose-value]'))node.textContent=values[+node.dataset.poseValue]
 const mark=el('currentTick')
 if(mark){mark.style.left=(s.t/timing().end*100)+'%';el('poseSeek').value=s.t}
 if(sequence()){
  el('bar').lastChild.hidden=!clip
  if(clip)el('bar').lastChild.style.left=((clip.turn??clip.low)-startTime())/timing().end*100+'%'
  el('clipTitle').textContent=clip?'录像与示范 · 同阶段':'连续回放 · 示范暂停'
  el('soloToggle').disabled=!clip
  const adjust=el('task').querySelector('[data-do="tempoInfo"]')
  if(adjust)adjust.disabled=!clip
  for(const b of el('rail').querySelectorAll('[data-do^="filmSeek:"]'))b.classList.toggle('on',!!clip&&+b.dataset.do.split(':')[1]===clip.i)
 }
}
function angleReadout(){
 const n=i=>'<b data-pose-value="'+i+'">—</b>'
 if(bilateral())return '<div class="pairAngles"><span>屈曲角</span><span>左侧</span><span>右侧</span><span>参考</span><span>膝关节</span>'+n(0)+n(1)+n(2)+'<span>肘关节</span>'+n(3)+n(4)+n(5)+'</div>'
 return '<div class="poseRows"><span>膝屈曲</span>'+n(0)+'<i>/</i>'+n(1)+'<span>躯干前倾</span>'+n(2)+'<i>/</i>'+n(3)+'</div>'
}
function movieGraph(){
 const p=playingClip(),frames=recording().frames.filter(f=>sequence()||f[0]>=p.start&&f[0]<=p.end)
 const x=t=>(t-startTime())/timing().end*100
 const line=frames.map(f=>x(f[0])+','+(91-34*(f[1]-f[2]))).join(' ')
 const marks=(sequence()?runClips():[p]).map(r=>'<rect x="'+x(r.start)+'" y="0" width="'+(x(r.end)-x(r.start))+'" height="100" rx=".65" fill="var(--ice)"/>').join('')
 return '<div class="motionGraph"><input type="range" min="0" step=".001" max="'+timing().end+'" aria-label="按膝屈曲曲线定位录像" id="poseSeek"><svg viewBox="0 0 100 100" preserveAspectRatio="none">'+marks+'<polyline vector-effect="non-scaling-stroke" points="'+line+'" fill="none" stroke="var(--blue)" stroke-width="2"/></svg><i id="currentTick"></i></div>'
}
function filmPicks(){
 return '<div class="filmPicks">'+runClips().map(p=>btn('filmSeek:'+p.i,'第 '+(p.i+1)+' 段')).join('')+'</div>'
}
function replayRail(){
 const p=playingClip()
 return '<h2>深蹲动作对比</h2><div class="tiny">'+labelSrc()+'　/　'+(bilateral()?'双侧三维估计':p.side+'侧骨架投影')+'</div>'+
 '<div class="motionBox"><div class="between"><strong>'+p.side+'膝屈曲 · 原片投影</strong><small>'+fmt(startTime())+' – '+fmt(startTime()+timing().end)+' 秒</small></div>'+movieGraph()+
 '<div class="tiny">点曲线定位 · 浅蓝区间可对齐示范</div></div>'+
 (sequence()?title('点选片段，定位到低位')+filmPicks():rows(hasStudio?'':row('fullRun','video','看连续录像'),row('liveDetail','sheet','原片时刻与曲线')))+
 (hasStudio?'':rows(row('focusPanel','body','白模、肌肉与骨骼'),row('poseInfo','eye','还原方法和范围')))+
 small(bilateral()?'三维角度来自白模，远侧含遮挡估计。原报告保留侧拍读数。':'单侧估算，另一侧对称生成。沿用教学示范，角度差只供观察。')
}
function posePanel(id){
 if(id==='poseInfo'&&bilateral())return spatialInfo()
 if(id==='poseInfo')return ['录像还原说明',teachingEntry()+(readClip()?rows(row('frameDetail','sheet','查看这帧的曲线与依据',scope())):'')+paper('原片 → 骨架 → 白模','用同一主体的单侧肩、肘、腕、髋、膝、踝和头部关键点逐帧驱动白模。角度以原片平面为准，体型与站距用通用白模，另一侧按对称关系估算。')+
 paper('两个数字怎么看','深色为录像骨架，蓝色为教学白模。两边比较同一阶段的膝屈曲和躯干相对竖直方向的角度。示范下降 2 秒，起身 1 秒，作为观察参照。角度差不代表动作好坏。')+
 paper('录像范围','本段连续识别 '+recording().frames.length+' 帧，原片 '+fmt(recording().frames[0][0])+' 至 '+fmt(recording().frames.at(-1)[0])+' 秒。未确认完整起止时只播放已观察到的姿态，暂停示范。')+
 rows(row('sourceInfo','sheet','原报告与来源'),row('attribution','body','白模署名与许可'))]
 if(!sequence())return
 if(hasStudio&&id==='phases')return ['选择片段',filmPicks()]
 if(id==='phases'||id==='pairOptions')return ['连续回放',paper('跳到低位','选择起止完整的片段，保留原片时刻和当前镜头。')+filmPicks()+rows(row('restart','circle','从头播放'),readClip()?row('frameDetail','sheet','查看这帧的曲线与依据',scope()):'',row('toggleOverlap','layers',s.overlay?'切换并排':'切换半透明重叠','蓝色为示范'),row('focusPanel','body','切换人体结构'),row('poseInfo','eye','怎样还原动作'),row('reviewHub','sheet','复盘全部片段'))+
 (s.overlay?title('参考透明度')+opts([.25,.45,.7].map(x=>['opacity:'+x,Math.round(x*100)+'%']),'opacity:'+s.ghost):'')]
}

function timing(){
 if(sequence()){
 const frames=recording().frames,end=frames.at(-1)[0]-frames[0][0]
 const time=frames[0][0]+s.t
 const current=runClips().find(p=>time>=p.start&&time<=p.end)
 const phase=current||playingClip(),a=(phase.turn??phase.low)-frames[0][0]
 return {a,b:2,u:end-a,u2:1,h:0,end}
 }
 if(live()){
 const [a,u]=ticks(playingClip())
 if(personal()){
  const b=a+(2-a)*s.amount/100
  return {a,b,u,u2:u,h:0,end:Math.max(a,b)+u}
 }
 const [b,u2]=dual()?ticks(records()[peer]):[isPair()?2:a,isPair()&&recording()?1:u]
 return {a,b,u,u2,h:0,end:s.synced?a+u:Math.max(a+u,b+u2)}
 }
 let a=isMine()?actual():s.down,u=isMine()?1:s.up,h=isMine()?0:s.hold
 let b=s.mode==='adjust'?a+(2-a)*s.amount/100:s.mode==='compare'?2:a
 return {a,b,u,h,end:(isPair()&&!s.synced?Math.max(a,b):a)+h+u}
}
function pose(t,d,h,u){return teachingTravel(t,d,h,u)}
function getStage(t,d,h,u){return t<.005?'站稳':t<d-.005?'下降':t<=d+h+.005?'低位':t<d+h+u-.005?'起身':'回站'}
function phaseTime(t){
 const {a,b,u,u2=u}=timing()
 return s.synced&&isPair()?(t<=a?t*b/a:b+(t-a)*u2/u):t
}
function resize(){
 const W=win.clientWidth,H=win.clientHeight
 if(W>0&&H>0){gl.setSize(W,H,false);cam.aspect=W/H;dirty=true}
}
new ResizeObserver(resize).observe(win)
function resetView(){yaw=.967;pitch=.146;zoom=1;offset=0;dirty=true}
// Use a parallel off-axis projection for each actor. Moving two meshes to the
// sides of a single perspective camera gives them different apparent yaw.
mine.g.traverse(o=>o.layers.set(1))
ref.g.traverse(o=>o.layers.set(2))
function renderActors(picking=false){
 const bg=world.background,mask=cam.layers.mask,projection=cam.projectionMatrix.elements
 const original=projection[8],scale=cam.view?.enabled?cam.view.fullWidth/cam.view.width:1
 try{
  cam.layers.set(0)
  if(picking)gl.clear()
  else gl.render(world,cam)
  gl.autoClear=false;world.background=null
  for(const [index,actor] of [mine,ref].entries()){
   if(!actor.g.visible||picking&&index===1&&s.overlay)continue
   cam.layers.set(index+1)
   projection[8]=original-actor.shift*scale
   gl.render(world,cam)
  }
 }finally{
  world.background=bg;cam.layers.mask=mask;gl.autoClear=true;projection[8]=original
 }
}
function draw(){
 const {a,b,u,h,u2=u}=timing(),pair=isPair(),side=pair&&!s.overlay,aspect=cam.aspect,vertical=win.clientHeight
 let pitch1=clamp(pitch,-5*Math.PI/180,72*Math.PI/180),forward=vec(-Math.sin(yaw),0,Math.cos(yaw)),right=vec(Math.cos(yaw),0,Math.sin(yaw))
 const dist=clamp(3.26/zoom,1.5,3.94)
 const hview=(wide&&window.innerHeight<620&&window.innerWidth>window.innerHeight)?3.19:vertical<330?3.42:vertical<406?3.03:wide?2.52:2.83
 const frame=Math.max(hview,(side?2.77:1.32)/Math.max(.28,aspect))
 cam.fov=2*Math.atan(frame/6.52)*180/Math.PI
 const focus=vec(0,(vertical<315?.735:.826)+offset,0)
 if(wide&&window.innerHeight<620&&window.innerWidth>window.innerHeight)focus.y=.68+offset
 cam.position.copy(forward).multiplyScalar(dist*Math.cos(pitch1)).add(focus)
 cam.position.y=clamp(focus.y+dist*Math.sin(pitch1),.105,3.84)
 cam.lookAt(focus);cam.updateProjectionMatrix();cam.updateMatrixWorld(true)
 const width=frame*aspect*cam.position.distanceTo(focus)/3.26
 const span=side?Math.min(.47,2.0/width):0
 const center=side?.32*right.x/width:0
 mine.shift=center-span;ref.shift=center+span
 const data=loadedPose(),frameNow=data?.frame
 ref.g.visible=pair&&(!s.overlay||!sequence()||!!data.clip);ref.shadeGroup.visible=side
 ref.skin.uniforms.ghost.value=s.overlay?1:0;ref.skin.uniforms.alpha.value=s.overlay?s.ghost:1
 ref.skin.depthTest=!s.overlay
 const z=data?flexWeight(frameNow):pose(s.t,a,h,u)
 const z2=data?.comparison?flexWeight(data.comparison):data?.demo??pose(phaseTime(s.t),b,h,u2)
 if(s.trace)tracePath(data)
 trace.visible=traceDot.visible=!!s.trace
 traceDot.position.copy(rig(z,frameNow).root);if(!hasDepth(frameNow))traceDot.position.z=.095
 mine.bend(z,s.skeleton,frameNow)
 if(pair)ref.bend(z2,s.skeleton&&!s.overlay&&(!bilateral()||dual()),data?.comparison)
 if(s.part&&s.skeleton){
 let r=rig(z,frameNow),j=[r.root,r.knee,r.ankle,r.arm][labels.indexOf(s.part)].clone()
 if(!r.limbs)j.z=[.095,.139,.168,.183][labels.indexOf(s.part)]
 j.project(cam);j.x+=mine.shift
 el('joint').hidden=false;el('joint').textContent=s.part+'部 · 示意'
 el('joint').style.left=clamp((j.x*.5+.5)*win.clientWidth,62,win.clientWidth-62)+'px'
 el('joint').style.top=clamp((-j.y*.5+.5)*vertical-5,66,vertical-68)+'px'
 }else el('joint').hidden=true
 renderActors();dirty=false
}
function tick(ms){
 if(!visible){previous=0;requestAnimationFrame(tick);return}
 const dt=previous?Math.min(.35,(ms-previous)*.001):0;previous=ms
 if(spin && el('overlay').hidden&&!document.hidden&&!touches.size){
 yaw-=direction*rpm*Math.PI/180*dt
 dirty=true;labelCamera()
 }
 if(s.playing&&el('overlay').hidden&&!document.hidden){
  const {end}=timing();s.t+=dt*s.speed
  if(s.t>=end){if(s.loop)s.t=s.t%end;else{s.t=end;s.playing=false;updateControls()}}
  dirty=true
 }
 if(dirty){draw();refresh()}
 requestAnimationFrame(tick)
}
function refresh(){
 let {a,b,u,h,end,u2=u}=timing(),t=s.t
 const key=getStage(t,a,h,u)
 let note=key==='站稳'?'准备开始':key==='下降'?'匀速下蹲':key==='低位'?'准备起身':key==='回站'?'本次结束':'回到站姿'
 if(live()){
 const p=playingClip(),now=p.start+Math.min(t,a+u)
 note='原片 '+fmt(now)+' 秒'
 const graph=el('liveCurve')
 if(graph&&graph.offsetWidth&&Math.abs((+graph.dataset.time||-1)-now)>.04){
 graph.dataset.time=now;graph.innerHTML=curve(p,liveMetric,now)
 }
 }
 if(isMine())note=(s.rep===4&&s.set==='A'?'示例 '+fmt(8+Math.min(t,a+u))+' 秒':s.set+' 组 · 第 '+s.rep+' 次')
 if(isPair())note=s.synced?'阶段同步':'原速对比'
 el('phase').innerHTML=(isPair()?'对比':key)+ic('down',13)+'<small>'+note+'</small>'
 el('read').innerHTML='<b>'+fmt(t)+'</b> / '+fmt(end)+' 秒'
 el('timeline').max=end;el('timeline').value=t
 el('bar').firstChild.style.width=(100*t/end)+'%'
 el('bar').lastChild.hidden=false
 el('bar').lastChild.style.left=(100*a/end)+'%'
 if(recording()&&isPair()&&!dual())return replayStatus(loadedPose())
 if(isPair()){
  const ph=(v,d,r=u)=>v>=d+r-.001?'已结束':getStage(v,d,0,r)
  el('keys').innerHTML='<span class="frost">'+(dual()?'第 '+(liveIndex+1)+' 段':live()?'实测节奏':'我的')+' · '+ph(t,a)+'</span><span class="frost">'+(dual()?'第 '+(peer+1)+' 段':s.mode==='adjust'?'模拟':'教学')+' · '+ph(phaseTime(t),b,u2)+'</span>'
 }
}
function updateControls(){
 el('controls').innerHTML=btn('speed',s.speed+'×','','播放速度')+btn('prev',ic('prev',19),'','上一帧')+'<button id="play" data-do="play" aria-label="'+(s.playing?'暂停':'播放')+'">'+ic(s.playing?'pause':'play',23)+'</button>'+btn('next',ic('skip',19),'','下一帧')+btn('loop',ic('circle',21),s.loop?'on':'','循环播放')
}
function render(){
 const pair=isPair(),m=s.mode,review=m==='review'
 const title=personal()?'下蹲节奏预览':sequence()?'深蹲 · 连续回放':dual()?(recording()?'两次动作对比':'两次节奏对比'):live()?'第 '+(liveIndex+1)+' 段 · '+(pair?'对比':'复盘'):review?'第 '+s.rep+' 次复盘':m==='compare'?'同步对比':m==='adjust'?'调整预览':m==='lab'?'动作实验':'自重双脚深蹲'
 const inApp=embedded||hasStudio
 const teaching=inApp&&(m==='lesson'||m==='lab')
 el('app').classList.toggle('teaching',teaching)
 if(inApp && el('phase').tagName==='BUTTON'){
   const label=document.createElement('span')
   label.id='phase'
   el('phase').replaceWith(label)
 }
 el('head').innerHTML=inApp?
   (pair?btn('exitPair',ic('back',18)+'返回'):'<div class="head-leading">'+btn('menu',ic('grid',19)+'工具','','分身工具')+'</div>')+
   '<strong class="room-title">'+title+'</strong>'+
   (embedded?btn('openSample','示例复盘'):btn('leaveRoom','返回复盘')):
   (pair?btn('exitPair',ic('back',18)+'返回'):'<div class="head-leading">'+(host?btn('leaveRoom',ic('back',20),'exitRoom','返回运动复盘'):'')+btn('menu',ic('grid',19)+(host?'':'功能'),'','全部功能')+'</div>')+
 btn(live()&&!pair?'reviewHub':review?'group':personal()?'tempoInfo':pair?'pairOptions':'library',title+ic('down',15))+btn('ai',ic('spark',18)+'AI 教练')
 el('badge').hidden=pair;el('badge').textContent=live()?labelSrc()+' · 节奏示意':review?'构造示例 · '+s.set+' 组':m==='lab'?'模拟实验':'教学参考 · 拖动环绕'
 el('keys').hidden=!pair
 el('app').classList.toggle('fromMotion',!!recording()&&pair&&!dual())
 el('tools').innerHTML=btn('expand',ic(wide?'shrink':'expand',20),'frost',wide?'退出全屏':'全屏观察')+btn('layers',ic('layers',20),'frost','观察工具')
 if(bilateral()&&pair&&!dual())el('tools').innerHTML+=btn('skeleton',ic('body',20),'frost joints3d'+(s.skeleton?' enabled':''),s.skeleton?'隐藏双侧关节':'显示双侧关节')
 cameraUI();anatomyUI()
 let l,r,desc,actions
 if(personal()){
 const {a,b,u}=timing()
 l='下降 '+fmt(a)+' → '+fmt(b)+' 秒'
 r=btn('tempoInfo','调节幅度'+ic('down',13),'blue')
 desc='<p>两边都是第 '+(liveIndex+1)+' 段。起身均用 '+fmt(u)+' 秒，先结束的一侧停在回站位置。</p>'
 actions=btn('toggleOverlap',s.overlay?'并排看':'重叠看')+btn('tempoOriginal',host?'回看原片':'回看动作')+btn('tempoGuide','下一组','em')
 }else if(recording()&&pair&&!dual()){
 l=sequence()?'<span id="clipTitle">连续回放</span>':'第 '+(liveIndex+1)+' 段 · '+(s.synced?'阶段同步':'原速对比')
 r=btn('poseInfo',(bilateral()?'对比依据':'单侧估算')+ic('next',13),'blue')
 desc=angleReadout()
 const overlap=btn('toggleOverlap',s.overlay?'并排看':'重叠看')
 const sync=btn('sync',s.synced?'按原速':'按阶段')
 const solo='<button id="soloToggle" data-do="solo">单次对比</button>'
 const picks=btn('phases','选片段',inApp?'choose-clip':'')
 if(bilateral()){
   actions=(sequence()?solo+picks:sync+overlap)+btn('tempoInfo','试调节奏','em')
 }else{
   actions=overlap+(sequence()?solo+picks:sync+btn('fullRun','连续回放','em'))
 }
 }else if(live()){
 const p=playingClip(),[d,u]=ticks(p)
 l=dual()?'第 '+(liveIndex+1)+' 段与第 '+(peer+1)+' 段':pair?'原节奏与 2 秒示范':p.view+' · '+(p.side?p.side+'侧读数':'实测用时')
 r=dual()?btn('cross','查看数据'+ic('next',14),'blue'):btn('liveDetail','曲线与依据'+ic('next',14),'blue')
 desc=dual()?'下降 '+fmt(d)+' / '+fmt(timing().b)+' 秒，起身 '+fmt(u)+' / '+fmt(timing().u2)+' 秒。':pair?'只对比下降用时，起身均为 '+fmt(u)+' 秒。':'下降 '+fmt(d)+' 秒，起身 '+fmt(u)+' 秒。白模仅示意节奏。'
 if(recording())desc=bilateral()?(dual()?'两段分别使用各自的双侧三维骨架。':'左右肢体独立驱动 · 远侧关节含估算。'):dual()?'两次均由各自的单侧骨架驱动，对侧为对称估算。':'录像骨架驱动 · 另一侧按对称估算。'
 actions=pair?btn('toggleOverlap',s.overlay?'并排看':'重叠看')+btn('sync',s.synced?'按原速':'按阶段')+(inApp?btn('phases','动作分解','em'):btn('exitPair','结束对比','em')):
 btn('reviewHub','整组')+btn('cross','选两次')+btn('obsPair','示范对比','em')
 }else if(review){l=match()?'下降达到目标':'下降快了 '+fmt(2-actual())+' 秒';r=btn('proof','查看依据'+ic('next',13),'blue')
 desc='本次下降 '+fmt(actual())+' 秒，起身 1.00 秒。地面方向待确认。'
 actions=btn('group','整组')+btn('compare','对比')+btn(match()?'retry':'adjust',match()?'保持练习':'预览调整','em')
 }else if(pair){
 l=m==='adjust'?'只放慢下降 · '+s.amount+'%':'我的动作与教学'
 r=btn('pairOptions',ic('gear',16)+'对比设置','blue')
 desc='我的下降 '+fmt(actual())+' 秒，'+(m==='adjust'?'模拟':'教学')+'下降 '+fmt(timing().b)+' 秒。'
 actions=btn('toggleOverlap',s.overlay?'并排看':'重叠看')+btn(m==='adjust'?'amount':'sync',m==='adjust'?'调整幅度':s.synced?'按原速':'按阶段')+btn('retry','复练','em')
 }else if(m==='lab'){
 l='试调示范节奏';r=btn('lab','修改参数','blue')
 desc='下降 '+fmt(s.down)+' 秒，停顿 '+fmt(s.hold)+' 秒，起身 '+fmt(s.up)+' 秒。'
 actions=btn('lesson','还原教学')+btn('phases','分步查看')+btn('restart','重播','em')
 }else{
 l='下降节奏'+(s.goal==='pulse'?' · 2 秒':s.goal==='range'?' · 区间练习':' · 仅观察')
 r=btn('goal','更换目标'+ic('next',14),'blue')
 desc=s.goal==='pulse'?'用 2 秒匀速下蹲，保持自己的起身节奏。':s.goal==='range'?'测试区间为 1.8 到 2.2 秒，触边需复核。':'示范仅供观察，练习不作达标评价。'
 if(inApp){
   l='示范节奏'
   r=btn('goal','练习目标'+ic('next',14),'blue')
   desc='下降 '+fmt(s.down)+' 秒，'+(s.hold?'停顿 '+fmt(s.hold)+' 秒，':'')+'起身 '+fmt(s.up)+' 秒。'
   actions=btn('phases','动作分解')+btn('lab','调节节奏')+(records().some(runFor)?btn('startFilm',isPublic?'3D 对照':'录像对比','em'):btn('reviewHub','查看复盘','em'))
 }else actions=btn('phases',ic('layers',16)+'分解')+btn('lab',ic('gear',16)+'实验')+(records().some(runFor)?btn('startFilm','录像对比'+ic('next',13),'em'):btn('retry','继续复练'+ic('next',13),'em'))
 }
 el('task').innerHTML='<div class="panel"><div class="between"><span class="taskHeading">'+l+'</span>'+r+'</div><div class="taskText">'+(recording()&&pair&&!dual()?desc:'<p>'+desc+'</p>')+'</div></div><div class="quick">'+actions+'</div>'
 el('tabs').innerHTML=inApp?'':[['library','library','教学库'],['lesson','body','教学'],['capture','video','开始训练'],['reviewHub','sheet','复盘'],['history','history','记录']].map(([p,i,l])=>btn(p,(p==='capture'?'<span>'+ic(i,21)+'</span>':ic(i,22))+l,p==='capture'?'record':((isMine()||live()||sequence())?p==='reviewHub':p==='lesson')?'on':'')).join('')
 el('rail').innerHTML=railContent()
 if(el('poseSeek'))el('poseSeek').oninput=el('timeline').oninput
 el('dismiss').innerHTML=ic('close',18)
 updateControls();labelCamera();dirty=true;refresh()
}
const touches=new Map()
let anchors=null,eligibleTap=false
function touchSnapshot(){
 const pts=Array.from(touches.values()),p=pts[0],q=pts[1]
 return pts.length?{x:p.x,y:p.y,dist:q?Math.hypot(p.x-q.x,p.y-q.y):0,ym:q?(p.y+q.y)/2:0,yaw,pitch,zoom,offset}:null
}
surf.onpointerdown=e=>{stopSpin();if(dial)setDial(false);eligibleTap=touches.size===0;surf.setPointerCapture(e.pointerId);touches.set(e.pointerId,{x:e.clientX,y:e.clientY});anchors=touchSnapshot()}
surf.onpointermove=e=>{
 if(!touches.has(e.pointerId)||!anchors)return
 touches.set(e.pointerId,{x:e.clientX,y:e.clientY})
 let p=touchSnapshot()
 if(touches.size!==1||Math.hypot(p.x-anchors.x,p.y-anchors.y)>=4)eligibleTap=false
 if(touches.size===1){yaw=anchors.yaw+(p.x-anchors.x)*.012;pitch=clamp(anchors.pitch+(p.y-anchors.y)*.006,-.09,1.27)}
 else if(anchors.dist>2){zoom=clamp(anchors.zoom*p.dist/anchors.dist,.83,2.07);offset=clamp(anchors.offset+(p.ym-anchors.ym)*.004,-.5,.66)}
 labelCamera();dirty=true
}
surf.onpointerup=e=>{
 if(eligibleTap&&touches.size===1&&anchors&&Math.hypot(e.clientX-anchors.x,e.clientY-anchors.y)<4){
  if(layer!=='body'){pickRegion(e);touches.delete(e.pointerId);anchors=touchSnapshot();return}
  const r=surf.getBoundingClientRect();let close=40,pick=''
  let j=rig(pose(s.t,timing().a,timing().h,timing().u),loadedPose()?.frame)
  ;[j.root,j.knee,j.ankle,j.arm].forEach((joint,i)=>{
   for(let side of [-1,1]){
   const limb=j.limbs?.[side>0?0:1]
   let k=limb?toScene([limb.socket,limb.knee,limb.ankle,limb.arm][i]):joint.clone()
   if(!limb)k.z+=[.095,.139,.168,.183][i]*side
   k.project(cam);k.x+=mine.shift
   let dist=Math.hypot((k.x+1)*r.width/2-e.clientX+r.left,(1-k.y)*r.height/2-e.clientY+r.top)
   if(dist<close){close=dist;pick=labels[i]}
  }})
  if(pick){s.part=pick;s.skeleton=true;dirty=true;openMenu('part')}
 }
 touches.delete(e.pointerId);anchors=touchSnapshot()
}
surf.onpointercancel=surf.onlostpointercapture=e=>{touches.delete(e.pointerId);anchors=touchSnapshot()}
surf.onwheel=e=>{stopSpin();e.preventDefault();zoom=clamp(zoom*Math.exp(-e.deltaY*.0015),.83,2.07);dirty=true}
el('timeline').oninput=e=>{s.playing=false;s.t=Number(e.target.value);updateControls();dirty=true}


// The public case and an open local record use the same packet adapter.
// Constructed A/B exercises are isolated from these observed timelines.
const dual=()=>s.mode==='measuredPair'
const live=()=>personal()||s.mode==='observed'||s.mode==='observedPair'||dual()
let peer=-1
const records=()=>reportData?.segments||[]
const current=()=>records()[active]
let liveIndex=-1,liveMetric=1,failed=false
const playingClip=()=>records()[liveIndex]
const ticks=p=>[(p.turn??p.low)-p.start,p.end-(p.turn??p.low)]
const completeRows=()=>records().filter(p=>p.complete)
const labelSrc=()=>isPublic?'公开示例':'当前报告'
const mNames=['时间','膝屈曲','躯干倾斜','髋踝高度差','膝内角']
const readVal=(v,i)=>Number.isFinite(v)?v.toFixed(1)+(i===3?'%':'°'):'缺测'
const callout=t=>'<div class="callout">'+ic('eye',16)+t+'</div>'
const rowMetrics=items=>'<div class="metric-row">'+items.map(([l,n,u])=>'<div><span>'+l+'</span><b>'+n+'</b><em>'+u+'</em></div>').join('')+'</div>'
function closest(p,t){
 if(!p?.points.length)return null
 const best=p.points.reduce((q,r)=>Math.abs(r[0]-t)<Math.abs(q[0]-t)?r:q)
 return Math.abs(best[0]-t)<=.105?best:null
}
function bars(){
 const data=records(),valid=completeRows(),max=Math.max(1,...valid.map(p=>p.end-p.start))
 if(!valid.length)return small('没有起止完整的片段，暂不计算用时。')
 let content=data.map(p=>{
 const [d,u]=p.complete?ticks(p):[0,0],h=d/max*76,k=u/max*76
 const graph='<svg viewBox="0 0 18 88" aria-hidden="true">'+(p.complete?
 '<rect x="2" width="14" rx="3" y="'+(84-k-h)+'" height="'+h+'" fill="var(--blue)"/><rect x="2" width="14" rx="3" y="'+(85-k)+'" height="'+k+'" fill="var(--aqua)"/>':
 '<path d="M3 80h12" stroke="#a6b5c9" stroke-width="4" stroke-linecap="round"/>')+'</svg>'
 return btn('segment:'+p.i,graph+(p.i+1),p.i===(live()&&el("overlay").hidden?liveIndex:active)?'active':'','第 '+(p.i+1)+' 段'+(p.complete?'，下降 '+fmt(d)+' 秒，起身 '+fmt(u)+' 秒':'，起止待确认'))
 }).join('')
 return '<div class="chartCard"><div class="chartTitle"><strong>逐次用时</strong><small>单位 · 秒</small></div><div class="chartLegend"><span><i></i>下降</span><span><i></i>起身</span><span><i></i>起止待核</span></div><div class="sourceBars">'+content+'</div><div class="note">点选任意一段查看原有读数，保留原编号。</div></div>'
}
function sourceGroup(){
 const valid=completeRows().length,all=records().length
 return (records().some(runFor)?primary('startFilm','录像还原与示范对比'):'')+'<div class="statcard"><div class="legend">'+ic('sheet',16)+labelSrc()+'　/　自重双脚深蹲</div><div class="headline"><b>'+valid+'</b> 次起止完整</div><small>共 '+all+' 段可回看，另有 '+(all-valid)+' 段起止待核。<br>完整次数不代表动作达标次数。</small></div>'+bars()+
 opts([['cross','选两次对比'],['sourceInfo','数据说明']])+
 title('按原编号查看')+'<div class="sourceList">'+records().map(p=>{
 let [d,u]=ticks(p)
 return btn('segment:'+p.i,'<b>'+String(p.i+1).padStart(2,'0')+'</b><div><strong>'+p.view+(p.side?' · '+p.side+'侧':'')+'</strong><span>低位 '+(p.low===null?'待核':fmt(p.low)+' 秒')+'</span></div><div class="amt">'+(p.complete?'下降 '+fmt(d)+' 秒<small>起身 '+fmt(u)+' 秒</small>':'起止待核<small>保留观测</small>')+'</div>',active===p.i?'chosen':'')
 }).join('')+'</div>'
}
function available(p){return [1,2,3,4].filter(k=>p.points.some(r=>Number.isFinite(r[k])))}
function curve(p,key,t){
 let rows=p.points,nums=rows.map(x=>x[key]).filter(Number.isFinite)
 if(!nums.length||!p.complete)return small('这段没有可绘制的连续读数。')
 const min=Math.min(...nums),max=Math.max(...nums),span=Math.max(1,max-min)
 const X=v=>11+278*(v-p.start)/(p.end-p.start)
 const Y=v=>87-67*(v-min)/span
 let path='',last=null
 for(let row of rows){
 if(!Number.isFinite(row[key])){last=null;continue}
 path+=(last!==null&&row[0]-last<=.21?'L':'M')+X(row[0]).toFixed(2)+' '+Y(row[key]).toFixed(2)+' '
 last=row[0]
 }
 const q=closest(p,t),x=X(q?.[0]??t)
 const grid=[20,53,87].map(y=>'<path d="M10 '+y+'H290" stroke="var(--hair)" stroke-dasharray="4 4"/>').join('')
 return '<div class="chartTitle"><strong>'+mNames[key]+'</strong><small>'+fmt(q?.[0]??t)+' 秒</small></div><div class="readout">'+readVal(q?.[key],key)+'</div>'+
 '<svg data-plot class="sourceChart" viewBox="0 0 300 113" aria-label="'+mNames[key]+'随原片时间变化">'+grid+
 '<path d="M'+X(p.low)+' 7V92" stroke="var(--aqua)" stroke-dasharray="3 3"/><path d="'+path+'" stroke="var(--blue)" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'+
 '<path d="M'+x+' 6V92" stroke="var(--ink)" opacity=".5"/>'+
 (Number.isFinite(q?.[key])?'<circle cx="'+x+'" cy="'+Y(q[key])+'" r="4.5" fill="var(--paper)" stroke="var(--blue)" stroke-width="2.8"/>':'')+
 '<g font-size="10.5" fill="var(--muted)"><text x="9" y="109">'+fmt(p.start)+' 秒</text><text x="150" y="109" text-anchor="middle">低位 '+fmt(p.low)+'</text><text x="290" y="109" text-anchor="end">'+fmt(p.end)+' 秒</text></g></svg>'
}
function graphPanel(p){
 const list=available(p)
 if(!list.includes(pickMetric))pickMetric=list[0]||1
 if(!list.length)return small('原报告在该测量侧没有该项值。')
 return '<div class="pickerRow">'+list.map(k=>btn('metric:'+k,mNames[k],pickMetric===k?'on':'')).join('')+'</div><div class="chartCard"><div id="metricPlot">'+curve(p,pickMetric,atTime)+'</div>'+
 '<input id="pickTime" type="range" step="0.001" min="'+p.start+'" max="'+p.end+'" value="'+atTime+'" aria-label="定位曲线时刻">'+
 opts([['mark:0','起点'],['mark:1','低位'],['mark:2','回站']])+
 '<div class="note">点曲线或拖动滑块定位。青色虚线标出低位，缺测保留空白。</div></div>'
}
function evidenceButtons(p){
 return host==='desk'?
  rows(row('original','video','返回原系统查看同一时刻','有原片时打开对应画面，原片缺失时查看保留的读数'),row('segmentCoach','spark','原系统训练解读','定位本段后打开提问，不自动发送')):
 host==='studio'?rows(row('navigate:sample','video','回到示例原片的这一刻','查看原片、同帧放大和训练解读')):
 small('离线版保留实测数值。原片从本机运动复盘的“示例复盘”查看。')
}
function observedDetails(){
 const p=current(),leg=p.side?p.side+'侧 · ':'',tag=p.view+' · '+leg+'第 '+(active+1)+' 段'
 if(!p.complete)return paper(tag+'　起止待核','已记录低位 '+(Number.isFinite(p.low)?fmt(p.low)+' 秒':'待核')+'。'+(p.knee!==null?'同侧膝内角 '+readVal(p.knee,4)+'。':'')+'缺少可靠的完整起止，保留观测，不生成整次模拟。')+evidenceButtons(p)
 const [d,u]=ticks(p)
 return '<div class="statcard"><div class="legend">'+labelSrc()+'　/　'+tag+'</div>'+
 rowMetrics([['下降',fmt(d),'秒'],['起身',fmt(u),'秒'],['低位',fmt(p.low),'秒']])+'</div>'+
 (p.tempo&&p.turn!==p.low?small('下降与起身按'+p.side+'膝最大屈曲的 '+fmt(p.turn)+' 秒分段。曲线另标髋部低位。'):'')+
 graphPanel(p)+(runFor(p)?primary('selectedPair','在所选时刻对比示范')+rows(row('playHere','body','单独回放录像动作')):primary('playHere','从所选时刻看节奏'))+
 callout((p.grounded?'已确认地面基准。':'地面方向未确认，不评价平行深度。')+(runFor(p)?.spatial?' 左右独立驱动，单机位遮挡处含估计。':runFor(p)?' 按单侧骨架还原，对侧按对称估算。':' 白模仅示意节奏。'))+evidenceButtons(p)+rows(row('cross','flip','选择两次动作对比'),row('sourceGroup','sheet','查看整组'))
}
function comparable(p,q){return !!p?.complete&&!!q?.complete&&p.view===q.view&&p.side===q.side&&p.person===q.person&&p.person!==null}
function compareTwo(){
 const all=completeRows()
 if(all.length<2)return paper('没有两次完整动作','请保留起止、主体及机位相同的两段再比。')
 if(!records()[leftIndex]?.complete)leftIndex=all[0].i
 if(!records()[rightIndex]?.complete||leftIndex===rightIndex)rightIndex=all.find(p=>p.i!==leftIndex).i
 const a=records()[leftIndex],b=records()[rightIndex]
 const select=(id,n)=>'<select id="'+id+'" aria-label="'+(id==='pickA'?'第一段':'第二段')+'">'+all.map(p=>'<option value="'+p.i+'"'+(p.i===n?' selected':'')+'>第 '+(1+p.i)+' 段</option>').join('')+'</select>'
 let controls='<div class="dualInputs">'+select('pickA',leftIndex)+ic('flip',17)+select('pickB',rightIndex)+'</div>'
 if(!comparable(a,b))return controls+callout('主体、机位或测量侧没有对齐，停止数值比较。')
 const [d1,u1]=ticks(a),[d2,u2]=ticks(b)
 const delta=d2-d1
 const table=[['动作阶段','第 '+(a.i+1)+' 段','第 '+(b.i+1)+' 段'],['下降用时',fmt(d1)+' 秒',fmt(d2)+' 秒'],['起身用时',fmt(u1)+' 秒',fmt(u2)+' 秒'],['低位膝内角',readVal(a.knee,4),readVal(b.knee,4)]]
 return controls+'<div class="paper">'+table.map(cols=>'<div class="compareRow">'+cols.map(v=>'<span>'+v+'</span>').join('')+'</div>').join('')+'</div>'+
 paper('第 '+(b.i+1)+' 段下降'+(Math.abs(delta)<.005?'用时相同':(delta>0?'多':'少')+'用 '+fmt(Math.abs(delta))+' 秒'),'按同一主体、机位与测量侧比较。仅描述用时，无达标或进步判断。')+
 primary('compareReadings',runFor(a)&&runFor(b)?'同屏看两次动作':'同屏看两次节奏')+opts([['segment:'+a.i,'看第 '+(a.i+1)+' 段'],['segment:'+b.i,'看第 '+(b.i+1)+' 段']])
}
function sourcePanel(id){
 if(id==='reviewHub'&&hasStudio)return [isPublic?'示例片段与读数':'本组片段与读数',
  reportData?sourceGroup():failed?paper('未读取到报告','可返回原复盘查看，也可继续教学。'):paper('正在读取测量值','请稍等。')]
 if(id==='reviewHub')return ['训练复盘',
 (reportData?sourceGroup():failed?paper('未读取到报告','可返回原复盘查看，也可继续教学。'):paper('正在读取测量值','请稍等。'))+title('其他复盘')+rows(row('group','layers','练习纠正与复练流程','构造案例 A / B　·　与原报告分开'))]
 if(id==='sourceGroup')return ['整组读数',sourceGroup()]
 if(id==='segment')return ['阶段与曲线',observedDetails()]
 if(id==='cross')return ['两次对比',compareTwo()]
 if(id==='sourceInfo')return ['数据说明',paper(labelSrc(),isPublic?'使用原系统公开侧拍示例，来源为 S Ashlesh Pai 的 Multi-View Fitness Dataset v1（CC BY 4.0），DOI 10.17632/kgbb3yn47p.1。沿用原报告的关节方向、角度和时间点。':'当前选定的自重深蹲报告。读取该次打开时已生成的片段、机位、测量侧和曲线，不复制个人图像。')+small('有配套三维数据时逐侧驱动。仅有单侧骨架时对侧按对称估算，缺少完整骨架时仅示意节奏。缺失或不稳定的观测不补成实测，白模旋转也不新增证据。')+(recording()?(readClip()?rows(row('frameDetail','sheet','这帧的曲线与依据')):''):evidenceButtons(current()))]
}
// Desktop uses the side column. On small screens the same controls live in one sheet.
function observationControls(){
 return rows(
   isPair()?row('focusPanel','body','人体结构','切换白模、肌肉和骨骼'):'',
   bilateral()&&isPair()&&!dual()?'':row('skeleton','layers',s.skeleton?'隐藏关节连线':'显示关节连线'),
   row('trace','wave',s.trace?'隐藏髋部轨迹':'显示髋部轨迹',recording()?'录像还原路径':'教学示意'))+
   title('观察部位')+opts(labels.map(k=>['joint:'+k,k+'部']),'joint:'+s.part)+
   title('缩放')+opts([['zoomOut','拉远'],['zoomIn','拉近']])+
   (isPair()&&s.overlay?title('参考透明度')+opts([.25,.45,.7].map(x=>['opacity:'+x,Math.round(x*100)+'%']),'opacity:'+s.ghost):'')
}
function railContent(){
 if(hasStudio&&personal())return '<h2>只改下降时间</h2>'+tempoPanel(true)
 if(personal())return '<h2>只改下降时间</h2>'+tempoPanel(true)+rows(row('exitPair','video','返回动作对比'),row('tempoOriginal','eye',host?'回看原片转折':'返回双侧还原'))
 if(recording()&&isPair()&&!dual())return replayRail()
 if(dual()){
 const p=playingClip(),q=records()[peer]
 return '<h2>'+(recording()?'两次动作对比':'两次节奏对比')+'</h2>'+[p,q].map(r=>'<div class="statcard"><div class="legend">'+labelSrc()+'　/　第 '+(r.i+1)+' 段</div>'+rowMetrics([['下降',fmt(ticks(r)[0]),'秒'],['起身',fmt(ticks(r)[1]),'秒'],['低位',fmt(r.low),'秒']])+'</div>').join('')+rows(hasStudio?'':row('cross','flip','更换对比片段'),hasStudio?'':row('pairOptions','gear','对比设置'))+small(recording()?'两段各自按原片骨架驱动。':'两个白模共用同一条示范动作路径，只对照节奏。')
 }
 if(live()){
 const p=playingClip()
 return '<h2>第 '+(liveIndex+1)+' 段 · '+p.view+'</h2><div class="tiny">'+labelSrc()+(recording()?'　/　侧拍还原':'　/　节奏示意')+'</div>'+
 '<div class="chartCard" id="liveCurve"></div>'+bars()+(hasStudio?'':rows(row('cross','flip','选择两段对比')))
 }
 if(hasStudio&&isMine())return '<h2>'+group()+'</h2>'+paper('下降用时 '+fmt(actual())+' 秒','指定节拍 2.00 秒。')+small(dataLabel)
 if(isMine())return '<h2>'+group()+'</h2>'+paper('下降用时 '+fmt(actual())+' 秒','指定节拍 2.00 秒。只调整下降，保留原有起身用时。')+rows(row('group','sheet','本组复盘',summary(s.set)),row('proof','clock','本次依据'),row('retry','target','下一组复练'))+small(dataLabel)
 if(hasStudio)return '<h2>观察辅助</h2>'+observationControls()+rows(
   row('teachingBasis','library','教学依据','查看教练示范与取样时刻'))
 return '<h2>自重双脚深蹲</h2><div class="tiny">教学空间　/　'+(s.mode==='lab'?'自定义节奏':'基础示范')+'</div><div class="statcard"><div class="legend">完整动作</div><div class="headline"><b>'+fmt(timing().end)+'</b> 秒</div>'+
 rowMetrics([['下降',fmt(s.down),'秒'],['停顿',fmt(s.hold),'秒'],['起身',fmt(s.up),'秒']])+'</div>'+
 rows(row('reviewHub','sheet','实测复盘',reportData?labelSrc()+' · '+records().length+' 段可回看':'打开原系统示例'),row('layers','layers','骨架与轨迹','查看肩、髋、膝、踝'),row('help','orbit','自由镜头','拖动环绕，点击角度微调'))
}
function updatePlot(t){
 const p=current(),node=el('metricPlot')
 if(!p||!node)return
 atTime=clamp(t,p.start,p.end)
 el('pickTime').value=atTime
 node.innerHTML=curve(p,pickMetric,atTime)
}
function timeListeners(){
 if(el('pickTime'))el('pickTime').oninput=e=>updatePlot(+e.target.value)
 if(el('pickA'))for(let k of ['pickA','pickB'])el(k).onchange=()=>{
 leftIndex=+el('pickA').value;rightIndex=+el('pickB').value
 if(leftIndex===rightIndex){toast('请选择两个不同的片段');rightIndex=completeRows().find(p=>p.i!==leftIndex).i}
 openMenu('cross',true)
 }
}
document.addEventListener('click',e=>{
 const plot=e.target.closest('[data-plot]')
 if(!plot)return
 const rect=plot.getBoundingClientRect(),p=el("overlay").hidden&&live()?playingClip():current()
 const t=p.start+clamp(((e.clientX-rect.left)/rect.width*300-11)/278,0,1)*(p.end-p.start)
 if(el('overlay').hidden&&live()){s.playing=false;s.t=t-p.start;updateControls();dirty=true}
 else updatePlot(t)
})


const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const title=t=>'<h3>'+t+'</h3>',small=t=>'<p>'+t+'</p>',paper=(l,d)=>'<div class="paper"><strong>'+l+'</strong>'+small(d)+'</div>'
const rows=(...r)=>'<div class="rows">'+r.join('')+'</div>'
const row=(id,ico,l,sub='',sel=false)=>btn(id,'<span>'+ic(ico,19)+'</span><span class="content">'+l+(sub?'<small>'+sub+'</small>':'')+'</span>'+ic(sel?'tick':'next',sel?21:16,sel?'var(--blue)':'var(--muted)'),'row')
const primary=(id,t)=>btn(id,t,'main')
const opts=(items,chosen)=>'<div class="options">'+items.map(([id,name])=>btn(id,name,id===chosen?'on':'')).join('')+'</div>'
const selectRow=(id,icon,name,sub,yes)=>row(id,icon,name,sub,yes)
const cells=(list,action='rep')=>'<div class="cells">'+list.map((n,i)=>btn(action+':'+(i+1),(i+1)+'<small>'+(n===null?'缺测':n.toFixed(1)+' 秒')+'</small>',i+1===s.rep&&isMine()&&s.set===browse?'on':'')).join('')+'</div>'
const dataLabel='构造案例 · 仅用于交互预览'
const summary=(g)=>g==='A'?'5 / 8 次达标，2 段缺测':'8 / 9 次达标，1 段缺测'
const scope=()=>recording()?labelSrc()+' · 原片 '+fmt(sourceTime())+' 秒':live()?labelSrc()+' · 第 '+(liveIndex+1)+' 段':isMine()?group()+' · '+fmt(s.t)+' 秒':'自重双脚深蹲 · '+fmt(s.t)+' 秒'
let focusBefore=null,missing=8,answer='',stored=1,selected={A:true,B:true},deleted=false,tempTrial=false
function tempoPanel(brief=false){
 const p=readClip()
 if(!p||!bilateral())return small('请先选择一段双侧还原的完整深蹲。')
 const [d,u]=ticks(p)
 const evidence=paper('第 '+(p.i+1)+' 段 · 下降 '+fmt(d)+' 秒','原片 '+fmt(p.start)+' 秒开始，'+fmt(p.turn??p.low)+(p.tempo?' 秒到'+p.side+'膝最大屈曲，':' 秒到低位，')+fmt(p.end)+' 秒回站。')
 if(!p.tempo)return paper('第 '+(p.i+1)+' 段','可在原片 '+fmt(p.low)+' 秒查看髋部低位。')+paper('先回看这一次','起止、低位或停留时间需要核对。下一组从侧面拍全站稳、下蹲和回站，再比较节奏。')+rows(row('tempoOriginal','eye',host?'查看原片低位':'返回双侧还原'))
 const how=d<1.8?'如果想练两秒下降，试着把下蹲分到两拍里，第二拍到达低位。':d<=2.2?'这一次的下降用时接近两秒。下一组可以保持节奏，看看每一次是否接近。':'当前下降超过两秒。两秒仅供对照，下一组可保留自己容易控制的节奏。'
 const hint=paper('下一组只看下降节奏',how+' 起身沿用自己的节奏。用同侧机位再录一组，对照起点和低位。')
 if(brief)return evidence+hint
 return evidence+small('两秒是可选练习目标。按原动作轨迹演示，保留 '+fmt(u)+' 秒起身，模拟不计入实测。')+
 title('选择调整幅度')+opts([0,25,50,75,100].map(x=>['tempoTry:'+x,x+'%']),'tempoTry:'+(personal()?s.amount:100))+
 small('0% 保留原速，50% 降至低位用 '+fmt((d+2)/2)+' 秒，100% 用 2 秒。')+
 (hasStudio?'':primary('tempoTry:100','演示我的两秒下蹲'))+hint
}
function panel(id){
 if(hasStudio&&id==='layers')return ['观察辅助',observationControls()]
 if(hasStudio&&id==='menu'){
   const teaching=s.mode==='lesson'||s.mode==='lab'
   return ['分身工具',rows(
    !teaching?row('lesson','body','回到教学示范'):'',
    !live()&&records().some(runFor)?row('reviewHub','sheet',isPublic?'示例片段与曲线':'本组片段与曲线'):'',
    row('ai','spark','AI 教练 · 指令示例'),
    row('help','orbit','镜头操作说明'),
    !teaching||!matchMedia('(min-width:900px) and (min-height:620px)').matches?row('teachingBasis','library','教学依据'):'')+
    rows(row('settings','gear','显示设置'),row('simulations','grid','模拟流程','不写入训练记录'))]
 }
 if(hasStudio&&id==='settings')return ['显示设置',rows(row('reduce','clock',s.reduce?'恢复默认播放':'减少动态效果'),row('attribution','sheet','模型出处与许可'))]
 if(hasStudio&&id==='simulations')return ['模拟流程',small('以下使用构造数据，和你的录像及记录分开。')+
   rows(row('group','layers','纠正与复练'),row('capture','video','录制与选人'),row('history','history','组间比较'),row('roles','grid','角色权限预览'),row('privacy','lock','保存与删除演示'),row('export','arrow','导出范围'))]
 if(id==='tempoInfo'||(personal()&&['phases','pairOptions','poseInfo'].includes(id)))return ['试调下降节奏',tempoPanel()]
 if(id==='tempoGuide')return ['下一组怎么练',tempoPanel(true)+rows(row('tempoOriginal','eye',host?'回看原片转折':'返回双侧还原'),row('restart','circle','再看一次模拟'))]
 let {a,b,u,h,end}=timing(),goal=s.goal
 const dataPanel=posePanel(id)||anatomyPanel(id)||sourcePanel(id)
 if(dataPanel)return dataPanel
 switch(id){
 case 'teachingBasis':return teachingBasis()
 case 'menu':return ['全部功能',
 teachingEntry()+rows(row('library','library','动作教学库','查看练法、参考与分解示范'),row('phases','layers','动作分解','起点、低位、回站与逐帧控制'),row('lab','gear','动作实验','自定义下降、停顿和起身用时'),row('avatar','body','我的分身','白模、骨架、视角与身体比例'))+
 rows(row('reviewHub','sheet','实测复盘','逐次用时、角度曲线与原片位置'),row('group','layers','纠正与复练示例','独立练习 A / B 组'),row('history','history','训练记录','历史对比、个人参考与导出'),row('retry','target','复练任务',isMine()?'构造案例 · 第 4 次的下降目标':'重看示范或开始训练'),row('ai','spark','AI 教练','随当前动作打开 · 指令演示'))+
 rows(row('settings','lock','显示与隐私','外观、动效、本机保存和删除'),row('roles','grid','教练端与内容工作台','角色入口 · 权限预览'))]
 case 'library':return ['动作教学库','<input type="text" id="search" placeholder="搜索深蹲、节奏或练法" aria-label="搜索动作">'+title('教学示范')+
 '<div id="exercises">'+rows(row('lesson','body','自重双脚深蹲','基础版 · 下降 2 秒，起身 1 秒'),row('slowDemo','clock','停顿深蹲','分解教学 · 低位停留 1 秒'),row('lab','gear','自定义节奏','动作实验 · 仅预览'))+'</div><p hidden id="empty">当前示例只收录自重深蹲。可以搜索“节奏”。</p>'+title('参考来源')+
 rows(row('reference','history','个人参考组','当前为 '+s.ref+' 组 · 主动选择更换'),row('roles','library','教练示范','当前没有已授权的课程'))+small('本地教学预览采用通用白模，动作参数仅供设计走查。')]
 case 'goal':return ['选择本组目标',rows(row('setGoal:pulse','clock','跟随 2 秒节拍','下降演示到 2.00 秒，保持起身用时。',goal==='pulse'),
 row('setGoal:range','target','区间练习','构造区间 1.8 至 2.2 秒。触边待确认。',goal==='range'),
 row('setGoal:watch','eye','只观察动作','不判定目标，也不计达标率。',goal==='watch'))+small('切换应用于下一次练习。A、B 两组仍使用各自原有的 2 秒目标。')]
 case 'phases':return ['动作分解',paper(scope(),'拖动进度条，或用左右两个逐帧按钮细看。跳转时保留当前视角。')+
 rows(row('seek:0','body','站稳', '0.00 秒 · 双脚保持支撑'),row('seek:'+a/2,'down','下降中段',fmt(a/2)+' 秒 · 查看髋膝配合'),row('seek:'+a,'target','到达低位',fmt(a)+' 秒'+(h?' · 停留 '+fmt(h)+' 秒':'')),h?row('seek:'+(a+h),'clock','离开低位',fmt(a+h)+' 秒'):'',row('seek:'+(a+h+u),'body','回到站姿',fmt(a+h+u)+' 秒 · 观察脚底与重心'))+primary('restart','从头播放完整动作')]
 case 'layers':return ['观察工具',rows(row('focusPanel','body','人体结构','白模、肌肉、骨骼与部位高亮'))+rows(row('skeleton','layers',s.skeleton?'隐藏关节连线':'显示关节连线',bilateral()?'两侧肩肘腕、髋膝踝及足尖':'查看肩、髋、膝、踝连线'),row('reset','expand','恢复全身','同时重置缩放和偏移'),row('trace','wave',s.trace?'隐藏髋部轨迹':'查看髋部轨迹',recording()?'录像驱动的白模髋部路径':'示范路径，非真人测量'),row('help','eye','操作说明','环绕、俯仰、缩放与平移'))+title('选取部位')+opts(labels.map(k=>['joint:'+k,k+'部']),'joint:'+s.part)+small('部位按钮和直接点选白模都可以定位。当前轨迹为几何示意。')+title('缩放')+opts([['zoomOut','拉远'],['reset','复位'],['zoomIn','拉近']])]
 case 'part':return [s.part+'部观察',paper(scope(),({肩:'观察上身前倾与回正的时机。',髋:'观察下降与起身的换向时刻。',膝:'可以转到正面或侧面查看弯曲。侧拍无法证明远侧膝的真实轨迹。',踝:'对照脚掌与地面。模型接地不能证明原片中的足跟贴地。'})[s.part])+
 small('白模示意点没有真人测量值。节奏属于整个下降阶段，不把快慢标到某侧关节。')+
 rows(live()?row('liveDetail','sheet','所选片段的实测曲线'):'',row('observe','body','在白模上看该部位','当前示意点与骨架'),row('phases','clock','逐阶段查看'),row(isMine()?'proof':'reviewHub','sheet',isMine()?'本次时间依据':'查看实测复盘'),row('history','history','历史记录'))]
 case 'help':return ['镜头与播放',paper('任选角度','点下方的角度可以逐度调节方向与俯仰。点自动环绕，镜头会持续转动。触碰白模停止环绕。方向和速度可在角度面板切换。')+paper('围绕白模自由看','左右拖动环绕一周，上下拖动改变俯仰。双指张合或鼠标滚轮缩放，双指同向上下移动调整构图。')+paper('同一时刻切换视角','点击正面、侧面或背面，切换不会重播。点“全身”恢复初始视角。右上角可展开教学区，手机转横屏后保留控制。')+paper('观察完整动作','三角按钮播放或暂停。左右按钮按 1/30 秒步进。倍率可切换慢放，双箭头控制循环。触碰白模关节或点图层按钮观察部位。')]
 case 'lab':return ['调节节奏',small('仅修改教学样例，保留原组读数，单位为秒。')+
 [['down','下降',.6,3],['hold','低位停顿',0,2],['up','起身',.6,3]].map(([k,v,l,r])=>'<div class="paper"><div class="between"><b>'+v+'</b><span id="v'+k+'">'+fmt(s[k])+' 秒</span></div><br><input aria-label="'+v+'" id="slide'+k+'" type="range" min="'+l+'" max="'+r+'" value="'+s[k]+'" step=".1"></div>').join('')+
 primary('doLab','播放此节奏')+rows(row('slowDemo','clock','低位停顿 1 秒'),s.mode==='lab'&&hasStudio?'':row('lesson','rotate','还原基础示范'))]
 case 'avatar':return ['我的分身',rows(row('focusPanel','body','人体结构与部位','白模、肌肉和骨骼共用同一动作时刻'))+paper('通用人体白模','无五官的训练白模，保持参照比例一致。')+
 rows(row('layers','body','人体结构和观察工具'),row('help','eye','镜头操作'),row('fitInfo','gear','身体比例','尚未接入个人适配'))]
 case 'fitInfo':return ['身体比例',small('此样例使用统一比例。个人适配需从同一人的连续观测估计骨长，缺少依据时保留通用比例。当前没有收集身高或个人录像。')]
 case 'group':return ['本组复盘',opts([['set:A','原组 A'],['set:B','复练组 B']],'set:'+browse)+
 paper(summary(browse),browse==='A'?'10 段中第 2、4、7 次下降较快。第 8、9 段没有完整回站。':'10 段中第 7 次下降较快，第 9 段没有完整回站。')+
 title('点选任意一次 · 下降用时')+cells(browse==='A'?A:B)+
 rows(row('issues','sheet','全部问题和缺测'),row('chart','clock','各次下降用时','点选条形查看对应动作'),row('evidence','eye','原片与证据边界'),row('history','history','比较训练组'))+small(dataLabel+'。蓝色表示所选次数。')]
 case 'issues':return ['全部问题和缺测',small('该节奏目标暂未启用红黄等级。每个编号只记录一次。')+
 rows(...(browse==='A'?A:B).map((n,i)=>n!==null&&n>=1.8?'':row('rep:'+(i+1),n===null?'eye':'clock','第 '+(i+1)+(n===null?' 段 · 缺回站':' 次 · 下降 '+fmt(n)+' 秒'),n===null?'可读部分保留，排除整次评分':'比 2 秒短 '+fmt(2-n)+' 秒')))+rows(row('evidence','target','平行深度待确认','没有地面参照，不标错、不自动加深'))]
 case 'chart':return ['下降用时 · '+browse+' 组',small('竖线是指定的 2 秒节拍，单位为秒。灰色表示缺测。点击一行打开该次复盘。')+
 '<div class="paper">'+(browse==='A'?A:B).map((v,i)=>btn('rep:'+(i+1),'<span>'+(i+1)+'</span><svg viewBox="0 0 200 24" height="24"><rect y="7" width="200" height="10" rx="5" fill="var(--soft)"/><rect y="7" width="'+(v?80*v:0)+'" height="10" rx="5" fill="var(--blue)"/><path d="M160 2v20" stroke="var(--ink)"/></svg><span>'+(v?fmt(v):'缺测')+'</span>','barRow')).join('')+'</div>'+
 small('这两组构造数据只包含节奏与回站完整性。未提供逐帧膝屈曲读数，角度图待实测。')]
 case 'missing':return ['第 '+missing+' 段',paper('没有拍全回站','该段可保留可见的阶段。完整次数和复练达标分母均不增加，整次调整停用。')+rows(row('group','sheet','回到整组'),row('guide','video','查看补拍方法'))]
 case 'proof':return ['本次依据',paper(group(),'下降 '+fmt(actual())+' 秒，起身 1.00 秒。'+(s.set==='A'&&s.rep===4?'构造时间轴从 8.00 秒开始，8.90 秒到达低位并起身，9.90 秒回站。':'未提供这一次的绝对原片时刻。'))+
 rows(row('seek:0','body','回到起点'),row('seek:'+actual(),'clock','定位低位'),row('evidence','eye','原片与测量边界'),row('issues','sheet','全组问题与缺测'),row('chart','clock','下降用时图'))+small(dataLabel+'。人物使用统一的教学运动路径，仅按示例改变用时。')]
 case 'evidence':return ['原片与测量边界',paper('示例仅有动作和时间','本预览没有嵌入真人照片或视频。切换视角只会旋转三维场景，不能补出被挡住的腿、真实站距或地面方向。')+paper('实拍案例 B1 · 独立读数','旧版公开示例第 2 段在 3.47 秒到达低位。左膝约 64°，大腿与画面水平线相差 5.9°。地面尚未确认，无法判断平行。')+rows(row('guide','video','如何补拍'))]
 case 'pairOptions':return ['对比设置',(!dual()&&s.mode!=='adjust'?teachingEntry():'')+paper('两边共用一个镜头',recording()?(dual()?'两侧均使用各自片段的骨架。':'左侧由录像骨架驱动，右侧为教学示范。')+'阶段同步会对齐低位和终点。原速对比时先结束的一侧在终点等待。':dual()?'两个白模按各自片段的起点、低位、回站时间演示。原速下先回站的一侧等另一侧结束。阶段同步会对齐两个低位和终点。':(live()?'左侧按原片节奏演示，右侧为':'左侧为构造动作，右侧为')+(s.mode==='adjust'?'模拟调整。':'教学示范。')+'先结束的一侧在终点等待。')+
 rows(row('toggleOverlap','layers',s.overlay?'切换并排':'切换半透明重叠',dual()?'重叠时蓝色为第 '+(peer+1)+' 段':'重叠时蓝色为参考动作'),s.mode!=='adjust'?row('sync','clock',s.synced?'改用原速':'改为阶段同步','节奏差异请用原速查看'):row('amount','gear','调整幅度'),row('exitPair','back','返回原来的一次','恢复原时间和镜头'))+(s.overlay?title('参考透明度')+opts([.25,.45,.7].map(x=>['opacity:'+x,Math.round(x*100)+'%']),'opacity:'+s.ghost):'')]
 case 'amount':return ['调整幅度',small('只改变下降用时。中间档演示变化过程，100% 对应指定节拍。')+rows(...[0,25,50,75,100].map(v=>row('amt:'+v,'clock',v+'%　下降 '+Number((actual()+(2-actual())*v/100).toFixed(3))+' 秒','起身 1.00 秒',s.amount===v)))+small('模拟不写入历史，需用新录像核验。')]
 case 'history':return ['训练记录',(hasStudio?rows(row('navigate:history','history','查看已保存的训练记录')):'')+title('复练示例 · 构造数据')+small('选择要对照的组。勾选仅影响本页的比较。')+
 rows(...['A','B'].map(k=>row('choose:'+k,'sheet',(k==='A'?'原组 A':'复练组 B')+(k===s.ref?' · 参考组':''),summary(k),selected[k])))+
 primary('report','比较已选择的训练组')+rows(row('reference','target','个人参考组','当前 '+s.ref+' 组'),row('export','arrow','导出与分享','仅查看范围'),row('privacy','lock','保留方式和删除'))+small(dataLabel)]
 case 'report':return ['复练结果',paper('本次可判的下降节奏达标比例提高','原组 A 为 5/8（62.5%），缺 2 段。复练组 B 为 8/9（88.9%），缺 1 段。地面方向仍待确认，深度不参与对比。')+rows(row('set:A','sheet','展开原组 A'),row('set:B','sheet','展开复练组 B'),row('reference','target','查看当前参考组'))+small('仅对照构造数据。无法据此判断实际训练成效。')]
 case 'reference':return ['个人参考组',small('只在点击确认后替换。参考组用于比较，不覆盖教学目标。')+rows(...['A','B'].map(k=>row('confirmRef:'+k,'target',k+' 组',summary(k),s.ref===k)))]
 case 'retry':
 if(!isMine())return ['下一组练习',paper(live()?scope():'自重双脚深蹲',live()?'本段下降 '+fmt(a)+' 秒，起身 '+fmt(u)+' 秒。可与 2 秒下降示范对照，练习后回到训练页导入新组。':'先看完整动作，或用慢放看清下降到起身的转换。')+
 rows(live()?row('liveDetail','sheet','本段的曲线与依据'):'',row('restart','play','完整播放一次'),row('slow','clock','半速播放'),row('lab','gear','自定义示范节奏'),row('group','layers','查看纠正与复练示例','构造案例 A / B'))+primary('capture','开始训练')]
 return ['下一组练习',paper('用 2 秒匀速下降','来源为原组 A 第 4 次，下降 0.90 秒。只改变下降用时，起身节奏尽量保持。新录像需同人同侧，起止完整。')+rows(row('repA','sheet','回看原组第 4 次'),row('lesson','play','重看 2 秒教学示范'),row('new','video','关联新组','核对本人、侧别与重复录像'))+primary('new','确认目标，准备复练')]
 case 'new':return ['选择复练录像',small('这里使用构造录像选项，未读取本机相册。')+rows(row('report','video','录像 B · 新拍的同侧动作','能对比下降节奏'),row('dup','history','录像 A · 再次导入','重复录像'),row('viewMiss','eye','录像 C · 正拍','不符合当前侧拍比较要求'))]
 case 'dup':return ['重复导入',paper('这段录像已关联原组','没有新增练习次数。请换成另一组新录像。')+primary('new','重新选择')]
 case 'viewMiss':return ['拍摄方向不同',paper('保留观察，暂停本次比较','当前任务需要同侧录像。正拍画面不能补齐缺少的侧拍证据。')+primary('new','重新选择')]
 case 'capture':return ['开始训练',(hasStudio?rows(row('navigate:train','video','导入真实视频','打开视频分析，保留现有任务')):'')+paper('本机处理 · 操作示例','试走导入与确认主体的流程。不会启动摄像头、读取文件或发送数据。')+
 rows(row('guide','phone','单手机侧拍方法'),row('privacy','lock','保留方式',['仅本次查看','仅动作和报告','同时保留原片'][stored]),row('subject','video','录制练习','使用训练组 A 演示'),row('subject','photos','导入录像','使用训练组 A 演示'))]
 case 'subject':return ['确认训练者',paper('录像 A · 单人侧拍','构造案例已选择训练者。若出现多人或主体丢失，需要重新确认，不能把另一人的动作拼入当前组。')+rows(row('lost','eye','主体跟丢时怎么办？'))+primary('startA','确认本人，查看本组')]
 case 'lost':return ['重新确认主体',paper('在失去跟踪处断开','已识别的前段保留，后段需要重新选择本人，再核对动作起止。')+primary('subject','返回选人')]
 case 'guide':return ['拍摄方法',paper('一部手机，固定侧拍','镜头稳定，保留站立时的头顶和脚下地面。先站稳再下蹲，回到站姿后结束拍摄。确保始终能看到同一侧。')+rows(row('view:side','eye','切到侧面看示范'),row('capture','video','查看录制示例'))]
 case 'settings':return ['显示与隐私',rows(row('attribution','sheet','模型出处与许可'),row('theme','eye',document.body.classList.contains('dark')?'使用浅色界面':'使用深色界面'),row('reduce','clock',s.reduce?'恢复默认播放':'减少动态效果','关闭自动播放与默认循环，保留逐帧'),row('privacy','lock','本机保留与删除'),row('export','arrow','导出范围'),row('help','body','手势与视角控制'))]
 case 'privacy':return ['保留与删除',small('仅演示保存策略。所有选择留在当前页面内存，刷新后重置。')+rows(...['只在本次查看','仅保留动作和报告','同时保留原片'].map((v,i)=>row('store:'+i,'lock',v,['退出清除临时数据','以后无法回看像素','原片只在本人明确保留时可用'][i],stored===i)))+rows(row('delete','close','删除示例记录','预览删除范围与确认步骤'))]
 case 'delete':return ['核对删除范围',paper('删除复练组 B 的示例流程','真实删除会涉及关联动作、报告、分享权限和参考关系。此处只演示确认步骤，不处理任何本机记录。')+primary('mockDelete','演示确认删除')+rows(row('dismiss','back','取消，保留记录'))]
 case 'export':return ['导出与分享',paper('导出范围预览','默认使用通用白模，隐藏真人画面、声音与身份。对照视频及三维数据须分别确认接收人和授权。当前不生成或发送文件。')]
 case 'roles':return ['教练与内容',small('个人端只能查看角色功能说明。原型未启用发布或跨账号访问。')+rows(row('coach','body','教练端','课程分发、学员授权与反馈'),row('workbench','layers','内容工作台','素材登记、模板审核、发布与停用'))]
 case 'coach':return ['教练端 · 权限预览',paper('课程与授权记录','按学员授权查看指定组和时限。教练可给反馈，个人记录、数据授权与参考组由练习者管理。')]
 case 'workbench':return ['内容工作台 · 权限预览',paper('教学模板审核','素材来源 → 动作分段 → 规则与异常检查 → 专业审阅 → 版本发布。仅授权的模板编辑者可操作。')]
 case 'ai':return ['AI 教练 · 指令示例',(host==='desk'&&readClip()?rows(row('originalCoach','spark','查看训练解读','使用当前报告，不自动提问')):'')+small(scope()+'。使用本地预设指令，不发送数据，也不调用麦克风。')+
 paper(answer?'节奏说明':'想从哪个角度看？',answer||'试试“转到 137 度”、“自动环绕”或“低位暂停”。')+
 rows(row('sideLow','eye','切到侧面，停在低位'),row('slow','clock','用半速重播一次'),readClip()?row('readMeasured','spark','这一段下降和起身各用多久？'):sequence()?row('phases','clock','选择完整片段'):row('askWhy','spark','A 组第 4 次为什么偏快？'))+
 '<input id="ask" type="text" aria-label="示例指令" placeholder="试试输入「正面」「慢放」「低位」">'+primary('askLocal','执行示例指令')]
 default:return ['返回训练',primary('dismiss','关闭')]
 }
}


function openMenu(id,replace=false){
 if(dial)setDial(false)
 if(el('overlay').hidden){menuPlaying=s.playing;s.playing=false;stack=[];focusBefore=document.activeElement;updateControls()}
 if(replace&&stack.length)stack.pop()
 if(stack.at(-1)!==id)stack.push(id)
 const [title,body]=panel(id)
 el('body').classList.toggle('isMenu',id==='menu');el('sheetTitle').textContent=title
 el('body').innerHTML=body;el('body').scrollTop=0;timeListeners()
 el('back').innerHTML=stack.length>1?btn('menuBack',ic('back',20),'round','返回'):''
 el('overlay').hidden=false
 el('dismiss').focus({preventScroll:true})
 if(id==='library'&&el('search'))el('search').oninput=e=>{
 const q=e.target.value.trim().replaceAll(' ','')
 const items=[...document.querySelectorAll('#exercises .row')]
 items.forEach(x=>x.hidden=!x.textContent.replaceAll(' ','').includes(q))
 el('empty').hidden=items.some(x=>!x.hidden)
 }
 if(id==='lab')for(let k of ['down','hold','up'])el('slide'+k).oninput=e=>el('v'+k).textContent=fmt(+e.target.value)+' 秒'
 if(id==='ai')el('ask').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)act('askLocal')}
}
function closeMenu(resume=true){
 if(el('overlay').hidden)return
 el('overlay').hidden=true;el('body').innerHTML='';stack=[]
 if(resume)s.playing=menuPlaying
 menuPlaying=false;updateControls()
 if(focusBefore?.isConnected)focusBefore.focus({preventScroll:true})
}
function view(which){
 stopSpin()
 yaw={other:Math.PI,front:Math.PI*.5,side:0,rear:-Math.PI*.5,home:.967}[which];pitch=which==='home'?.146:.087;zoom=1;offset=0
 labelCamera();dirty=true
}
function mode(m,t=0){
 stopSpin();setDial(false);closeMenu(false);s.mode=m;s.playing=false;s.t=t;s.overlay=false;s.synced=false;s.part='';s.skeleton=false;answer=''
 if(wide)setWide(false)
 render()
}
function setWide(next){wide=next;el('app').classList.toggle('wide',wide);resize();render()}
function lesson(hold=0){s.down=2;s.up=1;s.hold=hold;s.back=null;mode('lesson');s.playing=!s.reduce;updateControls()}
function replay(k){closeMenu(false);s.rep=k;mode('review',actual());view('side')}
function openPair(which){
 s.back={t:s.t,yaw,pitch,zoom,offset,skeleton:s.skeleton,part:s.part}
 s.amount=100
 const measured=live()
 mode(which,measured?Math.min(s.t,timing().end):.9)
 if(measured){zoom=1;offset=0;dirty=true}
 else view('side')
}
function act(id){
 let [k,v]=id.split(':'),again=()=>openMenu(stack.at(-1),true)
 if(atlasCommand(k,v)||orbitCommand(k,v)||sourceCommand(k,v))return
 const {a,b,u,h,end}=timing()
 switch(k){
 case 'dismiss':closeMenu();break
 case 'menuBack':stack.pop();openMenu(stack.at(-1),true);break
 case 'expand':setWide(!wide);break
 case 'reset':stopSpin();setDial(false);closeMenu();resetView();labelCamera();break
 case 'view':closeMenu();view(v);break
 case 'zoomIn':case 'zoomOut':closeMenu();zoom=clamp(zoom*(k==='zoomIn'?1.25:.8),.83,2.07);dirty=true;break
 case 'play':if(s.t>=end-.00001)s.t=0;s.playing=!s.playing;break
 case 'restart':closeMenu(false);s.t=0;s.playing=true;break
 case 'prev':case 'next':{
 s.playing=false
 const step=k==='prev'?-1:1
 const within=recording()&&s.t<=a+u&&!(s.t>=a+u&&step===1)
 s.t=clamp(within?frameAt(recording().frames,sourceTime(),step)[0]-startTime():s.t+step/30,0,end)
 break}
 case 'loop':s.loop=!s.loop;toast(s.loop?'循环开启':'本次结束后暂停');break
 case 'speed':s.speed=({1:.5,.5:.25,.25:1.5,1.5:1})[s.speed];break
 case 'seek':closeMenu(false);s.t=clamp(+v,0,end);s.playing=false;break
 case 'lesson':lesson();break
 case 'slowDemo':lesson(1);break
 case 'setGoal':s.goal=v;closeMenu();toast('下一次练习目标已更新');render();break
 case 'doLab':
 for(let key of ['down','hold','up'])s[key]=+el('slide'+key).value
 mode('lab');s.playing=!s.reduce;break
 case 'joint':s.part=v;s.skeleton=true;openMenu('part');break
 case 'observe':closeMenu(false);s.playing=false;break
 case 'trace':s.trace=!s.trace;closeMenu();if(hasStudio)render();break
 case 'skeleton':s.skeleton=!s.skeleton;s.part='';closeMenu();if(hasStudio||bilateral())render();break
 case 'set':browse=v;openMenu('group',stack.at(-1)==='group');break
 case 'startA':browse='A';openMenu('group');break
 case 'repA':browse='A';s.set='A';replay(4);break
 case 'rep':if((browse==='A'?A:B)[+v-1]==null){missing=+v;openMenu('missing')}else {s.set=browse;replay(+v);}break
 case 'compare':case 'adjust':openPair(k);break
 case 'exitPair':{
 if(personal()||s.mode==='observedPair'&&bilateral()){
  followClip(playingClip(),true,playingClip().low);break
 }
 if(sequence()){
 if(host==='desk'&&!isPublic){returnHost('evidence',readClip()?.i??liveIndex,sourceTime());break}
 const now=sourceTime(),p=loadedPose().clip
 if(p){chooseClip(p.i);atTime=now;playSelected()}else lesson()
 break
 }
 let r=s.back||{t:a};mode(live()?'observed':'review',r.t);if(r.yaw!==undefined){yaw=r.yaw;pitch=r.pitch;zoom=r.zoom;offset=r.offset;s.skeleton=r.skeleton;s.part=r.part;labelCamera()}break}
 case 'toggleOverlap':s.overlay=!s.overlay;closeMenu();render();break
 case 'sync':s.synced=!s.synced;s.t=Math.min(s.t,a+u);closeMenu();render();toast(s.synced?'按动作阶段对齐':'回到共同起点的原速对比');break
 case 'opacity':s.ghost=+v;closeMenu();break
 case 'amt':s.amount=+v;closeMenu(false);s.t=clamp(s.t,0,timing().end);s.playing=false;render();break
 case 'choose':selected[v]=!selected[v];again();break
 case 'report':if(stack.at(-1)==='history'&&(!selected.A||!selected.B)){toast('请先选中两组记录');break}openMenu('report');break
 case 'confirmRef':if(v===s.ref){toast('这是当前参考组');break}openMenu('confirmReference');el('sheetTitle').textContent='更换个人参考组';el('body').innerHTML=paper('由 '+s.ref+' 组换为 '+v+' 组','只改变这个预览会话。原有教学目标不变。')+primary('changeRef:'+v,'确认更换')+rows(row('menuBack','back','取消'));break
 case 'changeRef':s.ref=v;stack.pop();again();toast('参考组已更换');break
 case 'theme':document.body.classList.toggle('dark');again();break
 case 'reduce':stopSpin();s.reduce=!s.reduce;s.loop=!s.reduce;menuPlaying=false;again();break
 case 'store':stored=+v;again();break
 case 'mockDelete':closeMenu();toast('删除步骤演示完毕，未修改本机数据');break
 case 'askWhy':answer='原组 A 第 4 次从 8.00 秒下降到 8.90 秒，用了 0.90 秒，比指定的 2 秒短 1.10 秒。该次起身仍用 1 秒。';again();break
 case 'sideLow':closeMenu(false);view('side');s.t=a;s.playing=false;break
 case 'slow':closeMenu(false);s.t=0;s.speed=.5;s.loop=false;s.playing=true;break
 case 'askLocal':{
 let q=el('ask').value
 const angle=q.match(/(-?\d{1,3})\s*(?:°|度)/)
 if(angle){closeMenu();setBearing(+angle[1]);if(q.includes('低位'))s.t=a;if(q.includes('暂停'))s.playing=false;break}
 if(q.includes('环绕')){closeMenu();spin=/停止|关闭/.test(q)?0:1;labelCamera();break}
 if(readClip()&&/多久|多少秒|用时|节奏/.test(q))return act('readMeasured')
 if(/偏快|第.次|原因/.test(q))return act(readClip()?'readMeasured':sequence()?'phases':'askWhy')
 if(/慢|半速/.test(q))return act('slow')
 if(!/低位|正面|背面|侧面|暂停|播放/.test(q)){toast('可以输入角度、自动环绕、低位或慢放');break}
 closeMenu(false);s.playing=q.includes('播放')
 if(q.includes('侧面'))view('side');if(q.includes('正面'))view('front');if(q.includes('背面'))view('rear');if(q.includes('低位'))s.t=a;break}
 case 'group':if(isMine()&&!stack.length)browse=s.set;openMenu(k);return
 case 'proof':browse=s.set;openMenu(k);return
 default:openMenu(k);return
 }
 updateControls();dirty=true
}
document.addEventListener('click',e=>{
 const target=e.target.closest('button[data-do]')
 if(target)act(target.dataset.do)
 else if(e.target===el('overlay'))closeMenu()
})
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){e.preventDefault();if(dial)setDial(false);else if(!el('overlay').hidden)closeMenu();else if(wide)setWide(false);else if(isPair())act('exitPair');else if(host&&!embedded)returnHost();return}
 if(!el('overlay').hidden||e.target.tagName==='INPUT'||e.target.tagName==='BUTTON')return
 if(e.code==='Space'){e.preventDefault();act('play')}
 if(e.key==='ArrowLeft'||e.key==='ArrowRight')act(e.key==='ArrowLeft'?'prev':'next')
})
s.reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
s.loop=!s.reduce


const stackView=document.createElement('div')
stackView.id='section3d'
win.appendChild(stackView)
const muscleLabels=['全身','头颈','胸部','肩部','上臂','前臂','手部','腹部','臀部','大腿前内侧','大腿后侧','膝部','小腿','足部','背部']
const boneLabels=['全身','头颈','胸廓','肩带','肱骨','尺桡骨','手骨','腹部','骨盆','股骨','大腿','髌骨','胫腓骨','足骨','脊柱']
const layerItems=[['body','白模'],['muscle','肌肉'],['bones','骨骼']]
const regionNames=()=>layer==='bones'?boneLabels:muscleLabels
function anatomyUI(){
 const tag=highlight?regionNames()[highlight]:layer==='body'?(recording()?'录像还原':live()?'实测节奏':isMine()?'构造示例':'教学示范'):layer==='muscle'&&deepOnly?'深层肌肉':'选部位'
 stackView.innerHTML='<div class="seg3d frost" role="group" aria-label="显示层">'+layerItems.map(([id,n])=>btn('model:'+id,n,id===layer?'chosen':'')).join('')+'</div>'+
 (hasStudio && layer==='body'?'':btn('focusPanel',(hasStudio&&!highlight?'选部位':tag)+ic('down',12),'pick3d frost'+(highlight?' active':''),'人体结构与部位选取'))
 stackView.querySelectorAll('.seg3d button').forEach(b=>b.setAttribute('aria-pressed',b.classList.contains('chosen')))
 stackView.hidden=isPair()
 el('badge').hidden=true
}
function anatomyPanel(id){
 if(id==='attribution')return ['模型来源与修改',
 (bilateral()?paper('InstantHMR Medium · MHR70','Mohamed Adjel、Kahina Chalabi、Vincent Bonnet / Naturalpad-studio。使用本机非商业研究权重，仅包含派生姿态。'):'')+
 paper('Écorché · Charleeh','https://github.com/Charleeh/ecorche · 320805e。本模型与衍生网格遵循 CC BY-SA 4.0。')+
 paper('BodyParts3D','© The Database Center for Life Science，CC BY 4.0。https://dbarchive.biosciencedbc.jp/en/bodyparts3d/')+
 paper('Z-Anatomy','Gauthier Kervyn，CC BY-SA 4.0。经 Johan Bellander 的 BodyExplorer 导出。https://www.z-anatomy.com/')+
 small('本项目重塑站距与轮廓，重建无五官白模外层，精简网格并新增动作绑定与分区着色。许可见 creativecommons.org/licenses/by-sa/4.0/ 和 creativecommons.org/licenses/by/4.0/。教学可视化，不能代替个体解剖测量。')]
 if(id!=='focusPanel')return
 const regionSet=layer==='bones'?[0,1,3,2,14,4,5,6,8,9,11,12,13]:[0,3,2,14,4,5,6,7,8,9,10,12,13]
 return ['人体结构',(!hasStudio||isPair()?opts(layerItems.map(([k,l])=>['switchLayer:'+k,l]),'switchLayer:'+layer):'')+
 (layer==='body'?paper('外层白模','根据下方骨骼与肌群重建连续外形。切换显示层时保留当前时刻、角度和缩放。'):
 (layer==='muscle'?opts([['depth:all','完整肌群'],['depth:deep','深层肌群']],deepOnly?'depth:deep':'depth:all'):'')+
 title('突出显示')+'<div class="anatomyRegions">'+regionSet.map(n=>btn('highlight:'+n,regionNames()[n],highlight===n?'active':'')).join('')+'</div>'+
 small('点画面中的结构可高亮对应部位。再次点选或点击空白处取消。蓝色只标记所选区域，不表示发力大小或动作对错。'))+
 (hasStudio?'':rows(row('attribution','sheet','模型出处与许可','Écorché · BodyParts3D · Z-Anatomy')))+
 (layer!=='body'?primary('dismiss','回到动作'):'')]
}
function atlasCommand(k,v){
 switch(k){
 case 'model':case 'switchLayer':
  layer=v;highlight=0;deepOnly=false;s.part='';s.skeleton=false
  if(k==='switchLayer')openMenu('focusPanel',true);else closeMenu()
  break
 case 'depth':deepOnly=v==='deep';highlight=0;closeMenu();break
 case 'highlight':
  highlight=+v===highlight?0:+v
  if(layer==='muscle'&&highlight)deepOnly=false
  closeMenu();break
 default:return false
 }
 anatomyUI();dirty=true;return true
}
// Use exactly the animated triangles under the finger, including the moving limbs.
// The auxiliary pass renders a single pixel with region IDs instead of a material.
const hitMap=new T.WebGLRenderTarget(1,1,{minFilter:T.NearestFilter,magFilter:T.NearestFilter})
function pickRegion(e){
 const box=surf.getBoundingClientRect(), oldMask=cam.layers.mask
 const rgba=new Uint8Array(4)
 const list=s.overlay?[mine]:[mine,ref]
 const hidden=list.flatMap(p=>p.g.children.filter(x=>x!==p.model)).filter(o=>o.visible)
 for(const o of hidden)o.visible=false
 for(const puppet of list){
  puppet.uniforms.picking.value=1
 }
 const bg=world.background
 try{
  world.background=new T.Color(0)
  gl.setClearColor(0,1)
  cam.setViewOffset(box.width,box.height,e.clientX-box.left,e.clientY-box.top,1,1)
  gl.setRenderTarget(hitMap);renderActors(true)
  gl.readRenderTargetPixels(hitMap,0,0,1,1,rgba)
 }finally{
  gl.setRenderTarget(null);cam.clearViewOffset();cam.layers.mask=oldMask;world.background=bg
  for(const o of hidden)o.visible=true
  for(const puppet of list){
   puppet.uniforms.picking.value=0
  }
 }
 const key=rgba[0]
 highlight=highlight===key?0:key
 anatomyUI();dirty=true
}


function returnHost(route,index,time){
 if(host)window.parent.postMessage({type:'squat-room-return',route,index,time},location.origin)
}
function chooseClip(i){
 active=i
 atTime=current().low
 pickMetric=available(current())[0]||1
}
function playSelected(){
 const p=current()
 if(!p?.complete)return
 const keepView=live()||sequence()
 liveIndex=active;liveMetric=pickMetric
 mode('observed',clamp(atTime-p.start,0,p.end-p.start))
 if(!keepView)view(p.view==='侧面'?(p.side==='右'?'other':'side'):'front')
}
function sourceCommand(k,v){
 const p=current()
 switch(k){
 case 'tempoTry':{
 const clip=readClip()
 if(!clip?.tempo||!bilateral()||![0,25,50,75,100].includes(+v))break
 chooseClip(clip.i);liveIndex=clip.i;s.amount=+v
 mode('personalTempo');s.playing=!s.reduce;updateControls();break}
 case 'tempoOriginal':{
 const clip=readClip()
 if(clip&&host)returnHost('evidence',clip.i,clip.turn??clip.low)
 else if(clip)followClip(clip,true,clip.low)
 break}
 case 'openSample':{
   const clip=readClip()
   returnHost('sample',clip?.i,clip?sourceTime():undefined);break}
 case 'leaveRoom':returnHost();break
 case 'navigate':closeMenu(false);returnHost(v,v==='sample'?active:undefined,v==='sample'?atTime:undefined);break
 case 'original':case 'segmentCoach':
 returnHost(k==='original'?'evidence':'coach',active,atTime);break
 case 'originalCoach':if(readClip())returnHost('coach',readClip().i,sourceTime());break
 case 'segment':
 chooseClip(+v);openMenu('segment',stack.at(-1)==='segment');break
 case 'frameDetail':case 'liveDetail':{
 const clip=readClip()
 if(!clip)break
 chooseClip(clip.i);if(!sequence())pickMetric=liveMetric
 atTime=sourceTime()
 openMenu('segment');break}
 case 'playHere':playSelected();break
 case 'startFilm':{
 const q=runFor(p)?p:records().find(runFor)
 if(q)followClip(q,true,q.low)
 break}
 case 'selectedPair':followClip(p,false,atTime);break
 case 'filmSeek':{
 const q=records()[+v]
 if(runFor(q)===recording())followClip(q,sequence(),q.low)
 break}
 case 'fullRun':followClip(playingClip(),true,sourceTime());break
 case 'solo':{
 const q=loadedPose().clip
 if(q)followClip(q,false,sourceTime())
 break}
 case 'mark':updatePlot([p.start,p.low,p.end][+v]);break
 case 'metric':pickMetric=+v;openMenu('segment',true);break
 case 'obsPair':openPair('observedPair');if(recording()){s.synced=true;render()}break
 case 'compareReadings':{
 const first=records()[leftIndex],second=records()[rightIndex]
 if(!comparable(first,second)||leftIndex===rightIndex)break
 chooseClip(leftIndex)
 playSelected()
 peer=rightIndex
 openPair('measuredPair')
 break
 }
 case 'cross':{
 const l=live()&&!stack.length?playingClip():p
 if(l?.complete){
 leftIndex=l.i
 const q=records().find(r=>r.i!==l.i&&comparable(l,r))
 if(dual()&&l.i===liveIndex)rightIndex=peer
 else if(q)rightIndex=q.i
 }
 openMenu('cross');break}
 case 'readMeasured':{
 const clip=readClip();if(!clip)break
 const [d,u]=ticks(clip)
 answer='第 '+(clip.i+1)+' 段从 '+fmt(clip.start)+' 秒开始下降，'+fmt(clip.turn??clip.low)+(clip.tempo?' 秒到达测量侧膝屈曲峰值，':' 秒到达低位，')+fmt(clip.end)+' 秒回站。下降用时 '+fmt(d)+' 秒，起身用时 '+fmt(u)+' 秒。'
 openMenu('ai',true);break}
 default:return false
 }
 return true
}
async function connect(data){
 host=data.host||'';hasStudio=!!data.studio;embedded=!!data.embedded
 document.body.classList.toggle('in-app',hasStudio)
 document.body.classList.toggle('in-tab',embedded)
 if(embedded){s.t=1.65;render()}
 document.body.classList.toggle('dark',data.appearance==='dark'||(!data.appearance||data.appearance==='system')&&matchMedia('(prefers-color-scheme: dark)').matches)
 isPublic=!data.scope||data.sample
 if(host==='desk'&&!data.scope){failed=true;render();openMenu('reviewHub');return}
 try{
 reportData=data.scope||await sample()
 if(!records().length)throw Error('empty')
 chooseClip(reportData.index)
 if((startWithReplay||(host==='desk'&&runFor(current())?.spatial))&&runFor(current())){followClip(current(),true,current().low);return}
 if(host==='desk'){
 if(current().complete)playSelected()
 else {render();openMenu('segment')}
 }else {
 render()
 if(stack.at(-1)==='reviewHub')openMenu('reviewHub',true)
 }
 }catch(e){
 failed=true;reportData=null;render()
 if(stack.at(-1)==='reviewHub')openMenu('reviewHub',true)
 }
}
resize();render();requestAnimationFrame(tick)
if(parent!==window&&location.origin!=='null'){
 const receive=e=>{
 if(e.origin!==location.origin||e.source!==parent||e.data?.type!=='squat-room-open')return
 window.removeEventListener('message',receive);connect(e.data)
 }
 window.addEventListener('message',receive)
 window.addEventListener('message',event=>{
  if(!embedded||event.origin!==location.origin||event.source!==parent||event.data?.type!=='squat-room-visibility')return
  visible=!!event.data.active
  const mode=event.data.appearance
  document.body.classList.toggle('dark',mode==='dark'||mode==='system'&&matchMedia('(prefers-color-scheme: dark)').matches)
  if(visible)resize()
  if(visible&&event.data.startLesson){
    lesson();view('side');s.playing=true;updateControls()
  }
 })
 window.addEventListener('message',event=>{
  if(event.source!==parent||event.origin!==location.origin||event.data?.type!=='squat-room-update'||isPublic)return
  const next=event.data.scope
  if(!reportData||next?.segments?.length!==records().length||
     !records().every((p,i)=>p.person===next.segments[i].person && p.low===next.segments[i].low))return
  const t=sequence()?sourceTime():null
  if(sequence()&&!next.runs[next.segments[liveIndex].run]?.spatial)return
  reportData=next
  if(t!=null)s.t=clamp(t-startTime(),0,timing().end)
  tracedKey=null;render()
  toast('双侧分身已更新')
 })
 parent.postMessage({type:'squat-room-ready'},location.origin)
}else connect({})

}

// Both figures read the same immutable, source-timed skeleton. Only the
// simulation clock changes. Never multiply the ascent by the descent ratio.
export function tempoSource(clip,elapsed,descent){
 const t=Math.max(0,elapsed)
 return t<descent?clip.start+(clip.turn-clip.start)*t/descent:Math.min(clip.end,clip.turn+(t-descent))
}
