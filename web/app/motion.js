import {sampleTimes,motionSampleTimes,recordedAnalysisRate,analysisRate,prepareAnalysisDecoder,sampleIndex,clock,stepTime,validateSegments,resolveFrameSamples,captureGuide,freshAnalysisInput,motionRuntimeCompatible,measurementValue,measurementStatus,shouldRefreshMeasurements,TASK_LABELS} from './motion-state.js';
import {practiceReview,practiceComparison,reviewMetrics,frontProjectionEvidence,pulldownReviewMarkdown} from './motion-review.js';
import {packResult,unpackResult,digest,RESULT_LIMIT} from './motion-result.js';
import {assessmentModel,assessmentAt,assessmentMarkdown,assessmentComparison,isSupportedAssessment} from './squat-assessment.js';
import {buildLowReview,sameReviewChannel,currentReviewDelivery} from './motion-analysis-state.js';
import {createMotionWorkbench} from './motion-workbench.js';
import {createStudioSource} from './studio-source.js';
import {constantFrameSeek,precisionSourcePlan,readSourceRate,registeredSourceRate} from './motion-source-rate.js';
import {createQuickReview,referenceFromAnalysis} from './motion-quick-review.js';
import {squatCapturePlan} from './motion-state.js';
import {selectedFrameBox} from './motion-state.js';
import {nearbySubjectFrames} from './motion-subject-retry.js';
let studioSource=null;
let workbench=null,quickReview=null,flowPlaybackGeneration=0;
const $=id=>document.getElementById(id),LIMIT=64*1024*1024;
const metricRows=[['knee_internal_deg','膝关节'],['hip_internal_deg','髋关节'],['elbow_internal_deg','肘关节'],['trunk_tilt_deg','躯干倾斜'],['shank_tilt_deg','小腿倾斜'],['shoulder_tilt_deg','肩线倾斜']];
const defaults=()=>({view:'auto',side:'auto',source_fps:30,segments:[],subject_mode:'foreground_v2',analysis_range:null});
const makeSlot=id=>({id,video:$(id+'-video'),canvas:$(id+'-canvas'),file:null,url:null,config:defaults(),subjectSelection:null,frames:[],bytes:0,report:null,index:-1,current:null,draw:0,decoding:false,cached:false,resultOnly:false,position:0,sourceIdentity:null,inference:null,savedReview:null,originalReview:null,reviewCue:null,cycleIndex:0});
const slots={primary:makeSlot('primary'),compare:makeSlot('compare')};
const state={ready:false,busy:false,importing:false,exporting:false,cancelExport:false,active:'primary',playing:false,session:null,request:null,version:null,moreAngles:false,stopRequested:false,playTick:0,reviewEnd:null,preparation:null};
let preparationQueue=Promise.resolve();
let lowWindow=null,lowToken=crypto.randomUUID(),lowGeneration=0,lowEvidence=null,lastLowSlot=null,lastLowReport=null,lastLowPending=null,lowOverlayBusy=false,detailFrame=null,groundInspectRequest=null;
const active=()=>slots[state.active],loaded=()=>Object.values(slots).filter(s=>s.file);
function message(text,kind){
  const status=$('status');
  status.classList.toggle('sr-only',kind==='quiet');
  status.textContent=text;
  status.parentElement.dataset.attention=String(kind==='error'||/失败|无法|未连接|过期|超过|不支持|请先|正在停止|不可用/.test(text));
}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const selectedTask=()=>Object.hasOwn(TASK_LABELS,$('task').value)?$('task').value:'';
const preparationStatus=()=>state.preparation?.task===selectedTask()?state.preparation.status:'idle';
function prepareSelectedTask(){
  const task=selectedTask();
  if(!state.ready||!task||['pending','ready'].includes(preparationStatus()))return;
  const selection={task,status:'pending',error:''};
  state.preparation=selection;
  update();
  // Skip queued tasks superseded by a rapid change and ignore obsolete
  // responses. The next request reuses the same loaded observation models.
  const current=()=>state.preparation===selection&&selectedTask()===task;
  preparationQueue=preparationQueue.then(async()=>{
    if(!current())return;
    try{
      const result=await api('/api/app/motion/prepare',{task});
      if(result.prepared!==true||result.task!==task)throw Error('本机分析准备未完成，请重试。');
      selection.status='ready';
    }catch(error){
      selection.status='error';
      selection.error=error.message;
    }
    if(current())update();
  });
}
function addText(parent,tag,text){const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;}
function renderCaptureGuide(){
  const guide=captureGuide($('task').value);
  if(!guide)return;
  $('capture-guide').dataset.task=$('task').value;
  $('guide-heading').textContent=guide.title||'导入练习视频';$('guide-subtitle').textContent=guide.subtitle;
  document.querySelector('.stickman-scene').hidden=!guide.icon;
  if(guide.icon){
    $('guide-main-icon').setAttribute('href','#guide-'+guide.icon);
    $('guide-figure').setAttribute('aria-label',guide.imageLabel);
    $('guide-caption').textContent=guide.caption;
  }
  guide.steps.forEach((step,i)=>{
    $('guide-step-'+i).textContent=step.title;$('guide-detail-'+i).textContent=step.detail;
  });
}
async function api(path,body,signal){const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});const data=await r.json();if(!r.ok)throw Error(({app_update_required:'App 已更新。请用项目里的「启动运动分析」重新打开。',processing_busy:'模型正在处理其他任务，请稍后重试。',processing_unavailable:path.endsWith('/prepare')?'本机分析准备未完成，请重试。':'分析未完成，请检查视频或重新开始。',session_expired:'分析会话已结束，请重新分析。',invalid_saved_motion_review:'复盘数值或版本无法用于此次更新，原结果保持。'})[data.error]||'分析未完成，请检查视频或重新开始。');return data;}
function update(){
  syncLowWindow();quickReview?.update();document.body.dataset.task=$('task').value;
  const locked=state.busy||state.importing||state.exporting,has=!!slots.primary.file,hasCompare=!!slots.compare.file;
  $('capture-guide').hidden=has;$('panes').hidden=!has;$('compare-pane').hidden=!hasCompare;$('compare-column').hidden=!hasCompare;
  document.body.classList.toggle('empty',!has);$('player-toolbar').hidden=!has;
  for(const id of ['choose-file','guide-choose','task','add-compare','settings-open','adjust-segments','remove-primary','remove-compare'])$(id).disabled=locked;
  $('add-compare').disabled=locked||!has;$('analyze').disabled=locked||!has||!state.ready;$('stop').hidden=!state.busy||!state.request;
  $('analyze').hidden=state.busy;$('cancel-export').hidden=!state.exporting;
  for(const id of ['previous','play','next','timeline','sync','speed'])$(id).disabled=locked||!has;
  for(const id of ['save-video','save-report','save-result','save-readable','assessment-save','assessment-readable'])$(id).disabled=locked||!active().report;
  $('open-result').disabled=locked;
  $('display').querySelector('[value=original]').disabled=loaded().some(s=>s.resultOnly);
  if(loaded().some(s=>s.resultOnly)&&$('display').value!=='skeleton'){$('display').value='skeleton';document.body.dataset.display='skeleton';}
  for(const id of ['play-cycle','jump-peak','jump-end','cycle-select'])$(id).disabled=locked||!active().report?.action_summary?.cycles?.length;
  for(const id of ['refresh-review','refresh-review-top'])$(id).disabled=locked||!active().report;
  $('goto-review').disabled=locked||!active().report;
  $('assessment-open').disabled=locked||!active().report||active().report.config.task!=='bodyweight_squat';
  $('apply-coaching-goal').disabled=locked||!state.ready||!active().report||active().report.config.task!=='bodyweight_squat';
  $('coaching-goal').disabled=locked||!active().report||active().report.config.task!=='bodyweight_squat';
  $('depth-goal').disabled=$('coaching-goal').disabled;
  document.querySelector('.assessment-goal').hidden=$('task').value!=='bodyweight_squat';
  for(const id of ['load-cache','cached-result','cached-target'])$(id).disabled=locked||!state.ready||$('task').value!=='bodyweight_squat';
  $('analyze').disabled=locked||!has||!state.ready||!loaded().some(s=>!s.cached);
  $('fresh-analysis').hidden=!freshAnalysisInput(active());$('fresh-analysis').disabled=locked||!state.ready;
  $('task').disabled=locked||loaded().some(s=>s.cached);
  $('settings-open').disabled=locked||active().cached;$('adjust-segments').disabled=locked||active().cached;
  const overlayBlocked=loaded().some(s=>s.resultOnly||s.cached&&!s.frames.every(f=>f.verified_overlay));
  $('display').querySelector('[value="overlay"]').disabled=overlayBlocked;
  if(overlayBlocked&&$('display').value==='overlay'){$('display').value='skeleton';document.body.dataset.display='skeleton';}
  for(const [i,step]of [...$('workflow-steps').children].entries())step.dataset.state=active().report?(i<2?'done':'ready'):(has?(i===0?'done':i===1?'ready':'waiting'):(i===0?'ready':'waiting'));
  $('workflow-note').textContent=loaded().some(s=>s.resultOnly)?'复盘文件没有保存原片，因此只能显示纯骨架；导入原来两条视频可打开本机同帧叠加。保留原推理版本，不会自动重新分析。':loaded().some(s=>s.cached)?'已有结果已载入：画面可选“原片＋骨架”，逐帧核对原输入后叠加旧骨架。未重新推理，原图仅在内存显示。':has?'点击开始分析；完成后查看阶段与复盘，再保存结果。':'可选择新视频分析，或打开本机已有结果走完整个流程。已有结果不重新推理。';
  $('view-tabs').hidden=!has;$('view-label').hidden=has;
  for(const button of document.querySelectorAll('.slot-select')){button.disabled=locked;button.setAttribute('aria-pressed',String(button.dataset.slot===state.active));}
  $('timeline').min=String(beginning());$('timeline').max=String(duration());$('duration').textContent=clock(duration());
  for(const s of Object.values(slots))$(s.id+'-state').textContent=s.report?(s.resultOnly?'结果回放':s.report.result_lifecycle?.status==='stopped'?'已停止 · 部分结果':s.report.result_lifecycle?.status==='failed'?'失败 · 部分结果':'已分析'):state.busy&&s===active()?'分析中':'待分析';
  workbench?.update();
  const prep=preparationStatus(),importLocked=locked||studioSource?.blocked;
  for(const id of ['choose-file','guide-choose'])$(id).disabled=!!importLocked;
  $('task').disabled=!!importLocked||loaded().some(s=>s.cached);
  if(studioSource?.blocked||prep!=='ready')$('analyze').disabled=true;
  const prepStatus=$('motion-preparation'),retry=$('motion-prepare-retry'),importTask=$('motion-import-task');
  if(prepStatus){
    prepStatus.dataset.state=prep;
    prepStatus.hidden=prep!=='error'&&(!has||prep!=='pending');
    if(has&&!prepStatus.hidden&&prepStatus.parentElement===importTask)$('motion-pick-hint').before(prepStatus,retry);
    else if(!has&&importTask&&prepStatus.parentElement!==importTask)importTask.append(prepStatus,retry);
    const text=({idle:'选定后准备对应的分析模组。',pending:'正在准备分析模组…',ready:'分析模组已就绪',error:state.preparation?.error})[prep];
    if(prepStatus.textContent!==text)prepStatus.textContent=text;
  }
  if(retry){retry.hidden=prep!=='error';retry.disabled=!!importLocked;}
  studioSource?.publish();
}
const timeOf=s=>{
  if(s.resultOnly)return s.position;
  const t=s.video.currentTime,p=s.presentationSeek;
  return p&&s.video.paused&&Math.abs(t-p.decoded)<.000001?p.source:t;
};
const usesSavedExtent=s=>s.resultOnly||Boolean(recordView&&s.url&&s.extent);
const endOf=s=>usesSavedExtent(s)?s.extent.end:s.report?.result_lifecycle?.status&&s.report.result_lifecycle.status!=='completed'?Math.min(s.config.analysis_range?.end??s.video.duration,(s.frames.at(-1)?.source_seconds??0)+1/recordedAnalysisRate(s.config)):s.config.analysis_range?.end??s.video.duration;
function duration(){const list=$('sync').checked?loaded():[active()].filter(s=>s.file);return list.length?Math.min(...list.map(s=>endOf(s))):0;}
function beginning(){const list=$('sync').checked?loaded():[active()].filter(s=>s.file);return list.length?Math.max(...list.map(s=>usesSavedExtent(s)?s.extent.start:s.config.analysis_range?.start??0)):0;}
function pause(){state.playing=false;state.reviewEnd=null;for(const s of loaded())s.video.pause();$('play').textContent='▶';$('play').setAttribute('aria-label','播放');renderValues(true);}
function clearSlot(s){s.draw++;s.presentationSeek=null;s.pendingConfig=null;s.evidenceMark=null;s.evaluation=null;s.evaluationReport=null;s.derivedFor=null;s.derivedAssessment=null;s.groundCalibration=null;s.reviewActions=null;s.actionReport=null;s.preferredFrame=null;s.frames=[];s.bytes=0;s.report=null;s.index=-1;s.current=null;s.cached=false;s.resultOnly=false;s.position=0;s.inference=null;s.savedReview=null;s.originalReview=null;s.reviewCue=null;s.cycleIndex=0;s.canvas.getContext('2d').clearRect(0,0,s.canvas.width,s.canvas.height);}
function clearResults(){pause();for(const s of loaded())clearSlot(s);renderEvents();renderValues();update();}
function applySubjectSelection(s,selection){
  pause();clearSlot(s);s.subjectSelection=selection;
  renderEvents();update();renderValues(true);
}
function waitEvent(target,event,action,signal){
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>done(Error('视频读取超时，请更换本机可播放的 MP4 或 WebM。')),15000);
    function done(error){
      clearTimeout(timer);target.removeEventListener(event,ok);target.removeEventListener('error',bad);
      signal?.removeEventListener('abort',cancel);error?reject(error):resolve();
    }
    function ok(){done();}
    function bad(){done(Error('无法读取视频，请更换 MP4 或 WebM。'));}
    function cancel(){done(signal.reason);}
    if(signal?.aborted){cancel();return;}
    target.addEventListener(event,ok,{once:true});target.addEventListener('error',bad,{once:true});
    signal?.addEventListener('abort',cancel,{once:true});
    try{action();}catch(error){done(error);}
  });
}
async function seek(s,t,signal){if(s.resultOnly){s.position=Math.max(s.extent.start,Math.min(t,s.extent.end));return;}t=Math.max(0,Math.min(t,s.video.duration-.0001));if(Math.abs(s.video.currentTime-t)<.0001&&s.video.readyState>=2)return;await waitEvent(s.video,'seeked',()=>{s.video.currentTime=t;},signal);}
async function loadFile(id,file){
  if(!file||state.busy||state.importing||state.exporting)return;
  if(recordView){
    if(id==='primary')await linkRecordVideo(file);
    return;
  }
  pause();state.importing=true;prepareSelectedTask();update();
  // Validate a replacement before releasing the current usable clip.
  const probe=document.createElement('video'),url=URL.createObjectURL(file);probe.muted=true;
  try{await waitEvent(probe,'loadeddata',()=>{probe.src=url;probe.load();});sampleTimes(probe.duration,1);
    const clock=await readSourceRate(file);
    const s=slots[id];clearSlot(s);s.subjectSelection=null;s.sourceIdentity=null;if(s.url)URL.revokeObjectURL(s.url);s.url=url;s.file=file;
    s.config={...defaults(),source_fps:clock?.fps??30,source_rate_basis:clock?.basis??'unverified'};
    s.sourceFrameClock=clock?.frameTimes && Math.abs(clock.videoEnd-probe.duration)<=.05
      ?clock.frameTimes.filter(t=>t<probe.duration):null;
    await waitEvent(s.video,'loadeddata',()=>{s.video.src=url;s.video.load();});
    const scale=Math.min(1,1280/s.video.videoWidth,720/s.video.videoHeight);s.canvas.width=Math.round(s.video.videoWidth*scale);s.canvas.height=Math.round(s.video.videoHeight*scale);
    state.active=id;
    if(state.ready)message('视频已载入。','quiet');
  }catch(error){URL.revokeObjectURL(url);message(error.message,'error');}
  finally{probe.removeAttribute('src');probe.load();$(id==='primary'?'file':'compare-file').value='';update();renderEvents();renderValues();}
  // Import only loads the source. Existing results are reopened explicitly
  // from Records, so importing never starts or silently changes the task.
  if(slots[id].file===file&&!slots[id].sourceIdentity){try{slots[id].sourceIdentity={sha256:await digest(await file.arrayBuffer()),bytes:file.size,method:'source_file_sha256'};}catch{message('源身份校验失败，请重新选择视频。');}}
  state.importing=false;update();
}
function removeFile(id){pause();const s=slots[id];clearSlot(s);s.subjectSelection=null;s.file=null;s.sourceFrameClock=null;s.video.removeAttribute('src');s.video.load();if(s.url)URL.revokeObjectURL(s.url);s.url=null;s.config=defaults();if(id==='primary'&&slots.compare.file)removeFile('compare');state.active='primary';if(id==='primary'&&preparationStatus()!=='ready')prepareSelectedTask();update();renderValues();renderEvents();message(slots.primary.file?'已移除对比视频。':'选择运动项目，再导入练习视频。');}
async function bitmap(base64,mime='image/jpeg'){if(base64.startsWith('/api/app/motion/cached/')){const r=await fetch(base64);if(!r.ok)throw Error('缓存帧不可用');return createImageBitmap(await r.blob());}const raw=atob(base64),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return createImageBitmap(new Blob([bytes],{type:mime}));}
function drawAngles(ctx,sample,w,h){
  ctx.font=`600 ${Math.max(15,Math.round(w/38))}px "Segoe UI", "Microsoft YaHei", sans-serif`;ctx.lineWidth=Math.max(1.5,w/400);ctx.strokeStyle='#f4b39a';ctx.textBaseline='middle';
  for(const key of ['knee_internal_deg','hip_internal_deg','elbow_internal_deg','shoulder_tilt_deg']){
    const points=sample.angle_geometry?.[key],value=sample.metrics[key];if(!points||value===undefined)continue;
    const pixels=points.map(p=>[p[0]*w,p[1]*h]);if(points.length===2)pixels.sort((a,b)=>a[0]-b[0]);
    const [a,b,c]=points.length===2?[pixels[1],pixels[0],[pixels[0][0]+100,pixels[0][1]]]:pixels;
    const start=Math.atan2(a[1]-b[1],a[0]-b[0]),end=Math.atan2(c[1]-b[1],c[0]-b[0]);
    let delta=(end-start+Math.PI*3)%(Math.PI*2)-Math.PI;
    ctx.beginPath();ctx.arc(b[0],b[1],Math.max(12,w/35),start,start+delta,delta<0);ctx.stroke();
    const text=`${value.toFixed(0)}°`,tw=ctx.measureText(text).width,x=Math.max(6,Math.min(w-tw-18,b[0]+w/24)),y=Math.max(18,Math.min(h-18,b[1]-h/45));
    ctx.fillStyle='#0b1013e6';ctx.fillRect(x-6,y-14,tw+12,28);ctx.fillStyle='#ffd0b9';ctx.fillText(text,x,y);
  }
}
async function paint(s,force=false){
  $(s.id+'-time').textContent=clock(s.current&&$('display').value!=='original'?s.current.source_seconds:timeOf(s)||0);
  const i=sampleIndex(s.frames,timeOf(s)),mode=$('display').value;
  if(s.current&&(timeOf(s)<s.current.source_seconds-.000001||timeOf(s)-s.current.source_seconds>.21)){
    s.current=null;s.canvas.getContext('2d').clearRect(0,0,s.canvas.width,s.canvas.height);renderValues(true);
  }
  if(!force&&i===s.index)return;if(s.decoding){if(force)s.index=-1;return;}
  const ctx=s.canvas.getContext('2d');s.index=i;
  if(i<0){s.current=null;ctx.clearRect(0,0,s.canvas.width,s.canvas.height);renderValues(true);return;}
  const frame=s.frames[i],draw=++s.draw;s.decoding=true;
  let image,sourceImage;
  try{if(!frame.jpeg){ctx.clearRect(0,0,s.canvas.width,s.canvas.height);s.current=frame.sample;renderValues();return;}image=await bitmap(mode==='skeleton'?frame.jpeg:frame.png,mode==='skeleton'?'image/jpeg':'image/png');
    // The overlay uses the exact JPEG sent for this observation, never a later
    // independently playing source frame. Only two decoded bitmaps are held.
    if(mode==='overlay'&&!frame.verified_overlay)sourceImage=await createImageBitmap(frame.source);
    if(draw===s.draw&&$('display').value===mode&&timeOf(s)>=frame.source_seconds-.000001&&timeOf(s)-frame.source_seconds<=.21){
      ctx.clearRect(0,0,s.canvas.width,s.canvas.height);if(sourceImage)ctx.drawImage(sourceImage,0,0,s.canvas.width,s.canvas.height);
      ctx.drawImage(image,0,0,s.canvas.width,s.canvas.height);
      if(mode==='overlay'){
        const w=s.canvas.width,h=s.canvas.height,box=selectedFrameBox(s.report,i,frame.sample);
        if(box){
          ctx.save();ctx.strokeStyle='#409cff';ctx.lineWidth=Math.max(2,w/410);
          ctx.strokeRect(box[0]*w,box[1]*h,(box[2]-box[0])*w,(box[3]-box[1])*h);ctx.restore();
        }
        drawAngles(ctx,frame.sample,w,h);
      }
      const mark=s.evidenceMark;
      if(mark&&frame.sample?.frame_id===mark.frame&&Math.abs(timeOf(s)-frame.source_seconds)<.001){
        const {width,height}=s.canvas;ctx.save();
        for(const [x,y] of mark.points){
          ctx.beginPath();ctx.arc(x*width,y*height,Math.max(6,width/64),0,2*Math.PI);
          ctx.lineWidth=4;ctx.strokeStyle='#10242b';ctx.stroke();
          ctx.lineWidth=2;ctx.strokeStyle='#ffdc78';ctx.stroke();
        }
        ctx.restore();
      }
      s.current=frame.sample;$(s.id+'-time').textContent=clock(frame.source_seconds);renderValues();
    }else{s.index=-1;s.current=null;ctx.clearRect(0,0,s.canvas.width,s.canvas.height);renderValues(true);}
  }catch{s.current=null;ctx.clearRect(0,0,s.canvas.width,s.canvas.height);renderValues(true);message(mode==='overlay'?'同帧叠加未能核对，请切换“纯骨架”继续回看；无需重新分析。':'当前骨架帧无法显示，请重新打开结果。');s.index=-1;}finally{image?.close();sourceImage?.close();s.decoding=false;workbench?.draw();}
}
function renderValues(force=false){
  workbench?.draw();
  const tbody=$('angles'),compare=!!slots.compare.file,view=active().current?active().current.view:declaredView(active(),timeOf(active())||0);
  const signature=JSON.stringify([state.active,state.moreAngles,compare,view,...[slots.primary,slots.compare].map(s=>[s.current?.side_selection_state,...metricRows.map(([key])=>measurementValue(s.current,key).includes('—'))])]);
  const now=performance.now();if(!shouldRefreshMeasurements({now,last:state.valuesAt??-Infinity,interval:Number($('angle-refresh').value),playing:state.playing,force,statusChanged:signature!==state.valuesSignature,testing:$('test-mode').checked}))return;
  state.valuesAt=now;state.valuesSignature=signature;tbody.dataset.sampleTime=String(active().current?.source_seconds??'');
  $('current-view').textContent=view==='front'?'正面':view==='side'?'侧面':view==='turn'?'转身':active().report?'待确认':'自动识别';
  $('more-angles').hidden=view==='front';$('more-angles').textContent=state.moreAngles?'收起更多角度':'更多角度';
  for(const [key,label] of metricRows){let tr=[...tbody.children].find(row=>row.dataset.metric===key);if(!tr){tr=addText(tbody,'tr','');tr.dataset.metric=key;addText(tr,'td',label);addText(tr,'td','—');addText(tr,'td','—');}
    tr.hidden=($('task').value.endsWith('squat')&&key==='elbow_internal_deg')||(view==='front'?key!=='shoulder_tilt_deg':key==='shoulder_tilt_deg')||(!state.moreAngles&&['trunk_tilt_deg','shank_tilt_deg'].includes(key));
    tr.cells[0].title=active().report?.metric_definitions[key]?.definition||'关节显示二维内角；倾斜按图像水平或竖直方向测量';
    for(const [i,s]of [slots.primary,slots.compare].entries()){const cell=tr.cells[i+1],text=measurementValue(s.current,key);cell.hidden=i===1&&!compare;if(cell.textContent!==text)cell.textContent=text;cell.classList.toggle('pending-value',s.current?.side_selection_state==='pending');}
  }
  $('measurement-status').textContent=measurementStatus(active().current)+(compare?' 两栏停在各自源时间，未对齐动作阶段；不能用此处角度差判断进步或身体不平衡。':'');renderSummary();renderAssessmentCurrent();
  for(const b of document.querySelectorAll('[data-view]')){b.classList.toggle('active',b.dataset.view===view);b.disabled=state.busy||state.exporting||!viewSegments(active()).some(s=>s.view===b.dataset.view);}
}
function viewSegments(s){return s.report?.view_segmentation?.segments|| (s.config.segments.length?s.config.segments:s.config.view==='auto'?[]:s.file?[{view:s.config.view,start:s.resultOnly?s.extent.start:s.config.analysis_range?.start??0,end:endOf(s)}]:[]);}
function declaredView(s,t){return viewSegments(s).find(seg=>seg.start<=t&&t<seg.end)?.view||null;}
function renderSegments(){const s=active(),segments=viewSegments(s),parent=$('view-segments');parent.replaceChildren();parent.hidden=!s.report||!segments.length;
  if(parent.hidden)return;addText(parent,'span',s.report.view_segmentation?'自动分段 · 试用':'视角片段');
  for(const segment of segments){const label=({front:'正面',side:'侧面',turn:'转身',unknown:'待确认'})[segment.view]||'待确认';const b=addText(parent,'button',`${label} ${clock(segment.start)}–${clock(segment.end)}`);b.dataset.kind=segment.view;b.addEventListener('click',()=>moveTo(segment.start));}
}
function renderEvents(){const s=active(),r=s.report;$('events').replaceChildren();$('review').hidden=!r;renderSegments();
  $('quick-review').hidden=!r;renderPractice();renderAssessment();
  if(!r){$('event-summary').textContent='分析后，点击片段回看动作。';return;}
  $('event-summary').textContent=r.action_summary?.text||(r.config.task.endsWith('squat')?(r.candidate_cycles===null?'没有可判断的完整循环。':`候选完整循环 ${r.candidate_cycles} 次`):'双踝交替片段（候选）');
  r.events.forEach((e,i)=>{const t=e.peak??e.time,b=addText($('events'),'button',`${i+1} · ${clock(t)}`);b.addEventListener('click',()=>moveTo(t));});
  const front=frontProjectionEvidence(r);
  if(front){
    $('event-summary').textContent=front.text+'。侧面完整周期'+(r.candidate_cycles==null?'待确认':r.candidate_cycles+' 次')+'。';
    front.events.forEach((e,i)=>{const b=addText($('events'),'button',`正面第 ${i+1} 次 · ${clock(e.peak)}`);b.addEventListener('click',()=>moveTo(e.peak));});
    for(const ref of front.boundaries){
      const button=addText($('events'),'button',`第 ${ref.cycle} 次 · ${ref.kind==='start'?'下蹲前':'起身后'}高位 ${clock(ref.time)}`);
      button.addEventListener('click',()=>moveTo(ref.time));
    }
  }
}

function renderSummary(){
  if(!$('test-mode').checked)return;
  const s=active(),panel=$('action-summary'),r=s.report;panel.hidden=!s.frames.length;
  if(panel.hidden)return;
  $('action-summary-text').textContent=r?.action_summary?.text||'正在整理动作阶段；当前两侧测量分别显示，完成后生成统一摘要。';
  $('action-summary-note').textContent=r?.action_summary?.note||'处理中的两侧数值来自同一帧；没有提前指定最终侧别。';
  const front=frontProjectionEvidence(r);
  if(front)$('action-summary-text').textContent=front.text+'。侧面完整周期'+(r.candidate_cycles==null?'待确认':r.candidate_cycles+' 次')+'。';
  const cycles=$('phase-cycles');cycles.replaceChildren();
  for(const cycle of r?.action_summary?.cycles||[]){const item=addText(cycles,'article','');addText(item,'p',cycle.text);for(const [key,label]of[['start','开始'],['peak','屈曲峰值'],['end','结束']]){const button=addText(item,'button',`${label} ${clock(cycle[key])}`);button.addEventListener('click',()=>reviewJump({time:cycle[key],text:`第${cycle.index}次候选 · ${label}；需回看确认，数值峰不是已认证的真实最低。`}));}}
  const current=s.current,body=$('side-values-body');body.replaceChildren();
  for(const [key,label]of metricRows.filter(([key])=>['knee_internal_deg','hip_internal_deg','trunk_tilt_deg'].includes(key))){const tr=addText(body,'tr','');addText(tr,'td',label);for(const side of ['left','right']){const n=current?.side_measurements?.[side]?.metrics?.[key];addText(tr,'td',Number.isFinite(n)?n.toFixed(1)+'°':'—');}}
  const canvas=$('motion-chart'),ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height,L=44,R=16,T=12,B=28,key=$('chart-metric').value;
  const frames=s.frames,first=frames[0].source_seconds,last=frames.at(-1).source_seconds,span=Math.max(last-first,.001);
  ctx.clearRect(0,0,W,H);ctx.font='12px Microsoft YaHei';ctx.lineWidth=1;ctx.fillStyle='#b2bbc2';ctx.strokeStyle='#39434c';
  for(let n=0;n<=3;n++){const y=T+(H-T-B)*n/3;ctx.beginPath();ctx.moveTo(L,y);ctx.lineTo(W-R,y);ctx.stroke();ctx.fillText(String(180-60*n)+'°',3,y+4);}
  const x=t=>L+(t-first)/span*(W-L-R),y=n=>H-B-n/180*(H-T-B);
  for(const [side,color]of[['left','#78b4d8'],['right','#e99e87']]){ctx.strokeStyle=color;ctx.lineWidth=2.5;ctx.beginPath();let open=false;for(const f of frames){const sample=f.sample,n=sample.view==='side'?sample.side_measurements?.[side]?.metrics?.[key]:null;if(!Number.isFinite(n)){open=false;continue;}if(open)ctx.lineTo(x(f.source_seconds),y(n));else{ctx.moveTo(x(f.source_seconds),y(n));open=true;}}ctx.stroke();}
  ctx.strokeStyle='#f2f0eb';const marker=x(current?.source_seconds??timeOf(s));ctx.beginPath();ctx.moveTo(marker,T);ctx.lineTo(marker,H-B);ctx.stroke();ctx.fillText(clock(first),L,H-5);ctx.fillText(clock(last),W-80,H-5);
}
$('chart-metric').addEventListener('change',renderSummary);
$('motion-chart').addEventListener('click',event=>{const s=active();if(!s.frames.length||state.busy)return;const rect=event.currentTarget.getBoundingClientRect(),fraction=Math.max(0,Math.min(1,((event.clientX-rect.left)/rect.width*1000-44)/(1000-44-16)));moveTo(s.frames[0].source_seconds+fraction*(s.frames.at(-1).source_seconds-s.frames[0].source_seconds));});

async function moveTo(time,observedFrame=false){
  pause();const target=Math.max(beginning(),stepTime(time,0,duration()));
  await Promise.all(($('sync').checked?loaded():[active()]).map(async s=>{
    let at=target;
    if(observedFrame&&!s.resultOnly&&s.report?.config?.source_rate_basis==='constant'){
      at=constantFrameSeek(s.report.config,s.video.duration,target);
    }
    if(observedFrame&&!s.resultOnly&&s.sourceFrameClock&&s.report?.result_lifecycle?.sampling?.method==='source_presentation_times_v1'){
      const row=s.frames[sampleIndex(s.frames,target)],config=s.report.config;
      if(row&&Math.abs(row.source_seconds-target)<=.000001){
        const plan=precisionSourcePlan(s.sourceFrameClock,s.video.duration,config.analysis_range,config.subject_selection);
        if(plan)at=plan.decodeSeconds(row.source_seconds);
      }
    }
    await seek(s,at);
    s.presentationSeek=at===target?null:{source:target,decoded:s.video.currentTime};
    await paint(s,true);
  }));
  $('timeline').value=String(target);$('time').textContent=clock(target);
}
async function moveToGroupFrame(time){
  if($('sync').checked&&loaded().length>1&&(time<beginning()||time>duration())){$('sync').checked=false;update();}
  await moveTo(time,true);
}
async function playGroupClip(start,end){
  const s=active(),report=s.report;
  if(state.busy||state.importing||state.exporting||!report||end<=start)return;
  try{
    pause();if($('sync').checked&&loaded().length>1&&(start<beginning()||end>duration())){$('sync').checked=false;update();}
    await moveToGroupFrame(start);
    if(active()!==s||s.report!==report)return;
    await play({clipEnd:end});
  }catch(error){message(error.message);}
}
async function play({clipEnd=null}={}){if(state.playing){pause();return;}if(clipEnd===null&&(timeOf(active())<beginning()||timeOf(active())>=duration()-.05))await moveTo(beginning());
  const list=$('sync').checked?loaded():[active()];if($('sync').checked)await moveTo(timeOf(active()));
  state.playing=true;state.reviewEnd=clipEnd;state.playTick=performance.now();$('play').textContent='Ⅱ';$('play').setAttribute('aria-label','暂停');try{await Promise.all(list.map(s=>{s.video.playbackRate=Number($('speed').value);return s.resultOnly?Promise.resolve():s.video.play();}));}catch{pause();message('当前视频暂时不能播放，请重新选择视频。');}}
function tick(){const now=performance.now();if(state.playing){const elapsed=(now-state.playTick)/1000*Number($('speed').value);for(const s of ($('sync').checked?loaded():[active()]))if(s.resultOnly)s.position=Math.min(endOf(s),s.position+elapsed);state.playTick=now;}if(!state.busy){for(const s of loaded())paint(s);const t=timeOf(active())||0;quickReview?.onTime(t);if(state.playing&&state.reviewEnd!==null&&t>=state.reviewEnd){const end=state.reviewEnd;pause();moveTo(end);}$('timeline').value=String(t);$('time').textContent=clock(t);if(state.playing&&t>=duration()-.02)pause();if(state.playing&&$('sync').checked&&slots.compare.file){const other=state.active==='primary'?slots.compare:slots.primary;if(Math.abs(timeOf(other)-t)>.15&&!other.video.seeking){if(other.resultOnly)other.position=t;else other.video.currentTime=t;}}}requestAnimationFrame(tick);}
// For a side view starting at zero the probe is the first real frame of
// the untrimmed run. Keep that exact blob, session and result together.
// Other probes never enter the final report or change its track state.
async function inspectStanding(config,seconds,blob,signal,standingTemplate,plan){
  const motion={...config,subject_selection:{...config.subject_selection,seconds}};
  if(Math.min(30,motion.source_fps)>motion.analysis_hz)motion.sampling_strategy='squat_observed_low_v1';
  let continuation=false;
  const {session_id}=await api('/api/app/session',{action:'start',motion},signal);
  try{
    const headers={'Content-Type':'image/jpeg','X-App-Session':session_id,'X-Frame-Id':'0',
      'X-Captured-At':String(performance.now()),'X-Source-Seconds':String(seconds)};
    for(const path of ['/api/app/motion/subject-scan','/api/app/frame']){
      const response=await fetch(path,{method:'POST',headers,body:blob,signal});
      if(!response.ok)return null;
      const result=await response.json();
      if(path.endsWith('/frame')){
        if(seconds===0&&result.motion_sample?.view==='side'&&!signal.aborted){
          plan.firstSide={session_id,blob,result};
          continuation=true;
          return null;
        }
        return standingTemplate(result.motion_sample,motion.subject_selection.box);
      }
      if(!result.anchor_locked)return null;
    }
  }finally{if(!continuation)await api('/api/app/session',{action:'stop',session_id});}
}

async function trimStanding(plan,signal){
  const {s,config,times}=plan,selection=config.subject_selection,duration=s.video.duration;
  if(!plan.trim||config.analysis_range||config.analysis_mode!=='quick'||selection?.seconds!==0||
     !['front','auto'].includes(config.view)||config.segments?.length||duration<6||config.analysis_hz<7||
     document.documentElement.hasAttribute('data-motion-account'))return;
  const {standingTemplate,scanEdge}=await import('./squat-trim.js');
  const video=document.createElement('video');
  video.muted=true;video.playsInline=true;video.preload='auto';
  const capture=document.createElement('canvas'),tiny=document.createElement('canvas');
  capture.width=s.canvas.width;capture.height=s.canvas.height;
  const scale=256/Math.max(capture.width,capture.height);
  const width=tiny.width=Math.round(capture.width*scale),height=tiny.height=Math.round(capture.height*scale);
  const ctx=tiny.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingQuality='high';
  const read=async t=>{
    const at=config.source_rate_basis==='constant'?constantFrameSeek(config,duration,t):t;
    if(video.readyState<2||Math.abs(video.currentTime-at)>.0001)await seek({video},at,signal);
    ctx.drawImage(video,0,0,width,height);
    const pixels=ctx.getImageData(0,0,width,height).data,gray=new Uint8Array(width*height);
    for(let i=0;i<gray.length;i++)gray[i]=(pixels[i*4]*77+pixels[i*4+1]*150+pixels[i*4+2]*29)>>8;
    return gray;
  };
  try{
    prepareAnalysisDecoder(video,s);
    if(video.readyState<2)await waitEvent(video,'loadeddata',()=>{},signal);
    const edges=[];
    let reference=null;
    async function probe(time){
      signal.throwIfAborted();
      await read(time);
      capture.getContext('2d').drawImage(video,0,0,capture.width,capture.height);
      const blob=await new Promise(resolve=>capture.toBlob(resolve,'image/jpeg',.9));
      if(!blob)return;
      return inspectStanding({...config,task:'bodyweight_squat',duration_seconds:duration},time,blob,signal,standingTemplate,plan);
    }
    for(const reverse of [false,true]){
      const template=await probe(times.at(reverse?-1:0));
      if(plan.firstSide)return;
      if(!reverse)reference=template;
      edges.push(template?await scanEdge(times,reverse,read,template,width,height,signal):0);
    }
    const [lead,tail]=edges;
    if((!lead&&!tail)||times.length-lead-tail<config.analysis_hz*3)return;
    const start=times[lead],end=tail?times[times.length-tail]:duration;
    // Recover a standing reference for the low-position sampling trigger.
    // Check real images throughout long waits, on the original base grid.
    // A missing or inconsistent checkpoint invalidates the proposed trim.
    if(lead){
      let peak=reference.legHeight;
      const stride=Math.max(1,Math.round(config.analysis_hz/2));
      for(let i=stride;i+stride<=lead;i+=stride){
        const next=await probe(times[i]);
        if(!next||Math.abs(next.legHeight/reference.legHeight-1)>.05)return;
        peak=Math.max(peak,next.legHeight);
      }
      plan.standingReference=peak;
    }
    plan.times=times.slice(lead,times.length-tail);
    plan.trimmed={start,end,original_anchor:selection.seconds,skipped_base_frames:lead+tail,
      standing_height_for_sampling:plan.standingReference??null};
    plan.config=s.config={...config,analysis_range:{start,end},subject_selection:{...selection,seconds:start}};
  }finally{video.removeAttribute('src');video.load();}
}

async function analyze(){
  const requestBegan=performance.now();
  const task=selectedTask();
  if(state.busy||state.importing||state.exporting||!state.ready||!slots.primary.file||!task||preparationStatus()!=='ready')return;
  const target=active();if(!target.file||target.cached)return;
  const pending=[target];
  let plans;
  try{plans=workbench.beforeAnalyze(pending);}catch(error){message(error.message);return;}
  pause();
  // Reruns write fresh arrays. Keep the last usable result until every requested frame completes.
  const previous=target.report?{slot:{...target},sourceTime:timeOf(target)}:null;
  for(const plan of plans){clearSlot(plan.s);plan.s.config=plan.config;}
  state.stopRequested=false;state.busy=true;state.request=new AbortController();$('progress').hidden=false;
  update();
  for(const plan of plans){
    if(task==='bodyweight_squat'&&plan.trim){
      message('正在检查首尾站姿和动作范围…');
      const cancelTrim=()=>state.request.abort();
      $('stop').addEventListener('click',cancelTrim);
      try{await trimStanding(plan,state.request.signal);}
      catch{/* If the preview cannot establish a safe range, use the entire source. */}
      finally{$('stop').removeEventListener('click',cancelTrim);}
    }
    const selection=plan.sourcePlan?.selection??plan.config.subject_selection;
    plan.refinement=squatCapturePlan(plan.times,{...plan.config,task},plan.s.video.duration,selection,plan.standingReference);
    plan.scanCount=selection?plan.times.indexOf(selection.seconds)+1:0;
  }
  const total=plans.reduce((n,plan)=>n+plan.times.length+plan.scanCount,0);$('progress').max=total;$('progress').value=0;
  state.analysisStart=requestBegan;
  let current=null,retryTime=null;
  try{for(const {s,times,scanCount,refinement,sourcePlan,trimmed,firstSide} of plans){
    if(state.stopRequested){
      if(firstSide)await api('/api/app/session',{action:'stop',session_id:firstSide.session_id});
      throw new DOMException('Stopped','AbortError');
    }
    current=s;state.active=s.id;update();const capture=document.createElement('canvas');capture.width=s.canvas.width;capture.height=s.canvas.height;
    const config={...s.config,task,duration_seconds:s.video.duration};
    if(refinement)config.sampling_strategy='squat_observed_low_v1';
    const started=firstSide??await api('/api/app/session',{action:'start',motion:config},state.request.signal);state.session=started.session_id;
    const scanned=new Map(), scanCacheLimit=4*1024*1024;
    const decoder=document.createElement('video');decoder.muted=true;decoder.playsInline=true;decoder.preload='auto';
    const readerAbort=new AbortController(),stopReader=()=>readerAbort.abort();
    $('stop').addEventListener('click',stopReader);state.request.signal.addEventListener('abort',stopReader);
    let prepareTwin=null;
    if(task==='bodyweight_squat'&&document.documentElement?.hasAttribute('data-motion-account')===false){
      import('./squat-twin.js').then(({prefetchTwin})=>{
        prepareTwin=prefetchTwin(readerAbort.signal);
      }).catch(()=>{}); // Reconstruction can always start from the final report.
    }
    let scanBytes=0,reader=s.video,preview=null,previewError=null,lastRead=Promise.resolve();
    const decodeAt=t=>sourcePlan?sourcePlan.decodeSeconds(t):
      config.source_rate_basis==='constant'?constantFrameSeek(config,s.video.duration,t):t;
    const showObservation=async time=>{
      const at=decodeAt(time);
      await seek(s,at);
      s.presentationSeek=at===time?null:{source:time,decoded:s.video.currentTime};
      await paint(s,true);
    };
    const readInput=async (i,timeRequested,scan)=>{
      if(firstSide&&i===0&&timeRequested===0)return {time:0,blob:firstSide.blob};
      const cached=scanned.get(i);
      if(cached){scanned.delete(i);scanBytes-=cached.blob.size;return cached;}
      // A detached video can report loadeddata before its initial frame has
      // reached the drawing surface. Use the displayed decoder for the first
      // input and the independently seeked decoder for subsequent inputs.
      const captureTime=decodeAt(timeRequested);
      if(i>0&&reader===s.video&&!decoder.error&&decoder.readyState>=2&&decoder.videoWidth&&
          Math.abs(decoder.currentTime-captureTime)>=.0001)reader=decoder;
      const video=i===0?s.video:reader;
      await seek({video},captureTime,video===decoder?readerAbort.signal:undefined);
      // The decoder seeks just inside the displayed frame. The measurement
      // keeps its presentation timestamp (or its clipped interval start).
      const time=sourcePlan||config.source_rate_basis==='constant'?timeRequested:video.currentTime;
      capture.getContext('2d').drawImage(video,0,0,capture.width,capture.height);
      const blob=await new Promise(resolve=>capture.toBlob(resolve,'image/jpeg',.9));
      if(readerAbort.signal.aborted)throw readerAbort.signal.reason;
      if(!blob)throw Error('当前视频帧无法读取。');
      if(scan&&scanBytes+blob.size<=scanCacheLimit){
        scanned.set(i,{time,blob});scanBytes+=blob.size;
      }
      return {time,blob};
    };
    const sendFrame=async (i,url,{time,blob})=>{
      if(i===0&&firstSide&&time===0&&blob===firstSide.blob&&state.session===firstSide.session_id){
        if(url==='/api/app/motion/subject-scan')return {anchor_locked:true};
        if(url==='/api/app/frame')return firstSide.result;
      }
      const response=await fetch(url,{method:'POST',headers:{'Content-Type':'image/jpeg','X-App-Session':state.session,'X-Frame-Id':String(i),'X-Captured-At':String(performance.now()),'X-Source-Seconds':String(time)},body:blob,signal:state.request.signal});
      const result=await response.json();
      if(!response.ok){
        const error=Error(({
          motion_subject_ambiguous:'框内有多个检测结果。请换到人物更清楚的一帧，重新框选同一个人。',
          motion_subject_frame_changed:'回放画面与定位时的原帧不一致，请重新分析这段原片。',
          motion_subject_not_found:'框内未找到清晰的人物，请换一帧并框住整个人。'
        })[result.error]||'当前片段处理未完成，请重新分析。');
        error.code=result.error;throw error;
      }
      return result;
    };
    try{
      // Warm the second decoder in parallel with the original player's first
      // input. Devices with only one decoder continue immediately on that path.
      prepareAnalysisDecoder(decoder,s);
      let nextPreview=0;
      for(const scan of [true,false]){
        if(!(scan?scanCount:times.length)||state.stopRequested)continue;
        // A measured descent can insert frames before the prefetched coarse
        // image. Serialize decoder seeks and reuse that image by source time.
        const inputs=new Map();
        const prepare=i=>{
          const time=times[i];
          if(!inputs.has(time)){
            lastRead=lastRead.then(()=>readInput(i,time,scan)).then(input=>({input}),error=>({error}));
            inputs.set(time,lastRead);
          }
          return inputs.get(time);
        };
        for(let i=0;i<(scan?scanCount:times.length);i++){
          const {input,error}=await prepare(i);inputs.delete(times[i]);
          if(state.stopRequested)break;
          if(error)throw error;
          const reply=sendFrame(i,scan?'/api/app/motion/subject-scan':'/api/app/frame',input);
          if(reader!==s.video&&i+1<(scan?scanCount:times.length))prepare(i+1);
          if(scan)message(`正在定位框选人物 · ${i+1} / ${scanCount}`);
          const result=await reply;
          $('progress').value++;
          if(scan){
            if(i===scanCount-1&&result.anchor_locked!==true)throw Error('无法锁定框选人物，请重新框选。');
          }else{
            const {blob,time}=input;
            if(!result.motion_sample||result.info?.contains_source_pixels!==false)throw Error('未取得有效骨架输出。');
            if(!state.stopRequested)prepareTwin?.(blob,result.motion_sample,result.twin_subject);
            if(refinement)$('progress').max+=refinement.observe(i,result.motion_sample);
            const bytes=(result.image_jpeg.length+result.image_png.length)*.75+blob.size;
            if(loaded().reduce((n,p)=>n+p.bytes,0)+bytes>LIMIT)throw Error('预览已达到内存上限，请使用更短的视频。');
            s.bytes+=bytes;s.frames.push({source_seconds:result.motion_sample.source_seconds,jpeg:result.image_jpeg,png:result.image_png,sample:result.motion_sample,angleCandidates:result.motion_sample.angle_candidates,source:blob});
            workbench.showCaptureProgress?.(s,performance.now()-requestBegan,result.squat_preview);
            message(`正在分析${s.id==='primary'?'本次':'对比'}练习 · ${i+1} / ${times.length}`);
            if(previewError)throw previewError;
            if(!state.stopRequested&&i+1<times.length&&!preview&&performance.now()>=nextPreview){
              nextPreview=performance.now()+1000/3;
              if(reader===s.video)await showObservation(time);
              else preview=showObservation(time).catch(error=>{previewError=error;}).finally(()=>{preview=null;});
            }
          }
          if(state.stopRequested)break;
        }
      }
      if(preview)await preview;
      if(previewError)throw previewError;
      if(state.stopRequested&&scanCount&&!s.frames.length)break;
      if(s.frames.length&&!(previous&&state.stopRequested))await showObservation(s.frames.at(-1).source_seconds);
      message('正在划分正面、侧面和动作片段，整理角度与节奏…');
      s.report=await api('/api/app/motion/report',{session_id:state.session},state.request.signal);
      s.report.result_lifecycle={status:state.stopRequested?'stopped':'completed',returned_frames:s.frames.length,planned_frames:times.length,
        time_to_report_ms:Math.round(performance.now()-requestBegan)};
      if(trimmed)s.report.result_lifecycle.standing_trim=trimmed;
      if(refinement)s.report.result_lifecycle.sampling=refinement.receipt();
      if(sourcePlan)s.report.result_lifecycle.sampling={method:'source_presentation_times_v1'};
      s.inference=s.report.inference_provenance||{app_revision:s.report.app_revision,analysis_version:s.report.analysis_version,model_version:s.report.app_revision===state.version.app_revision?state.version.model_version:null};
      if(config.view==='auto'||config.side==='auto'){
        resolveFrameSamples(s.frames,s.report);s.draw++;s.index=-1;s.current=null;
        s.canvas.getContext('2d').clearRect(0,0,s.canvas.width,s.canvas.height);await paint(s,true);
      }
    }catch(error){
      if(['motion_subject_ambiguous','motion_subject_not_found'].includes(error.code)&&!state.stopRequested){
        message('正在原片附近查找可以重新框选的画面…');
        try{
          await lastRead;
          const anchor=sourcePlan?.selection?.seconds??config.subject_selection.seconds;
          for(const frame of nearbySubjectFrames(times,anchor)){
            if(state.stopRequested)break;
            const input=await readInput(frame.index,frame.time,false);
            const check=await sendFrame(frame.index,'/api/app/motion/subject-check',input);
            if(check.unique_candidate===true){retryTime=input.time;break;}
          }
          if(!previous&&!state.stopRequested)await showObservation(retryTime??anchor);
        }catch{retryTime=null;}
        if(retryTime!==null&&!state.stopRequested){
          const time=clock(retryTime);
          throw Error(previous?`原选框无法确认人物。可在 ${time} 重新框选同一位练习者。`:
            `已定位到 ${time}，原选框在这一帧只有一个检测结果。请核对画面并重新框选同一位练习者。`);
        }
      }
      if(state.session&&!s.report&&(!scanCount||s.frames.length)){try{
        s.report=await api('/api/app/motion/report',{session_id:state.session});
        s.report.result_lifecycle={status:'failed',failure:'analysis_request_or_preview_failed',returned_frames:s.frames.length,planned_frames:times.length};
        if(refinement)s.report.result_lifecycle.sampling=refinement.receipt();
        if(sourcePlan)s.report.result_lifecycle.sampling={method:'source_presentation_times_v1'};
        s.inference=s.report.inference_provenance||{app_revision:s.report.app_revision,analysis_version:s.report.analysis_version,model_version:s.report.app_revision===state.version.app_revision?state.version.model_version:null};
        const known=new Map(s.frames.map(f=>[f.sample.frame_id,f]));
        s.frames=s.report.samples.map(sample=>known.get(sample.frame_id)||{sample,source_seconds:sample.source_seconds,jpeg:null,png:null});
        resolveFrameSamples(s.frames,s.report);
      }catch{/* Preserve the failure notice; unavailable report is never invented. */}}
      throw error;
    }finally{
      $('stop').removeEventListener('click',stopReader);state.request.signal.removeEventListener('abort',stopReader);
      stopReader();
      decoder.removeAttribute('src');decoder.load();
      if(preview)await preview;
      const token=state.session;state.session=null;if(token)await api('/api/app/session',{action:'stop',session_id:token});
    }
    if(state.stopRequested)break;
  }
  state.active=target.id;if(state.stopRequested)return;
  const report=target.report,firstView=report?.samples.find(row=>!row.reason&&['side','front'].includes(row.view));
  await moveToGroupFrame(firstView?.source_seconds??beginning());const views=new Set(viewSegments(target).map(s=>s.view));
  const subject=report?.foreground_subject, observations=subject?.samples||[];
  const covered=observations.filter(s=>s.status==='locked' && s.track_id===subject.track_id).length;
  const trimmed=report?.result_lifecycle?.standing_trim;
  const scopeNote=trimmed?'本次分析 '+trimmed.start.toFixed(2)+' 至 '+trimmed.end.toFixed(2)+' 秒，原片已保留。':'';
  message(report?.config.subject_selection?scopeNote+(covered<observations.length?`框选人物在 ${covered} / ${observations.length} 个采样画面中可追踪。其余画面等待确认。`:'已完成框选人物的分析，可播放回看。'):
    task==='other'?'分析完成，可回看骨架和身体角度。':
    report?.view_segmentation?(views.has('front')||views.has('side')?'自动分段完成，可切换正面、侧面或点击片段回看。':'暂未识别到稳定视角，骨架可继续回看；可在“调整片段”中指定视角。'):'分析完成，可播放回看或切换动作。');
  }catch(error){if(current&&!current.report&&current.frames.length){message('当前分析未完成，正在保留已返回结果…');}message(error.name==='AbortError'?'分析已停止，可重新开始。':error.message);}
  finally{
    if(previous&&(state.stopRequested||target.report?.result_lifecycle?.status!=='completed')){
      const reason=state.stopRequested?'重新分析已停止':$('status').textContent, generation=target.draw+1;
      Object.assign(target,previous.slot,{draw:generation,index:-1,current:null});
      try{await seek(target,previous.sourceTime);await paint(target,true);}catch{/* The restored report can still be reviewed. */}
      message(reason.replace(/[。！]+$/,'')+'。已保留上一次复盘。','error');
    }else if(state.stopRequested)message(active().report?'分析已停止，已返回的部分结果可回看。':'分析已停止，可重新开始。');
    state.busy=false;state.request=null;$('progress').hidden=true;workbench?.complete();renderEvents();update();renderValues();
    if(retryTime!==null&&!previous&&!state.stopRequested&&active()===target){
      workbench.beginPicking(target,true);update();
    }
  }
}
function openSettings(adjust=false){if(state.busy||state.exporting||active().cached)return;const c=active().pendingConfig||active().config,detected=active().report?.view_segmentation?.segments||[];
  const manual=!!(active().subjectSelection||c.subject_selection)||document.body.dataset.studioMode!=='skeleton';
  $('subject-mode').options[0].text=manual?'手动框选的练习者':'自动定位镜头前主体';
  $('subject-policy').textContent=manual?'运动分析跟踪手动框选的练习者。身份暂时不清楚时，该段留空。':'按当前设置自动定位主体。';
  $('view').value=c.segments.length||adjust===true?'segments':c.view;$('side').value=c.side;$('fps').value=c.source_fps;
  const basis=c.source_rate_basis;
  $('source-rate-hint').textContent=({constant:'已从原片读取固定帧率。',average:'原片为可变帧率。此处显示平均值。',declared:'已读取视频轨道声明的帧率。',manual:'使用手动确认的帧率。',unverified:'原片没有可读取的帧率，当前使用估计值。'})[basis]||'沿用已有的帧率设置。';
  if(basis==='average' && active().sourceFrameClock)$('source-rate-hint').textContent='原片为可变帧率。上方为平均值，精细档按每帧的实际时间读取。';
  $('confirm-rate-label').hidden=!['declared','unverified'].includes(basis);$('confirm-rate').checked=false;
  const manualRange=!active().pendingConfig&&active().report?.result_lifecycle?.standing_trim?null:c.analysis_range;
  $('subject-mode').value=c.subject_mode||'single_person';$('analysis-start').value=manualRange?.start??0;$('analysis-end').value=manualRange?.end??'';
  for(const view of ['front','side']){const s=c.segments.find(s=>s.view===view)||detected.find(s=>s.view===view);$(view+'-start').value=s?.start??(view==='front'?0:'');$(view+'-end').value=s?.end??'';}
  $('segment-fields').hidden=$('view').value!=='segments';$('settings-error').textContent='';$('settings').showModal();}
function applySettings(){const fps=Number($('fps').value);if(!Number.isFinite(fps)||fps<1||fps>240){$('settings-error').textContent='源视频帧率需在 1—240 之间。';return;}
  const s=active(),view=$('view').value;let segments=[];
  if(view==='segments'){try{segments=validateSegments(['front','side'].map(view=>({view,start:$(view+'-start').value,end:$(view+'-end').value})),s.file?s.video.duration:60);}catch(e){$('settings-error').textContent=e.message;return;}}
  let analysis_range=null;
  try{
    const start=Number($('analysis-start').value),end=$('analysis-end').value;
    if(start!==0||end!==''){
      analysis_range={start,end:end===''?s.video.duration:Number(end)};
      motionSampleTimes(s.video.duration,Math.min(30,fps),analysis_range,s.subjectSelection);
    }
  }catch(e){$('settings-error').textContent=e.message;return;}
  pause();
  const config={analysis_mode:(s.pendingConfig||s.config).analysis_mode||$('motion-sampling')?.value||'full',view:view==='segments'?'side':view,side:$('side').value,source_fps:fps,segments,subject_mode:$('subject-mode').value,analysis_range};
  const previous=s.pendingConfig||s.config;
  if(previous.source_rate_basis){
    const manual=fps!==previous.source_fps||$('confirm-rate').checked;
    config.source_rate_basis=manual && previous.source_rate_basis!=='average'?'manual':previous.source_rate_basis;
  }
  config.analysis_hz=analysisRate(config);
  if(s.report)s.pendingConfig=config;
  else {clearSlot(s);s.config=config;}
  $('settings').close();workbench?.syncRange();update();renderValues();renderEvents();
  message(s.pendingConfig?'新设置已保存。重新分析成功后，会替换当前复盘。':'设置已应用，点击开始分析。');
  if(s.pendingConfig)$('analyze').focus();
}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);}
async function exportVideo(){
  const s=active();if(!s.report||state.busy||state.exporting)return;
  const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(m=>globalThis.MediaRecorder?.isTypeSupported(m));if(!mime||!HTMLCanvasElement.prototype.captureStream){message('浏览器不支持视频保存，可先保存摘要。');return;}
  pause();state.exporting=true;state.cancelExport=false;update();const output=document.createElement('canvas');output.width=s.canvas.width;output.height=s.canvas.height;const ctx=output.getContext('2d');
  ctx.fillStyle='#1c1a16';ctx.fillRect(0,0,output.width,output.height);
  const stream=output.captureStream(Math.min(30,s.config.source_fps)),chunks=[];let size=0,error=null,recorder;
  try{recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:1800000});const ended=new Promise((resolve,reject)=>{recorder.onstop=resolve;recorder.onerror=()=>reject(Error('视频保存失败，请重试。'));});
    recorder.ondataavailable=e=>{size+=e.data.size;if(size>LIMIT){error=Error('导出已达到内存上限，请缩短视频。');state.cancelExport=true;chunks.length=0;}else if(!state.cancelExport)chunks.push(e.data);};
    recorder.start(500);const began=performance.now(),origin=s.frames[0]?.source_seconds??0,end=endOf(s);
    for(const frame of s.frames){if(state.cancelExport)break;await delay(Math.max(0,(frame.source_seconds-origin)*1000-(performance.now()-began)));if(state.cancelExport)break;
      ctx.fillStyle='#1c1a16';ctx.fillRect(0,0,output.width,output.height);if(frame.jpeg){const image=await bitmap(frame.jpeg);ctx.drawImage(image,0,0,output.width,output.height);image.close();}message('正在保存纯骨架视频…');}
    if(!state.cancelExport)await delay(Math.max(0,(end-origin)*1000-(performance.now()-began)));recorder.stop();await ended;if(error)throw error;
    if(!state.cancelExport){download(new Blob(chunks,{type:mime}),'exercise-skeleton.webm');message('纯骨架视频已保存，不含原片或声音。');}else message('已取消保存。');
  }catch(e){if(recorder?.state==='recording')recorder.stop();message(e.message);}finally{stream.getTracks().forEach(t=>t.stop());chunks.length=0;state.exporting=false;update();}
}
$('choose-file').addEventListener('click',()=>$('file').click());$('guide-choose').addEventListener('click',()=>$('file').click());$('add-compare').addEventListener('click',()=>$('compare-file').click());
$('file').addEventListener('change',e=>loadFile('primary',e.target.files[0]));$('compare-file').addEventListener('change',e=>loadFile('compare',e.target.files[0]));
for(const s of Object.values(slots)){$('remove-'+s.id).addEventListener('click',()=>removeFile(s.id));s.video.addEventListener('seeked',()=>{if(!state.busy)paint(s,true);});s.video.addEventListener('ended',pause);}
for(const b of document.querySelectorAll('.slot-select'))b.addEventListener('click',()=>{pause();state.active=b.dataset.slot;update();renderEvents();renderValues();});
$('analyze').addEventListener('click',analyze);$('stop').addEventListener('click',()=>{state.stopRequested=true;message('正在停止，保留当前请求返回的结果…');});
$('fresh-analysis').addEventListener('click',async()=>{
  if(recordView)return;
  if(state.busy||state.importing||state.exporting||!state.ready)return;
  const s=active(),input=freshAnalysisInput(s);if(!input)return;
  pause();state.importing=true;update();
  const sourceClock=await registeredSourceRate(s.video.currentSrc,location.origin);
  if(sourceClock){
    input.config.source_fps=sourceClock.fps;input.config.source_rate_basis=sourceClock.basis;
    input.config.analysis_hz=analysisRate(input.config);
    s.sourceFrameClock=sourceClock.frameTimes && Math.abs(sourceClock.videoEnd-s.video.duration)<=.05
      ?sourceClock.frameTimes.filter(t=>t<s.video.duration):null;
  }
  state.importing=false;clearSlot(s);s.config=input.config;s.samplingTask=selectedTask();s.sourceIdentity=input.sourceIdentity;prepareSelectedTask();
  update();renderEvents();renderValues();message('已准备重新分析原视频。点击“开始分析”使用当前模型；原有复盘文件与已有结果仍保留。');
});
$('previous').addEventListener('click',()=>moveTo(stepTime(timeOf(active()),-.2,duration())));$('next').addEventListener('click',()=>moveTo(stepTime(timeOf(active()),.2,duration())));
$('play').addEventListener('click',play);$('timeline').addEventListener('input',()=>moveTo(Number($('timeline').value)));
$('sync').addEventListener('change',()=>{pause();update();if($('sync').checked)moveTo(timeOf(active()));});$('speed').addEventListener('change',()=>{for(const s of loaded())s.video.playbackRate=Number($('speed').value);});
$('display').addEventListener('change',()=>{document.body.dataset.display=$('display').value;for(const s of loaded())paint(s,true);});
$('settings-open').addEventListener('click',openSettings);$('adjust-segments').addEventListener('click',()=>openSettings(true));$('view').addEventListener('change',()=>{$('segment-fields').hidden=$('view').value!=='segments';});$('apply-settings').addEventListener('click',applySettings);
for(const b of document.querySelectorAll('[data-view]'))b.addEventListener('click',()=>{const seg=viewSegments(active()).find(seg=>seg.view===b.dataset.view);if(seg)moveTo(seg.start);});
$('task').addEventListener('change',()=>{renderCaptureGuide();clearResults();prepareSelectedTask();message(slots.primary.file?'运动项目已更改，请重新分析。':'拍好练习视频后即可导入。');});
$('more-angles').addEventListener('click',()=>{state.moreAngles=!state.moreAngles;renderValues();});
$('save-report').addEventListener('click',()=>{if(active().report)download(new Blob([JSON.stringify({...active().report,practice_review:currentReview(),practice_review_original:active().originalReview||undefined,result_replay:usesSavedExtent(active()),practice_comparison:practiceComparison(slots.primary.report,slots.compare.report)},null,2)],{type:'application/json'}),'exercise-analysis.json');});$('save-video').addEventListener('click',exportVideo);$('cancel-export').addEventListener('click',()=>{state.cancelExport=true;});

async function loadCached(cid,id='primary'){
  if(state.busy||state.exporting||!state.ready)return;
  if(id==='compare'&&!slots.primary.file){message('请先载入本次练习，再打开对比练习。');return;}
  pause();state.busy=true;update();message('正在读取本机已有结果，不调用模型…');
  const probe=document.createElement('video');probe.muted=true;
  try{const response=await fetch(`/api/app/motion/cached/${cid}/report`);if(!response.ok)throw Error('已有结果不可用，请检查本机素材与缓存。');const data=await response.json();
    await waitEvent(probe,'loadeddata',()=>{probe.src=data.original_url;probe.load();});
    const s=slots[id];clearSlot(s);s.subjectSelection=null;if(s.url)URL.revokeObjectURL(s.url);s.url=null;
    s.file={name:data.report.cache_provenance.title};s.sourceFrameClock=null;s.config={...defaults(),...data.report.config};s.cached=true;s.sourceIdentity={sha256:data.report.cache_provenance.source_sha256,method:'registered_source_sha256'};
    await waitEvent(s.video,'loadeddata',()=>{s.video.src=data.original_url;s.video.load();});
    s.canvas.width=data.width;s.canvas.height=data.height;s.report=data.report;
    s.frames=data.frames.map(f=>({source_seconds:f.source_seconds,sample:f.sample,jpeg:f.jpeg_url,png:f.overlay_url||null,verified_overlay:!!f.overlay_url}));
    s.bytes=JSON.stringify(data).length*2;state.active=id;if(id==='compare')$('sync').checked=false;$('task').value='bodyweight_squat';$('display').value=s.frames.every(f=>f.verified_overlay)&&!loaded().some(other=>other.resultOnly)?'overlay':'skeleton';document.body.dataset.display=$('display').value;
    await moveTo(s.report.events[0]?.start??s.frames.find(f=>f.sample.view==='side')?.source_seconds??0);
    message('已打开这次复盘。','quiet');
  }catch(e){message(e.message,'error');}finally{probe.removeAttribute('src');probe.load();state.busy=false;update();renderEvents();renderValues();}
}
function formatPhaseMetric(metric){if(!metric?.count)return `—（缺测 ${metric?.missing??0}）`;const n=v=>v.toFixed(1);return `${n(metric.first)}→${n(metric.last)}°；观测 ${n(metric.min)}–${n(metric.max)}°；缺 ${metric.missing}/${metric.count+metric.missing}`;}
const currentReview=()=>active().savedReview||practiceReview(active().report);
const selectedCycle=()=>active().report?.action_summary?.cycles?.[active().cycleIndex||0];
function renderQuickReview(){
  const s=active(),cycles=s.report?.action_summary?.cycles||[],select=$('cycle-select');
  select.replaceChildren();for(const [i,c]of cycles.entries()){const option=addText(select,'option',`第${c.index}次 · ${clock(c.start)}–${clock(c.end)}`);option.value=String(i);}
  select.value=String(s.cycleIndex||0);const c=selectedCycle();
  $('quick-range').textContent=c?`所选候选：源视频 ${c.start.toFixed(3)}–${c.end.toFixed(3)} 秒。播放到该候选结束时暂停，便于核对是否完整。`:'没有完整候选可选；仍可用时间轴回看片段，不能据此判断没有动作。';
  $('replay-cue').textContent=s.reviewCue||'此处使用原视频时间，不从片段开头重新计时。';
  $('assessment-replay-cue').textContent=s.reviewCue||'';
}
async function reviewJump(item){
  if(state.busy||state.exporting||!Number.isFinite(item.time))return;
  active().reviewCue=`定位依据：${item.text} · 源时间 ${item.time.toFixed(3)} 秒。`;
  $('replay-cue').textContent=active().reviewCue;await moveTo(item.time);
  $('assessment-replay-cue').textContent=active().reviewCue;
  $('quick-review').scrollIntoView({block:'start',behavior:'instant'});$('assessment-replay-cue').focus({preventScroll:true});
}
async function playCandidate(){
  const c=selectedCycle();if(!c||state.busy||state.exporting)return;
  $('sync').checked=false;update();
  await reviewJump({time:c.start,text:`第${c.index}次候选从开始看到结束，确认是否属于同一次完整动作；系统边界需回看确认。`});
  await play();state.reviewEnd=c.end;
}
function refreshReview(){
  const s=active();if(!s.report||state.busy||state.exporting||state.importing)return;
  s.originalReview=s.originalReview||structuredClone(currentReview());s.savedReview=practiceReview(s.report);
  s.savedReview.derived_from={review_version:s.originalReview.version,app_revision:s.report.app_revision,analysis_version:s.report.analysis_version,new_inference:false};
  renderEvents();update();message('重点说明已整理：保留原报告、原数值和旧说明；没有重新推理。可保存为新的复盘文件。');
}
$('cycle-select').addEventListener('change',()=>{pause();active().cycleIndex=Number($('cycle-select').value);renderQuickReview();});
$('play-cycle').addEventListener('click',playCandidate);
$('jump-peak').addEventListener('click',()=>{const c=selectedCycle();if(c)reviewJump({time:c.peak,text:`第${c.index}次候选的膝屈曲数值峰；不等于真实最低或停顿，也不能据此要求蹲得更深。`});});
$('jump-end').addEventListener('click',()=>{const c=selectedCycle();if(c)reviewJump({time:c.end,text:`第${c.index}次候选结束，回看是否已回站；该边界不是已认证阶段。`});});
for(const id of ['refresh-review','refresh-review-top'])$(id).addEventListener('click',refreshReview);
$('back-review').addEventListener('click',()=>$('practice-review-title').scrollIntoView({block:'start'}));
async function skeletonBytes(value){
  if(!value.startsWith('/api/app/motion/cached/'))return value;
  const response=await fetch(value);if(!response.ok)throw Error('骨架帧读取失败，尚未保存。');
  const bytes=new Uint8Array(await response.arrayBuffer());let raw='';for(const n of bytes)raw+=String.fromCharCode(n);return btoa(raw);
}
async function saveResult(){
  if(state.busy||state.exporting||!active().report)return;
  pause();state.exporting=true;state.cancelExport=false;update();message('正在保存可重开的纯骨架复盘…');
  try{const s=active();let snapshot=s;
    if(s.report?.config.task==='bodyweight_squat'&&(s.groundCalibration||s.derivedAssessment&&s.derivedAssessment!==s.report.squat_assessment)){
      snapshot=await evaluatedSlot(s);
      snapshot.report.original_squat_assessment=s.report.original_squat_assessment||s.report.squat_assessment;
    }
    if(recordView&&usesSavedExtent(s))snapshot={...snapshot,resultOnly:true};
    const result=await packResult(snapshot,async value=>{if(state.cancelExport)throw Error('已取消保存。');return skeletonBytes(value);},currentReview());
    if(state.cancelExport)return;
    const name=s.report.config.task.endsWith('squat')?'squat-practice':'motion-practice';
    download(new Blob([JSON.stringify(result)],{type:'application/json'}),`${name}.skeleton.json`);
    try{
      const {rememberResult}=await import('./motion-history-store.js');
      await rememberResult(result,s.file?.name);
      message('复盘已加入训练记录，文件已下载。');
    }catch{message('复盘文件已下载。本机记录保存失败，可用下载的文件重开。');}
  }catch(error){message(error.message);}finally{state.exporting=false;update();}
}
async function openResult(file){
  if(!file||state.busy||state.importing||state.exporting)return;
  const id=$('cached-target').value;if(id==='compare'&&!slots.primary.file){message('请先打开本次练习。');return;}
  pause();state.importing=true;message('正在校验复盘文件…');update();
  try{
    if(file.size>RESULT_LIMIT)throw Error('复盘文件超过64MiB上限。');
    const result=await unpackResult(await file.text()),p=result.payload,s=slots[id];
    if(loaded().filter(other=>other!==s).reduce((n,other)=>n+other.bytes,0)+file.size>RESULT_LIMIT)throw Error('两份复盘合计超过64MiB，请先移除另一份。');
    clearSlot(s);s.subjectSelection=null;if(s.url)URL.revokeObjectURL(s.url);s.url=null;s.video.removeAttribute('src');s.video.load();
    s.file={name:'本机复盘文件'};s.sourceFrameClock=null;s.cached=true;s.resultOnly=true;s.report=p.report;s.config={...defaults(),...p.report.config};s.extent=p.presentation;s.position=p.presentation.start;
    s.sourceIdentity=p.source_identity;s.inference=p.inference;s.savedReview=p.review;s.originalReview=p.original_review||null;s.bytes=file.size;
    s.canvas.width=p.presentation.width;s.canvas.height=p.presentation.height;
    const samples=new Map(p.report.samples.map(sample=>[sample.frame_id,sample]));
    s.frames=p.frames.map(f=>({...f,png:f.jpeg,sample:samples.get(f.frame_id)}));
    state.active=id;$('task').value=p.report.config.task;$('display').value='skeleton';document.body.dataset.display='skeleton';if(id==='compare')$('sync').checked=false;
    await moveTo(p.review?.focus?.[0]?.time??p.presentation.start);
    message('已打开这次复盘。','quiet');
  }catch(error){message(error.message,'error');}finally{state.importing=false;$('result-file').value='';update();renderEvents();renderValues();}
}
$('save-result').addEventListener('click',saveResult);
$('open-result').addEventListener('click',()=>$('result-file').click());
$('result-file').addEventListener('change',event=>{if(!recordView)openResult(event.target.files[0]);});
function renderPractice(){
  const r=active().report,panel=$('practice-review');panel.hidden=!r||r.config.task!=='bodyweight_squat';if(panel.hidden)return;
  const review=currentReview(),origin=r.cache_provenance;renderQuickReview();
  const outdated=review.version!==practiceReview(r).version;for(const id of ['refresh-review','refresh-review-top'])$(id).hidden=!outdated;
  $('review-version-note').textContent=outdated?'这份文件保留了旧重点说明。可点“整理重点说明”使用当前说明方式；原推理、数值和旧说明都会保留。':`重点说明：${review.version}。${active().originalReview?'由原记录重新整理文字，原推理与原数值未改，未重新推理。':''}`;
  $('report-origin').textContent=(usesSavedExtent(active())?'复盘文件回放 · 未重新推理 · ':'')+(origin?`${origin.title} · 既有结果 · 原 App ${r.app_revision} / ${r.analysis_version}。${origin.preview}`:`${usesSavedExtent(active())?'原分析':'本次新分析'} · App ${r.app_revision} / ${r.analysis_version}。`);
  for(const [id,items]of [['review-facts',review.facts],['review-focus',review.focus]]){const parent=$(id);parent.replaceChildren();for(const item of items){const p=addText(parent,'p',item.text);if(Number.isFinite(item.time)){const b=addText(p,'button',`回看 ${clock(item.time)}`);b.addEventListener('click',()=>reviewJump(item));}}}
  $('review-next').textContent=review.next_observation;const limits=$('review-limits');limits.replaceChildren();for(const item of review.limitations)addText(limits,'li',`${item.unknown}：${item.affects}`);
  const list=$('qualification-list');list.replaceChildren();for(const text of review.checks)addText(list,'li',text);
  const body=$('phase-table-body');body.replaceChildren();for(const row of review.phase_rows){const tr=addText(body,'tr','');addText(tr,'th',`第${row.cycle}次 · ${row.label} · ${row.side==='left'?'左':'右'}标记${row.selected_sides.includes(row.side)?'（原选侧）':''}`);addText(tr,'td',row.start===row.end?row.start.toFixed(3):`${row.start.toFixed(3)}–${row.end.toFixed(3)}`);for(const [key]of reviewMetrics)addText(tr,'td',formatPhaseMetric(row.metrics[key]));const cell=addText(tr,'td',''),b=addText(cell,'button','回看');b.addEventListener('click',()=>reviewJump({time:row.start,text:`第${row.cycle}次候选 · ${row.label} · ${row.side==='left'?'左':'右'}模型标记；仅二维观测，不能据此判定姿势合格。`}));}
  $('phase-empty').textContent=review.phase_rows.length?'下降含开始、不含峰；上升不含峰、含结束。数值峰单列为低位候选锚点，不另造停顿窗口；沿用原事件。':'没有完整候选，阶段表暂缺；上方原始曲线和源时间回放仍可使用。';
  const tips=$('practice-tips');tips.replaceChildren();for(const tip of review.tips){const p=addText(tips,'p',tip.text);if(Number.isFinite(tip.time)){const b=addText(p,'button','回看依据');b.addEventListener('click',()=>reviewJump(tip));}}
  const comparison=practiceComparison(slots.primary.report,slots.compare.report);$('comparison-note').textContent=comparison.text;const tempo=$('comparison-tempo');tempo.replaceChildren();for(const row of comparison.rows||[])addText(tempo,'p',`${row.clip}：${row.tempo?`下降中位 ${row.tempo.descent_median_seconds.toFixed(3)} 秒，上升中位 ${row.tempo.ascent_median_seconds.toFixed(3)} 秒`:'完整节奏待确认'}。`);
  $('reference-limit').textContent=review.reference_status;
}
$('load-cache').addEventListener('click',()=>loadCached($('cached-result').value,$('cached-target').value));
$('goto-review').addEventListener('click',()=>$('practice-review').scrollIntoView({behavior:'smooth',block:'start'}));
$('save-readable').addEventListener('click',()=>{const r=displayedReport(active());if(!r)return;
  if(r.config?.task==='lat_pulldown'){
    download(new Blob([pulldownReviewMarkdown(r)],{type:'text/markdown;charset=utf-8'}),'lat-pulldown-review.md');
    message('高位下拉复盘已保存。');return;
  }
  const review=currentReview(),comparison=practiceComparison(slots.primary.report,slots.compare.report);const lines=['# 自重深蹲复盘',`分析版本：${r.app_revision} / ${r.analysis_version}`,`重点说明版本：${review.version}${active().originalReview?`；保留原说明 ${active().originalReview.version}，仅整理文字，未重新推理。`:``}`,usesSavedExtent(active())?'来源：复盘文件回放，未重新推理。':r.cache_provenance?'来源：既有缓存，未重新推理。':'来源：本次分析。',r.action_summary?.text||'','## 这次发生什么',...review.facts.map(t=>t.text),'## 先看哪1—3处',...review.focus.map(t=>`${t.text}（源时间 ${t.time} 秒）`),'## 下次观察什么',review.next_observation,'## 不足及影响',...review.limitations.map(t=>`${t.unknown}：${t.affects}`),...review.checks,'','## 阶段表','动作/阶段/模型侧 | 源时间（秒） | 膝屈曲 | 肩髋膝代理角 | 躯干倾角','---|---|---|---|---',...review.phase_rows.map(row=>`${row.cycle}/${row.label}/${row.side} | ${row.start}–${row.end} | ${reviewMetrics.map(([key])=>formatPhaseMetric(row.metrics[key])).join(' | ')}`),'','## 下一步',...review.tips.map(t=>`- ${t.text}${Number.isFinite(t.time)?`（源时间 ${t.time.toFixed(3)} 秒）`:''}`),'','## 对照',comparison.text,...(comparison.rows||[]).map(row=>`${row.clip}：${row.tempo?JSON.stringify(row.tempo):'完整节奏待确认'}`),'',review.reference_status,'本表为本次样本观测变化，不是合格范围；不评分、不作姿势处方。'];const tableStart=lines.indexOf('动作/阶段/模型侧 | 源时间（秒） | 膝屈曲 | 肩髋膝代理角 | 躯干倾角'),tableEnd=tableStart+2+review.phase_rows.length;const markdown=[assessmentMarkdown(r),...lines.slice(0,tableStart),lines.slice(tableStart,tableEnd).join('\n'),...lines.slice(tableEnd)].join('\n\n');download(new Blob([markdown],{type:'text/markdown;charset=utf-8'}),'squat-practice-review.md');message('复盘报告已保存。');});
window.addEventListener('pagehide',()=>{state.request?.abort();state.cancelExport=true;pause();if(state.session)fetch('/api/app/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'stop',session_id:state.session}),keepalive:true}).catch(()=>{});for(const s of loaded())URL.revokeObjectURL(s.url);});
async function init(){update();renderValues();try{const [status,refs,runtime]=await Promise.all([fetch('/api/app/status').then(r=>r.json()),fetch('/api/app/motion/reference').then(r=>r.json()),fetch('/api/app/motion/version').then(r=>r.json())]);state.version=status;state.ready=motionRuntimeCompatible(runtime,status)&&status.capabilities.motion_analysis==='experimental_2d_measurements'&&status.capabilities.motion_auto_view==='experimental_offline';$('version').textContent=`实际模型：${status.model_version.detector.label}＋${status.model_version.body.label}${status.model_version.head?.research_head_connected?"＋专用头部检测":""} · 主体锁定＋头臂腿修正v2 · App ${status.app_revision} · ${status.capabilities.motion_version} · ${refs.version}`;for(const source of refs.sources){const li=addText($('source-list'),'li',''),a=addText(li,'a',source.title);a.href=source.url;a.target='_blank';a.rel='noopener noreferrer';addText(li,'span',`：${source.adopted}`);}message(state.ready?(active().file?'视频已载入。':'导入练习视频，再框选要跟踪的人。'):'当前窗口版本已过期。请用项目里的「启动运动分析」重新打开。');}catch{message('未连接本机服务，请重新启动 App。');}update();requestAnimationFrame(tick);}
function displayedReport(s){
  return s.derivedAssessment&&s.derivedFor===s.report?{...s.report,squat_assessment:s.derivedAssessment}:s.report;
}
function renderAssessment(){
  const r=displayedReport(active()),panel=$('squat-assessment');panel.hidden=!r||r.config.task!=='bodyweight_squat';if(panel.hidden)return;
  const m=assessmentModel(r);$('assessment-title').textContent=m.title;
  $('depth-goal').value=r.squat_assessment?.depth_goal||'';
  $('coaching-goal').value=r.squat_assessment?.coaching_goal?.id||'';
  const language=$('user-coaching-summary');language.replaceChildren();
  if(m.user_summary){const u=m.user_summary;addText(language,'p',u.headline).className='coaching-headline';addText(language,'p',u.goal_text);if(u.actions.length)addText(language,'h3','有依据的纠正建议');
    for(const action of u.actions){const box=addText(language,'article','');addText(box,'h4',action.title);addText(box,'p',action.text);const b=addText(box,'button','回看依据 '+clock(action.time));b.addEventListener('click',()=>reviewJump({time:action.time,text:action.text}));}
    if(!m.current_coaching&&!u.actions.length&&!m.depth?.length)addText(language,'p','本次未确认具体动作错误，不生成调整建议。');
    if(u.body.length)addText(language,'h3','身体观察');for(const part of u.body){const box=addText(language,'article','');addText(box,'h4',part.label);addText(box,'p',part.fact);addText(box,'p',part.try_next);addText(box,'p',part.limit);if(Number.isFinite(part.time)){const b=addText(box,'button','回看 '+clock(part.time));b.addEventListener('click',()=>reviewJump({time:part.time,text:part.try_next+' '+part.limit}));}}
    const limits=addText(language,'details','');addText(limits,'summary','这次还有哪些判断不了');for(const text of u.unknown)addText(limits,'p',text);addText(language,'p',u.next);addText(language,'p',u.scope);
  }else{addText(language,'p','这份文件保留原说明。点“应用目标／更新复盘”，可按原数值生成当前语言反馈，无需重新分析视频。');}

  $('assessment-origin').textContent=`原推理 ${r.app_revision} / ${r.analysis_version} · 派生 ${m.version||'旧记录无此项'} · ${active().cached||active().resultOnly?'既有记录，未重新推理':'本次普通分析的观测'}。`;
  for(const [id,list]of [['assessment-facts',m.facts],['assessment-focus',m.focus]]){const parent=$(id);parent.replaceChildren();for(const x of list){const p=addText(parent,'p',x.text);if(Number.isFinite(x.time)){const b=addText(p,'button',`回看 ${clock(x.time)}`);b.addEventListener('click',()=>reviewJump(x));}}}
  const goalPanel=$('tempo-feedback');goalPanel.replaceChildren();addText(goalPanel,'h3','可选节奏练习目标（不是动作纠错）');
  if(m.suggestions.length){for(const suggestion of m.suggestions){addText(goalPanel,'p',suggestion.text);addText(goalPanel,'p',suggestion.limits);const b=addText(goalPanel,'button',`回看依据 ${clock(suggestion.start)}–${clock(suggestion.end)}`);b.addEventListener('click',()=>reviewJump({time:suggestion.start,text:suggestion.text}));const ref=r.squat_assessment.references?.['REF-SQUAT-TEMPO-001'];if(ref){const a=addText(goalPanel,'a','查看受控动作练习的资料依据');a.href=ref.url;a.target='_blank';a.rel='noreferrer';}}}else if(m.goal_unavailable.length){for(const reason of m.goal_unavailable)addText(goalPanel,'p',reason.text);}else addText(goalPanel,'p','选择“约2秒控制下降”并应用后，才按本人时长给出节奏提示；不自动要求改变速度。');
  const footPanel=$('front-foot-feedback');footPanel.replaceChildren();addText(footPanel,'h3','脚位观测');
  for(const cue of m.foot?.observed_facts||[]){addText(footPanel,'p',cue.fact);const b=addText(footPanel,'button','回看 '+clock(cue.evidence_seconds));b.addEventListener('click',()=>reviewJump({time:cue.evidence_seconds,text:cue.fact}));}
  addText(footPanel,'p','画面投影尚不能确认站位错误，本次不要求分脚或转脚。');
  const items=$('assessment-items');items.replaceChildren();for(const item of m.items){const box=addText(items,'details','');addText(box,'summary',`${item.label} · ${item.status}`);
    if(item.missing_explanation)addText(box,'p',item.missing_explanation);
    for(const v of item.readings){const p=addText(box,'p',`${v.label}：${Number.isFinite(v.value)?v.value.toFixed(3)+v.unit:'缺测'}${Number.isFinite(item.evidence_seconds)?`（源时间 ${item.evidence_seconds.toFixed(3)}秒）`:''}。`);p.title=v.definition;addText(box,'p',v.definition);if(v.summary)addText(box,'p',`本视角有效 ${v.summary.count}、缺测 ${v.summary.missing}；观测最小／最大 ${Number.isFinite(v.summary.min)?v.summary.min.toFixed(3):'—'}／${Number.isFinite(v.summary.max)?v.summary.max.toFixed(3):'—'}，不是合格范围。`);}
    if(item.suggestion)addText(box,'p',item.suggestion);addText(box,'p',item.limitation);addText(box,'p',`下次观察：${item.next_observation}`);const refs=addText(box,'details','');addText(refs,'summary','依据与适用情况');addText(refs,'p',item.decision==='instruction_available'?'已将教学要点与本次模型投影匹配；不等于姿势合格认证。':'仅作为测量／教学背景，尚无适用于此记录的已验证纠正规则。');for(const id of item.reference_ids){const ref=r.squat_assessment?.references?.[id];if(ref){const p=addText(refs,'p',''),link=addText(p,'a',ref.title);link.href=ref.url;link.target='_blank';link.rel='noreferrer';addText(p,'span',` · ${ref.version}`);if(ref.correction_url){const fix=addText(p,'a',' 勘误');fix.href=ref.correction_url;fix.target='_blank';fix.rel='noreferrer';}}else addText(refs,'p',id);}
    if(Number.isFinite(item.evidence_seconds)){const b=addText(box,'button','回看该项依据');b.addEventListener('click',()=>reviewJump({time:item.evidence_seconds,text:`${item.label}：${item.limitation}`}));}}
  $('assessment-next').textContent=m.next;$('assessment-comparison').textContent=assessmentComparison(slots.primary.report,slots.compare.report);
  const limits=$('assessment-limits');limits.replaceChildren();for(const text of m.limits)addText(limits,'li',text);
  const selector=$('assessment-metric'),chosen=selector.value;selector.replaceChildren();for(const [key,definition]of Object.entries(r.squat_assessment?.definitions||{})){const option=addText(selector,'option',definition.label);option.value=key;}if([...selector.options].some(x=>x.value===chosen))selector.value=chosen;
  renderAssessmentCurrent();
}
function renderAssessmentCurrent(){
  const r=active().report;if(!r||$('squat-assessment').hidden||!$('assessment-values').open)return;
  const a=isSupportedAssessment(r.squat_assessment)?r.squat_assessment:null,t=active().current?.source_seconds??timeOf(active()),sample=assessmentAt(r,t),parent=$('assessment-current-values');parent.replaceChildren();
  $('assessment-current-time').textContent=sample?`源时间 ${sample.source_seconds.toFixed(6)}秒 · ${sample.view==='front'?'正面':sample.view==='side'?'侧面':'视角待确认'}${sample.reason?' · 该时刻待确认':''}`:'当前时刻无对应新测量；不借用邻近或未来观测。';
  for(const [key,d]of Object.entries(a?.definitions||{})){const tr=addText(parent,'tr','');addText(tr,'th',d.label).title=d.definition;const n=sample?.values?.[key];addText(tr,'td',Number.isFinite(n)?n.toFixed(3)+d.unit:'—');}
  const canvas=$('assessment-chart'),ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height,key=$('assessment-metric').value;
  ctx.clearRect(0,0,W,H);const rows=a?.observations||[],valid=rows.filter(x=>!x.reason&&Number.isFinite(x.values[key]));ctx.font='13px Microsoft YaHei';ctx.fillStyle='#b2bbc2';
  if(!valid.length){ctx.fillText('该指标没有可测原值，保留缺测。',44,45);return;}
  const first=rows[0].source_seconds,last=rows.at(-1).source_seconds,min=Math.min(...valid.map(x=>x.values[key])),max=Math.max(...valid.map(x=>x.values[key])),span=Math.max(max-min,.001),pad=span*.1;
  const X=n=>44+(n-first)/Math.max(last-first,.001)*(W-60),Y=n=>H-28-(n-min+pad)/(span+2*pad)*(H-45);
  ctx.strokeStyle='#39434c';ctx.lineWidth=1;for(const n of [min,max]){ctx.beginPath();ctx.moveTo(44,Y(n));ctx.lineTo(W-16,Y(n));ctx.stroke();ctx.fillText(n.toFixed(2),1,Y(n)+4);}
  ctx.strokeStyle='#78b4d8';ctx.lineWidth=2;ctx.beginPath();let previous=null;
  for(const x of rows){const n=x.values[key];if(x.reason||!Number.isFinite(n)){previous=null;continue;}const connect=previous&&x.source_seconds-previous.source_seconds<=.2&&['track_id','view','body_side'].every(k=>x[k]===previous[k]);if(connect)ctx.lineTo(X(x.source_seconds),Y(n));else ctx.moveTo(X(x.source_seconds),Y(n));previous=x;}ctx.stroke();
  ctx.fillText(first.toFixed(3)+'秒',44,H-5);ctx.fillText(last.toFixed(3)+'秒',W-90,H-5);ctx.strokeStyle='#f2f0eb';ctx.beginPath();ctx.moveTo(X(t),10);ctx.lineTo(X(t),H-28);ctx.stroke();
}
$('assessment-save').addEventListener('click',()=>$('save-result').click());
$('apply-coaching-goal').addEventListener('click',async()=>{
  const s=active();if(!s.report||state.busy||state.importing||state.exporting)return;
  const depthGoal=$('depth-goal').value||null;
  const goal=$('coaching-goal').value?{id:$('coaching-goal').value,selected_by:'user'}:null;
  pause();state.importing=true;update();message('正在按已保存数值更新复盘，不调用模型…');
  try{const snapshot=await evaluatedSlot(s);const next=await api('/api/app/motion/review',{report:snapshot.report,goal,depth_goal:depthGoal,...(s.groundCalibration?{ground_calibration:s.groundCalibration}:{})});
    const original=s.report.original_squat_assessment||s.report.squat_assessment;
    const previous=s.report.squat_assessment;
    s.report={...s.report,...(original?{original_squat_assessment:structuredClone(original)}:{}),
      ...(previous&&JSON.stringify(previous)!==JSON.stringify(next)&&JSON.stringify(previous)!==JSON.stringify(original)?{previous_squat_assessment:structuredClone(previous)}:{}),squat_assessment:next};
    renderEvents();message('练习目标已应用，复盘已按本次观测更新。');
  }catch(error){message(error.message);}finally{state.importing=false;renderAssessment();update();}
});
$('assessment-open').addEventListener('click',()=>{$('more-tools').open=false;quickReview.open();update();});
function openReviewDetails(pose,inspectGround=false){
  groundInspectRequest=inspectGround?crypto.randomUUID():null;
  detailFrame=pose?.frame_id;
  if(!active().report)return;
  const panel=$('analysis-panel'),frame=$('analysis-frame');panel.hidden=false;
  document.querySelector('.workspace').classList.add('review-open');
  $('assessment-open').setAttribute('aria-expanded','true');
  if(!lowWindow){frame.src='/motion-analysis.html?embedded=1&quick=1#'+lowToken;lowWindow=frame.contentWindow;}
  $('analysis-close').focus();syncLowWindow(true);
  $('analysis-close').textContent=matchMedia('(max-width:760px)').matches?'返回视频':'×';
  document.body.classList.add('quick-details-open');
  workbench?.update();
}
$('analysis-close').addEventListener('click',()=>{
  groundInspectRequest=null;
  ++flowPlaybackGeneration;
  workbench?.flow('explore');
  // Retain the detailed reader and its selected action when folded away.
  $('analysis-panel').hidden=true;document.querySelector('.workspace').classList.remove('review-open');
  document.body.classList.remove('quick-details-open');
  $('assessment-open').setAttribute('aria-expanded','false');$('assessment-open').focus();
  workbench?.update();
});
async function syncLowWindow(force=false){
  if(!lowWindow||lowWindow.closed)return;
  const s=active(),pending=state.busy||state.importing||!s.report;
  if(!force&&s===lastLowSlot&&s.report===lastLowReport&&pending===lastLowPending)return;
  lastLowSlot=s;lastLowReport=s.report;lastLowPending=pending;const generation=++lowGeneration,target=lowWindow;lowEvidence=null;
  if(pending){workbench?.flow('explore');lowWindow.postMessage({type:'squat-analysis-state',token:lowToken,text:state.busy?'本次分析还在进行，完成后会显示已记录的低位画面。':'请先在视频窗口打开或分析一份自重深蹲。'},location.origin);return;}
  try{
    const snapshot=await evaluatedSlot(s);
    if(!currentReviewDelivery(generation,lowGeneration,target,lowWindow))return;
    const packet=await buildLowReview(snapshot,skeletonBytes);if(!currentReviewDelivery(generation,lowGeneration,target,lowWindow))return;
    if(!packet){lowWindow.postMessage({type:'squat-analysis-state',token:lowToken,text:'当前不是自重深蹲，低位分析窗口暂不适用。'},location.origin);return;}
    quickReview?.refreshReadings(s,packet.poses);
    lowEvidence={generation,slot:s,poses:packet.poses};lowWindow.postMessage({type:'squat-analysis-data',token:lowToken,generation,mediaUrl:s.resultOnly?null:s.video.currentSrc,packet:{...packet,ground_inspect_request:groundInspectRequest,...(detailFrame!==null?{selected_frame_id:detailFrame}:{})}},location.origin);
  }catch(error){if(!currentReviewDelivery(generation,lowGeneration,target,lowWindow))return;message(error.message);target.postMessage({type:'squat-analysis-state',token:lowToken,text:'低位画面尚未传入，请保留原记录并重新打开分析窗口。'},location.origin);}
}
async function lowOverlayBlob(frame,slot){
  if(frame.verified_overlay){
    if(!/^\/api\/app\/motion\/cached\/clip[12]\/overlay\/\d{1,4}\.png$/.test(frame.png))throw Error('overlay_source_unavailable');
    const r=await fetch(frame.png);if(!r.ok)throw Error('overlay_frame_unavailable');return r.blob();
  }
  if(!(frame.source instanceof Blob)||!frame.png)throw Error('overlay_source_unavailable');
  let source,layer;
  try{source=await createImageBitmap(frame.source);layer=await bitmap(frame.png,'image/png');
    const c=document.createElement('canvas');c.width=slot.canvas.width;c.height=slot.canvas.height;
    const ctx=c.getContext('2d');ctx.drawImage(source,0,0,c.width,c.height);ctx.drawImage(layer,0,0,c.width,c.height);
    return await new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('overlay_image_unavailable')),'image/png'));
  }finally{source?.close();layer?.close();}
}
window.addEventListener('message',async event=>{
  const d=event.data;if(!sameReviewChannel(event,{origin:location.origin,source:lowWindow,token:lowToken}))return;
  if(d.type==='squat-analysis-ready'){syncLowWindow(true);return;}
  const e=lowEvidence;if(!e||d.generation!==e.generation)return;
  const p=e.poses.find(p=>p.frame_id===d.frame_id&&p.time===d.time);if(!p)return;
  if(d.type==='squat-analysis-flow-stage'&&['overview','action','evidence','teaching','comparison','summary','explore'].includes(d.step)){++flowPlaybackGeneration;if(d.step!=='action')pause();workbench?.flow(d.step);return;}
  if(d.type==='squat-analysis-demo'){workbench?.demonstration(d);return;}
  if(d.type==='squat-analysis-flow-finish'){$('analysis-close').click();return;}
  if(d.type==='squat-analysis-select-pose'&&active()===e.slot&&!state.busy&&!state.importing&&!state.exporting){pause();await moveTo(p.time);return;}
  if(d.type==='squat-analysis-evidence-seek'&&active()===e.slot&&!state.busy&&!state.importing&&!state.exporting){
    const row=e.slot.report.samples.find(s=>s.frame_id===d.evidence_frame&&s.source_seconds===d.evidence_time&&!s.reason&&s.track_id===p.track_id&&s.view===p.view);
    if(row){pause();await moveTo(row.source_seconds);}return;
  }
  if(d.type==='squat-analysis-ground-line'&&p.view==='side'&&Array.isArray(d.line)&&d.line.length===2&&d.line.every(q=>Array.isArray(q)&&q.length===2&&q.every(v=>Number.isFinite(v)&&v>=0&&v<=1))&&!state.busy&&!state.importing&&!state.exporting){
    e.slot.groundCalibration={frame_id:p.frame_id,source_seconds:p.time,track_id:p.track_id,line:d.line};e.slot.evaluationReport=null;syncLowWindow(true);return;
  }
  if(d.type==='squat-analysis-original-request'){
    const f=e.slot.frames.find(f=>f.sample.frame_id===p.frame_id&&f.source_seconds===p.time);
    if(f?.source instanceof Blob&&typeof d.request_id==='string'&&d.request_id.length<=64)lowWindow.postMessage({type:'squat-analysis-original',token:lowToken,generation:e.generation,frame_id:p.frame_id,request_id:d.request_id,blob:f.source},location.origin);
  }
  if(d.type==='squat-analysis-overlay-request'&&p.overlay_available&&typeof d.request_id==='string'&&d.request_id.length<=64){
    const target=lowWindow,ticket=e.generation,reply={token:lowToken,generation:ticket,frame_id:p.frame_id,request_id:d.request_id};
    if(lowOverlayBusy){target.postMessage({type:'squat-analysis-image-error',...reply},location.origin);return;}
    lowOverlayBusy=true;
    try{const f=e.slot.frames.find(f=>f.sample.frame_id===p.frame_id&&f.source_seconds===p.time);const blob=await lowOverlayBlob(f,e.slot);
      if(currentReviewDelivery(ticket,lowGeneration,target,lowWindow))target.postMessage({type:'squat-analysis-overlay',...reply,blob},location.origin);
    }catch{if(currentReviewDelivery(ticket,lowGeneration,target,lowWindow))target.postMessage({type:'squat-analysis-image-error',...reply},location.origin);}
    finally{lowOverlayBusy=false;}
  }
  if(d.type==='squat-analysis-focus'&&active()===e.slot&&!state.busy&&!state.importing&&!state.exporting){workbench?.focus(d.part,p.evaluation?.reference_leg||p.action?.side,p.track_id);await moveTo(p.time);return;}
  if(d.type==='squat-analysis-checkpoint'&&active()===e.slot&&!state.busy&&!state.importing&&!state.exporting){const point=p.action?.points.find(q=>q.frame_id===d.checkpoint_frame&&q.time===d.checkpoint_time);if(point)await moveTo(point.time);return;}
  if(d.type==='squat-analysis-replay'&&!state.busy&&!state.importing&&!state.exporting){
    if(matchMedia('(max-width:760px)').matches&&!document.body.classList.contains('studio-guided-report'))$('analysis-close').click();
    if(active()!==e.slot)return;const playbackGeneration=flowPlaybackGeneration;if(d.part)workbench?.focus(d.part,p.evaluation?.reference_leg||p.action?.side,p.track_id);await moveTo(p.action?.start??p.start);if(playbackGeneration!==flowPlaybackGeneration)return;await play();state.reviewEnd=p.action?.end??p.end;if(!document.body.classList.contains('studio-guided-report'))$('stage').scrollIntoView({block:'start'});window.focus();
  }
});
$('assessment-values').addEventListener('toggle',renderAssessmentCurrent);
$('assessment-readable').addEventListener('click',()=>$('save-readable').click());
$('assessment-metric').addEventListener('change',renderAssessmentCurrent);
$('assessment-chart').addEventListener('click',event=>{if(state.busy||state.importing||state.exporting)return;const rows=active().report?.squat_assessment?.observations;if(!rows?.length)return;const rect=event.currentTarget.getBoundingClientRect(),fraction=Math.max(0,Math.min(1,((event.clientX-rect.left)/rect.width*1000-44)/940));reviewJump({time:rows[0].source_seconds+fraction*(rows.at(-1).source_seconds-rows[0].source_seconds),text:'按源时间回看投影原值；连线不表示新增观测或姿势标准。'});});
function initQuietInterface(){
  for(const id of ['open-result','add-compare','save-result','save-video','settings-open'])$('record-tools').append($(id));
  $('open-result').textContent='打开复盘文件';$('save-result').textContent='保存复盘';$('save-video').textContent='保存骨架视频';
  $('record-tools').append(document.querySelector('.assessment-goal'));
  $('record-target').append($('cached-target').parentElement);
  for(const selector of ['.practice-entry','#practice-review','#action-summary','#review','.side-values','.share','.inspector-subtitle','#measurement-status','#view-segments','#adjust-segments','#quick-range','#replay-cue','#back-review','#refresh-review-top','#jump-peak','#jump-end','.quick-review > p'])for(const el of document.querySelectorAll(selector))el.classList.add('test-only');
  document.querySelector('.inspector-heading h2').textContent='画面角度';document.querySelector('.inspector-heading h2').title='当前帧二维投影角；缺测显示 —，不代表真实三维关节角';
  $('test-mode').addEventListener('change',()=>{document.body.classList.toggle('testing',$('test-mode').checked);renderValues(true);renderSummary();});
  $('angle-refresh').addEventListener('change',()=>renderValues(true));
  document.addEventListener('pointerdown',event=>{if(!$('more-tools').contains(event.target))$('more-tools').open=false;});
  document.addEventListener('keydown',event=>{if(event.key==='Escape')$('more-tools').open=false;});
}
const entryParams=new URLSearchParams(location.search);
const linkedRecordParams=new URLSearchParams(location.hash.slice(1));
const recordView=entryParams.has('studio') && parent!==window &&
  (/^[a-f0-9]{64}$/.test(linkedRecordParams.get('history')||'') || /^clip[12]$/.test(linkedRecordParams.get('cache')||''));
document.body.classList.toggle('viewing-history-record',recordView);
if(entryParams.has('studio')||!entryParams.has('workspace'))$('task').value='bodyweight_squat';
initQuietInterface();renderCaptureGuide();
async function evaluatedSlot(s){
  const original=s.report, calibration=s.groundCalibration;
  if(s.evaluationReport!==original){
    let assessment=original.squat_assessment;
    if(assessment?.practice_evaluation?.version!=='squat-practice-evaluation-v8'||calibration||
       (assessment.coaching_goal?.id==='controlled_descent_2s' && !assessment.goal_feedback?.all_repetitions)){
      const previous=s.derivedFor===original?s.derivedAssessment:assessment;
      const chosen=previous?.coaching_goal;
      assessment=await api('/api/app/motion/review',{
        report:previous?{...original,squat_assessment:previous}:original,
        goal:chosen?.id?{id:chosen.id,selected_by:chosen.selected_by}:null,
        reference_leg:previous?.reference_leg_preference||original.config?.side||'auto',
        ...(calibration?{ground_calibration:calibration}:{})
      });
    }
    if(s.report!==original||s.groundCalibration!==calibration)throw Error('当前练习或地面线已更换。');
    s.derivedFor=original;s.derivedAssessment=assessment;
    s.evaluation=assessment.practice_evaluation;s.evaluationReport=original;
    if(s===active())renderAssessment();
  }
  return {...s,report:{...original,squat_assessment:s.derivedAssessment}};
}
async function quickReviewPacket(s){
  return buildLowReview(await evaluatedSlot(s),async()=>null);
}
async function readPriorPractice(file){
  if(file.size>RESULT_LIMIT)throw Error('这份复盘超过读取容量。');
  const {payload}=await unpackResult(await file.text());
  if(payload.report.config.task!=='bodyweight_squat')throw Error('请选择自重深蹲复盘文件。');
  const original=active().sourceIdentity?.sha256;
  if(original&&original===payload.source_identity?.sha256)throw Error('这是同一段源视频，请选择另一次练习的复盘。');
  return quickReviewPacket({report:payload.report,frames:[],sourceIdentity:payload.source_identity});
}
async function analyzeReference(file,view,progress){
  if(state.busy||state.importing||state.exporting)throw Error('当前处理完成后即可添加参考。');
  if(file.size>100*1024*1024)throw Error('请选择100MB以内的参考片段。');
  const sha=await digest(await file.arrayBuffer()),s=active();
  if(s.sourceIdentity?.sha256===sha&&s.frames.length&&s.frames.every(f=>f.source instanceof Blob&&f.png)&&s.inference?.app_revision===state.version.app_revision){
    return referenceFromAnalysis(file,view,s.report,s.frames,s.canvas.width,s.canvas.height,sha);
  }
  const v=document.createElement('video');v.muted=true;v.playsInline=true;const url=URL.createObjectURL(file);let token=null;const frames=[];
  pause();state.busy=true;state.stopRequested=false;state.request=new AbortController();update();
  try{
    await waitEvent(v,'loadeddata',()=>{v.src=url;v.load();});
    if(!Number.isFinite(v.duration)||v.duration>60||v.duration<.5)throw Error('请选择60秒以内的一段完整动作作为参考。');
    const scale=Math.min(1,1280/v.videoWidth,720/v.videoHeight),width=Math.round(v.videoWidth*scale),height=Math.round(v.videoHeight*scale),capture=document.createElement('canvas');capture.width=width;capture.height=height;
    const config={...defaults(),task:active().report.config.task,view:'auto',source_fps:15,duration_seconds:v.duration};
    const started=await api('/api/app/session',{action:'start',motion:config},state.request.signal);token=started.session_id;state.session=token;let bytes=0;
    const times=sampleTimes(v.duration,15);
    for(let i=0;i<times.length;i++){
      if(state.stopRequested)throw Error('已取消参考分析，原练习保留。');
      if(Math.abs(v.currentTime-times[i])>.000001)await waitEvent(v,'seeked',()=>v.currentTime=times[i]);
      capture.getContext('2d').drawImage(v,0,0,width,height);const source=await new Promise(r=>capture.toBlob(r,'image/jpeg',.9));
      const r=await fetch('/api/app/frame',{method:'POST',headers:{'Content-Type':'image/jpeg','X-App-Session':token,'X-Frame-Id':String(i),'X-Captured-At':String(performance.now()),'X-Source-Seconds':String(v.currentTime)},body:source,signal:state.request.signal});const result=await r.json();
      if(!r.ok||!result.motion_sample||result.info?.contains_source_pixels!==false)throw Error('参考骨架未完成，请重试。');
      bytes+=(result.image_png.length+result.image_jpeg.length)*.75+source.size;if(bytes>LIMIT)throw Error('参考结果达到容量上限，请导入更短片段。');
      frames.push({source_seconds:result.motion_sample.source_seconds,png:result.image_png,jpeg:result.image_jpeg,source,sample:result.motion_sample});progress(`参考骨架 · ${i+1} / ${times.length}`);
    }
    const report=await api('/api/app/motion/report',{session_id:token});resolveFrameSamples(frames,report);
    return referenceFromAnalysis(file,view,report,frames,width,height,sha);
  }finally{
    if(token)await api('/api/app/session',{action:'stop',session_id:token});state.session=null;state.busy=false;state.request=null;v.removeAttribute('src');v.load();URL.revokeObjectURL(url);update();
  }
}
quickReview=createQuickReview({$,active,state,pause,moveTo,paint,bitmap,reviewFor:quickReviewPacket,details:openReviewDetails,analyzeReference,readPriorPractice,message,actionsReady:()=>workbench?.update()});
let historyRequest=0;
async function openHistory(historyId){
  if(state.busy||state.importing||state.exporting){message('请先结束当前处理，再打开训练记录。');return;}
  const ticket=++historyRequest;
  try{
    if(typeof historyId!=='string'||!/^[a-f0-9]{64}$/i.test(historyId))throw Error('无法打开这条训练记录，请从训练记录页重新选择。');
    message('正在打开训练记录…');
    const {readHistoryFile}=await import('./motion-history-store.js');
    const file=await readHistoryFile(historyId);
    if(ticket!==historyRequest)return;
    $('cached-target').value='primary';await openResult(file);
  }catch(error){if(ticket===historyRequest)message(error.message);}
}
async function linkRecordVideo(file){
  const slot=slots.primary, sha=slot.sourceIdentity?.sha256;
  $('file').value='';
  if(!slot.resultOnly || !sha)return;
  pause();state.importing=true;update();
  const url=URL.createObjectURL(file);
  try{
    if(await digest(await file.arrayBuffer())!==sha)throw Error('视频与这份记录不匹配，请选择分析时使用的原文件。');
    await waitEvent(slot.video,'loadeddata',()=>{slot.video.src=url;slot.video.load();});
    const clock=await readSourceRate(file);
    slot.sourceFrameClock=clock?.frameTimes && Math.abs(clock.videoEnd-slot.video.duration)<=.05
      ?clock.frameTimes.filter(t=>t<slot.video.duration):null;
    slot.url=url;slot.resultOnly=false;
    await moveTo(slot.position);
    $('display').value='original';document.body.dataset.display='original';
    message('已关联原视频，可按原时间回看。');
  }catch(error){
    if(slot.video.getAttribute('src')===url){slot.video.removeAttribute('src');slot.video.load();}
    URL.revokeObjectURL(url);slot.url=null;slot.resultOnly=true;
    message(error.message,'error');
  }finally{state.importing=false;update();renderValues(true);}
}
workbench=createMotionWorkbench({$,active,state,loaded,moveTo,moveToGroupFrame,playGroupClip,pause,applySubjectSelection,bitmap,lowOverlayBlob,loadCached,openHistory,recordView,importVideo:file=>loadFile('primary',file),message,quickReview,update});
studioSource=createStudioSource({channel:'motion',readSource:()=>slots.primary.file,
  snapshot:()=>({busy:state.busy||state.importing||state.exporting,phase:state.importing?'正在载入':state.busy?'正在分析':state.exporting?'正在保存':slots.primary.report?'已有结果':slots.primary.file?'待分析':'待导入',
    canImport:true,skeleton:slots.primary.frames.length>0,motion:!!slots.primary.report&&(slots.primary.report.studio_tasks||['skeleton','motion']).includes('motion'),canSave:!!slots.primary.report&&!state.busy&&!state.importing&&!state.exporting}),
  load:async file=>{if(slots.compare.file)removeFile('compare');await loadFile('primary',file);},clear:()=>removeFile('primary'),pause:()=>{quickReview.pause();for(const video of document.querySelectorAll('video'))video.pause();},refresh:update});
if(studioSource&&!entryParams.has('studio'))for(const id of ['choose-file','guide-choose'])$(id).addEventListener('click',event=>{event.stopImmediatePropagation();parent.postMessage({type:'studio-import-request'},location.origin);},true);
$('motion-prepare-retry')?.addEventListener('click',prepareSelectedTask);
init().then(async()=>{
  workbench.ready();
  const recordParams=recordView ? linkedRecordParams : entryParams;
  const historyId=recordParams.get('history'),cache=recordParams.get('cache');
  if(historyId)await openHistory(historyId);
  else if(['clip1','clip2'].includes(cache))await loadCached(cache);
  else if(!active().report)prepareSelectedTask();
});
