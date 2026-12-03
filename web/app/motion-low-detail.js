// Inspect existing low frames. Uniform display transforms never alter angles.
const EDGES=[[5,6],[5,7],[7,9],[6,8],[8,10],[5,11],[6,12],[11,12],[11,13],[13,15],[12,14],[14,16]];
const BODY=Array.from({length:12},(_,i)=>i+5);
const LEG={left:[11,13,15],right:[12,14,16]};
export function observedPoint(p,i){
 const q=p?.native_points?.[i];return p?.joint_eligibility?.[i]===true&&p.width>0&&p.height>0&&q?.length===2&&q.every(v=>Number.isFinite(v)&&v>0&&v<1)?[q[0]*p.width,q[1]*p.height]:null;
}
export function internalAngle(a,b,c){
 if(!a||!b||!c)return null;const u=[a[0]-b[0],a[1]-b[1]],v=[c[0]-b[0],c[1]-b[1]],d=Math.hypot(...u)*Math.hypot(...v);
 return d>1e-8?Math.acos(Math.max(-1,Math.min(1,(u[0]*v[0]+u[1]*v[1])/d)))*180/Math.PI:null;
}
export function angleReadings(p){
 const side=p?.evaluation?.reference_leg||p?.action?.side||p?.side||'right',left=side==='left';
 const angle=ids=>{const q=ids.map(i=>observedPoint(p,i));if(q.some(v=>!v)||Math.min(Math.hypot(q[0][0]-q[1][0],q[0][1]-q[1][1]),Math.hypot(q[2][0]-q[1][0],q[2][1]-q[1][1]))<Math.max(2,p.height*.02))return null;return internalAngle(...q);};
 const knee=angle(LEG[side]||LEG.right);
 if(p?.view!=='side')return [{id:'knee',label:'膝部投影角',value:knee,side}];
 return [{id:'knee',label:'膝内角',value:knee,side},{id:'hip',label:'髋部夹角',value:angle(left?[5,11,13]:[6,12,14]),side},
  {id:'flexion',label:'膝屈曲角',value:Number.isFinite(knee)?180-knee:null,side}];
}
export function normalizedPair(reference,own,width=320,height=320){
 const poses=[reference,own],common=BODY.filter(i=>poses.every(p=>observedPoint(p,i)));
 if(common.length<4)return null;
 const shapes=poses.map(p=>{const points=common.map(i=>observedPoint(p,i)),xs=points.map(q=>q[0]),ys=points.map(q=>q[1]);return {p,span:Math.max(...ys)-Math.min(...ys),cx:(Math.min(...xs)+Math.max(...xs))/2,cy:(Math.min(...ys)+Math.max(...ys))/2};});
 if(shapes.some(s=>s.span<8))return null;
 // Equal height of the SAME common body-joint set, with one scalar per body.
 // One shared target is shortened if either skeleton would exceed the width.
 const target=Math.min(height-44,...shapes.map(s=>(width-44)*s.span/Math.max(1,...common.map(i=>Math.abs(observedPoint(s.p,i)[0]-s.cx)*2))));
 return shapes.map(s=>({points:BODY.map(i=>{const q=observedPoint(s.p,i);return q?[(q[0]-s.cx)*target/s.span+width/2,(q[1]-s.cy)*target/s.span+height/2]:null;}),scale:target/s.span,common,target}));
}
export function conditionalGap(own,reference,compatible=false){
 const a=own?.evaluation||{},b=reference?.evaluation||reference||{},og=a.joint_geometry,rg=b.joint_geometry||b.geometry;
 if(own?.view!=='side'||reference?.view!=='side'||!compatible||a.ground?.status!=='confirmed'||b.ground?.status!=='confirmed'||!og?.conventional_side_geometry||!rg?.conventional_side_geometry)return null;
 if(![og.thigh_above_parallel_deg,rg.thigh_above_parallel_deg,og.knee_internal_deg,rg.knee_internal_deg].every(Number.isFinite))return null;
 return {depth:og.thigh_above_parallel_deg-rg.thigh_above_parallel_deg,knee:Math.abs(og.thigh_above_parallel_deg-rg.thigh_above_parallel_deg)<=8?og.knee_internal_deg-rg.knee_internal_deg:null};
}
export function readingExplanation(id,view){
 if(view==='front')return '这是正面看到的夹角。膝盖有没有向内收，要看整段移动轨迹。';
 return {knee:'站直约180°。数值越小，膝盖弯得越多。',hip:'肩—髋—膝的夹角，表示躯干与大腿折叠了多少。数值越小，两者越靠近。',flexion:'从站直算起弯了多少度，等于180°减去膝内角。它与膝内角是同一次测量。'}[id]||'';
}
export function lowInterpretation(own,reference,compatible=false){
 if(own?.view!=='side')return '正面主要看膝盖是否沿鞋头方向走；下蹲深度由侧面判断。';
 const knee=angleReadings(own)[0]?.value;
 if(!Number.isFinite(knee))return '本次髋、膝或踝有缺测，膝盖弯曲幅度暂时读不出来。下一遍让这三个部位一起入镜。';
 const ref=reference?.view==='side'?angleReadings(reference)[0]?.value:null;
 const gap=conditionalGap(own,reference,compatible);
 if(gap&&Math.abs(gap.depth)>8)return `本次大腿比参考${gap.depth>0?'高':'低'}约${Math.abs(gap.depth).toFixed(1)}°，两次蹲到的深度不同。`;
 if(gap&&Number.isFinite(gap.knee))return `两次大腿倾角相差${Math.abs(gap.depth).toFixed(1)}°。在这个相近深度，本次膝盖比参考${gap.knee>=0?'少':'多'}弯约${Math.abs(gap.knee).toFixed(1)}°。膝角也受身材和站距影响，练习时保持目标深度，无须把这个差值压到0°。`;
 return `本次膝盖从站直算起弯了约${(180-knee).toFixed(1)}°${Number.isFinite(ref)?`，参考弯了约${(180-ref).toFixed(1)}°`:'（站直为0°）'}。膝角随身材和站距变化，两段的弯曲角可分别回看。`;
}
const degree=v=>Number.isFinite(v)?v.toFixed(1)+'°':'—';
function add(parent,tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;parent.append(e);return e;}

export function createLowDetail({measure,seekEvidence,changeView}){
 const dialog=document.createElement('dialog');dialog.id='motion-low-detail';dialog.className='motion-low-detail';dialog.setAttribute('aria-labelledby','low-detail-title');
 dialog.innerHTML=`
 <header class="low-detail-heading">
   <div><h2 id="low-detail-title">动作详情</h2><p id="low-times"></p></div>
   <form method="dialog"><button autofocus aria-label="关闭低位详解"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></form>
 </header>
 <div class="low-detail-content">
   <section class="low-evidence" aria-labelledby="low-evidence-title">
     <h3 id="low-evidence-title">低位骨架</h3>
     <div class="low-display-options">
       <label>显示<select id="low-layout"><option value="pair">并排对照</option><option value="overlay">叠在一起</option></select></label>
       <span><i class="reference-key"></i>参考 <i class="own-key"></i>本次练习</span>
     </div>
     <div id="low-figures">
       <figure><figcaption>参考动作</figcaption><canvas width="400" height="360" aria-label="参考低位等比骨架"></canvas></figure>
       <figure><figcaption>本次练习</figcaption><canvas width="400" height="360" aria-label="本次低位等比骨架"></canvas></figure>
     </div>
     <p id="low-size-note"></p>
     <h3>角度读数</h3>
     <p id="low-angle-note"></p>
     <table>
       <thead><tr><th scope="col">项目</th><th scope="col">参考</th><th scope="col">本次练习</th></tr></thead>
       <tbody id="low-angle-rows"></tbody>
     </table>
     <label id="low-compatible-label"><input type="checkbox" id="low-compatible">两段侧面机位相近，低位阶段相同</label>
     <p id="low-gap"></p>
     <details><summary>这三个角度分别说明什么</summary><div id="low-reading-help"></div></details>
     <button type="button" id="low-measure">测量与局部回看</button>
   </section>
   <div class="low-review-notes">
     <div id="low-topics"></div>
     <div id="low-other-view"></div>
     <h3 id="low-case-heading">低位补充观察</h3>
     <ul id="low-cases"></ul>
     <details>
       <summary>读数与判断依据</summary>
       <p>骨架来自两段各自的低位观测。显示只作等比例缩放与平移，保留原始角度和身材比例；缺测部位留空。膝内角站直约180°，屈曲角＝180°－膝内角。数值是画面骨架的角度估计，真实三维角度需要另外标定；8°是当前比较设置。</p>
       <p>深度以确认后的地面方向和大腿倾角联合观察；相近深度再看前倾。脚向与站距结合个人条件，略向外本身不判错。这组关节点描述髋膝屈伸；脚掌受力需要受力信息，腰背弯曲需要脊柱形状信息。</p>
       <p><a href="https://www.acefitness.org/resources/everyone/exercise-library/135/bodyweight-squat/" target="_blank" rel="noopener noreferrer">ACE 深蹲教学</a> · <a href="https://doi.org/10.1186/s13102-018-0103-7" target="_blank" rel="noopener noreferrer">站距与脚向研究</a></p>
     </details>
   </div>
 </div>`;
 document.body.append(dialog);const q=id=>dialog.querySelector('#low-'+id),figures=[...dialog.querySelectorAll('figure')],canvases=figures.map(f=>f.querySelector('canvas'));
 let own=null,reference=null,items=[];
 function draw(){
  const normalized=reference?normalizedPair(reference,own,400,360):null,overlay=q('layout').value==='overlay';figures[1].hidden=overlay;
  const theme=getComputedStyle(dialog),color=name=>theme.getPropertyValue(name).trim();
  const colors=[color('--low-reference'),color('--low-own')],background=color('--black'),caption=color('--low-media-ink');
  canvases.forEach(c=>{const ctx=c.getContext('2d');ctx.clearRect(0,0,c.width,c.height);ctx.fillStyle=background;ctx.fillRect(0,0,c.width,c.height);});
  const pair=normalized||[reference,own].map(p=>p?normalizedPair(p,p,400,360)?.[0]:null);
  pair.forEach((shape,j)=>{const c=canvases[overlay?0:j],ctx=c.getContext('2d');if(!shape){ctx.fillStyle=caption;ctx.font='14px sans-serif';ctx.textAlign='center';ctx.fillText(j?'本次骨架点待补齐':'添加同视角参考可对照',200,180);return;}
   const pt=i=>shape.points[i-5];ctx.strokeStyle=ctx.fillStyle=colors[j];ctx.lineWidth=3;ctx.lineCap='round';ctx.globalAlpha=overlay?.8:1;
   for(const [a,b]of EDGES){if(!pt(a)||!pt(b))continue;ctx.beginPath();ctx.moveTo(...pt(a));ctx.lineTo(...pt(b));ctx.stroke();}
   for(const p of shape.points.filter(Boolean)){ctx.beginPath();ctx.arc(...p,3.5,0,Math.PI*2);ctx.fill();}ctx.globalAlpha=1;
  });
  q('size-note').textContent=normalized?'已按两边共同可见身体关节的高度对齐大小，保留各自比例。':'各自显示现有可见关节。共同关节补齐后可对齐大小。';
  figures[0].querySelector('figcaption').textContent=overlay?'参考＋本次练习':'参考动作';
 }
 function readings(){
  const ownRows=angleReadings(own),refRows=reference?angleReadings(reference):[];q('angle-rows').replaceChildren();
  for(const r of ownRows){const tr=add(q('angle-rows'),'tr');const th=add(tr,'th',r.label);th.scope='row';add(tr,'td',degree(refRows.find(d=>d.id===r.id)?.value));add(tr,'td',degree(r.value));}
  const a=own?.evaluation?.reference_leg||own?.action?.side||'right',b=reference?.evaluation?.reference_leg||reference?.side||reference?.action?.side||'right';
  q('angle-note').textContent=own.view==='front'?'正面显示画面中的膝部夹角。':`站直时膝内角约180°，越小表示弯得越多。参考${b==='left'?'左':'右'}腿，本次${a==='left'?'左':'右'}腿（按模型标记）。`;
  q('compatible-label').hidden=!conditionalGap(own,reference,true);
  q('gap').textContent=lowInterpretation(own,reference,q('compatible').checked);
  q('reading-help').parentElement.querySelector('summary').textContent=own.view==='side'?'这三个角度分别说明什么':'这个角度说明什么';
  q('reading-help').replaceChildren();for(const r of ownRows){const p=add(q('reading-help'),'p');add(p,'strong',r.label+'：');p.append(readingExplanation(r.id,own.view));}
 }
 function open(p,r,cases=[],poses=[],topicId=null){own=p;reference=r?.analysis?{...r.analysis,view:r.view}:r?.pose||null;items=cases;q('layout').value='pair';q('compatible').checked=false;
  q('times').textContent=`参考 ${reference?reference.time.toFixed(2):'—'} 秒 · 本次 ${own.time.toFixed(2)} 秒 · ${own.view==='side'?'侧面':'正面'}`;
  const sections=q('topics'),other=q('other-view');sections.replaceChildren();other.replaceChildren();
  const topics=p.evaluation?.topics||[];
  // The active finding comes first. Keep the rest of this action available.
  const chosen=topics.find(t=>t.id===topicId);
  for(const t of chosen?[chosen,...topics.filter(t=>t!==chosen)]:topics){
    const group=add(sections,'section','');add(group,'h3',t.group+' · '+t.label);
    add(group,'strong',t.advice);add(group,'p',t.basis);
    for(const line of t.details)add(group,'p',line);
    if(Number.isFinite(t.time)){
      const jump=add(group,'button',`回看 ${t.time.toFixed(2)} 秒`);
      jump.onclick=()=>{dialog.close();seekEvidence(t.time,t);};
    }
  }
  if(topics.length){
    const opposite=p.view==='front'?'侧面':'正面';
    const i=poses.findIndex(a=>a.view===(p.view==='front'?'side':'front'));
    if(i>=0){const b=add(other,'button',`看动作 ${i+1} 的${opposite}分析`);b.onclick=()=>{dialog.close();changeView(i);};}
    else add(other,'p',p.view==='front'?'补一段侧面，就能看膝盖与脚尖、大腿与地面的关系。':'补一段正面，就能看脚尖朝向、站距和双膝走向。');
  }
  q('case-heading').hidden=topics.length>0;q('cases').hidden=topics.length>0;
  q('cases').replaceChildren();for(const item of items){const li=add(q('cases'),'li');li.dataset.status=item.status;const label={positive:'做得好',attention:'需要改进',observation:'测到的表现',check:'拍摄需补充'}[item.status]||'测到的表现';add(li,'strong',`${label}：${item.text}`);if(Number.isFinite(item.time)){
    const jump=add(li,'button',`回看 ${item.time.toFixed(2)} 秒`);
    jump.onclick=()=>{dialog.close();seekEvidence(item.time,item);};
  }add(li,'p',item.cue);}
  if(!items.length)add(q('cases'),'li',lowInterpretation(own,null));readings();draw();if(!dialog.open)dialog.showModal();
 }
 q('layout').onchange=draw;q('compatible').onchange=readings;q('measure').onclick=()=>{dialog.close();measure(own);};
 return {open,close:()=>{if(dialog.open)dialog.close();}};
}
