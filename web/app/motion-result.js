// Portable local replay: allow-listed skeleton outputs only, never request RGB.
export const RESULT_SCHEMA='skeleton-practice-result-v1';
export const RESULT_LIMIT=64*1024*1024;
const clone=v=>JSON.parse(JSON.stringify(v));
const fixed=(n,d=1)=>(Math.floor(n*10**d+.5)/10**d).toFixed(d);
function depthReading(d){const v=d.values_by_side,b=d.observed_bands;return `低位双膝屈曲${fixed(Math.min(v.left,v.right))}–${fixed(Math.max(v.left,v.right))}°（左${fixed(v.left)}°，右${fixed(v.right)}°）。邻近${d.evidence.length}帧：左${fixed(b.left.min)}–${fixed(b.left.max)}°，右${fixed(b.right.min)}–${fixed(b.right.max)}°。`;}
function validateFront(a){
 const expected=[];
 for(const w of a.low_windows){if(w.view!=='front')continue;
  const o=a.observations.find(o=>o.frame_id===w.anchor_frame_id&&o.source_seconds===w.anchor_seconds&&o.view==='front'&&!o.reason&&o.track_id===w.track_id);if(!o)continue;
  const values=Object.fromEntries(Object.entries(o.values).filter(([k])=>['heel_shoulder_ratio','left_foot_axis_deg','right_foot_axis_deg'].includes(k)));
  const facts=(a.foot_feedback.observed_facts||[]).filter(c=>c.evidence_frame_id===o.frame_id&&c.evidence_seconds===o.source_seconds&&(c.rule_id==='SQ-FOOT-WIDTH-001'&&Number.isFinite(values.heel_shoulder_ratio)||c.rule_id==='SQ-FOOT-HEADING-001'&&['left','right'].some(side=>Number.isFinite(values[side+'_foot_axis_deg']))));if(!facts.length)continue;
  const parts=[];if(Number.isFinite(values.heel_shoulder_ratio))parts.push('画面脚跟间距／肩宽：'+fixed(values.heel_shoulder_ratio,2)+'倍');
  for(const [side,label]of [['left','左'],['right','右']])if(Number.isFinite(values[side+'_foot_axis_deg']))parts.push(label+'脚轴投影'+fixed(values[side+'_foot_axis_deg'])+'°');
  expected.push({window_id:w.id,frame_id:o.frame_id,time:o.source_seconds,values,facts,measurement_text:parts.join('；')+'。',text:facts.map(c=>c.fact.split('；')[0].replace(/。$/,'')+'。').join(''),reference_ids:[...new Set(facts.flatMap(c=>c.reference_ids))],posture_verdict:null,physical_adjustment:null});
 }
 if(JSON.stringify(a.user_summary.front_reviews)!==JSON.stringify(expected))throw Error('正面分析与源时刻、原值或事实不一致。');
}
function validateDepthGoal(r,a){
  const f=a.depth_goal_feedback,g=f?.goal;
  const quantified=a.version==='squat-evidence-assessment-v8',classification=quantified||a.version==='squat-evidence-assessment-v7';
  const thresholds=t=>t?.shallow_max===90&&t.medium_max===110&&t.reference_deep_max===135;
  const profile=classification?f?.version==='squat-depth-goal-feedback-v2'&&f.library_version==='squat-angle-standards-20261116-v2'&&g?.id==='bodyweight_depth_classification_90_110'&&g.mode==='depth_classification_with_gentle_shallow_reminder'&&g.selection==='owner_depth_classification_request_20261116'&&thresholds(g.thresholds):f?.version==='squat-depth-goal-feedback-v1'&&f.library_version==='squat-angle-standards-20261116-v1'&&g?.id==='bodyweight_medium_deep_90_135'&&g.min===90&&g.max===135&&['project_profile_for_owner_selfweight_request_20261116','owner_selfweight_range_20261116'].includes(g.selection);
  if(!profile||f.quality_verified!==false||a.quality_verified!==false||g.unit!=='度'||g.straight_leg_degrees!==0||g.support_radius_seconds!==.1||!Array.isArray(f.results)||f.results.length>Math.min(a.low_windows.length,r.samples.length)||!Array.isArray(f.unavailable))throw Error('深度目标记录无效。');
  const texts={within_target:'按画面膝角，本次深度达到90°—135°练习目标，保持即可。',below_target:'下一次在脚跟贴地、身体稳定且舒适时适当蹲低，向90°—135°练习目标靠近。',above_target:'这次超出所选深度目标，下一次稍浅一些，在目标范围内起身。'};
  const classTexts={shallow:'这次下蹲较浅；如果舒适、脚跟贴地，可以再蹲低一点。',medium:'这次属于中等深蹲，保持当前深度即可。',deep:'这次属于较深下蹲，不必刻意继续加深。',at_least_medium:'本次已达到中等及以上深度，保持即可。'};
  if(classification&&Object.entries(classTexts).some(([k,v])=>g.sentences?.[k]!==v))throw Error('深度分类用语无效。');
  const classify=vs=>vs.every(v=>v<=90)?'shallow':vs.every(v=>v>90&&v<=110)?'medium':vs.every(v=>v>110)?'deep':vs.every(v=>v>90)?'at_least_medium':null;
  const ids=new Set();
  for(const d of f.results){
    if(r.metric_definitions.knee_flexion_deg?.definition!=='180减去膝内角投影'||r.metric_definitions.knee_flexion_deg?.unit!=='度')throw Error('深度目标测量定义不一致。');
    const w=a.low_windows.find(w=>w.id===d.window_id),s=r.samples.find(s=>s.frame_id===d.frame_id);
    if(!w||!s||ids.has(d.window_id)||w.view!=='side'||d.view!=='side'||s.view!=='side'||s.reason||w.anchor_frame_id!==d.frame_id||w.anchor_seconds!==d.time||s.source_seconds!==d.time||d.rule_id!=='SQ-DEPTH-GOAL-001'||(classification?!thresholds(d.thresholds)||'min' in d||'max' in d:d.min!==90||d.max!==135)||d.unit!=='度'||d.metric!=='knee_flexion_deg'||d.posture_verdict!==null||d.physical_angle_adjustment!==null||JSON.stringify(d.metric_definition)!==JSON.stringify(r.metric_definitions.knee_flexion_deg)||d.reference_ids?.length!==1||d.reference_ids[0]!=='REF-SQUAT-RANGE-001'||!a.references?.['REF-SQUAT-RANGE-001']?.url?.startsWith('https://ijspt.scholasticahq.com/'))throw Error('深度目标与源时刻或定义不一致。');
    ids.add(d.window_id);
    const near=r.samples.filter(x=>x.source_seconds>=w.start&&x.source_seconds<=w.end&&Math.abs(x.source_seconds-w.anchor_seconds)<=.1);
    if(!Array.isArray(d.evidence)||near.length<3||near.length!==d.evidence.length||near.some((x,i)=>x.frame_id!==d.evidence[i].frame_id||x.source_seconds!==d.evidence[i].time||x.reason||x.view!=='side'||x.track_id!==w.track_id||i&&x.source_seconds-near[i-1].source_seconds>.2))throw Error('深度目标的连续观测不一致。');
    const values=[];
    for(const side of ['left','right']){
      const list=[];for(const [i,x]of near.entries()){const m=x.side_measurements?.[side],v=m?.metrics?.knee_flexion_deg,j=m?.metrics?.knee_internal_deg;
        if(m?.reason||!Number.isFinite(v)||!Number.isFinite(j)||v<0||v>180||Math.abs(v+j-180)>.005||d.evidence[i][side]!==v)throw Error('深度目标的双侧原值不一致。');list.push(v);values.push(v);}
      if(classification){const c=classify(list),sc=c==='at_least_medium'?'medium_or_deep':c||'boundary_crossing';if(d.side_classes?.[side]!==sc)throw Error('深度分类的左右标签不一致。');}
      if(d.values_by_side?.[side]!==s.side_measurements?.[side]?.metrics?.knee_flexion_deg||d.observed_bands?.[side]?.min!==Math.min(...list)||d.observed_bands?.[side]?.max!==Math.max(...list))throw Error('深度目标的双侧范围不一致。');
    }
    const decision=classification?classify(values):values.every(v=>v>=90&&v<=135)?'within_target':values.every(v=>v<90)?'below_target':values.every(v=>v>135)?'above_target':null;
    if(!decision||d.decision!==decision||d.text!==(classification?classTexts:texts)[decision]||d.kind!==(classification?(decision==='shallow'?'adjustment':'positive'):(decision==='within_target'?'positive':'adjustment'))||classification&&(d.classification!==decision||d.beyond_reference_deep_band!==values.some(v=>v>135)))throw Error('深度目标结论与原值不一致。');
  }
  const u=a.user_summary;
  if(u.version!==(quantified?'squat-user-review-v5':classification?'squat-user-review-v4':'squat-user-review-v3')||!Array.isArray(u.practice_feedback)||u.practice_feedback.length!==f.results.length||f.results.length&&u.headline!==f.results.map(d=>(quantified?depthReading(d):'')+d.text).join('')||u.actions.length||u.body.length||a.corrections?.length!==0||a.foot_feedback.recommendations.length)throw Error('深度练习反馈结构无效。');
  if(quantified)validateFront(a);
  for(const [i,p]of u.practice_feedback.entries()){const d=f.results[i];if(quantified&&(p.measurement_text!==depthReading(d)||p.window_id!==d.window_id)||p.text!==d.text||p.time!==d.time||p.kind!==d.kind||p.rule_id!==d.rule_id)throw Error('深度练习语言与原依据不一致。');}
}
export async function digest(value){
  const bytes=typeof value==='string'?new TextEncoder().encode(value):value;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
}
// Older constant-rate exports occasionally included the last grid point
// rounded to the exclusive end. Only accept this one identifiable case.
function roundedLegacyEnd(f,p){
  const c=p.report.config, v=p.presentation, hz=c.analysis_hz;
  if(f!==p.frames.at(-1)||f.source_seconds!==v.end||c.source_rate_basis!=='constant'||
    v.end!==(c.analysis_range?.end??c.duration_seconds)||!Number.isFinite(hz)||hz<=0)return false;
  const start=c.analysis_range?.start??0;
  const nominal=start+Math.round((v.end-start)*hz)/hz;
  return nominal<v.end&&v.end-nominal<=.5e-6&&Math.round(nominal*1e6)/1e6===v.end;
}
function validateFrameClock(p,legacy){
  const v=p.presentation,samples=new Map(p.report.samples.map(s=>[s.frame_id,s]));
  let previous=-1;
  for(const f of p.frames){
    const s=samples.get(f.frame_id);
    if(!s||f.source_seconds!==s.source_seconds||!Number.isFinite(f.source_seconds)||
      f.source_seconds<previous+1e-8||f.source_seconds<v.start-1e-6||
      (f.source_seconds>=v.end&&!(legacy&&roundedLegacyEnd(f,p)))||
      f.jpeg!==null&&(typeof f.jpeg!=='string'||!/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(f.jpeg)||f.jpeg.length>4*1024*1024))
      throw Error('复盘骨架帧或源时间无效。');
    previous=f.source_seconds;
    samples.delete(f.frame_id);
  }
  if(samples.size||p.report.samples.length!==p.frames.length)throw Error('复盘帧编号重复或缺失。');
}
export async function packResult(slot,readSkeleton,review){
  if(!slot.report||!slot.frames.length)throw Error('尚无可保存的结果。');
  const report=clone(slot.report),frames=[];let bytes=JSON.stringify(report).length;
  for(const f of slot.frames){
    const jpeg=f.jpeg?await readSkeleton(f.jpeg):null;bytes+=jpeg?.length??0;
    if(bytes>RESULT_LIMIT)throw Error('复盘文件达到64MiB上限，请缩短分析片段。');
    frames.push({frame_id:f.sample.frame_id,source_seconds:f.source_seconds,jpeg});
  }
  const payload={report,review:clone(review),source_identity:clone(slot.sourceIdentity||report.cache_provenance&&{sha256:report.cache_provenance.source_sha256,method:'registered_source_sha256'}||{sha256:null,method:'unknown_legacy_source'}),
    inference:clone(slot.inference||{app_revision:report.app_revision,analysis_version:report.analysis_version,model_version:null,model_status:'not_recorded_in_legacy_result'}),
    presentation:{width:slot.canvas.width,height:slot.canvas.height,start:slot.resultOnly?slot.extent.start:slot.config.analysis_range?.start??frames[0].source_seconds,end:slot.resultOnly?slot.extent.end:report.result_lifecycle?.status&&report.result_lifecycle.status!=='completed'?Math.min(slot.config.analysis_range?.end??slot.video.duration,frames.at(-1).source_seconds+1/(slot.config.analysis_hz ?? Math.min(30,slot.config.source_fps))):slot.config.analysis_range?.end??slot.video.duration,source_clock:'absolute_seconds',frame_policy:'past_sample_max_age_0.21_seconds_no_interpolation',contains_source_pixels:false},frames};
  if(slot.originalReview)payload.original_review=clone(slot.originalReview);
  validateFrameClock(payload,slot.resultOnly===true);
  const result={schema:RESULT_SCHEMA,created_at:new Date().toISOString(),payload,sha256:await digest(JSON.stringify(payload))};
  if(new TextEncoder().encode(JSON.stringify(result)).length>RESULT_LIMIT)throw Error('复盘文件达到64MiB上限。');
  return result;
}
export async function unpackResult(text){
  if(new TextEncoder().encode(text).length>RESULT_LIMIT)throw Error('复盘文件超过64MiB上限。');
  let result;try{result=JSON.parse(text);}catch{throw Error('无法读取复盘文件。');}
  if(result.schema!==RESULT_SCHEMA)throw Error('不支持的复盘文件版本；分析摘要不能直接作为复盘文件。');
  const p=result.payload,r=p?.report,v=p?.presentation;
  if(result.sha256!==await digest(JSON.stringify(p)))throw Error('复盘文件校验失败，原结果保持。');
  if(!r?.config||!r.metric_definitions||!Array.isArray(r.samples)||!Array.isArray(r.events)||!Array.isArray(p.frames)||p.frames.length<1||p.frames.length>1800||p.frames.length!==r.samples.length)throw Error('复盘帧与报告不完整。');
    if('analysis_mode' in r.config||'analysis_hz' in r.config){
      const {analysis_mode:mode,analysis_hz:hz,source_fps:source}=r.config;
      if(!['full','quick'].includes(mode)||!Number.isFinite(source)||source<1||source>240||
        !Number.isFinite(hz)||hz<1||hz>Math.min(source,30))throw Error('复盘采样设置无效。');
    }
  if(!p.review||typeof p.review.version!=='string'||['facts','focus','limitations','checks','tips','phase_rows'].some(key=>!Array.isArray(p.review[key])))throw Error('复盘结论结构不完整，原结果保持。');
  if(!v||v.contains_source_pixels!==false||!Number.isFinite(v.start)||!Number.isFinite(v.end)||v.start<0||v.end<=v.start||v.end>60||!Number.isInteger(v.width)||!Number.isInteger(v.height)||v.width<1||v.height<1||v.width>1280||v.height>720)throw Error('复盘时间或画幅无效。');
  validateFrameClock(p,true);
  const a=r.squat_assessment;
  if(['squat-descriptive-assessment-v1','squat-evidence-assessment-v2','squat-evidence-assessment-v3','squat-evidence-assessment-v4','squat-evidence-assessment-v5','squat-evidence-assessment-v6','squat-evidence-assessment-v7','squat-evidence-assessment-v8'].includes(a?.version)){
    if(a.contains_source_pixels!==false||a.automatic_correctness_enabled!==false||a.numeric_prescriptions_enabled!==false||!Array.isArray(a.observations)||a.observations.length!==r.samples.length||!Array.isArray(a.low_windows)||!Array.isArray(a.items)||!a.definitions)throw Error('低位与双足分析结构无效。');
    const original=new Map(r.samples.map(s=>[s.frame_id,s]));
    for(const o of a.observations){const s=original.get(o.frame_id);if(!s||s.source_seconds!==o.source_seconds||s.view!==o.view||!o.values||Object.values(o.values).some(v=>!Number.isFinite(v)))throw Error('低位与双足分析源时间或数值不一致。');original.delete(o.frame_id);}
    if(original.size)throw Error('低位与双足分析帧不完整。');
    for(const w of a.low_windows){if(![w.start,w.end,w.anchor_seconds].every(Number.isFinite)||w.start>w.anchor_seconds||w.anchor_seconds>w.end||w.start<v.start-1e-6||w.end>=v.end||!Array.isArray(w.hold_candidates))throw Error('低位候选时间无效。');for(const h of w.hold_candidates)if(![h.start,h.end,h.observed_seconds].every(Number.isFinite)||h.start<w.start||h.end>w.end||h.end<h.start||Math.abs(h.end-h.start-h.observed_seconds)>1e-6)throw Error('停留候选时间无效。');}
    if(['squat-evidence-assessment-v2','squat-evidence-assessment-v3','squat-evidence-assessment-v4','squat-evidence-assessment-v5','squat-evidence-assessment-v6','squat-evidence-assessment-v7','squat-evidence-assessment-v8'].includes(a.version)){
      const tempoIds=new Set(a.low_windows.filter(w=>w.view==='side').map(w=>w.id));
      if(!a.reconciliation||!a.goal_feedback||!Array.isArray(a.goal_feedback.suggestions)||
         a.goal_feedback.suggestions.some(c=>!tempoIds.delete(c.window_id)))throw Error('动作边界与目标建议结构无效。');
      if(a.goal_feedback.suggestions.length&&(!a.coaching_goal||a.coaching_goal.id!=='controlled_descent_2s'||a.coaching_goal.target_seconds!==2||!['user','owner_confirmation_20261115'].includes(a.coaching_goal.selected_by)))throw Error('未选择练习目标，不能生成调整建议。');
      for(const s of a.goal_feedback.suggestions){const d=s.observed_descent_seconds;if(s.rule_id!=='SQ-TEMPO-001'||s.target_seconds!==2||s.posture_numeric_adjustment!==null||![s.start,s.end,d?.min,d?.max].every(Number.isFinite)||s.start<v.start-1e-6||s.end>=v.end||s.end<s.start||d.min<=0||d.max<d.min)throw Error('节奏建议与源时刻不一致。');}
    }
    if(['squat-evidence-assessment-v3','squat-evidence-assessment-v4','squat-evidence-assessment-v5','squat-evidence-assessment-v6','squat-evidence-assessment-v7','squat-evidence-assessment-v8'].includes(a.version)){
      const f=a.foot_feedback;if(!f||!['squat-front-foot-feedback-v1','squat-front-foot-feedback-v2'].includes(f.version)||f.automatic_posture_rating!==false||f.physical_stance_cm!==null||f.true_ground_foot_heading_deg!==null||f.human_correction_required!==false||!Array.isArray(f.recommendations)||f.recommendations.length>3||!f.catalog?.version)throw Error('脚位教学提示结构或范围无效。');
      const sampleMap=new Map(r.samples.map(s=>[s.frame_id,s]));for(const cue of f.recommendations){const s=sampleMap.get(cue.evidence_frame_id);if(!s||s.view!=='front'||s.source_seconds!==cue.evidence_seconds||cue.numeric_adjustment!==null||cue.posture_verdict!==null||![cue.evidence_start_seconds,cue.evidence_end_seconds].every(Number.isFinite)||cue.evidence_start_seconds>cue.evidence_seconds||cue.evidence_end_seconds<cue.evidence_seconds||cue.evidence_start_seconds<v.start-1e-6||cue.evidence_end_seconds>=v.end)throw Error('脚位提示与正面源时刻不一致。');}
    }
    if(['squat-evidence-assessment-v4','squat-evidence-assessment-v5','squat-evidence-assessment-v6','squat-evidence-assessment-v7','squat-evidence-assessment-v8'].includes(a.version)){
      const u=a.user_summary;if(!u||!['squat-user-review-v1','squat-user-review-v2','squat-user-review-v3','squat-user-review-v4','squat-user-review-v5'].includes(u.version)||typeof u.headline!=='string'||u.automatic_posture_rating!==false||!Array.isArray(u.actions)||u.actions.length>3||!Array.isArray(u.body)||!Array.isArray(u.unknown))throw Error('面向练习者的复盘说明结构无效。');
      if(a.version==='squat-evidence-assessment-v5'&&(u.version!=='squat-user-review-v2'||u.actions.length||u.body.length||a.corrections?.length!==0||a.foot_feedback.recommendations.length))throw Error('没有通过纠错证据门，不能附加调整建议。');
      const cues=[...(a.foot_feedback?.recommendations||[]),...(a.goal_feedback?.suggestions||[])];
      for(const action of u.actions){if(!cues.some(c=>c.rule_id===action.rule_id&&action.text===c.text&&action.time===(c.evidence_seconds??c.start)&&action.end===(c.evidence_end_seconds??c.end)))throw Error('练习建议与原依据不一致。');}
      for(const b of u.body)if(b.time!==null&&!r.samples.some(s=>s.view==='side'&&s.source_seconds===b.time))throw Error('身体提示与侧面源时间不一致。');
    }
  }
  if(['squat-evidence-assessment-v6','squat-evidence-assessment-v7','squat-evidence-assessment-v8'].includes(a?.version))validateDepthGoal(r,a);
  return result;
}
