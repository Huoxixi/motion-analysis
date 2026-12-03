// Timing and matching are independent of measurement or correctness rules.
export const viewLabel=view=>({front:'正面',side:'侧面'})[view]||'待识别视角';
export function matchingReferences(items,task,view){
 return ['front','side'].includes(view)?items.filter(d=>d.available&&d.retired!==true&&d.task===task&&d.view===view&&d.overlay_url&&validAction(d)):[];
}
export function validAction(a){return [a?.start,a?.bottom??a?.low,a?.end].every(Number.isFinite)&&a.start<(a.bottom??a.low)&&(a.bottom??a.low)<a.end;}
export function phaseTime(t,from,to){
 if(!validAction(from)||!validAction(to))return null;
 const low=from.bottom??from.low,target=to.bottom??to.low;
 return t<=low?to.start+Math.max(0,Math.min(1,(t-from.start)/(low-from.start)))*(target-to.start):target+Math.max(0,Math.min(1,(t-low)/(from.end-low)))*(to.end-target);
}
export function priorityIndex(poses){
 const i=poses.findIndex(p=>p.evaluation?.coaching?.items?.some(d=>d.status==='attention'));
 return i>=0?i:Math.max(0,poses.findIndex(p=>p.action?.complete));
}
// Present the selected coaching rule. Its measurements, priority and source
// time stay the same in the card, playback and detailed review.
function cardCopy(p,item){
 const e=p.evaluation,rule=item?.rule_id;
 const side=({left:'左',right:'右'})[e?.reference_leg]||'';
 const complete=e?.complete_observed??p.action?.complete;
 if(rule==='TEMPO-SELECTED'){
   const advice={attention:'下一遍放慢下蹲速度，边蹲边数两秒。',positive:'这次下降节奏合适，下一遍保持。',observation:'想贴近两秒目标，下一遍可以稍快一些。'};
   return {advice:advice[item.status]||item.cue,basis:item.text};
 }
 if(p.view==='front'){
   if(item?.metric==='knee_path_peak'&&Number.isFinite(item.value)){
     const direction=item.value>=0?'向内':'向外';
     const basis=`从这段起点算，${side}膝相对同侧脚踝最多横移了起始肩宽的 ${Math.abs(item.value).toFixed(1)}%。`;
     if(e.front_path?.scale_sensitive)return {advice:'下一遍固定正面机位，再看膝盖的走向。',basis:'这段画面里的肩宽变化较大，会影响横移读数。'};
     if(rule==='FRONT-STEADY')return {advice:`${side}膝横向移动很小，下一遍保持这个动作。`,basis};
     const advice=rule==='FRONT-VARIABLE'?`下一遍沿用原站姿，留意${side}膝下蹲时来回移动的幅度。`:`下一遍沿用原站姿，留意${side}膝是否还会${direction}移动。`;
     return {advice,basis};
   }
   if(rule==='FOOT-INWARD'||rule==='FOOT-OUTWARD')return {advice:'下蹲时让膝盖顺着鞋头方向弯。',basis:item.text+'。'};
   if(!item||rule==='FRONT-CAPTURE')return {advice:'下一遍从站直开始拍，让膝盖和鞋头都入镜。',basis:'这一段缺少连续的膝踝位置。'};
 }
 if(p.view==='side'){
   const g=e?.joint_geometry;
   if(e?.ground?.status==='confirmed'&&g?.conventional_side_geometry&&Number.isFinite(g.thigh_above_parallel_deg)){
     const tilt=g.thigh_above_parallel_deg;
     const basis=tilt===0?'低位时大腿与地面平行。':`低位时大腿${tilt>0?'高于':'低于'}平行位置约 ${Math.abs(tilt).toFixed(1)}°。`;
     switch(rule){
       case 'SIDE-ABOVE': return {advice:'按平行目标，下一遍可以再蹲低一点。',basis:basis+'本次目标是蹲到接近平行。'};
       case 'SIDE-BELOW': return {advice:'想停在平行附近，下一遍可以稍早起身。',basis};
       case 'SIDE-PARALLEL': return {advice:'这次蹲到了平行目标，下一遍保持这个幅度。',basis};
       case 'SIDE-BOUNDARY': return {advice:'下一遍先保持这个深度。',basis:basis+'地面线稍有变化就可能改变判断。'};
       default: return {advice:complete?'保持这个幅度，平稳站起。':'下一遍从站直拍到重新站起。',basis};
     }
   }
   const knee=e?.angle?.internal_value;
   if(Number.isFinite(knee)){
     const reading=`低位时${side}膝弯曲约 ${Math.round(180-knee)}°`;
     if(e.depth_goal==='parallel'){
       if(e.ground?.status==='confirmed')return {advice:'下一遍正对侧面拍清髋、膝和脚踝。',basis:reading+'，这帧的腿部位置还不足以判断平行深度。'};
       return {advice:'这段看不准大腿是否平行。',
         basis:reading+'，判断大腿是否平行还需要原视频中的地面。'};
     }
     return complete?{advice:'保持这个幅度，平稳站起。',basis:`${reading}，随后回到了站姿。`}:
       {advice:'下一遍从站直开始拍，一直拍到重新站起。',basis:`${reading}，动作的开头或结尾还没看清。`};
   }
   if(!item||rule==='SIDE-CAPTURE')return {advice:'下一遍从侧面拍全髋、膝和脚踝。',basis:'这段的关节点不足以测出膝盖弯了多少。'};
 }
 return {advice:item?.cue||'下一遍从站立到起身拍全动作。',basis:item?.text||'这段缺少可用的动作读数。'};
}
export function quickFinding(p,topicId=null){
 const items=p.evaluation?.coaching?.items||[],first=items[0];
 const topics=p.evaluation?.topics||[];
 if(topics.length){
   const preferred=first?.rule_id==='TEMPO-SELECTED'?'tempo':p.evaluation.depth_goal==='parallel'?'depth':p.view==='front'?'heading':'tempo';
   const t=topics.find(t=>t.id===topicId)||topics.find(t=>t.id===preferred&&Number.isFinite(t.time))||topics.find(t=>Number.isFinite(t.time))||topics[0];
   return {advice:t.advice,basis:t.basis,time:t.time,topic:t,items,status:first?.status||'observation',
     evidence:Number.isFinite(t.time)?`${t.label} · ${t.time.toFixed(2)} 秒`:''};
 }
 const time=Number.isFinite(first?.time)?first.time:p.time;
 return {...cardCopy(p,first),time,items,status:first?.status||'check',
   evidence:`${viewLabel(p.view)} · ${time===p.time?'低位':'关注'} ${Number.isFinite(time)?time.toFixed(2):'—'} 秒`};
}

function compareTopic(current,previous,id){
 const poses=[current,previous],topics=poses.map(p=>p.evaluation.topics.find(t=>t.id===id));
 if(!topics.every(t=>Number.isFinite(t?.time)))return null;
 const values=topics.map(t=>t.values),pair=(title,key,format,low=false)=>{
   const v=values.map(key);
   if(!v.every(Number.isFinite))return null;
   const times=low?poses.map(p=>p.time):topics.map(t=>t.time);
   return title+' · '+v.map((n,i)=>(i?'上次':'本次')+' '+times[i].toFixed(2)+' 秒，'+format(n)).join('；')+'。';
 };
 if(id==='stance')return pair('两脚跟间距',v=>v.heel_shoulder_ratio,n=>n.toFixed(2)+' 倍肩宽');
 if(id==='heading'){
   const sides=['left','right'].filter(s=>values.every(v=>['内侧','外侧'].includes(v[s])));
   return sides.map(s=>(s==='left'?'左':'右')+'脚鞋头相对脚跟，本次在'+values[0][s]+'，上次在'+values[1][s]+'。').join(' ')||null;
 }
 if(id==='toe_travel')return pair('低位膝盖相对同侧趾尖',v=>v.at_low,n=>'在趾尖'+(n>=0?'前方':'后方')+' '+Math.abs(n).toFixed(2)+' 个脚长',true);
 if(id==='depth')return pair('低位大腿相对所标地面',v=>v.thigh_ground_deg,n=>(n>0?'+':'')+n.toFixed(1)+'°',true);
 if(id==='tempo')return ['下蹲','起身'].map(k=>pair(k+'用时',v=>v[k]?.seconds,n=>n.toFixed(2)+' 秒')).filter(Boolean).join(' ')||null;
 if(id==='knees'){
   const side=topics[0].measured_side,name=side==='left'?'左':'右';
   if(!['left','right'].includes(side))return null;
   return ['下蹲','起身'].map(k=>{
     const legs=values.map(v=>v[k]?.[side]);if(!legs.every(v=>Number.isFinite(v?.out)))return '';
     return k+'时'+name+'膝向外移动最多时，'+legs.map((v,i)=>(i?'上次':'本次')+' '+v.out_time.toFixed(2)+' 秒为起始肩宽的 '+v.out.toFixed(1)+'%').join('，')+'。';
   }).filter(Boolean).join(' ')||null;
 }
 return null;
}
export function retestReading(current,previous,topicId=null){
 const a=current?.evaluation,b=previous?.evaluation;
 if(!a||!b||current.view!==previous.view)return null;
 if(topicId&&a.topics&&b.topics&&(current.view==='front'||a.reference_leg&&a.reference_leg===b.reference_leg))return compareTopic(current,previous,topicId);
 if(topicId||!['left','right'].includes(a.reference_leg)||a.reference_leg!==b.reference_leg)return null;
 const side=a.reference_leg==='left'?'左':'右';
 const label=(name,time,value)=>`${name} ${time.toFixed(2)} 秒 · ${value}`;
 if(current.view==='front'){
   const paths=[a.front_path,b.front_path];
   if(!paths.every(p=>p?.continuous&&!p.scale_sensitive))return null;
   const values=paths.map(p=>Math.max(Math.abs(p.inward.value),Math.abs(p.outward.value)).toFixed(1)+'%');
   const times=paths.map(p=>(Math.abs(p.inward.value)>Math.abs(p.outward.value)?p.inward:p.outward).time);
   return `${side}膝相对同侧踝的最大横向变化（各次起始肩宽） · ${label('本次',times[0],values[0])}，${label('上次',times[1],values[1])}。`;
 }
 const ground=[a,b].every(e=>e.ground?.status==='confirmed'&&e.joint_geometry?.conventional_side_geometry);
 const values=[a,b].map(e=>ground?e.joint_geometry.thigh_above_parallel_deg:e.angle?.internal_value);
 if(!values.every(Number.isFinite))return null;
 return `${side}侧低位${ground?'大腿相对地面倾角':'膝内角'} · ${label('本次',current.time,values[0].toFixed(1)+'°')}，${label('上次',previous.time,values[1].toFixed(1)+'°')}。`;
}
