// A bounded view of actual low-position evidence. No new measurement formula.
export const REVIEW_SCHEMA='squat-low-review-v1';
export const MAX_REVIEW_BYTES=16*1024*1024;
export const MAX_REVIEW_POSES=150;
export const REPORT_STEPS=['overview','action','evidence','teaching','comparison','summary'];
export function reportNext(step,poseIndex,total){
 if(step==='summary'&&poseIndex+1<total)return {step:'action',index:poseIndex+1};
 return {step:REPORT_STEPS[Math.min(REPORT_STEPS.length-1,REPORT_STEPS.indexOf(step)+1)],index:poseIndex};
}
export function sameReviewChannel(event,{origin,source,token}){
  return typeof token==='string'&&token.length>=16&&event.origin===origin&&event.source===source&&event.data?.token===token;
}
export function currentReviewDelivery(ticket,current,target,actual){return ticket===current&&target===actual&&!!target&&!target.closed;}
export function matchesOriginalReply(data,pending,generation,pose){
  return !!pending&&data.request_id===pending.request_id&&data.generation===generation&&pending.generation===generation&&data.frame_id===pose?.frame_id&&pending.frame_id===pose?.frame_id;
}
// Render an already validated, record-applicable interval using its own
// measurement definition. This adds no target ranges or posture rules.
export function verifiedRangeFeedback(assessment,sample){
  if(assessment?.automatic_correctness_enabled!==true||sample?.reason)return [];
  const observation=assessment.observations?.find(o=>o.frame_id===sample.frame_id&&o.source_seconds===sample.source_seconds&&o.view===sample.view&&!o.reason);
  if(!observation)return [];
  return (assessment.items||[]).flatMap(item=>{
    const t=item.reference_target,d=assessment.definitions?.[t?.metric];
    if(item.quality_verified!==true||item.reference_applicability!=='validated_for_this_record'||item.view!==sample.view||item.evidence_frame_id!==sample.frame_id||item.evidence_seconds!==sample.source_seconds||t?.validated!==true||typeof t.validation_id!=='string'||!t.validation_id||!d||t.measurement_definition!==d.definition||t.unit!==d.unit||!Number.isFinite(t.min)||!Number.isFinite(t.max)||t.min>t.max)return [];
    const value=item.observed_values?.[t.metric],refs=item.reference_ids||[];
    if(!Number.isFinite(value)||value!==observation.values?.[t.metric]||!refs.length||!refs.every(id=>/^https:\/\//.test(assessment.references?.[id]?.url||'')))return [];
    const inside=value>=t.min&&value<=t.max,text=inside?`${item.label}做得好，保持当前做法。`:value<t.min?t.below_sentence:t.above_sentence;
    if(typeof text!=='string'||!text.trim())return [];
    return [{label:item.label,text,kind:inside?'positive':'adjustment',value,min:t.min,max:t.max,unit:t.unit,time:sample.source_seconds,frame_id:sample.frame_id,rule_id:item.item_id,validation_id:t.validation_id,reference_ids:refs}];
  }).slice(0,3);
}
export function lowPositions(report){
  const a=report?.squat_assessment;if(!a)return [];
  const samples=new Map((report.samples||[]).map(s=>[s.frame_id,s]));
  return (a.low_windows||[]).filter(w=>['side','front'].includes(w.view)).map(w=>{
    const s=samples.get(w.anchor_frame_id);
    if(!s||s.reason||s.source_seconds!==w.anchor_seconds||s.view!==w.view||s.track_id!==w.track_id)return null;
    const native=s.squat_observation||a.observations?.find(o=>o.frame_id===s.frame_id)?.native_evidence;
    const knees={};for(const [side,indices]of [['left',[11,13,15]],['right',[12,14,16]]]){
      const m=s.view==='side'?s.side_measurements?.[side]?.metrics||{}:{};
      const points=native?.kpts_xy,flags=native?.joint_eligibility;
      const valid=indices.every(i=>flags?.[i]===true&&Array.isArray(points?.[i])&&points[i].length===2&&points[i].every(n=>Number.isFinite(n)&&n>0&&n<1));
      knees[side]={flexion:Number.isFinite(m.knee_flexion_deg)?m.knee_flexion_deg:null,internal:Number.isFinite(m.knee_internal_deg)?m.knee_internal_deg:null,points:valid?indices.map(i=>[...points[i]]):null};
    }
    const summary=a.user_summary;
    const foot=(a.foot_feedback?.observed_facts||a.foot_feedback?.recommendations||[]).filter(c=>c.evidence_frame_id===s.frame_id&&c.evidence_seconds===s.source_seconds);
    const body=(summary?.body||[]).filter(x=>x.time===s.source_seconds);
    const tempo=w.view==='side'?(a.goal_feedback?.suggestions||[]).filter(x=>x.window_id===w.id):[];
    return {id:w.id,view:w.view,time:s.source_seconds,frame_id:s.frame_id,track_id:s.track_id,start:w.standing_start??w.start,end:w.end,
      completion:w.completion_text||'动作边界仍需回看确认。',knees,foot,body,tempo,
      action:actionEvidence(w,s,report.samples),
      native_points:native?.kpts_xy||[],joint_eligibility:native?.joint_eligibility||[],
      front_review:(summary?.front_reviews||[]).find(f=>f.window_id===w.id&&f.frame_id===s.frame_id&&f.time===s.source_seconds)||null,
      range_results:['squat-practice-evaluation-v6','squat-practice-evaluation-v7','squat-practice-evaluation-v8'].includes(a.practice_evaluation?.version)?[]:[...verifiedRangeFeedback(a,s),...((['squat-evidence-assessment-v6','squat-evidence-assessment-v7','squat-evidence-assessment-v8'].includes(a.version)&&['squat-depth-goal-feedback-v1','squat-depth-goal-feedback-v2'].includes(a.depth_goal_feedback?.version))?(a.depth_goal_feedback.results||[]).filter(d=>d.window_id===w.id&&d.frame_id===s.frame_id&&d.time===s.source_seconds):[])],
      label:w.view==='side'?'侧面低位':'正面低位',
      width:native?.width||405,height:native?.height||720};
  }).filter(Boolean).sort((a,b)=>(a.view==='side'?0:1)-(b.view==='side'?0:1)||a.time-b.time).slice(0,MAX_REVIEW_POSES);
}
// Source times stay absolute. A partial observation interval is never promoted
// to a complete repetition; the same measured leg supplies both boundaries.
export function actionEvidence(window,anchor,samples=[]){
  const side=window.body_side||anchor.body_side,chain=window.knee_chains?.[side]||{};
  const valid=Number.isFinite;
  const start=valid(chain.start)?chain.start:window.start,end=valid(chain.end)?chain.end:window.end;
  const complete=chain.complete_cycle_candidate===true;
  const startObserved=valid(chain.start),endObserved=valid(chain.end);
  const points=[['开始',start],['低位',anchor.source_seconds],['结束',end]].flatMap(([label,time])=>{
    const s=samples.find(s=>Math.abs(s.source_seconds-time)<.00001&&!s.reason&&s.track_id===anchor.track_id&&s.view===anchor.view);
    return s?[{label,time:s.source_seconds,frame_id:s.frame_id}]:[];
  });
  return {start,end,low:anchor.source_seconds,start_observed:startObserved,end_observed:endObserved,
    complete,side,points,label:complete?'完整动作候选':'已观测动作片段',
    boundary_note:complete?'同一测量侧的开始、下降及回站候选。':!startObserved?'片段起点未获完整下降证据。':!endObserved?'结束尚未确认回站，回看到观测末端。':'动作边界待回看确认。'};
}

// A missing measurement is different from a measured group with no full cycle.
export function reviewCount(poses,task){
  const count=poses.filter(p=>p.action?.complete===true).length;
  const measured=task==='bodyweight_squat'&&poses.length>0&&poses.every(p=>
    p.action?.complete===true||(!p.generic&&p.evaluation?.complete_observed===false&&p.action?.complete===false));
  return count||measured?count+' 次':'待确认';
}

export function boundaryHint(pose){
  const a=pose.action;
  if(pose.generic||pose.view!=='side'||a?.complete!==false||pose.evaluation?.complete_observed!==false)return '';
  const leg=({left:'左膝',right:'右膝'})[a.side]||'测量侧';
  const missing=!a.start_observed&&!a.end_observed?'起点和回站':!a.start_observed?'下蹲起点':!a.end_observed?'回站':'完整起止';
  return leg+'的'+missing+'未确认，这段只供回看。';
}

export function detailCrop(pose,part='leg'){
 const side=pose.evaluation?.reference_leg||pose.action?.side||'right',left=side==='left';
 const ids=part==='knee'?(left?[11,13,15]:[12,14,16]):part==='ankle'?(left?[13,15]:[14,16]):part==='trunk'?(left?[5,11]:[6,12]):part==='arm'?(left?[5,7,9]:[6,8,10]):(left?[11,13,15]:[12,14,16]);
 let points=ids.map(i=>pose.joint_eligibility?.[i]===true?pose.native_points?.[i]:null);
 if(!points.every(p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&v>0&&v<1))){
   if(['leg','knee','ankle'].includes(part))points=pose.knees?.[side]?.points;else return null;
 }
 if(!points?.length)return null;
 if(part==='knee'||part==='ankle'){
   const q=points[part==='knee'?1:points.length-1],span=Math.max(.10,(Math.max(...points.map(p=>p[1]))-Math.min(...points.map(p=>p[1])))*.38);
   const y=Math.max(0,q[1]-span),xSpan=span*(pose.height/pose.width),x=Math.max(0,q[0]-xSpan);
   return {x,y,width:Math.min(1,q[0]+xSpan)-x,height:Math.min(1,q[1]+span)-y};
 }
 const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),x=Math.max(0,Math.min(...xs)-.08),y=Math.max(0,Math.min(...ys)-.07);
 return {x,y,width:Math.min(1,Math.max(...xs)+.08)-x,height:Math.min(1,Math.max(...ys)+.07)-y};
}

export function lowGeometryComparison(own,reference){
 const delta=own.thigh_above_parallel_deg-reference.thigh_above_parallel_deg;
 if(Math.abs(delta)>8)return `本次大腿相对参考${delta>0?'高':'低'}约${Math.abs(delta).toFixed(1)}°。两次深度不同，先分别观察低位姿态。`;
 const db=own.shank_forward_deg-reference.shank_forward_deg;
 return `相近大腿深度下，本次小腿前倾比参考${db>=0?'多':'少'}约${Math.abs(db).toFixed(1)}°（画面对照）。站距和身体比例也会影响这个差值。`;
}

// Compact numeric columns keep the review packet independent of video pixels.
// The source row index is retained to distinguish missing observations from stops.
export function chartAnchorKey(pose) {
  return [pose.frame_id, pose.view, pose.track_id, pose.evaluation?.reference_leg || pose.action?.side || ''].join('/');
}

export function buildReviewCharts(report, poses) {
  const rows = report.samples || [];
  const frames = new Map(rows.map(row => [row.frame_id, row]));
  const assessment = report.squat_assessment;
  const observations = new Map((assessment?.observations || []).map(row => [row.frame_id, row]));
  const definitions = {...report.metric_definitions, ...assessment?.definitions};
  const known = [
    ['knee_flexion_deg','膝屈曲','°'], ['trunk_tilt_deg','躯干倾斜','°'],
    ['hip_height_image','髋踝高度差','%'], ['heel_shoulder_ratio','站距／肩宽','倍'],
    ['wrist_torso_height_pct','腕相对肩高度','%'], ['elbow_flexion_deg','肘屈曲','°'],
    ['shoulder_tilt_deg','肩线倾斜','°'], ['knee_internal_deg','膝内角','°'],
    ['hip_internal_deg','髋内角','°'], ['shank_tilt_deg','小腿倾斜','°'], ['elbow_internal_deg','肘内角','°'],
  ];
  const knownKeys = new Set(known.map(([key]) => key));
  const unitNames = {'度':'°','倍':'倍','画面高':'%','%躯干长':'%','秒':'秒'};
  const metrics = [...known, ...Object.entries(definitions).flatMap(([key, definition]) => {
    if (knownKeys.has(key) || !unitNames[definition?.unit]) return [];
    return [[key, definition.label || key, unitNames[definition.unit]]];
  })];
  const groups = new Map(), anchors = {};
  const pulldown = report.config?.task === 'lat_pulldown';
  for (const pose of poses) {
    const row = frames.get(pose.frame_id);
    if (!row || row.reason || row.source_seconds !== pose.time || row.view !== pose.view ||
        row.track_id !== pose.track_id || !Number.isInteger(row.track_id) || row.track_id <= 0 ||
        !['front','side'].includes(pose.view)) continue;
    const side = pose.view === 'front' && !pulldown ? null :
      pose.evaluation?.reference_leg || pose.action?.side || row.body_side || report.config?.side;
    if ((pose.view === 'side' || pulldown) && !['left','right'].includes(side)) continue;
    const key = [row.track_id, row.view, side || 'both'].join('/');
    anchors[chartAnchorKey(pose)] = key;
    if (!groups.has(key)) groups.set(key, {key, view:row.view, track_id:row.track_id, side, rows:[]});
  }
  for (const group of groups.values()) {
    rows.forEach((row, ordinal) => {
      if (row.reason || row.view !== group.view || row.track_id !== group.track_id ||
          !Number.isFinite(row.source_seconds) || !Number.isInteger(row.frame_id)) return;
      let values = row.metrics || {};
      const measuredSide = row.body_side || report.config?.side;
      if (group.side && group.side !== measuredSide) {
        const other = row.side_measurements?.[group.side];
        if (other?.track_id !== row.track_id || other.reason || !other.metrics) return;
        values = group.view === 'front'
          ? {shoulder_tilt_deg:row.metrics?.shoulder_tilt_deg, ...other.metrics}
          : other.metrics;
      }
      const extra = observations.get(row.frame_id);
      const same = extra && !extra.reason && row.track_id === extra.track_id &&
        row.view === extra.view && row.source_seconds === extra.source_seconds;
      const numbers = metrics.map(([key]) => {
        const fromExtra = same && Number.isFinite(extra.values?.[key]);
        if (fromExtra && key === 'hip_height_image' && group.side && group.side !== extra.body_side) return null;
        const value = fromExtra ? extra.values[key] : values[key];
        if (!Number.isFinite(value)) return null;
        return key === 'hip_height_image' || definitions[key]?.unit === '画面高' ? value * 100 : value;
      });
      if (numbers.some(Number.isFinite)) group.rows.push([row.frame_id, row.source_seconds, ordinal, ...numbers]);
    });
  }
  const fps = report.config?.analysis_hz ?? Math.min(30, report.config?.source_fps || 30);
  const charts = {metrics, anchors, groups:[...groups.values()], task:report.config?.task, max_gap:1.75/fps};
  const windows = new Map((assessment?.low_windows || []).map(w=>[w.id,w]));
  charts.timings = poses.map(p => {
    const group = groups.get(anchors[chartAnchorKey(p)]);
    const phases = [null,null];
    const stage = (i,start,end) => {
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || !group) return;
      const observed = group.rows.filter(row=>row[1] >= start-1e-6 && row[1] <= end+1e-6);
      const first=observed[0],last=observed.at(-1);
      if (observed.length < 2 || Math.abs(first[1]-start)>1e-6 || Math.abs(last[1]-end)>1e-6) return;
      if (observed.some((row,j)=>j && (row[2]!==observed[j-1][2]+1 || row[1]<=observed[j-1][1] || row[1]-observed[j-1][1]>charts.max_gap+1e-6))) return;
      phases[i]={seconds:last[1]-first[1],start:first[1],end:last[1],start_frame_id:first[0],end_frame_id:last[0]};
    };
    const topic = p.evaluation?.topics?.find(t=>t.id==='tempo');
    if (topic) {
      for (const [i,name] of ['下蹲','起身'].entries()) {
        const phase=topic.values?.[name];
        if (phase && Number.isFinite(phase.seconds) && Math.abs(phase.seconds-(phase.end-phase.start))<=.001) stage(i,phase.start,phase.end);
      }
    } else {
      // A squat depth anchor can differ from the flexion peak that separates phases.
      const w=windows.get(p.id);
      const chain = w?.track_id===p.track_id && w?.view===p.view && w?.anchor_frame_id===p.frame_id
        ? w.knee_chains?.[group?.side] : null;
      if (chain?.complete_cycle_candidate===true) {
        stage(0,chain.start,chain.peak);stage(1,chain.peak,chain.end);
      } else if (!w && p.action?.complete===true) {
        const points = p.action.points || [];
        if (points.length===3 && points[1].frame_id===p.frame_id && points[1].time===p.time &&
            points.every(q=>frames.get(q.frame_id)?.source_seconds===q.time) &&
            points[0].time===p.action.start && points[2].time===p.action.end) {
          stage(0,points[0].time,points[1].time);stage(1,points[1].time,points[2].time);
        }
      }
    }
    return {id:p.id,anchor_frame_id:p.frame_id,time:p.time,view:p.view,track_id:p.track_id,side:group?.side,phases};
  }).sort((a,b)=>a.time-b.time);
  return charts;
}

export async function buildLowReview(slot,readSkeleton){
  if(!slot?.report||slot.report.config?.task!=='bodyweight_squat')return null;
  const poses=lowPositions(slot.report),frames=new Map(slot.frames.map(f=>[f.sample.frame_id,f]));let bytes=0;
  const evaluation=slot.evaluation||slot.report.squat_assessment?.practice_evaluation;
  if(['squat-practice-evaluation-v3','squat-practice-evaluation-v4','squat-practice-evaluation-v5','squat-practice-evaluation-v6','squat-practice-evaluation-v7','squat-practice-evaluation-v8'].includes(evaluation?.version))for(const p of poses){
    p.evaluation=evaluation.results.find(e=>e.window_id===p.id&&e.frame_id===p.frame_id&&e.time===p.time&&e.view===p.view)||null;
    const w=slot.report.squat_assessment.low_windows.find(w=>w.id===p.id),s=slot.report.samples.find(s=>s.frame_id===p.frame_id);
    if(w&&s)p.action=actionEvidence({...w,body_side:p.evaluation?.reference_leg||w.body_side},s,slot.report.samples);
  }
  for(const p of poses){const f=frames.get(p.frame_id);
    if(f?.source_seconds!==p.time){p.jpeg=null;p.original_available=false;p.overlay_available=false;p.picture_reason='该低位没有严格同帧的图像，未借用邻近帧。';continue;}
    p.jpeg=f.jpeg?await readSkeleton(f.jpeg):null;
    if(p.jpeg&&!/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(p.jpeg))throw Error('低位骨架图格式无效。');
    bytes+=p.jpeg?.length||0;if(bytes>MAX_REVIEW_BYTES)throw Error('低位图片超过容量，请减少动作数量。');
    p.original_available=f.source instanceof Blob;
    p.overlay_available=!!(f.verified_overlay||p.original_available&&f.png);
    p.picture_reason=p.jpeg?'同一分析时刻的纯骨架；未重新推理。':'该帧骨架图缺失，原数值仍保留。';
  }
  return {schema:REVIEW_SCHEMA,source_identity:slot.sourceIdentity||null,analysis_range:slot.report.config?.analysis_range||null,
    inference:slot.inference||{app_revision:slot.report.app_revision,analysis_version:slot.report.analysis_version},
    poses,charts:buildReviewCharts(slot.report,poses),reference_leg_preference:slot.referenceLegOverride||slot.report.squat_assessment?.reference_leg_preference||slot.report.config?.side||'auto',goal:['squat-practice-evaluation-v6','squat-practice-evaluation-v7','squat-practice-evaluation-v8'].includes(evaluation?.version)?(slot.report.squat_assessment?.depth_goal==='parallel'?'本次目标为大腿接近平行地面。':'本次未设平行深度目标。'):slot.report.squat_assessment?.user_summary?.goal_text||'按本次练习目标复盘。',
    unknown:slot.report.squat_assessment?.user_summary?.unknown||['旧记录没有新版语言说明，可在视频窗口更新复盘。'],
    references:slot.report.squat_assessment?.references||{},
    contains_source_pixels:false,numeric_difference_enabled:false,
    sampling_note:'低位来自实际观测候选，不等于已认证的真实最低或合格姿势。'};
}
function depthReading(d){const fixed=n=>(Math.floor(n*10+.5)/10).toFixed(1),v=d.values_by_side,b=d.observed_bands;return `低位双膝屈曲${fixed(Math.min(v.left,v.right))}–${fixed(Math.max(v.left,v.right))}°（左${fixed(v.left)}°，右${fixed(v.right)}°）。邻近${d.evidence.length}帧：左${fixed(b.left.min)}–${fixed(b.left.max)}°，右${fixed(b.right.min)}–${fixed(b.right.max)}°。`;}
export function presentationForPose(pose){
  const feedback=[...(pose.range_results||[]).map(f=>({...f,measurement_text:f.values_by_side?depthReading(f):''})),...(pose.front_review?[{...pose.front_review,kind:'observation',label:'正面脚位'}]:[])];
  return {feedback,advice:feedback.filter(x=>x.kind==='adjustment'),observation:'',limit:''};
}
export function kneeCrop(pose){
  const selected=pose.evaluation?.reference_leg;
  const points=(selected?[pose.knees?.[selected]]:Object.values(pose.knees||{})).flatMap(k=>k?.points||[]);if(!points.length)return null;
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const x=Math.max(0,Math.min(...xs)-.08),y=Math.max(0,Math.min(...ys)-.06);
  return {x,y,width:Math.min(1,Math.max(...xs)+.08)-x,height:Math.min(1,Math.max(...ys)+.06)-y};
}
