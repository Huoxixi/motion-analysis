import {buildLowReview,buildReviewCharts,chartAnchorKey,detailCrop,REVIEW_SCHEMA,MAX_REVIEW_POSES,reviewCount,boundaryHint} from './motion-analysis-state.js';
import {motionGroups,motionTimeline} from './motion-group-report.js';
import {TASK_LABELS,reportSampling,samplingLabel} from './motion-state.js';
import {renderReviewCharts} from './motion-review-charts.js';
import {priorityIndex,quickFinding} from './motion-quick-state.js';
import {constantFrameSeek} from './motion-source-rate.js';
import {frontProjectionEvidence,pulldownReviewMarkdown,wristReturnEvidence} from './motion-review.js';

const get=id=>document.getElementById(id);
const viewName=view=>({front:'正面',side:'侧面',turn:'转身'})[view]||'待确认';
const fmt=n=>Number.isFinite(n)?n.toFixed(2)+' 秒':'—';
const bodyEdges=[[5,6],[5,7],[7,9],[6,8],[8,10],[5,11],[6,12],[11,12],[11,13],[13,15],[12,14],[14,16]];
const samplePhaseTitles={开始:'开始下蹲',低位:'最低点',结束:'起身完成'};
const legacySampleMedia={fps:15,frames:98,columns:10,rows:10};
function sampleMediaFor(record){
  const {fps,frames,sprite_columns:columns}=record?.sample_media||{};
  if(!Number.isFinite(fps)||fps<=0||fps>60||!Number.isInteger(frames)||frames<1||frames>1800||
    !Number.isInteger(columns)||columns<1||columns>60)return legacySampleMedia;
  return {fps,frames,columns,rows:Math.ceil(frames/columns)};
}
function sampleFrameBounds(image,index,{columns,rows}){
  const w=image.naturalWidth/columns,h=image.naturalHeight/rows;
  return [index%columns*w,Math.floor(index/columns)*h,w,h];
}
export function emptyReviewSummary(report){
  if(!Array.isArray(report?.samples))return null;
  const rows=report.samples;
  const uncertain=rows.length>0&&rows.every(r=>r.reason==='view_uncertain');
  const views=[...new Set(rows.filter(r=>!r.reason&&['front','side'].includes(r.view)).map(r=>viewName(r.view)))].join(' / ');
  return {samples:rows.length,views:views||'待确认',headline:uncertain?'拍摄视角待确认':'本段动作待确认',
    detail:uncertain?`本段采样的 ${rows.length} 帧都无法稳定区分正面与侧面，动作次数和节奏待确认。`:
      rows.length?`本段已采样 ${rows.length} 帧，现有观测不足以定位可复盘的动作片段。`:'本段没有可用的采样帧。'};
}
export function frontInterpretationContext(report,includesAllSamples=false){
  const lows=report?.squat_assessment?.low_windows;
  const observedLows=Array.isArray(lows)?lows.filter(w=>Number.isFinite(w?.anchor_seconds))
    .map(({id,anchor_seconds})=>({id,anchor_seconds})):[];
  const assessment=observedLows.length?{low_windows:observedLows}:{};
  const raw=report?.squat_assessment?.front_projection_cycles;
  if(raw?.version!=='front-bilateral-projection-cycles-v1')return observedLows.length?{squat_assessment:assessment}:{};
  const projection=frontProjectionEvidence(report);
  const events=projection?.events||[];
  const result={squat_assessment:{...assessment,front_projection_cycles:{version:raw.version,status:events.length?'observed_candidates':'insufficient_cycle_evidence',
    front_samples:raw.front_samples,eligible_front_samples:raw.eligible_front_samples,events,quality_verified:false}}};
  if(!includesAllSamples){
    const anchors=new Set(events.flatMap(e=>[e.start_frame_id,e.peak_frame_id,e.end_frame_id]));
    result.samples=(report.samples||[]).filter(s=>anchors.has(s.frame_id))
      .map(({frame_id,source_seconds,track_id,view,reason})=>({frame_id,source_seconds,track_id,view,reason}));
  }
  if(projection?.boundaries.length){
    const spans=projection.boundaries.map(b=>events[b.cycle-1])
      .map(e=>[e.start-Math.min(1.5,e.peak-e.start),e.end+Math.min(1.5,e.end-e.peak)]);
    // Only the native bilateral joints needed to reproduce an existing timing reference.
    // Keep unusable rows and original indices so a missing observation always breaks the chain.
    result.projection_samples=[];
    for(const [sample_index,row] of report.samples.entries()){
      if(!spans.some(([a,b])=>a-1e-6<=row.source_seconds&&row.source_seconds<=b+1e-6))continue;
      const {frame_id,source_seconds,track_id,view,reason,squat_observation:n}=row;
      const native=n?.version==='squat-native-observation-v1'&&!n.reason?{
        track_id:n.track_id,width:n.width,height:n.height,
        joints:[5,6,11,12,13,14,15,16].map(j=>n.joint_eligibility?.[j]===true?n.kpts_xy?.[j]??null:null)}:null;
      result.projection_samples.push({sample_index,frame_id,source_seconds,track_id,view,reason,native});
    }
  }
  return result;
}
// Use the plotted series and its units. Never substitute a nearby point for a missing anchor.
function chartReadings(charts, poses, observations) {
  const readings = new Map();
  if (!charts?.groups || !charts.metrics) return readings;
  const observed = new Map((observations || []).map(row => [row.frame_id,row]));
  const columns = charts.metrics.map(([id], i) => [id, i + 3]).filter(([id]) =>
    ['trunk_tilt_deg','hip_height_image','shank_tilt_deg','hip_internal_deg','shoulder_tilt_deg'].includes(id));
  for (const pose of poses) {
    const key = charts.anchors?.[chartAnchorKey(pose)];
    const group = charts.groups.find(g => g.key === key);
    if (!group || group.track_id !== pose.track_id || group.view !== pose.view ||
        (pose.view === 'side' && group.side !== pose.evaluation?.reference_leg)) continue;
    const row = group.rows.find(r => r[0] === pose.frame_id && r[1] === pose.time);
    if (!row) continue;
    const values = Object.fromEntries(columns.filter(([,i]) => Number.isFinite(row[i]))
      .map(([id,i]) => [id,row[i]]));
    const point = {side:group.side, values};
    const source = observed.get(pose.frame_id);
    if (pose.view==='side' && !Number.isFinite(values.hip_height_image) &&
        source && !source.reason && source.view===pose.view && source.track_id===pose.track_id &&
        source.source_seconds===pose.time && Number.isFinite(source.values?.hip_height_image) &&
        ['left','right'].includes(source.body_side) && source.body_side!==group.side) {
      point.other_height_side = source.body_side;
    }
    readings.set(pose.frame_id, point);
  }
  return readings;
}
export function interpretationPayload(packet,report,selected=null){
  const sourceSamples=report?.samples;
  if(selected){
    packet={...packet,poses:[selected]};
    const start=selected.action?.start??selected.start,end=selected.action?.end??selected.end;
    const within=item=>item.start>=start-1e-6&&item.end<=end+1e-6&&
      (item.track_id==null||item.track_id===selected.track_id);
    if(report){
      const assessment=report.squat_assessment;
      const front=assessment?.front_projection_cycles;
      const bilateral=report.repetition_analysis?.bilateral_wrist_elbow_returns;
      report={...report,
        samples:(report.samples||[]).filter(r=>r.source_seconds>=start-1e-6&&r.source_seconds<=end+1e-6&&r.track_id===selected.track_id),
        events:(report.events||[]).filter(within),
        candidate_cycles:undefined,
        action_summary:report.action_summary?{...report.action_summary,cycles:(report.action_summary.cycles||[]).filter(within)}:undefined,
        repetition_analysis:bilateral?{bilateral_wrist_elbow_returns:{...bilateral,events:(bilateral.events||[]).filter(within)}}:undefined,
        squat_assessment:assessment?{...assessment,low_windows:(assessment.low_windows||[]).filter(w=>w.anchor_frame_id===selected.frame_id),
          front_projection_cycles:front?{...front,events:(front.events||[]).filter(within)}:undefined}:undefined
      };
    }
  }
  const poses=packet.poses.map(({id,frame_id,time,view,evaluation,action,track_id,start,end})=>({id,frame_id,time,view,evaluation,action,track_id,start,end}));
  const payload={task:packet.task||'bodyweight_squat',poses,references:packet.references||{}};
  if(!report)return payload;
  if(payload.task==='bodyweight_squat' && !packet.generic && Array.isArray(sourceSamples)){
    const referenced=new Set(poses.flatMap(p=>[p.frame_id,...(p.evaluation?.topics||[]).map(t=>t.frame_id)]));
    const kneeTimes=new Set();
    for(const pose of poses.filter(p=>p.view==='front')){
      const knees=pose.evaluation?.topics?.find(t=>t.id==='knees');
      for(const phase of Object.values(knees?.values||{}))for(const row of Object.values(phase)){
        for(const time of [row?.in_time,row?.out_time])if(Number.isFinite(time))kneeTimes.add(pose.track_id+':'+time);
      }
    }
    const charts = chartReadings(packet.charts, poses, report.squat_assessment?.observations);
    payload.evidence_samples=sourceSamples.filter(s=>referenced.has(s.frame_id)||(s.view==='front'&&kneeTimes.has(s.track_id+':'+s.source_seconds)))
      .map(({frame_id,source_seconds,track_id,view,reason})=>({frame_id,source_seconds,track_id,view,reason,chart:charts.get(frame_id)}));
  }
  for(const key of ['candidate_cycles','candidate_ankle_alternations','ankle_alternation_rate_per_minute','repetition_analysis','events','action_summary'])payload[key]=report[key];
  if(packet.generic)payload.samples=report.samples.map(({frame_id,source_seconds,reason,view,track_id,metrics})=>({frame_id,source_seconds,reason,view,track_id,metrics}));
  if(report.config?.task==='lat_pulldown'&&report.repetition_analysis?.bilateral_wrist_elbow_returns){
    const {task,analysis_hz,source_fps,side}=report.config;payload.config={task,analysis_hz,source_fps,side};
    payload.samples=report.samples.map(({frame_id,source_seconds,reason,view,track_id,metrics,side_measurements})=>({
      frame_id,source_seconds,reason,view,track_id,metrics,side_measurements:Object.fromEntries(['left','right'].map(side=>{
        const arm=side_measurements?.[side];return [side,{track_id:arm?.track_id,reason:arm?.reason,metrics:{
          wrist_torso_height_pct:arm?.metrics?.wrist_torso_height_pct,elbow_flexion_deg:arm?.metrics?.elbow_flexion_deg}}];
      }))}));
  }
  return Object.assign(payload,frontInterpretationContext(report,packet.generic));
}
function drawSkeleton(canvas,pose,transparent=false) {
  const ctx=canvas.getContext('2d'), w=pose.width||405,h=pose.height||720;
  const points=pose.native_points||[],flags=pose.joint_eligibility||[];
  const eligible=i=>flags[i]===true&&points[i]?.length===2&&points[i].every(x=>Number.isFinite(x)&&x>0&&x<1);
  const scale=Math.min(canvas.width/w,canvas.height/h),x=(canvas.width-w*scale)/2,y=(canvas.height-h*scale)/2;
  const project=i=>[x+points[i][0]*w*scale,y+points[i][1]*h*scale];
  if(!transparent){ctx.fillStyle='#0b1018';ctx.fillRect(0,0,canvas.width,canvas.height);}
  ctx.strokeStyle='#38a5ff';ctx.lineWidth=Math.max(2,scale*4);ctx.lineCap='round';
  let n=0;
  for(const [a,b] of bodyEdges) if(eligible(a)&&eligible(b)){ctx.beginPath();ctx.moveTo(...project(a));ctx.lineTo(...project(b));ctx.stroke();n++;}
  ctx.fillStyle='#e5f3ff';
  for(let i=5;i<=16;i++) if(eligible(i)){ctx.beginPath();ctx.arc(...project(i),3.5,0,Math.PI*2);ctx.fill();}
  return n>0;
}
function addObservedPicture(p) {
  if(p.jpeg||!p.native_points?.length||typeof document==='undefined')return;
  const c=document.createElement('canvas');c.width=Math.max(1,Math.min(640,p.width));c.height=Math.max(1,Math.round(c.width*p.height/p.width));
  if(drawSkeleton(c,p)) {p.jpeg=c.toDataURL('image/jpeg',.74).split(',')[1];p.picture_reason='按本帧已有关键点绘制。';}
}
function distinctActions(groups){
  const candidates=groups.flatMap(group=>group.complete.map(action=>({
    ...action,side:group.side,coverage:group.sampleCount,
    preferred:!!group.side&&action.pose?.evaluation?.reference_leg===group.side
  })));
  candidates.sort((a,b)=>Number(b.preferred)-Number(a.preferred)||b.coverage-a.coverage);
  const actions=[];
  for(const candidate of candidates){
    const peak=candidate.row.source_seconds;
    if(actions.some(a=>a.row.frame_id===candidate.row.frame_id||
      a.start.source_seconds<peak&&peak<a.end.source_seconds||
      candidate.start.source_seconds<a.row.source_seconds&&a.row.source_seconds<candidate.end.source_seconds))continue;
    actions.push(candidate);
  }
  return actions.sort((a,b)=>a.row.source_seconds-b.row.source_seconds);
}
function genericPoses(report) {
  const spans=motionTimeline(report).filter(s=>s.rows.length&&['front','side'].includes(s.view));
  const result=[];
  for(const e of wristReturnEvidence(report)?.events||[]){
    if(e.view!==null)continue;
    result.push({id:'wrist-return-'+e.peak_frame_id,frame_id:e.peak_frame_id,time:e.peak,start:e.start,end:e.end,
      track_id:e.track_id,view:null,generic:true,knees:{},range_results:[],foot:[],body:[],tempo:[],values:[],
      label:'双侧腕肘往返',completion:'机位待确认',action:{start:e.start,end:e.end,side:e.reference_side,
        kind:e.kind,complete:false,points:['start','peak','end'].map((key,i)=>({time:e[key],frame_id:e[key+'_frame_id'],label:['腕部起点','下移转折','返回'][i]})),
        boundary_note:'两侧手腕和肘部均有连续画面观测。'}});
    if(result.length===MAX_REVIEW_POSES)return result;
  }
  for(const span of spans) {
    const groups=motionGroups(report,report.squat_assessment,span).filter(g=>g.sampleCount>0);
    if(!groups.length)continue;
    const rows=span.rows;
    const qualified=distinctActions(groups);
    const actions=qualified.length?qualified:[{start:rows[0],end:rows.at(-1),row:rows[Math.floor(rows.length/2)],complete:false,side:groups[0].side}];
    for(const [idx,a] of actions.entries()) {
      const r=a.row,start=a.start.source_seconds,end=a.end.source_seconds;
      const front=a.event?.kind==='front_bilateral_squat_cycle_candidate';
      const observed=r.squat_observation||{},pose={id:span.view+'-'+r.frame_id+'-'+idx,frame_id:r.frame_id,time:r.source_seconds,start,end,track_id:r.track_id,view:r.view,
        width:observed.width||405,height:observed.height||720,native_points:observed.kpts_xy||[],joint_eligibility:observed.joint_eligibility||[],
        generic:true,knees:{},range_results:[],foot:[],body:[],tempo:[],label:front?'正面髋部投影转折':a.complete?'动作转折':'片段中段',completion:front?'正面上下往返候选':a.complete?'完整动作候选':'已观测片段',
        values:Object.entries(r.metrics||{}).filter(([key,v])=>Number.isFinite(v)&&report.metric_definitions?.[key]).map(([key,v])=>({label:report.metric_definitions[key].label||key,value:v,unit:report.metric_definitions[key].unit})),
        action:{start,end,side:a.side,kind:a.event?.kind,complete:!!a.complete,points:[a.start,r,a.end].map((q,i)=>({time:q.source_seconds,frame_id:q.frame_id,label:['开始',a.complete&&report.config.task.endsWith('squat')?'低位':'中段','结束'][i]})),boundary_note:front?'依据正面双腿和髋部的连续画面投影。':a.complete?'记录含动作起止和转折。':'仅按连续有效观测划出片段。'}};
      result.push(pose);if(result.length===MAX_REVIEW_POSES)return result;
    }
  }
  return result;
}
// Bundled examples and reopened records use the same source clock as the editor.
export async function packetFromRecord(record,{pictures=true}={}) {
  const report=record?.report;
  if(!Array.isArray(report?.samples)||report.samples.length>1801||!report.config?.task)throw Error('无法读取这份运动记录。');
  const samples=new Map(report.samples.map(row=>[row.frame_id,row]));
  const frames=(record.frames||[]).filter(f=>samples.get(f.frame_id)?.source_seconds===f.source_seconds).map(f=>({...f,sample:samples.get(f.frame_id)}));
  let packet=await buildLowReview({report,frames,evaluation:report.squat_assessment?.practice_evaluation,sourceIdentity:record.source_identity,inference:record.inference},async x=>x);
  const existing=packet?.poses||[];
  if(!existing.length||report.events?.some(e=>e.kind==='squat_cycle_candidate')||frontProjectionEvidence(report)?.events.length){
    const extra=genericPoses(report).filter(p=>{
      if(!existing.length)return true;
      if(!p.action.complete)return false;
      if(p.action.kind==='front_bilateral_squat_cycle_candidate'){
        const same=existing.find(q=>q.view===p.view&&q.track_id===p.track_id&&q.frame_id===p.frame_id);
        if(same)Object.assign(same,{action:p.action,completion:p.completion,label:p.label});
        return !same;
      }
      return !existing.some(q=>q.view===p.view&&q.track_id===p.track_id&&q.time>=p.start&&q.time<=p.end);
    });
    if(extra.length||!packet){
      const poses=[...existing,...extra].sort((a,b)=>a.time-b.time).slice(0,MAX_REVIEW_POSES);
      const images=new Map(frames.map(f=>[f.frame_id,f]));
      for(const p of extra)p.jpeg=images.get(p.frame_id)?.jpeg||null;
      packet={schema:REVIEW_SCHEMA,source_identity:record.source_identity||null,inference:record.inference||{},references:{},...packet,
        poses,charts:buildReviewCharts(report,poses),generic:existing.length===0,mixed:!!existing.length&&extra.length>0};
    }
  }
  packet.task=report.config.task;
  if(pictures)for(const p of packet.poses)addObservedPicture(p);
  return packet;
}

// Use the same merged list, measured side and clock as the full reader.
export async function squatFirstLook(report){
  if(report?.config?.task!=='bodyweight_squat'||report.result_lifecycle?.status!=='completed')return null;
  const {poses}=await packetFromRecord({report},{pictures:false});
  if(!poses.length)return {summary:'动作次数待确认',advice:'请核对人物选框和拍摄角度，确保从站稳到回站都能看到髋、膝和脚踝。'};
  const index=priorityIndex(poses), p=poses[index];
  const summary=`可回看 ${poses.length} 段 · 起止完整 ${reviewCount(poses,report.config.task)}`;
  const hint=boundaryHint(p);
  const reading=p.evaluation?.topics?.length?quickFinding(p,p.evaluation.ground?.status==='confirmed'?'depth':null):null;
  const needsLine=p.view==='side'&&p.evaluation?.depth_goal==='parallel'&&p.evaluation.ground?.status!=='confirmed';
  const advice=hint?hint+'下次从站稳拍到再次站稳。':needsLine?'要判断是否蹲到平行，先确认脚边地面。':reading?.advice||'回看这段动作，核对下蹲、低位和起身。';
  return {summary,advice,moment:{index,time:p.time},label:`看第 ${index+1} 段 · ${fmt(p.time)}`};
}
function mediaSource(value) {
  if(!value)return '';
  try {const url=new URL(value,location.href);if(url.origin!==location.origin)return '';
    if(url.protocol==='blob:'||url.pathname==='/assets/motion-sample.mp4'||/^\/api\/app\/motion\/cached\/clip[12]\/original$/.test(url.pathname))return url.href;
  }catch{/* The report can still be viewed without a matching source. */}
  return '';
}
export function createReviewDesk({select,locate,recalibrated,markGround,defaultTab='overview'}) {
  let packet=null,record=null,media='',poseIndex=-1,tab=defaultTab,answerController=null,threads=new Map(),requestStop=null,segmentEnd=null,stillTicket=0,mediaTime=null;
  let sprite=null,sourceTicket=0,originalSample=false,activeQuestion=null,sourceUrl='',calibrationTicket=0;
  const video=get('review-video'),stage=get('review-still'),mediaEmpty=get('review-media-empty');
  const playButton=get('review-segment-play'),playbackStatus=get('review-playback-status');
  const slider=get('review-source-clock'),clock=get('review-playback-clock'),phaseList=get('review-phase-list');
  const phaseCanvas=get('review-phase-canvas'),phasePictureStatus=get('review-phase-picture-status');
  const phaseParts=Array.from(get('review-phase-parts').querySelectorAll('button'));
  let resumeSegment=false;
  let coachScope='segment';
  let phases=[],activePhase=null,phasePart='leg',sampleFrames=null,phaseRenderTicket=0,sampleMedia=legacySampleMedia;
  const overlay=document.createElement('canvas'),overlayButton=document.createElement('button');
  overlay.className='video-observations';overlay.hidden=true;overlay.setAttribute('aria-hidden','true');video.after(overlay);
  overlayButton.className='overlay-choice';overlayButton.type='button';overlayButton.textContent='显示骨架';overlayButton.hidden=true;
  get('review-media').querySelector('header').append(overlayButton);
  const finding=document.createElement('section');finding.className='key-reading';finding.hidden=true;
  get('review-media').querySelector('header').after(finding);
  const savePulldown=document.createElement('button');savePulldown.type='button';savePulldown.hidden=true;
  const roomButton=document.createElement('button');
  roomButton.textContent='三维复盘';
  roomButton.type='button';roomButton.id='room-from-review';roomButton.hidden=true;
  roomButton.setAttribute('aria-haspopup','dialog');
  get('rep-navigation-title').after(roomButton);
  roomButton.onclick=async()=>{
    const source=packet;
    halt();
    const {openSquatRoom}=await import('./squat-room-launch.js');
    if (!source || packet!==source) return;
    openSquatRoom({packet,record,index:poseIndex,sample:originalSample,onReturn:(i,time,nextTab)=>{
      if(packet===source) openMoment(i,time,nextTab);
    }});
  };
  function openMoment(i,time,nextTab='evidence') {
    if(!Number.isInteger(i) || !packet?.poses[i] || !Number.isFinite(time)) return;
    const q=packet.poses[i],a=q.action;
    if(!a?.complete || !(time>=a.start && time<=a.end)) time=q.time;
    if(i!==poseIndex) select(i);
    if(originalSample && nextTab==='evidence') resumeSegment=true;
    // The personal report has its media player on the overview tab.
    setTab(!originalSample && nextTab==='evidence' && media ? 'overview' : nextTab);
    const point=a?.points?.find(p=>Math.abs(p.time-time)<.00001);
    seek(point || (Math.abs(q.time-time)<.00001 ? q : {time}));
    if(nextTab==='evidence' && !get('review-media').hidden) get('review-media').scrollIntoView({block:'center'});
  }
  savePulldown.textContent='导出下拉复盘';get('session-info').before(savePulldown);
  savePulldown.onclick=()=>{
    if(record?.report?.config?.task!=='lat_pulldown')return;
    const file=new Blob([pulldownReviewMarkdown(record.report)],{type:'text/markdown;charset=utf-8'});
    const link=document.createElement('a'),url=URL.createObjectURL(file);link.href=url;link.download='lat-pulldown-review.md';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  let showOverlay=true,clockFrames=[],videoFrameTicket=0,lastPresented=null,chartCursor=null,initialSeek=null;
  function evidenceTime(t){return constantFrameSeek(record?.report?.config,video.duration,t);}
  function seekOnLoad(){
    if(!initialSeek||!video.paused||video.seeking||video.readyState<1)return;
    const {time,attempts,retry}=initialSeek;
    if(attempts>0&&(!retry||video.readyState<2))return;
    initialSeek.attempts++;initialSeek.retry=false;
    video.currentTime=evidenceTime(time);
  }
  function observationAt(time) {
    if(!Number.isFinite(time)||!clockFrames.length)return null;
    let lo=0,hi=clockFrames.length;
    while(lo<hi){const mid=(lo+hi)>>1;if(clockFrames[mid].source_seconds<time)lo=mid+1;else hi=mid;}
    const row=[clockFrames[lo],clockFrames[lo-1]].filter(Boolean).sort((a,b)=>Math.abs(a.source_seconds-time)-Math.abs(b.source_seconds-time))[0];
    return row&&!row.reason&&row.track_id===pose()?.track_id&&Math.abs(row.source_seconds-time)<=.005?row:null;
  }
  function drawFrameOverlay(c,time) {
    if(!showOverlay)return;
    const row=observationAt(time);
    const obs=row?.squat_observation;
    if(!obs)return;
    drawSkeleton(c,{native_points:obs.kpts_xy,joint_eligibility:obs.joint_eligibility,width:obs.width,height:obs.height},true);
  }
  function syncChart(time) {
    if(typeof chartCursor!=='function'||!clockFrames.length)return;
    const row=observationAt(time);
    chartCursor(row&&row.view===pose()?.view?{frame_id:row.frame_id,time:row.source_seconds}:{frame_id:null,time});
  }
  function updateLayer(time) {
    lastPresented=time;overlay.hidden=video.hidden||!showOverlay||!video.videoWidth;
    if(!video.hidden)syncChart(time);
    if(overlay.hidden)return;
    if(overlay.width!==video.videoWidth||overlay.height!==video.videoHeight){overlay.width=video.videoWidth;overlay.height=video.videoHeight;}
    overlay.getContext('2d').clearRect(0,0,overlay.width,overlay.height);drawFrameOverlay(overlay,time);
  }
  function updateFromPlaybackClock(){
    // Without decoded-frame callbacks the playhead is a position inside a frame.
    // Snap only when the original frame interval is known, never across a missing observation.
    const config=record?.report?.config;
    const hz=originalSample?sampleMedia.fps:config?.source_rate_basis==='constant'?config.source_fps:null;
    const time=video.currentTime;
    updateLayer(Number.isFinite(hz)&&hz>0?Math.floor(time*hz+1e-5)/hz:time);
  }
  function watchFrames(){
    if(!video.requestVideoFrameCallback||!media)return;
    if(videoFrameTicket)video.cancelVideoFrameCallback(videoFrameTicket);
    videoFrameTicket=video.requestVideoFrameCallback((_,meta)=>{videoFrameTicket=0;updateLayer(meta.mediaTime);watchFrames();});
  }
  overlayButton.onclick=()=>{showOverlay=!showOverlay;overlayButton.setAttribute('aria-pressed',String(showOverlay));overlayButton.textContent=showOverlay?'隐藏骨架':'显示骨架';
    if(sprite)showSprite(mediaTime??pose()?.time??0);else updateLayer(lastPresented??video.currentTime);};
  const pose=()=>packet?.poses[poseIndex];
  const newNode=(tag,txt,cls)=>{const el=document.createElement(tag);if(txt)el.textContent=txt;if(cls)el.className=cls;return el;};
  const sampleDetail=()=>originalSample&&tab==='evidence';
  const segment=()=>({start:pose()?.action?.start??pose()?.start??0,end:pose()?.action?.end??pose()?.end??0});
  function setPlaying(playing) {
    playButton.toggleAttribute('data-playing',playing);
    get('review-play-label').textContent=playing?'暂停':'播放这一段';
  }
  function playbackMessage(message='') {
    playbackStatus.hidden=!message;playbackStatus.textContent=message;
  }
  function syncPlayback(time) {
    if(!Number.isFinite(time))return;
    slider.value=String(time);
    if(!sampleDetail())return;
    const {start,end}=segment();
    const elapsed=Math.min(Math.max(time-start,0),end-start);
    get('review-elapsed').textContent=elapsed.toFixed(2)+' 秒';
    get('review-duration').textContent=(end-start).toFixed(2)+' 秒';
    slider.setAttribute('aria-valuetext',elapsed.toFixed(2)+' 秒，共 '+(end-start).toFixed(2)+' 秒');
    const current=phases.findLast(phase=>phase.point.time<=time+.015)??phases[0];
    if(current===activePhase)return;
    for(const phase of phases)phase.button.setAttribute('aria-pressed',String(phase===current));
    activePhase=current;
    renderPhaseDetail();
  }
  function configureClock() {
    const {start,end}=segment();
    clock.hidden=!(sprite||sampleDetail()&&(media||record?.frames?.some(f=>f.jpeg)))||sampleDetail()&&end<=start;
    slider.min=String(sampleDetail()?start:0);
    slider.max=String(sampleDetail()?end:sampleMedia.frames/sampleMedia.fps);
    if(!sampleDetail())slider.removeAttribute('aria-valuetext');
    syncPlayback(mediaTime??video.currentTime);
  }
  function renderPhases() {
    phaseList.replaceChildren();
    phases=[];activePhase=null;
    for(const point of pose()?.action?.points||[]){
      const action=pose().action;
      const boundaries={开始:action.start_observed?'开始下蹲':'片段开头',结束:action.end_observed?'起身完成':'片段末尾'};
      const title=(action.complete?samplePhaseTitles[point.label]:boundaries[point.label]||samplePhaseTitles[point.label])||point.label;
      const item=newNode('li'),button=newNode('button');
      button.type='button';button.dataset.time=String(point.time);
      button.append(newNode('strong',title,'phase-name'),newNode('span',fmt(point.time),'phase-time'));
      button.addEventListener('click',()=>{resumeSegment=true;seek(point,false);});
      item.append(button);phaseList.append(item);
      phases.push({point,button});
    }
  }
  function loadSampleFrames() {
    if(!sampleFrames){
      const image=new Image();
      image.src='/assets/motion-sample-frames.jpg';
      sampleFrames=image.decode().then(()=>image);
    }
    return sampleFrames;
  }
  function paintPhaseFrame(image,[left,top,width,height],crop,points) {
    const ctx=phaseCanvas.getContext('2d');
    const {width:w,height:h}=phaseCanvas;
    const cropWidth=Math.min(1,Math.max(crop.width,crop.height*height/width*w/h));
    const cropLeft=Math.max(0,Math.min(1-cropWidth,crop.x+(crop.width-cropWidth)/2));
    const scale=Math.min(w/(width*cropWidth),h/(height*crop.height));
    const dw=width*cropWidth*scale,dh=height*crop.height*scale,x=(w-dw)/2,y=(h-dh)/2;
    ctx.fillStyle='#10151d';ctx.fillRect(0,0,w,h);
    ctx.drawImage(image,left+cropLeft*width,top+crop.y*height,cropWidth*width,crop.height*height,x,y,dw,dh);
    const mapped=points.map(([u,v])=>[x+(u-cropLeft)*width*scale,y+(v-crop.y)*height*scale]);
    ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();
    mapped.forEach(([u,v],i)=>i?ctx.lineTo(u,v):ctx.moveTo(u,v));
    ctx.strokeStyle='#10263b';ctx.lineWidth=9;ctx.stroke();
    ctx.strokeStyle='#73c5ff';ctx.lineWidth=5;ctx.stroke();
    ctx.fillStyle='#f5fbff';ctx.strokeStyle='#1266a4';ctx.lineWidth=2;
    for(const [u,v] of mapped){ctx.beginPath();ctx.arc(u,v,5,0,Math.PI*2);ctx.fill();ctx.stroke();}
  }
  function mainFrameMatches(point) {
    return !video.hidden&&video.paused&&!video.seeking&&video.readyState>=2&&
      video.videoWidth>0&&Math.abs(video.currentTime-point.time)<.015;
  }
  function phaseRow(point,p){
    return clockFrames.find(row=>row.frame_id===point.frame_id&&row.source_seconds===point.time&&
      row.track_id===p.track_id&&row.view===p.view&&!row.reason);
  }
  function phaseObservation(p,point,part,side,points){
    const key=part==='leg'?'knee_internal_deg':'trunk_tilt_deg';
    const measure=q=>{
      const info=phaseRow(q,p)?.side_measurements?.[side];
      return info?.track_id===p.track_id&&!info.reason?info.metrics?.[key]:undefined;
    };
    const value=measure(point);
    const baseline=p.action.points.find(q=>q.label===(point.label==='结束'?'低位':'开始'));
    const prior=baseline?measure(baseline):undefined;
    const change=Number.isFinite(prior)&&Number.isFinite(value)?value-prior:0;
    if(part==='trunk'){
      if(change>=8)return '和动作起点相比，这一帧的肩髋连线倾斜得更多。';
      if(change<=-8)return '和最低点相比，这一帧的肩髋连线更接近竖直。';
      return '看肩到髋的连线，了解这一帧上身的方向。';
    }
    const height=points[1][1]-points[0][1];
    const geometry=height>.045?'画面中髋高于膝。':height<-.045?'画面中髋低于膝。':'画面中髋和膝接近同高。';
    const movement=point.label==='低位'&&change<=-8?'膝盖比开始时弯得更多。':
      point.label==='结束'&&change>=8?'膝盖比最低点时更伸展。':'';
    return geometry+movement;
  }
  async function renderPhaseDetail() {
    const ticket=++phaseRenderTicket;
    const detail=get('review-phase-detail');
    detail.hidden=!activePhase;
    if(!activePhase)return;
    const phase=activePhase,part=phasePart,p=pose(),{point}=phase;
    const side=p.evaluation?.reference_leg||p.action?.side;
    const observation=phaseRow(point,p)?.squat_observation;
    const indices=part==='trunk'?(side==='left'?[5,11]:[6,12]):(side==='left'?[11,13,15]:[12,14,16]);
    const points=indices.map(i=>observation?.joint_eligibility?.[i]===true?observation.kpts_xy?.[i]:null);
    const qualified=!!observation&&!observation.reason&&observation.track_id===p.track_id&&
      ['left','right'].includes(side)&&points.every(q=>q?.length===2&&q.every(v=>Number.isFinite(v)&&v>0&&v<1));
    const crop=qualified&&detailCrop({action:{side},native_points:observation.kpts_xy,
      joint_eligibility:observation.joint_eligibility,width:observation.width,height:observation.height},part);
    get('review-phase-detail-title').textContent=part==='trunk'?'肩髋近景':'髋膝踝近景';
    for(const button of phaseParts)button.setAttribute('aria-pressed',String(button.dataset.part===part));
    get('review-phase-observation').textContent=crop?phaseObservation(p,point,part,side,points):'这个阶段看不清所选部位。';
    phaseCanvas.hidden=true;delete phaseCanvas.dataset.frameId;delete phaseCanvas.dataset.picture;
    phasePictureStatus.hidden=!crop;
    phasePictureStatus.textContent=crop?'正在打开局部画面…':'';
    const exact=point.time*sampleMedia.fps,frame=Math.round(exact);
    if(!crop)return;
    function present(image,bounds) {
      paintPhaseFrame(image,bounds,crop,points);
      phaseCanvas.dataset.frameId=String(point.frame_id);
      phaseCanvas.dataset.picture=image===video?'video':'sample';
      phaseCanvas.hidden=false;phasePictureStatus.hidden=true;
    }
    try{
      if(mainFrameMatches(point)){
        present(video,[0,0,video.videoWidth,video.videoHeight]);
        return;
      }
      if(frame<0||frame>=sampleMedia.frames||Math.abs(exact-frame)>.025)throw Error('No matching frame');
      const image=await loadSampleFrames();
      if(ticket===phaseRenderTicket)present(image,sampleFrameBounds(image,frame,sampleMedia));
    }catch{
      if(ticket===phaseRenderTicket)phasePictureStatus.textContent='局部画面暂时无法打开。';
    }
  }
  for(const button of phaseParts){
    button.addEventListener('click',()=>{
      if(phasePart===button.dataset.part)return;
      phasePart=button.dataset.part;
      renderPhaseDetail();
    });
  }
  function halt() {requestStop?.();requestStop=null;segmentEnd=null;video.pause();}
  const panel=get('review-media'),enlarge=get('review-enlarge');
  let expanded=false,nativeExpansion=false;
  const inactive=[];
  function setExpanded(on,restoreFocus=true){
    if(expanded===on)return;
    expanded=on;
    panel.classList.toggle('media-expanded',on);
    enlarge.textContent=on?'收起':'放大';
    enlarge.setAttribute('aria-label',on?'收起画面':'放大画面');
    enlarge.setAttribute('aria-expanded',String(on));
    if(on){
      panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');
      for(let branch=panel;branch!==document.body;branch=branch.parentElement){
        for(const sibling of branch.parentElement.children){
          if(sibling!==branch&&!sibling.inert){sibling.inert=true;inactive.push(sibling);}
        }
      }
      enlarge.focus({preventScroll:true});
    }else{
      panel.removeAttribute('role');panel.removeAttribute('aria-modal');
      for(const sibling of inactive.splice(0))sibling.inert=false;
      if(restoreFocus)enlarge.focus({preventScroll:true});
    }
  }
  function closeExpanded(restoreFocus=true){
    if(document.fullscreenElement===panel)document.exitFullscreen().catch(()=>{});
    setExpanded(false,restoreFocus);
  }
  enlarge.addEventListener('click',()=>{
    if(expanded){closeExpanded();return;}
    setExpanded(true);
    if(document.fullscreenEnabled&&panel.requestFullscreen){
      panel.requestFullscreen().catch(()=>{/* In-page enlargement is already active. */});
    }
  });
  document.addEventListener('fullscreenchange',()=>{
    if(document.fullscreenElement===panel){
      nativeExpansion=true;
      if(!expanded)closeExpanded(false);
    }else if(nativeExpansion){nativeExpansion=false;setExpanded(false);}
  });
  panel.addEventListener('keydown',event=>{
    if(!expanded)return;
    if(event.key==='Escape'){event.preventDefault();closeExpanded();return;}
    if(event.key!=='Tab')return;
    const controls=[...panel.querySelectorAll('video[controls],button,input')].filter(el=>!el.disabled&&el.getClientRects().length);
    if(!controls.length)return;
    const first=controls[0],last=controls.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  });
  function setTab(next) {
    if(!packet)return;
    const enteringSampleDetail=originalSample&&next==='evidence'&&tab!==next;
    if(next!==tab)halt();
    tab=next;document.body.dataset.reviewTab=tab;
    for(const name of ['overview','evidence','coach'])get('tab-'+name).setAttribute('aria-pressed',String(name===tab));
    get('review-coach').hidden=tab!=='coach';
    document.body.classList.toggle('sample-detail',sampleDetail());
    video.controls=!sampleDetail();
    get('review-media').hidden=tab==='coach'||(tab==='evidence'&&!sampleDetail()&&!packet.generic&&!pose()?.generic);
    get('review-phases').hidden=!sampleDetail()||!phaseList.childElementCount;
    configureClock();
    playbackMessage();
    if(enteringSampleDetail&&!resumeSegment)seek({time:segment().start},false);
    get('review-charts').hidden=tab!=='overview';
    if(tab==='coach')renderThread();
    chartCursor=null;
    if(tab==='overview')chartCursor=renderReviewCharts(get('review-charts'),packet,pose(),q=>{
      if(Number.isInteger(q.anchor_frame_id)){
        const i=packet.poses.findIndex(p=>q.anchor_id?p.id===q.anchor_id:p.frame_id===q.anchor_frame_id&&(!q.side||q.side===(p.evaluation?.reference_leg||p.action?.side)));
        if(i>=0&&i!==poseIndex)select(i);
      }
      seek(q);
    });
  }
  for(const name of ['overview','evidence','coach'])get('tab-'+name).addEventListener('click',()=>setTab(name));
  function restoreMedia() {
    video.hidden=!media;stage.hidden=!!media;mediaEmpty.hidden=true;
    playButton.hidden=!(media||sprite||record?.frames?.some(f=>f.jpeg));
    configureClock();
    setPlaying(false);
  }
  function showSprite(time) {
    if(!sprite)return;
    const q=Math.min(sampleMedia.frames-1,Math.max(0,Math.floor(time*sampleMedia.fps+1e-6)));
    if(stage.width!==540||stage.height!==960){stage.width=540;stage.height=960;}
    const ctx=stage.getContext('2d');
    ctx.drawImage(sprite,...sampleFrameBounds(sprite,q,sampleMedia),0,0,stage.width,stage.height);
    drawFrameOverlay(stage,q/sampleMedia.fps);
    syncChart(q/sampleMedia.fps);
    stage.hidden=false;mediaEmpty.hidden=true;mediaTime=time;syncPlayback(time);
    get('media-position').textContent=fmt(time);
  }
  async function showStill(frame,point) {
    const ticket=++stillTicket;
    if(!frame?.jpeg) {
      const q=point&&point.frame_id===frame?.frame_id?point:null;
      const drawn=q&&drawSkeleton(stage,q);stage.hidden=!drawn;mediaEmpty.hidden=!!drawn;
      if(!drawn)mediaEmpty.textContent='这帧保留了读数，记录中没有对应画面。';
      return;
    }
    const img=new Image();img.src='data:image/jpeg;base64,'+frame.jpeg;
    try {await img.decode();if(ticket!==stillTicket||media)return;
      const ctx=stage.getContext('2d'),s=Math.min(stage.width/img.width,stage.height/img.height);ctx.fillStyle='#0b1018';ctx.fillRect(0,0,stage.width,stage.height);
      ctx.drawImage(img,(stage.width-img.width*s)/2,(stage.height-img.height*s)/2,img.width*s,img.height*s);
      stage.hidden=false;mediaEmpty.hidden=true;
    } catch {if(ticket===stillTicket){stage.hidden=true;mediaEmpty.hidden=false;mediaEmpty.textContent='这帧图像未能读取。';}}
  }
  function seek(q,broadcast=true) {
    if(!Number.isFinite(q?.time))return;
    halt();restoreMedia();mediaTime=q.time;get('media-position').textContent=fmt(q.time);syncPlayback(q.time);
    if(sprite)showSprite(q.time);
    else if(media){
      if(video.readyState<2||initialSeek){initialSeek={time:q.time,attempts:0,retry:false};seekOnLoad();}
      else video.currentTime=evidenceTime(q.time);
    }
    else if(!media) {const p=pose();showStill(record?.frames?.find(f=>f.frame_id===q.frame_id&&f.source_seconds===q.time)||(p?.frame_id===q.frame_id?p:{frame_id:q.frame_id}),p);}
    if(typeof chartCursor==='function')chartCursor(q);
    if(broadcast&&Number.isInteger(q.frame_id))locate(q);
  }
  video.addEventListener('loadedmetadata',()=>{seekOnLoad();watchFrames();});
  video.addEventListener('canplay',seekOnLoad);
  video.addEventListener('seeked',()=>{
    // Some decoders report the requested time at startup, then settle on frame zero.
    if(initialSeek){
      if(Math.abs(video.currentTime-initialSeek.time)<.01||initialSeek.attempts>=2)initialSeek=null;
      else {initialSeek.retry=true;seekOnLoad();}
    }
    if(!video.requestVideoFrameCallback)updateFromPlaybackClock();
    if(sampleDetail()&&activePhase&&mainFrameMatches(activePhase.point))renderPhaseDetail();
  });
  for(const type of ['pointerdown','keydown','play'])video.addEventListener(type,()=>{initialSeek=null;});
  video.addEventListener('timeupdate',()=>{
    if(video.hidden)return;
    if(segmentEnd!==null&&video.currentTime>=segmentEnd){
      const end=segmentEnd;halt();
      if(sampleDetail()){resumeSegment=false;video.currentTime=end;}
    }
    mediaTime=video.currentTime;syncPlayback(mediaTime);
    get('media-position').textContent=fmt(mediaTime);
    if(!video.requestVideoFrameCallback)updateFromPlaybackClock();
  });
  slider.addEventListener('input',()=>{
    resumeSegment=true;
    seek({time:Number(slider.value)},false);
  });
  video.addEventListener('error',async()=>{
    if(!media||video.currentSrc&&video.currentSrc!==media)return;
    if(originalSample&&media.endsWith('.mp4')){
      initialSeek=Number.isFinite(mediaTime)?{time:mediaTime,attempts:0,retry:false}:null;
      media=new URL('/assets/motion-sample.webm',location.origin).href;video.src=media;return;
    }
    media='';const ticket=sourceTicket;restoreMedia();const p=pose();if(p)seek(p,false);
    if(originalSample){
      try{const image=await loadSampleFrames();if(ticket!==sourceTicket||!originalSample)return;sprite=image;
        restoreMedia();showSprite(mediaTime??p?.time??0);
      }catch{/* Stored skeleton frames remain available. */}
    }
  });
  playButton.addEventListener('click',async()=>{
    if(!pose())return;
    if(!video.paused||requestStop){halt();setPlaying(false);return;}
    const {start,end}=segment();
    const position=media?video.currentTime:mediaTime;
    const begin=(sprite||sampleDetail()&&resumeSegment)&&position>=start&&position<end-.075?position:start;
    playbackMessage();
    if(media){
      initialSeek=null;video.currentTime=begin;segmentEnd=end;
      resumeSegment=sampleDetail();
      try{await video.play();}
      catch(error){
        if(error.name!=='AbortError'&&segmentEnd!==null)playbackMessage('播放未开始，请再点一次。');
      }
      return;
    }
    if(sprite){
      const began=performance.now();let timer=0;
      setPlaying(true);
      requestStop=()=>{cancelAnimationFrame(timer);setPlaying(false);};
      const tick=now=>{const time=Math.min(end,begin+(now-began)/1000);showSprite(time);if(time>=end){halt();return;}timer=requestAnimationFrame(tick);};
      timer=requestAnimationFrame(tick);return;
    }
    const frames=(record?.frames||[]).filter(f=>f.source_seconds>=start&&f.source_seconds<=end).sort((a,b)=>a.source_seconds-b.source_seconds);
    if(!frames.length)return;
    setPlaying(true);const began=performance.now();let prev=-1,timer=0;
    requestStop=()=>{cancelAnimationFrame(timer);setPlaying(false);};
    const tick=now=>{const time=begin+(now-began)/1000;let i=prev;while(i+1<frames.length&&frames[i+1].source_seconds<=time)i++;
      if(time>end){halt();return;}
      if(i!==prev){prev=i;if(i>=0){showStill(frames[i],null);syncChart(frames[i].source_seconds);}}
      if(i<0||time-frames[i].source_seconds>.21){++stillTicket;stage.hidden=true;mediaEmpty.hidden=false;mediaEmpty.textContent='这个时刻没有骨架观测。';}
      mediaTime=time;syncPlayback(time);get('media-position').textContent=fmt(time);timer=requestAnimationFrame(tick);};timer=requestAnimationFrame(tick);
  });
  video.addEventListener('play',()=>setPlaying(true));
  video.addEventListener('pause',()=>setPlaying(false));
  function cancelAnswer(){answerController?.abort();answerController=null;if(activeQuestion?.at(-1)?.role==='user')activeQuestion.pop();activeQuestion=null;get('coach-send').disabled=false;get('coach-status').hidden=true;}
  function evidenceLink(e) {
    const b=newNode('button',(e.label||'回看依据')+' · '+fmt(e.time));b.type='button';
    b.onclick=()=>{const ix=packet.poses.findIndex(p=>p.frame_id===e.anchor_frame_id||p.frame_id===e.frame_id&&p.time===e.time);if(ix>=0&&ix!==poseIndex)select(ix);
      setTab('overview');seek(e);get('review-media').scrollIntoView({block:'center'});};
    return b;
  }
  function renderThread() {
    const p=pose();if(!p)return;
    const group=coachScope==='group',label=get('rep-list').children[poseIndex]?.dataset.actionLabel||'当前片段';
    const {start,end}=segment();
    get('coach-context').textContent=group?'整组训练':label+' · '+viewName(p.view)+' · '+start.toFixed(2)+'–'+end.toFixed(2)+' 秒';
    for(const button of get('coach-scope').querySelectorAll('button')){
      button.setAttribute('aria-pressed',String(button.dataset.scope===coachScope));
    }
    const thread=get('coach-thread');thread.replaceChildren();
    for(const msg of threads.get(group?'group':p.id)||[]) {
      const el=newNode('article','',msg.role==='user'?'coach-query':'coach-answer');el.append(newNode('p',msg.text));
      if(msg.evidence?.length){const refs=newNode('footer');for(const e of msg.evidence.filter(e=>Number.isFinite(e.time)))refs.append(evidenceLink(e));
        if(!group&&['depth','boundary','practice'].includes(msg.topic)&&p.view==='side'&&p.evaluation?.ground?.status!=='confirmed'&&(p.original_available||p.overlay_available)){
          const calibrate=newNode('button',p.evaluation?.ground?.status==='candidate'?'核对地面线':'标出地面线');calibrate.type='button';calibrate.onclick=()=>{setTab('evidence');markGround();};refs.append(calibrate);
        }el.append(refs);}
      if(msg.guides?.length){
        const section=newNode('details','','metric-guides');
        section.append(newNode('summary','指标说明与复练'));
        for(const guide of msg.guides){
          const multi=msg.guides.length>1;
          const item=newNode(multi?'details':'div');
          const unit=guide.manual?'人工回看':guide.unit;
          item.append(newNode(multi?'summary':'strong',guide.name+' · '+guide.view+' · '+unit));
          for(const [label,key] of [['看什么','definition'],['使用条件','condition'],['怎么判断','interpretation'],
            ['看不清时','missing'],['下一组','practice'],['怎样复核','verify']]){
            const line=newNode('p');line.append(newNode('strong',label+'　'),guide[key]);item.append(line);
          }
          section.append(item);
        }
        el.append(section);
      }
      if(msg.sources?.length){const s=newNode('details');s.append(newNode('summary','知识来源'));
        for(const r of msg.sources){if(!/^https:\/\//i.test(r.url||'')){s.append(newNode('p',r.title||r.id));continue;}
          const a=newNode('a',r.title||r.id);a.href=r.url;a.target='_blank';a.rel='noopener noreferrer';s.append(a);}el.append(s);}
      thread.append(el);
    }
    const prompts=get('coach-prompts');prompts.replaceChildren();
    const squat=packet.task==='bodyweight_squat'||!packet.task;
    const options=group?['这组有几次完整动作？',squat?'解读整组动作':'哪一次节奏变化最大？']:
      squat&&p.view==='front'?
        ['解读这次动作','这次膝盖的走向怎样？']:['解读这次动作','这次节奏怎么样？'];
    if(squat)options.push(group?'下一组怎么练？':p.view==='front'?'髋踝高度差怎么看？':'躯干倾斜怎么看？');
    if(squat && !group)options.push(p.view==='front'?'左右对称吗？':'前倾太多了吗？');
    if(squat && group && packet.poses.length>=2)options.push('这组节奏稳定吗？');
    for(const text of options){const b=newNode('button',text);b.type='button';b.onclick=()=>{get('coach-question').value=text;get('coach-form').requestSubmit();};prompts.append(b);}
    if(group && squat && packet.poses.length>=2){
      const chooser=newNode('details','', 'coach-rep-choice');
      chooser.append(newNode('summary','选择两次动作对比'));
      const ordered=[...packet.poses].sort((a,b)=>a.time-b.time);
      const selectors=['先看','再看'].map(title=>{
        const label=newNode('label',title),select=newNode('select');
        const empty=newNode('option','请选择');empty.value='';select.append(empty);
        ordered.forEach((rep,i)=>{
          const option=newNode('option','第 '+(i+1)+' 段 · '+viewName(rep.view)+' '+fmt(rep.time));
          option.value=String(i+1);select.append(option);
        });
        label.append(select);chooser.append(label);return select;
      });
      const compare=newNode('button','比较所选动作');compare.type='button';compare.disabled=true;
      for(const select of selectors)select.onchange=()=>{
        compare.disabled=selectors.some(s=>!s.value)||selectors[0].value===selectors[1].value;
      };
      compare.onclick=()=>{
        get('coach-question').value='比较第'+selectors[0].value+'次和第'+selectors[1].value+'次的整体表现';
        get('coach-form').requestSubmit();
      };
      chooser.append(compare);prompts.append(chooser);
    }
  }
  for(const button of get('coach-scope').querySelectorAll('button')){
    button.addEventListener('click',()=>{
      if(coachScope===button.dataset.scope)return;
      cancelAnswer();coachScope=button.dataset.scope;get('coach-question').value='';renderThread();
    });
  }
  get('coach-form').addEventListener('submit',async ev=>{
    ev.preventDefault();const p=pose(),question=get('coach-question').value.trim();if(!question||!p||answerController)return;
    const scope=coachScope,group=scope==='group',threadId=group?'group':p.id;
    const list=threads.get(threadId)||[];threads.set(threadId,list);activeQuestion=list;const prev=list.filter(m=>m.role==='assistant').at(-1)?.topic;
    list.push({role:'user',text:question});get('coach-question').value='';get('coach-send').disabled=true;renderThread();
    get('coach-status').hidden=false;get('coach-status').textContent='正在核对本次训练读数…';
    const ac=new AbortController();answerController=ac;const timeout=setTimeout(()=>ac.abort('timeout'),45000);
    try {const payload=interpretationPayload(packet,record?.report,group?null:p);
      const response=await fetch('/api/app/motion/interpret',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({report:payload,question,scope,frame_id:group?null:p.frame_id,previous_topic:prev}),signal:ac.signal});
      if(!response.ok)throw Error('解读服务暂时无法读取这条记录。');const result=await response.json();if(!result.answer)throw Error('本次解读没有返回可显示的内容。');
      if(ac===answerController){
        list.push({role:'assistant',text:result.answer,evidence:result.evidence,sources:result.sources,topic:result.topic,guides:result.metric_guides});
        get('coach-status').textContent=result.api_status==='unavailable'?'模型 API 暂不可用，已显示本地解读。':'';
      }
    }catch(err){if(ac===answerController){list.pop();get('coach-question').value=question;get('coach-status').textContent=ac.signal.aborted?'等待解读超时，可重新发送。':(err.message==='Failed to fetch'?'本机解读服务尚未连接。':err.message);}}
    finally{clearTimeout(timeout);if(ac===answerController){answerController=null;activeQuestion=null;get('coach-send').disabled=false;get('coach-status').hidden=!get('coach-status').textContent;renderThread();}}
  });
  function reset() {
    roomButton.hidden=true;
    document.getElementById('squat-room-dialog')?.close();
    closeExpanded(false);
    halt();cancelAnswer();++stillTicket;++sourceTicket;packet=null;record=null;poseIndex=-1;threads.clear();media='';mediaTime=null;initialSeek=null;sprite=null;originalSample=false;clock.hidden=true;resumeSegment=false;
    phaseList.replaceChildren();phases=[];activePhase=null;phasePart='leg';sampleFrames=null;coachScope='segment';++phaseRenderTicket;
    get('review-phase-detail').hidden=true;playbackMessage();video.controls=true;
    calibrationTicket++;sourceUrl='';clockFrames=[];lastPresented=null;overlay.hidden=true;overlayButton.hidden=true;
    if(videoFrameTicket)video.cancelVideoFrameCallback(videoFrameTicket);videoFrameTicket=0;
    video.removeAttribute('src');video.load();delete document.body.dataset.reviewTab;document.body.classList.remove('generic-review','example-review','sample-detail');
    for(const id of ['session-overview','review-media','review-charts','review-coach','review-phases'])get(id).hidden=true;
    get('review-title').textContent='训练复盘';get('coach-question').value='';savePulldown.hidden=true;
    get('session-info').hidden=true;get('session-info').open=false;
    get('session-observations').hidden=true;
  }
  function load(next,raw=null,url='') {
    reset();packet=next;record=raw;sourceUrl=mediaSource(url);media=sourceUrl;originalSample=media.endsWith('/assets/motion-sample.mp4');
    sampleMedia=sampleMediaFor(raw);
    roomButton.textContent=raw?.spatial_motion?.runs?.length?'三维复盘 · 双侧分身':'三维复盘';
    document.body.classList.toggle('example-review',originalSample);
    const empty=packet&&!packet.poses.length&&emptyReviewSummary(raw?.report);
    if(!packet||(!packet.poses.length&&!empty))return;
    clockFrames=raw?.report?.samples||[];
    if(raw&&sourceUrl){
      overlayButton.hidden=!clockFrames.some(r=>r.squat_observation?.kpts_xy);
      overlayButton.setAttribute('aria-pressed',String(showOverlay));overlayButton.textContent=showOverlay?'隐藏骨架':'显示骨架';
      for(const p of packet.poses){p.original_available=true;p.overlay_available=!!p.native_points?.length;}
    }
    document.body.classList.toggle('generic-review',!!packet.generic);
    get('review-title').textContent=TASK_LABELS[packet.task||'bodyweight_squat']||'训练复盘';
    roomButton.hidden=packet.task!=='bodyweight_squat' || !packet.poses.length;
    get('session-overview').hidden=false;
    get('session-count').textContent=reviewCount(packet.poses,packet.task||raw?.report?.config?.task||'bodyweight_squat');
    get('session-overview').querySelector('.review-tabs').hidden=!!empty;
    get('session-count-label').textContent='起止完整';
    const interval=raw?.report?.config?.analysis_range||packet.analysis_range||raw?.presentation;
    const start=interval?.start,end=raw?.report?.result_lifecycle?.status==='partial'?
      Math.min(interval?.end??Infinity,raw?.presentation?.end??raw?.report?.samples?.at(-1)?.source_seconds??Infinity):interval?.end;
    const duration=Number.isFinite(start)&&Number.isFinite(end)&&end>=start?end-start:null;
    get('session-time-label').textContent=Number.isFinite(duration)?'复盘片长':empty?'采样帧':'可回看片段';
    get('session-complete').textContent=Number.isFinite(duration)?duration.toFixed(2)+' 秒':empty?empty.samples:packet.poses.length+' 段';
    const range=get('session-time-range');
    const rangeLabel=Number.isFinite(duration)&&start!==0?start.toFixed(2)+'–'+end.toFixed(2)+' 秒':'';
    const sampling=samplingLabel(reportSampling(raw?.report));
    const run=raw?.report?.result_lifecycle;
    const elapsed=run?.status==='completed'&&Number.isFinite(run.time_to_report_ms)
      ?'报告用时 '+(run.time_to_report_ms/1000).toFixed(1)+' 秒':'';
    const lowOnly=raw?.report?.repetition_analysis?.low_reach_only?raw.report.action_summary?.text:'';
    range.textContent=[rangeLabel,sampling,elapsed].filter(Boolean).join(' · ');
    const observations=get('session-observations');
    observations.textContent=[frontProjectionEvidence(raw?.report)?.text,wristReturnEvidence(raw?.report)?.text,lowOnly].filter(Boolean).join(' · ');
    observations.hidden=!observations.textContent;
    savePulldown.hidden=raw?.report?.config?.task!=='lat_pulldown';
    get('session-info').hidden=!range.textContent;
    get('session-views').textContent=empty?empty.views:[...new Set(packet.poses.map(p=>viewName(p.view)))].join(' / ');
    const list=get('rep-list'),navigationTitle=get('rep-navigation-title');list.replaceChildren();
    list.hidden=packet.poses.length<2;
    navigationTitle.hidden=!!empty||!Number.isFinite(duration);
    navigationTitle.textContent=`可回看 ${packet.poses.length} 段`;
    for(const [i,p] of packet.poses.entries()){
      const label=`第 ${i+1} 段`;
      const b=newNode('button',label);b.dataset.actionLabel=label;
      b.setAttribute('aria-label',label+'，'+(p.action?.complete?'起止完整':'边界待确认')+'，'+viewName(p.view)+'，'+fmt(p.time));b.onclick=()=>select(i);list.append(b);}
    if(empty)return;
    tab=defaultTab;if(media)video.src=media;restoreMedia();
  }
  function update(index) {
    if(!packet?.poses[index])return;
    if(poseIndex!==index){cancelAnswer();get('coach-question').value='';}
    poseIndex=index;resumeSegment=false;const p=pose();document.body.classList.toggle('generic-review',!!packet.generic||!!p.generic);const buttons=get('rep-list').children;
    for(let i=0;i<buttons.length;i++)buttons[i].setAttribute('aria-pressed',String(i===index));
    get('review-media-title').textContent=originalSample&&packet.poses.length===1
      ? viewName(p.view)+'回放'
      : `第 ${index+1} 段 · `+(p.action?.kind==='bilateral_wrist_elbow_return'?'双侧腕肘往返 · ':'')+viewName(p.view);
    finding.replaceChildren();finding.hidden=!p.evaluation?.headline;
    if(!finding.hidden){
      const leg=({left:'左侧',right:'右侧'})[p.evaluation.reference_leg]||'';
      const jump=newNode('button',(leg?leg+'低位':'低位画面')+' · '+fmt(p.time)+' ↗');jump.type='button';jump.onclick=()=>seek(p);
      const e=p.evaluation;
      const needsLine=p.view==='side'&&e.depth_goal==='parallel'&&e.ground?.status!=='confirmed'&&Number.isFinite(e.angle?.internal_value);
      const primary=e.topics?.length?quickFinding(p,e.ground?.status==='confirmed'?'depth':null):null;
      if(needsLine){
        finding.append(newNode('strong','要判断是否蹲到平行，先确认脚边地面。'),jump);
      }else if(primary?.advice&&Number.isFinite(primary.time)){
        jump.textContent=primary.evidence+' ↗';
        jump.onclick=()=>seek({time:primary.time,frame_id:primary.topic.frame_id});
        finding.append(newNode('strong',primary.advice),jump);
        if(primary.basis)finding.append(newNode('p',primary.basis));
      }else finding.append(jump,newNode('p',e.headline));
      if(e.selection?.mixed_legs)finding.append(newNode('p','这组没有全程可用的同一侧。请按测量侧分别比较。'));
      if(e.ground?.reason==='ground_inconsistent')finding.append(newNode('p','脚边的线在前后帧不一致，请在低位原图上沿地面标出两点。'));
      if(p.view==='side'&&e.ground?.status!=='confirmed'&&Number.isFinite(e.angle?.internal_value)){
        if((p.original_available||p.overlay_available)&&(sourceUrl||!record)){
          const edit=newNode('button',e.ground?.status==='candidate'?'核对地面线':'标出地面线');
          edit.type='button';edit.onclick=()=>{setTab('evidence');markGround();};
          jump.after(edit);
        }else if(needsLine)finding.append(newNode('p','请关联原片，或从侧面补拍整只鞋和脚边地面。'));
      }
    }
    const boundary=boundaryHint(p);
    if(boundary){
      finding.hidden=false;
      const note=newNode('p',boundary);
      note.className='boundary-note';
      finding.prepend(note);
    }
    if(originalSample)renderPhases();
    seek(sampleDetail()?{time:segment().start}:p,false);setTab(tab);
  }
  async function sourceFrame(p,kind) {
    const c=document.createElement('canvas'),ctx=c.getContext('2d'),ticket=sourceTicket;
    if(sprite){
      const exact=p.time*sampleMedia.fps,n=Math.round(exact);
      if(n<0||n>=sampleMedia.frames||Math.abs(exact-n)>.025)throw Error('该时刻没有严格对应的原片帧。');
      const bounds=sampleFrameBounds(sprite,n,sampleMedia),[,,w,h]=bounds;
      c.width=w;c.height=h;ctx.drawImage(sprite,...bounds,0,0,w,h);
    }else{
      const v=video;if(!media||v.readyState<1)throw Error('对应的原片尚未载入，请稍后重试。');
      halt();initialSeek=null;
      const target=evidenceTime(p.time);
      if(Math.abs(v.currentTime-target)>.0001||v.seeking){
        await new Promise((resolve,reject)=>{
          let timeout;
          const done=()=>{clearTimeout(timeout);v.removeEventListener('seeked',onSeek);v.removeEventListener('error',onError);};
          const onSeek=()=>{done();resolve();};
          const onError=()=>{done();reject(Error('这帧原片无法解码。'));};
          v.addEventListener('seeked',onSeek);v.addEventListener('error',onError);
          timeout=setTimeout(onError,5000);v.currentTime=target;
        });
      }
      if(ticket!==sourceTicket||Math.abs(v.currentTime-p.time)>.004||!v.videoWidth)throw Error('练习位置已改变，请重新选择该帧。');
      c.width=v.videoWidth;c.height=v.videoHeight;ctx.drawImage(v,0,0);
    }
    if(kind==='overlay')drawSkeleton(c,p,true);
    return createImageBitmap(c);
  }
  async function calibrate(p,line){
    if(!record||!sourceUrl)return;
    const ticket=++calibrationTicket,report=record.report,goal=report.squat_assessment?.coaching_goal;
    const r=await fetch('/api/app/motion/review',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({report,goal:goal?.id?{id:goal.id,selected_by:goal.selected_by}:null,reference_leg:report.squat_assessment?.reference_leg_preference||report.config.side||'auto',
        ground_calibration:{frame_id:p.frame_id,source_seconds:p.time,track_id:p.track_id,line}})});
    if(!r.ok)throw Error('这段记录未通过地面线复核，已保留原读数。');
    const assessment=await r.json();
    const nextRecord={...record,report:{...report,squat_assessment:assessment}},nextPacket=await packetFromRecord(nextRecord);
    if(ticket===calibrationTicket){nextPacket.selected_frame_id=p.frame_id;recalibrated(nextPacket,nextRecord,sourceUrl);}
  }
  function playSegment(){setTab('overview');get('review-segment-play').click();get('review-media').scrollIntoView({block:'center'});}
  function attachTwin(spatial){
    if(!spatial?.source || record?.source_identity?.sha256!==spatial.source)return;
    record.spatial_motion=spatial;
    get('squat-room-dialog')?.dispatchEvent(new CustomEvent('twinUpdated',{detail:spatial}));
    roomButton.textContent=spatial.runs.length?'三维复盘 · 双侧分身':'三维复盘';
  }
  return {load,update,reset,setTab,seek,openMoment,attachTwin,playSegment,pause:()=>{closeExpanded(false);halt();},sourceFrame,calibrate,hasPicture:()=>!!record&&!!sourceUrl,
    canReplay:()=>!!media||!!sprite||!!record?.frames?.some(f=>f.jpeg),dispose:reset};
}
