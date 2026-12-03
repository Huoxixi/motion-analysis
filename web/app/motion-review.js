// Describe this observation, without normative angle ranges or pose diagnoses.
export const REVIEW_VERSION='squat-practice-review-v3';
export const reviewMetrics=[['knee_flexion_deg','膝屈曲投影'],['hip_internal_deg','肩—髋—膝代理内角'],['trunk_tilt_deg','躯干倾角投影']];
const finite=Number.isFinite;
function projectedBoundary(event,kind,samples,index){
  const ref=event.projection_boundaries?.[kind];
  if(!ref)return null;
  const a=index.get(ref.first_frame_id),b=index.get(ref.frame_id),c=index.get(ref.last_frame_id);
  const core=index.get(event[kind+'_frame_id']);
  if(!(a<=b && b<=c && a<c && (kind==='start'?b<core:b>core)))return null;
  if(samples[a].source_seconds!==ref.first_seconds || samples[b].source_seconds!==ref.source_seconds ||
     samples[c].source_seconds!==ref.last_seconds)return null;
  const chain=samples.slice(Math.min(a,core),Math.max(c,core)+1);
  const unknown=s=>s.view==null && s.reason==='view_uncertain';
  if(!chain.some(unknown)||!chain.every((s,i)=>{
    const n=s.squat_observation;
    const delta=i?s.source_seconds-chain[i-1].source_seconds:0;
    return (s.view==='front' && !s.reason || unknown(s)) && s.track_id===event.track_id &&
      n?.version==='squat-native-observation-v1' && !n.reason && n.track_id===event.track_id &&
      (!i||delta>0 && delta<=.200001) &&
      [5,6,11,12,13,14,15,16].every(j=>n.joint_eligibility?.[j]===true &&
        n.kpts_xy?.[j]?.length===2 && n.kpts_xy[j].every(v=>finite(v)&&v>0&&v<1));
  }))return null;
  return {time:ref.source_seconds,first:ref.first_seconds,last:ref.last_seconds};
}
export function frontProjectionEvidence(report){
  const observation=report?.squat_assessment?.front_projection_cycles;
  if(report?.config?.task!=='bodyweight_squat'||observation?.version!=='front-bilateral-projection-cycles-v1'||
     !Array.isArray(observation.events)||!(observation.front_samples>0))return null;
  const samples=report.samples||[],index=new Map(samples.map((s,i)=>[s.frame_id,i]));
  const events=observation.events.filter(e=>{
    if(e.kind!=='front_bilateral_squat_cycle_candidate'||e.view!=='front'||!Number.isInteger(e.track_id)||e.track_id<=0)return false;
    const positions=['start','peak','end'].map(k=>index.get(e[k+'_frame_id']));
    if(!(positions[0]<positions[1]&&positions[1]<positions[2]&&e.start<e.peak&&e.peak<e.end))return false;
    return positions.every((i,j)=>samples[i].source_seconds===e[['start','peak','end'][j]])&&
      samples.slice(positions[0],positions[2]+1).every(s=>s.view==='front'&&!s.reason&&s.track_id===e.track_id);
  });
  const boundaries=events.flatMap((e,i)=>['start','end'].flatMap(kind=>{
    const b=projectedBoundary(e,kind,samples,index);
    return b?[{...b,cycle:i+1,kind}]:[];
  }));
  return {events,boundaries,count:events.length||null,text:events.length?'正面上下往返 '+events.length+' 次':'正面上下往返待确认'};
}
export function phaseRows(report){
  const samples=report.samples||[],cycles=report.action_summary?.cycles||[];
  return cycles.flatMap(c=>[['descent','下降',c.start,c.peak],['low','低位候选锚点',c.peak,c.peak],['ascent','上升',c.peak,c.end]].flatMap(([phase,label,start,end])=>{
    // Peak belongs to its own anchor row. No fabricated dwell window or plateau.
    const subset=samples.filter(s=>phase==='low'?Math.abs(s.source_seconds-start)<1e-6:phase==='descent'?s.source_seconds>=start&&s.source_seconds<end:s.source_seconds>start&&s.source_seconds<=end);
    return ['left','right'].map(side=>({cycle:c.index,phase,label,side,start,end,
      sample_count:subset.length,selected_sides:[...new Set(subset.filter(s=>s.view==='side').map(s=>s.body_side).filter(Boolean))],
      metrics:Object.fromEntries(reviewMetrics.map(([key])=>{const values=subset.filter(s=>s.view==='side'&&!s.reason).map(s=>s.side_measurements?.[side]).filter(s=>s&&!s.reason).map(s=>s.metrics?.[key]).filter(finite);return [key,{count:values.length,missing:subset.length-values.length,first:values[0]??null,last:values.at(-1)??null,min:values.length?Math.min(...values):null,max:values.length?Math.max(...values):null}];}))}));
  }));
}
export function wristReturnEvidence(report){
  const evidence=report?.repetition_analysis?.bilateral_wrist_elbow_returns;
  if(report?.config?.task!=='lat_pulldown'||evidence?.version!=='bilateral-wrist-elbow-returns-v1'||!Array.isArray(evidence.events))return null;
  const rows=report.samples||[],samples=new Map(rows.map(row=>[row.frame_id,row]));
  const hz=report.config.analysis_hz||report.config.source_fps;
  const gap=Math.min(.2,1.75/Math.min(30,hz));
  const events=evidence.events.filter(event=>{
    if(!event||event.kind!=='bilateral_wrist_elbow_return'||!Number.isInteger(event.track_id)||!['left','right'].includes(event.reference_side))return false;
    const sides=['left','right'];
    const anchored=sides.every(side=>{
      const arm=event.arms?.[side];
      if(!arm||!(arm.start<arm.peak&&arm.peak<arm.end))return false;
      const anchors=['start','peak','end'].every(key=>{
        const frame=arm[key+'_frame_id'],row=samples.get(frame),m=row?.side_measurements?.[side];
        return row?.source_seconds===arm[key]&&row.track_id===event.track_id&&row.view===event.view&&
          (row.reason==null&&['front','side'].includes(row.view)||row.reason==='view_uncertain'&&row.view===null)&&
          !m?.reason&&m?.track_id===row.track_id&&finite(m.metrics?.wrist_torso_height_pct)&&finite(m.metrics?.elbow_flexion_deg)&&
          (side!==event.reference_side||(arm[key]===event[key]&&frame===event[key+'_frame_id']));
      });
      if(!anchors)return false;
      const [upper,lower,returned]=['start','peak','end'].map(key=>samples.get(arm[key+'_frame_id']).side_measurements[side].metrics);
      return lower.wrist_torso_height_pct<Math.min(upper.wrist_torso_height_pct,returned.wrist_torso_height_pct)&&
        lower.elbow_flexion_deg>Math.max(upper.elbow_flexion_deg,returned.elbow_flexion_deg);
    });
    if(!anchored||!finite(gap))return false;
    const start=Math.min(event.arms.left.start,event.arms.right.start),end=Math.max(event.arms.left.end,event.arms.right.end);
    let previous=null;
    return rows.filter(row=>row.source_seconds>=start&&row.source_seconds<=end).every(row=>{
      const continuous=previous===null||row.source_seconds>previous&&row.source_seconds-previous<=gap+1e-8;
      previous=row.source_seconds;
      return continuous&&row.track_id===event.track_id&&row.view===event.view&&
        (row.view===null?row.reason==='view_uncertain':!row.reason)&&sides.every(side=>{
          const arm=row.side_measurements?.[side];return !arm?.reason&&arm?.track_id===event.track_id&&
            finite(arm.metrics?.wrist_torso_height_pct)&&finite(arm.metrics?.elbow_flexion_deg);
        });
    });
  });
  const uncertain=events.filter(e=>e.view===null).length;
  return {events,text:events.length?`画面中双侧腕肘往返 ${events.length} 次${uncertain?`，其中 ${uncertain} 次机位待确认`:''}。`:''};
}

export function pulldownReviewMarkdown(report){
  const review=practiceReview(report),wrist=wristReturnEvidence(report);
  const lines=['# 高位下拉复盘',...review.facts.map(f=>f.text)];
  if(wrist?.events.length){
    lines.push('## 双侧腕肘往返的原片时间');
    for(const e of wrist.events){
      const view=({front:'正面',side:'侧面'})[e.view]||'机位待确认';
      lines.push(`- ${e.start.toFixed(3)}–${e.end.toFixed(3)} 秒，参考侧腕部转折在 ${e.peak.toFixed(3)} 秒，${view}。`);
    }
  }
  const low=report.repetition_analysis?.low_wrist_movements;
  if(Array.isArray(low)&&low.length){
    lines.push('## 低位腕肘活动的原片时间');
    for(const e of low.filter(e=>e&&finite(e.start)&&finite(e.peak)&&finite(e.end)&&e.start<e.peak&&e.peak<e.end)){
      lines.push(`- ${e.start.toFixed(3)}–${e.end.toFixed(3)} 秒，腕部转折在 ${e.peak.toFixed(3)} 秒。`);
    }
  }
  return lines.join('\n\n');
}
export function practiceReview(report){
  if(report.config?.task==='lat_pulldown'){
    const reps=report.repetition_analysis||{}, events=report.events||[];
    const best=events.filter(e=>e.status!=='incomplete').reduce((a,b)=>!a||b.wrist_travel_pct>a.wrist_travel_pct?b:a,null);
    const wrist=wristReturnEvidence(report),first=wrist?.events[0];
    return {version:wrist?'lat-pulldown-review-v2':'lat-pulldown-review-v1', facts:[{text:report.action_summary?.text||'高位下拉复盘',time:null},
      ...(reps.low_reach_only?[{text:`可回看 ${reps.low_wrist_movements?.length||0} 段低位腕肘活动。`,time:reps.low_wrist_movements?.[0]?.start??null}]:
        [{text:`长行程 ${reps.full??0} 次，短行程 ${reps.short??0} 次，边界待确认 ${reps.incomplete??0} 段。`,time:null}]),
      ...(first?[{text:wrist.text,time:first.peak}]:[])],
      focus:best?[{text:'回看本组画面行程最大的一次。',time:best.start}]:first?[{text:'回看双腕下移、肘部弯曲后返回的片段。',time:first.start}]:[],
      limitations:[],checks:[],tips:[],phase_rows:[],quality_verified:false,correction_judgment:false};
  }
  if(report.config?.task==='other'){
    const samples=report.samples||[],count=samples.filter(s=>Number.isInteger(s.track_id)).length;
    const first=samples.find(s=>Number.isInteger(s.track_id));
    return {version:'general-motion-review-v1',
      facts:[{text:`${count} / ${samples.length} 帧有目标人物观测。`,time:first?.source_seconds??null}],
      focus:first?[{text:'从首帧有效观测开始回看。',time:first.source_seconds}]:[],
      limitations:[],checks:[],tips:[],phase_rows:[],quality_verified:false,correction_judgment:false};
  }
  const samples=report.samples||[],side=samples.filter(s=>s.view==='side'),cycles=report.action_summary?.cycles||[];
  const measured=side.filter(s=>!s.reason&&finite(s.metrics?.knee_flexion_deg)).length;
  const selected=[...new Set(side.map(s=>s.body_side).filter(Boolean))];
  const checks=[`侧面膝测量 ${measured}/${side.length} 帧；全片 ${samples.length} 帧。`,
    `最终模型侧标记：${selected.map(s=>s==='left'?'左':'右').join('、')||'待确认'}。实际解剖同侧：${report.measurement_consistency?.anatomical_side_verified===true?'已核对':'待确认'}。`,
    '机位调平、人体侧面程度、严格平行深度及真实关节角：待确认。',
    '低位行是膝屈曲数值峰的候选锚点；真实最低、停顿及精确阶段：待确认。'];
  const tips=cycles.length?[
    {kind:'review',text:'先回看一次完整候选的下降、低位和上升，确认起止属于同一次动作。',time:cycles[0].start},
    {kind:'conditional',text:'若目标是观察动作节奏，可把本次下降与上升时长作为下次自我对照；当前时长不能判断快慢是否合适，也无需追赶参考节奏。',time:cycles[0].peak}
  ]:[{kind:'incomplete',text:'当前没有完整候选，先回看侧面动作和片尾；不要据此判定没做深蹲。后续练习若需完整节奏对照，画面应覆盖开始站立到结束站立。',time:side[0]?.source_seconds??samples[0]?.source_seconds??0}];
  if(measured<side.length)tips.push({kind:'missing',text:'部分侧面膝测量缺失。可回看缺测处；缺测不代表动作错误，不补画或插值角度。',time:side.find(s=>s.reason||!finite(s.metrics?.knee_flexion_deg))?.source_seconds??0});
  tips.push({kind:'pending',text:'更深下蹲、增加前倾、调整膝位或改变几度的姿势建议：依据不足，待确认；本报告不输出动作评分。',time:null});
  const missing=samples.filter(s=>s.reason||s.view==='side'&&!finite(s.metrics?.knee_flexion_deg));
  const completed=report.result_lifecycle?.status??'completed';
  const facts=[{kind:'fact',text:`本次保留 ${samples.length} 个采样观察；动作候选 ${report.candidate_cycles===null?'暂无法判断':cycles.length+' 次（需回看确认）'}${completed==='completed'?'':'；这是'+(completed==='stopped'?'停止':'失败')+'后保留的部分结果'}。候选是系统找到的可能动作片段，不是合格次数。`,time:samples[0]?.source_seconds??null}];
  const focus=cycles.length?[
    {kind:'fact',text:`第1次候选开始于 ${cycles[0].start.toFixed(3)} 秒，先核对是否从同一次动作开始。`,time:cycles[0].start},
    {kind:'fact',text:`膝屈曲测量最大的一帧在 ${cycles[0].peak.toFixed(3)} 秒；称为数值峰，不能据此认定真实最低或停顿。`,time:cycles[0].peak},
    {kind:'fact',text:`候选结束于 ${cycles[0].end.toFixed(3)} 秒，检查是否已回站。`,time:cycles[0].end}
  ]:[{kind:'fact',text:'未形成完整候选；先回看动作开始，再检查片尾是否回站。不能据此判断没有动作。',time:side[0]?.source_seconds??samples[0]?.source_seconds??null},
    {kind:'fact',text:'检查最后一个保留时刻；片尾之外没有观测依据。',time:samples.at(-1)?.source_seconds??null}];
  const projection=frontProjectionEvidence(report);
  const excludedStep=report.excluded_squat_events?.find(e=>e.reason==='observed_stepping' && finite(e.peak));
  if(excludedStep){
    facts.push({kind:'fact',text:'一脚迈出时，对侧膝保持伸直，髋部没有明显下降。这段迈步已从深蹲次数中排除。',time:excludedStep.peak});
  }
  if(projection){
    const first=projection.events[0];
    const sideCount=Number.isInteger(report.candidate_cycles)?report.candidate_cycles+' 次':'待确认';
    facts.unshift({kind:'fact',text:projection.text+'。侧面完整周期'+sideCount+'。',time:first?.peak??null});
    for(const b of projection.boundaries){
      const label=b.kind==='start'?'下蹲前':'起身后';
      facts.push({kind:'fact',text:`第 ${b.cycle} 次${label}，双腿投影在 ${b.first.toFixed(2)}–${b.last.toFixed(2)} 秒处于高位。这一段的机位曾短暂待确认。`,time:b.time});
    }
    if(first&&!cycles.length)focus[0]={kind:'fact',text:'回看正面第 1 次上下往返中髋部投影的转折帧。',time:first.peak};
  }
  const missingInCycle=cycles.length?missing.filter(s=>s.source_seconds>=cycles[0].start&&s.source_seconds<=cycles[0].end):missing;
  if(missingInCycle.length){focus.splice(2,1,{kind:'missing',text:'这次候选动作内有缺测或待确认，先回看第一处；该时刻不能判断，不代表动作做错。',time:missingInCycle[0].source_seconds});}
  if(missing.length)facts.push({kind:'missing',text:`${missing.length} 个采样未给出测量或判断${cycles.length&&!missingInCycle.length?'，均在第1次候选动作之外':''}；其余已有结果仍可回看。`,time:missing[0].source_seconds});
  const next=cycles.length?'若下次仍要观察节奏，保留从开始站立到结束站立的完整动作，再并列看各自下降和上升时长；不追赶参考节奏。':'若需完整节奏复盘，下次观察记录是否覆盖开始站立到结束站立；当前片段仍可回看。';
  return {version:REVIEW_VERSION,facts,focus:focus.slice(0,3),next_observation:next,
    limitations:[{unknown:'还没确认两份记录中的同一身体侧、机位和对应动作阶段',affects:'可以分别回看两侧原值和各自节奏；不能用两片角度差判定进步，也不能把模型左右差当成身体不平衡。'},
      {unknown:'二维画面尚不能确认真实关节角、下蹲深度和最低时刻',affects:'数值峰不等于真实最低点或停顿；不能据此要求蹲得更深、改膝位或增加前倾。仍可按源时间查看画面与本次用时。'}],
    checks,tips,phase_rows:phaseRows(report),quality_verified:false,correction_judgment:false,
    provenance:report.cache_provenance||{new_inference:true,app_revision:report.app_revision,analysis_version:report.analysis_version},
    reference_status:'现有三段参考仅两个来源族，严格平行、解剖同侧和真实角度未认证；不作为通用合格范围，也不强配角度。'};
}
export function practiceComparison(a,b){
  if(!a||!b)return {status:'awaiting',text:'添加第二段练习后，可并列查看候选次数、各自节奏和资格。'};
  if(a.config?.task!=='bodyweight_squat'||b.config?.task!=='bodyweight_squat')return {status:'unavailable',text:'本复盘流程当前只整合自重深蹲。'};
  const sameVersion=a.app_revision===b.app_revision&&a.analysis_version===b.analysis_version;
  const projections=[a,b].map(frontProjectionEvidence);
  if(projections.some(Boolean))return {status:'descriptive_only',
    text:'侧面完整周期：'+[a,b].map(r=>r.candidate_cycles??'待确认').join(' / ')+'。正面上下往返：'+projections.map(p=>p?.count??'待确认').join(' / ')+'。两组可分别回看。',
    rows:[a,b].map((r,i)=>({clip:i?'对比练习':'本次练习',cycles:r.candidate_cycles,front_projection_cycles:projections[i]?.count??null,tempo:r.action_summary?.tempo??null}))};
  return {status:'descriptive_only',text:`两段各自候选 ${a.candidate_cycles??'待确认'} / ${b.candidate_cycles??'待确认'} 次。${sameVersion?'分析版本一致。':'分析版本不同。'}实际同侧、机位和阶段对应仍需确认；当前按源时间播放，未做阶段配准，不计算跨片角差或改善分数。`,
    rows:[a,b].map((r,i)=>({clip:i?'对比练习':'本次练习',cycles:r.candidate_cycles,tempo:r.action_summary?.tempo??null}))};
}
