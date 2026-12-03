import {buildLowReview,buildReviewCharts,REVIEW_SCHEMA,MAX_REVIEW_POSES} from './motion-analysis-state.js';
import {motionGroups,motionTimeline} from './motion-group-report.js';
import {TASK_LABELS,reportSampling,samplingLabel} from './motion-state.js';
import {renderReviewCharts} from './motion-review-charts.js';
import {frontProjectionEvidence,pulldownReviewMarkdown,wristReturnEvidence} from './motion-review.js';

const get=id=>document.getElementById(id);
const viewName=view=>({front:'正面',side:'侧面',turn:'转身'})[view]||'待确认';
const fmt=n=>Number.isFinite(n)?n.toFixed(2)+' 秒':'—';
const bodyEdges=[[5,6],[5,7],[7,9],[6,8],[8,10],[5,11],[6,12],[11,12],[11,13],[13,15],[12,14],[14,16]];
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
export function interpretationPayload(packet,report){
  const poses=packet.poses.map(({id,frame_id,time,view,evaluation,action,track_id})=>({id,frame_id,time,view,evaluation,action,track_id}));
  const payload={task:packet.task||'bodyweight_squat',poses,references:packet.references||{}};
  if(!report)return payload;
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
  if(p.jpeg||!p.native_points?.length)return;
  const c=document.createElement('canvas');c.width=Math.max(1,Math.min(640,p.width));c.height=Math.max(1,Math.round(c.width*p.height/p.width));
  if(drawSkeleton(c,p)) {p.jpeg=c.toDataURL('image/jpeg',.74).split(',')[1];p.picture_reason='按本帧已有关键点绘制。';}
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
    const group=motionGroups(report,report.squat_assessment,span).find(g=>g.sampleCount>0);
    if(!group)continue;
    const rows=span.rows;
    const actions=group.complete.length?group.complete:[{start:rows[0],end:rows.at(-1),row:rows[Math.floor(rows.length/2)],complete:false}];
    for(const [idx,a] of actions.entries()) {
      const r=a.row,start=a.start.source_seconds,end=a.end.source_seconds;
      const front=a.event?.kind==='front_bilateral_squat_cycle_candidate';
      const observed=r.squat_observation||{},pose={id:span.view+'-'+r.frame_id+'-'+idx,frame_id:r.frame_id,time:r.source_seconds,start,end,track_id:r.track_id,view:r.view,
        width:observed.width||405,height:observed.height||720,native_points:observed.kpts_xy||[],joint_eligibility:observed.joint_eligibility||[],
        generic:true,knees:{},range_results:[],foot:[],body:[],tempo:[],label:front?'正面髋部投影转折':a.complete?'动作转折':'片段中段',completion:front?'正面上下往返候选':a.complete?'完整动作候选':'已观测片段',
        values:Object.entries(r.metrics||{}).filter(([key,v])=>Number.isFinite(v)&&report.metric_definitions?.[key]).map(([key,v])=>({label:report.metric_definitions[key].label||key,value:v,unit:report.metric_definitions[key].unit})),
        action:{start,end,side:group.side,kind:a.event?.kind,complete:!!a.complete,points:[a.start,r,a.end].map((q,i)=>({time:q.source_seconds,frame_id:q.frame_id,label:['开始','中段','结束'][i]})),boundary_note:front?'依据正面双腿和髋部的连续画面投影。':a.complete?'记录含动作起止和转折。':'仅按连续有效观测划出片段。'}};
      result.push(pose);if(result.length===MAX_REVIEW_POSES)return result;
    }
  }
  return result;
}
// Bundled examples and reopened records use the same source clock as the editor.
export async function packetFromRecord(record) {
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
  for(const p of packet.poses)addObservedPicture(p);
  return packet;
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
  const overlay=document.createElement('canvas'),overlayButton=document.createElement('button');
  overlay.className='video-observations';overlay.hidden=true;overlay.setAttribute('aria-hidden','true');video.after(overlay);
  overlayButton.className='overlay-choice';overlayButton.type='button';overlayButton.textContent='显示骨架';overlayButton.hidden=true;
  get('review-media').querySelector('header').append(overlayButton);
  const finding=document.createElement('section');finding.className='key-reading';finding.hidden=true;
  get('review-media').append(finding);
  const savePulldown=document.createElement('button');savePulldown.type='button';savePulldown.hidden=true;
  savePulldown.textContent='导出下拉复盘';get('session-info').before(savePulldown);
  savePulldown.onclick=()=>{
    if(record?.report?.config?.task!=='lat_pulldown')return;
    const file=new Blob([pulldownReviewMarkdown(record.report)],{type:'text/markdown;charset=utf-8'});
    const link=document.createElement('a'),url=URL.createObjectURL(file);link.href=url;link.download='lat-pulldown-review.md';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  let showOverlay=true,clockFrames=[],videoFrameTicket=0,lastPresented=null,chartCursor=null,initialSeek=null;
  function seekOnLoad(){
    if(!initialSeek||!video.paused||video.seeking||video.readyState<1)return;
    const {time,attempts,retry}=initialSeek;
    if(attempts>0&&(!retry||video.readyState<2))return;
    initialSeek.attempts++;initialSeek.retry=false;
    video.currentTime=time;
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
    const hz=originalSample?15:config?.source_rate_basis==='constant'?config.source_fps:null;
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
  const slider=document.createElement('input');
  slider.type='range';slider.className='source-clock';slider.min='0';slider.step='0.01';slider.hidden=true;
  slider.setAttribute('aria-label','原片播放位置');get('review-media').querySelector('.review-screen').after(slider);
  const pose=()=>packet?.poses[poseIndex];
  const newNode=(tag,txt,cls)=>{const el=document.createElement(tag);if(txt)el.textContent=txt;if(cls)el.className=cls;return el;};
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
    if(next!==tab)halt();
    tab=next;document.body.dataset.reviewTab=tab;
    for(const name of ['overview','evidence','coach'])get('tab-'+name).setAttribute('aria-pressed',String(name===tab));
    get('review-coach').hidden=tab!=='coach';
    get('review-media').hidden=tab==='coach'||(tab==='evidence'&&!packet.generic&&!pose()?.generic);
    get('review-charts').hidden=tab!=='overview';
    get('review-segment-details').textContent=tab==='evidence'?'回到整组趋势':'查看该段细节';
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
    get('review-segment-play').hidden=!(media||sprite||record?.frames?.some(f=>f.jpeg));
    slider.hidden=!sprite;
    get('review-segment-play').textContent='播放这一段';
  }
  function showSprite(time) {
    if(!sprite)return;
    const q=Math.min(97,Math.max(0,Math.floor(time*15+1e-6)));
    const w=sprite.naturalWidth/10,h=sprite.naturalHeight/10;
    if(stage.width!==540||stage.height!==960){stage.width=540;stage.height=960;}
    const ctx=stage.getContext('2d');
    ctx.drawImage(sprite,(q%10)*w,Math.floor(q/10)*h,w,h,0,0,stage.width,stage.height);
    drawFrameOverlay(stage,q/15);
    syncChart(q/15);
    stage.hidden=false;mediaEmpty.hidden=true;slider.value=String(time);mediaTime=time;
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
    halt();restoreMedia();mediaTime=q.time;get('media-position').textContent=fmt(q.time);
    if(sprite)showSprite(q.time);
    else if(media){
      if(video.readyState<2||initialSeek){initialSeek={time:q.time,attempts:0,retry:false};seekOnLoad();}
      else video.currentTime=q.time;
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
  });
  for(const type of ['pointerdown','keydown','play'])video.addEventListener(type,()=>{initialSeek=null;});
  video.addEventListener('timeupdate',()=>{if(!video.hidden){get('media-position').textContent=fmt(video.currentTime);if(!video.requestVideoFrameCallback)updateFromPlaybackClock();}if(segmentEnd!==null&&video.currentTime>=segmentEnd)halt();});
  slider.addEventListener('input',()=>{halt();showSprite(Number(slider.value));});
  video.addEventListener('error',async()=>{
    if(!media||video.currentSrc&&video.currentSrc!==media)return;
    if(originalSample&&media.endsWith('.mp4')){
      initialSeek=Number.isFinite(mediaTime)?{time:mediaTime,attempts:0,retry:false}:null;
      media=new URL('/assets/motion-sample.webm',location.origin).href;video.src=media;return;
    }
    media='';const ticket=sourceTicket;restoreMedia();const p=pose();if(p)seek(p,false);
    if(originalSample){
      const img=new Image();img.src='/assets/motion-sample-frames.jpg';
      try{await img.decode();if(ticket!==sourceTicket||!originalSample)return;sprite=img;
        slider.max=String(98/15);restoreMedia();showSprite(mediaTime??p?.time??0);
      }catch{/* Stored skeleton frames remain available. */}
    }
  });
  get('review-segment-play').addEventListener('click',async()=>{
    const p=pose();if(!p)return;if(!video.paused||requestStop){halt();get('review-segment-play').textContent='播放这一段';return;}
    const start=p.action?.start??p.start,end=p.action?.end??p.end;
    if(media){initialSeek=null;video.currentTime=start;segmentEnd=end;try{await video.play();}catch{get('media-position').textContent='播放尚未开始，可使用原片播放键。';}return;}
    if(sprite){
      const begin=Number(slider.value)>=start&&Number(slider.value)<end-.075?Number(slider.value):start;
      const began=performance.now();let timer=0;
      get('review-segment-play').textContent='暂停';
      requestStop=()=>{cancelAnimationFrame(timer);get('review-segment-play').textContent='播放这一段';};
      const tick=now=>{const time=Math.min(end,begin+(now-began)/1000);showSprite(time);if(time>=end){halt();return;}timer=requestAnimationFrame(tick);};
      timer=requestAnimationFrame(tick);return;
    }
    const frames=(record?.frames||[]).filter(f=>f.source_seconds>=start&&f.source_seconds<=end).sort((a,b)=>a.source_seconds-b.source_seconds);
    if(!frames.length)return;
    get('review-segment-play').textContent='暂停';const began=performance.now();let prev=-1,timer=0;
    requestStop=()=>{cancelAnimationFrame(timer);get('review-segment-play').textContent='播放这一段';};
    const tick=now=>{const time=start+(now-began)/1000;let i=prev;while(i+1<frames.length&&frames[i+1].source_seconds<=time)i++;
      if(time>end){halt();return;}
      if(i!==prev){prev=i;if(i>=0){showStill(frames[i],null);syncChart(frames[i].source_seconds);}}
      if(i<0||time-frames[i].source_seconds>.21){++stillTicket;stage.hidden=true;mediaEmpty.hidden=false;mediaEmpty.textContent='这个时刻没有骨架观测。';}
      get('media-position').textContent=fmt(time);timer=requestAnimationFrame(tick);};timer=requestAnimationFrame(tick);
  });
  video.addEventListener('play',()=>{get('review-segment-play').textContent='暂停';});
  video.addEventListener('pause',()=>{get('review-segment-play').textContent='播放这一段';});
  get('review-segment-details').addEventListener('click',()=>{
    const next=tab==='overview'?'evidence':'overview';
    setTab(next);
    get('tab-'+next).focus();
  });
  function cancelAnswer(){answerController?.abort();answerController=null;if(activeQuestion?.at(-1)?.role==='user')activeQuestion.pop();activeQuestion=null;get('coach-send').disabled=false;get('coach-status').hidden=true;}
  function evidenceLink(e) {
    const b=newNode('button',(e.label||'回看依据')+' · '+fmt(e.time));b.type='button';
    b.onclick=()=>{const ix=packet.poses.findIndex(p=>p.frame_id===e.anchor_frame_id||p.frame_id===e.frame_id&&p.time===e.time);if(ix>=0&&ix!==poseIndex)select(ix);
      setTab('overview');seek(e);get('review-media').scrollIntoView({block:'center'});};
    return b;
  }
  function renderThread() {
    const p=pose();if(!p)return;
    get('coach-context').textContent='片段 '+(poseIndex+1)+' · '+viewName(p.view)+' · '+fmt(p.time);
    const thread=get('coach-thread');thread.replaceChildren();
    for(const msg of threads.get(p.id)||[]) {
      const el=newNode('article','',msg.role==='user'?'coach-query':'coach-answer');el.append(newNode('p',msg.text));
      if(msg.evidence?.length){const refs=newNode('footer');for(const e of msg.evidence.filter(e=>Number.isFinite(e.time)))refs.append(evidenceLink(e));
        if(msg.topic==='depth'&&p.evaluation?.ground?.status!=='confirmed'&&(p.original_available||p.overlay_available)){
          const calibrate=newNode('button','标出地面线');calibrate.type='button';calibrate.onclick=()=>{setTab('evidence');markGround();};refs.append(calibrate);
        }el.append(refs);}
      if(msg.sources?.length){const s=newNode('details');s.append(newNode('summary','知识来源'));
        for(const r of msg.sources){if(!/^https:\/\//i.test(r.url||'')){s.append(newNode('p',r.title||r.id));continue;}
          const a=newNode('a',r.title||r.id);a.href=r.url;a.target='_blank';a.rel='noopener noreferrer';s.append(a);}el.append(s);}
      thread.append(el);
    }
    const prompts=get('coach-prompts');prompts.replaceChildren();
    const options=packet.task==='bodyweight_squat'||!packet.task?(p.view==='side'?['我蹲到位了吗？','这次节奏怎么样？']:['膝盖的走向怎样？','这次站距是多少？']):['这组完成了几次？','这次节奏怎么样？'];
    for(const text of options){const b=newNode('button',text);b.type='button';b.onclick=()=>{get('coach-question').value=text;get('coach-form').requestSubmit();};prompts.append(b);}
  }
  get('coach-form').addEventListener('submit',async ev=>{
    ev.preventDefault();const p=pose(),question=get('coach-question').value.trim();if(!question||!p||answerController)return;
    const list=threads.get(p.id)||[];threads.set(p.id,list);activeQuestion=list;const prev=list.filter(m=>m.role==='assistant').at(-1)?.topic;
    list.push({role:'user',text:question});get('coach-question').value='';get('coach-send').disabled=true;renderThread();
    get('coach-status').hidden=false;get('coach-status').textContent='正在核对本次训练读数…';
    const ac=new AbortController();answerController=ac;const timeout=setTimeout(()=>ac.abort('timeout'),45000);
    try {const payload=interpretationPayload(packet,record?.report);
      const response=await fetch('/api/app/motion/interpret',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({report:payload,question,frame_id:p.frame_id,previous_topic:prev}),signal:ac.signal});
      if(!response.ok)throw Error('解读服务暂时无法读取这条记录。');const result=await response.json();if(!result.answer)throw Error('本次解读没有返回可显示的内容。');
      if(ac===answerController)list.push({role:'assistant',text:result.answer,evidence:result.evidence,sources:result.sources,topic:result.topic});
    }catch(err){if(ac===answerController){list.pop();get('coach-question').value=question;get('coach-status').textContent=ac.signal.aborted?'等待解读超时，可重新发送。':(err.message==='Failed to fetch'?'本机解读服务尚未连接。':err.message);}}
    finally{clearTimeout(timeout);if(ac===answerController){answerController=null;activeQuestion=null;get('coach-send').disabled=false;get('coach-status').hidden=list.at(-1)?.role==='assistant'&&get('coach-question').value!==question;renderThread();}}
  });
  function reset() {
    closeExpanded(false);
    halt();cancelAnswer();++stillTicket;++sourceTicket;packet=null;record=null;poseIndex=-1;threads.clear();media='';mediaTime=null;initialSeek=null;sprite=null;originalSample=false;slider.hidden=true;
    calibrationTicket++;sourceUrl='';clockFrames=[];lastPresented=null;overlay.hidden=true;overlayButton.hidden=true;
    if(videoFrameTicket)video.cancelVideoFrameCallback(videoFrameTicket);videoFrameTicket=0;
    video.removeAttribute('src');video.load();delete document.body.dataset.reviewTab;document.body.classList.remove('generic-review');
    for(const id of ['session-overview','review-media','review-charts','review-coach'])get(id).hidden=true;
    get('review-title').textContent='训练复盘';get('coach-question').value='';savePulldown.hidden=true;
    get('session-info').hidden=true;get('session-info').open=false;
    get('session-observations').hidden=true;
  }
  function load(next,raw=null,url='') {
    reset();packet=next;record=raw;sourceUrl=mediaSource(url);media=sourceUrl;originalSample=media.endsWith('/assets/motion-sample.mp4');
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
    get('session-overview').hidden=false;get('session-count').textContent=empty?'待确认':packet.poses.length;
    get('session-overview').querySelector('.review-tabs').hidden=!!empty;
    get('session-count-label').textContent=empty?'动作次数':packet.mixed?'动作片段':packet.generic?(packet.poses.every(p=>p.action?.complete)?'疑似完整次数':'可回看片段'):'低位片段';
    const interval=raw?.report?.config?.analysis_range||packet.analysis_range||raw?.presentation;
    const start=interval?.start,end=raw?.report?.result_lifecycle?.status==='partial'?
      Math.min(interval?.end??Infinity,raw?.presentation?.end??raw?.report?.samples?.at(-1)?.source_seconds??Infinity):interval?.end;
    const duration=Number.isFinite(start)&&Number.isFinite(end)&&end>=start?end-start:null;
    get('session-time-label').textContent=Number.isFinite(duration)?'复盘片长':empty?'采样帧':'疑似完整次数';
    get('session-complete').textContent=Number.isFinite(duration)?duration.toFixed(2)+' 秒':empty?empty.samples:packet.poses.filter(p=>p.action?.complete).length;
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
    const list=get('rep-list');list.replaceChildren();
    list.hidden=packet.poses.length<2;
    for(const [i,p] of packet.poses.entries()){const b=newNode('button',String(i+1).padStart(2,'0')+' · '+viewName(p.view));
      b.setAttribute('aria-label','片段 '+(i+1)+'，'+viewName(p.view)+'，'+fmt(p.time));b.onclick=()=>select(i);list.append(b);}
    if(empty)return;
    tab=defaultTab;if(media)video.src=media;restoreMedia();
  }
  function update(index) {
    if(!packet?.poses[index])return;
    if(poseIndex!==index){cancelAnswer();get('coach-question').value='';}
    poseIndex=index;const p=pose();document.body.classList.toggle('generic-review',!!packet.generic||!!p.generic);const buttons=get('rep-list').children;
    for(let i=0;i<buttons.length;i++)buttons[i].setAttribute('aria-pressed',String(i===index));
    get('review-media-title').textContent='片段 '+(index+1)+' · '+(p.action?.kind==='bilateral_wrist_elbow_return'?'双侧腕肘往返 · ':'')+viewName(p.view);
    finding.replaceChildren();finding.hidden=!p.evaluation?.headline;
    if(!finding.hidden){
      const leg=({left:'左侧',right:'右侧'})[p.evaluation.reference_leg]||'';
      const jump=newNode('button',(leg?leg+'低位':'低位画面')+' · '+fmt(p.time)+' ↗');jump.type='button';jump.onclick=()=>seek(p);
      finding.append(jump,newNode('p',p.evaluation.headline));
    }
    get('review-segment-details').textContent=tab==='evidence'?'回到整组趋势':'查看该段细节';
    seek(p,false);setTab(tab);
  }
  async function sourceFrame(p,kind) {
    const c=document.createElement('canvas'),ctx=c.getContext('2d'),ticket=sourceTicket;
    if(sprite){
      const exact=p.time*15,n=Math.round(exact),w=sprite.naturalWidth/10,h=sprite.naturalHeight/10;
      if(n<0||n>97||Math.abs(exact-n)>.025)throw Error('该时刻没有严格对应的原片帧。');
      c.width=w;c.height=h;ctx.drawImage(sprite,(n%10)*w,Math.floor(n/10)*h,w,h,0,0,w,h);
    }else{
      const v=video;if(!media||v.readyState<1)throw Error('对应的原片尚未载入，请稍后重试。');
      halt();initialSeek=null;
      if(Math.abs(v.currentTime-p.time)>.001||v.seeking){
        await new Promise((resolve,reject)=>{
          let timeout;
          const done=()=>{clearTimeout(timeout);v.removeEventListener('seeked',onSeek);v.removeEventListener('error',onError);};
          const onSeek=()=>{done();resolve();};
          const onError=()=>{done();reject(Error('这帧原片无法解码。'));};
          v.addEventListener('seeked',onSeek);v.addEventListener('error',onError);
          timeout=setTimeout(onError,5000);v.currentTime=p.time;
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
      body:JSON.stringify({report,goal:goal?.id?{id:goal.id,selected_by:goal.selected_by}:null,reference_leg:report.config.side||'auto',
        ground_calibration:{frame_id:p.frame_id,source_seconds:p.time,track_id:p.track_id,line}})});
    if(!r.ok)throw Error('这段记录未通过地面线复核，已保留原读数。');
    const assessment=await r.json();
    const nextRecord={...record,report:{...report,squat_assessment:assessment}},nextPacket=await packetFromRecord(nextRecord);
    if(ticket===calibrationTicket){nextPacket.selected_frame_id=p.frame_id;recalibrated(nextPacket,nextRecord,sourceUrl);}
  }
  function playSegment(){setTab('overview');get('review-segment-play').click();get('review-media').scrollIntoView({block:'center'});}
  return {load,update,reset,setTab,seek,playSegment,pause:()=>{closeExpanded(false);halt();},sourceFrame,calibrate,hasPicture:()=>!!record&&!!sourceUrl,
    canReplay:()=>!!media||!!sprite||!!record?.frames?.some(f=>f.jpeg),dispose:reset};
}
