import {stageIntervals,observationIntervals} from './workbench-state.js';
import {analysisRate,recordedAnalysisRate,supportsQuickAnalysis,selectedSamplingMode,motionRunConfig,sampleIndex,clock,motionSampleTimes,containedVideoRect} from './motion-state.js';
import {detailCrop} from './motion-analysis-state.js';
import {createMotionGroupReport} from './motion-group-report.js';
import {createCaptureGuide,squatFramingHint,squatPreviewHint,squatTempoHint} from './motion-capture-guide.js';
import {precisionSourcePlan} from './motion-source-rate.js';
export function createMotionWorkbench(engine){
 const {$,active,state,loaded,moveTo,moveToGroupFrame,playGroupClip,pause,applySubjectSelection,bitmap,lowOverlayBlob,loadCached,openHistory,importVideo,message,quickReview,update:engineUpdate}=engine;
 let mode='motion',lastReport=null,lastSource=null,lastTrackReport=null,lastTrackActions=null,lastCompletedFrames=null,boneDraw=0,lastBoneKey='',sourceVisible=true,boneVisible=false,pickOnImport=null;
 function node(tag,text,cls){const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;}
 function btn(text,fn,cls=''){const b=node('button',text,cls);b.type='button';b.onclick=fn;return b;}
 document.body.classList.add('studio-editor');document.body.dataset.studioMode=mode;
 const params=new URLSearchParams(location.search),embedded=params.has('workspace'),personalStudio=params.has('studio');document.body.classList.toggle('studio-embedded',embedded);
 const toolbar=node('div',null,'studio-toolbar'),setup=node('details',null,'studio-setup'),summary=node('summary','分析设置'),settings=node('div',null,'studio-setup-body');setup.append(summary,settings);
 const range=node('fieldset');range.append(node('legend','选定片段'));const rangeRow=node('div',null,'studio-range'),start=document.createElement('input'),end=document.createElement('input');for(const [input,label,id]of[[start,'开始（秒）','studio-start'],[end,'结束（秒）','studio-end']]){input.type='number';input.min='0';input.step='any';input.id=id;const l=node('label',label);l.append(input);rangeRow.append(l);}start.value='0';end.placeholder='视频结尾';range.append(rangeRow);
 const advanced=btn('视角与采样设置',()=>$('settings-open').click(),'quiet');settings.append(range,advanced);
 const originalToolbar=$('player-toolbar');originalToolbar.before(toolbar);toolbar.append(setup,$('view-tabs'));for(const b of document.querySelectorAll('[data-view]'))b.textContent=b.dataset.view==='front'?'正面':'侧面';
 const overlay=btn('骨架叠加',()=>{$('display').value=$('display').value==='overlay'?'original':'overlay';$('display').dispatchEvent(new Event('change'));update();});overlay.id='studio-overlay';overlay.setAttribute('aria-pressed','true');toolbar.append(overlay);
 const views=node('details',null,'studio-views'),viewSummary=node('summary','＋ 添加视图'),viewMenu=node('div',null,'studio-view-menu');views.append(viewSummary,viewMenu);toolbar.append(views);
 const addSource=btn('原片',()=>{sourceVisible=true;views.open=false;update();});const addBone=btn('骨架',()=>{boneVisible=true;lastBoneKey='';views.open=false;update();draw();});const addCompare=btn('对比练习',()=>{views.open=false;$('add-compare').click();});viewMenu.append(addSource,addBone,addCompare,node('p','关闭画面只调整显示，保留视频与结果。'));
 let focusPart='leg',focusSide='right',focusVisible=false,focusKey='',focusDraw=0,focusSource=null,focusTrack=null,focusBusy=false;
 const focusPane=node('article',null,'video-pane studio-focus-pane'),focusHead=node('div',null,'pane-heading'),focusTitle=node('strong','局部放大'),focusTime=node('span',''),focusClose=btn('×',()=>{focusVisible=false;update();},'icon-button'),focusSurface=node('div',null,'video-surface'),focusCanvas=document.createElement('canvas');
 focusClose.setAttribute('aria-label','关闭局部放大视图');focusCanvas.width=640;focusCanvas.height=480;focusCanvas.setAttribute('aria-label','当前源时间的关节局部放大，缺测留空');focusHead.append(focusTitle,focusTime,focusClose);focusSurface.append(focusCanvas);focusPane.append(focusHead,focusSurface);$('panes').append(focusPane);
 const addFocus=btn('局部放大',()=>{focusVisible=true;focusSource=active().file;focusKey='';views.open=false;update();draw();});viewMenu.insertBefore(addFocus,addCompare);
 addCompare.hidden=Boolean(engine.recordView);
 const demoPane=node('article',null,'video-pane studio-demo-pane'),demoHeading=node('div',null,'pane-heading'),demoLabel=node('strong','动作参考 · 非认证标准'),demoVideo=document.createElement('video');demoVideo.controls=true;demoVideo.muted=true;demoVideo.playsInline=true;demoVideo.preload='metadata';demoVideo.setAttribute('aria-label','当前讲解对应的本机动作参考');const demoSurface=node('div',null,'video-surface');demoHeading.append(demoLabel);demoSurface.append(demoVideo);demoPane.append(demoHeading,demoSurface);demoPane.hidden=true;$('panes').append(demoPane);let demoRange=null;
 demoVideo.addEventListener('loadedmetadata',()=>{if(demoRange){demoVideo.currentTime=demoRange.start;if(document.body.dataset.reportStep==='teaching')demoVideo.play().catch(()=>{});}});demoVideo.addEventListener('timeupdate',()=>{if(demoRange&&demoVideo.currentTime>=demoRange.end)demoVideo.pause();});
 const tracks=node('section',null,'studio-tracks');tracks.setAttribute('aria-label','动作阶段与骨架观测');tracks.hidden=true;$('stage').after(tracks);
 const empty=node('div',null,'studio-no-views');empty.hidden=true;empty.append(node('h3','画面已收起'),node('p','视频和结果仍保留。'),btn('添加原片视图',()=>{sourceVisible=true;update();}));$('panes').append(empty);
 const bonePane=node('article',null,'video-pane studio-bone-pane'),boneHead=node('div',null,'pane-heading'),boneLabel=node('strong','骨架'),boneTime=node('span','00:00.00'),boneClose=btn('×',()=>{boneVisible=false;update();},'icon-button');boneClose.setAttribute('aria-label','关闭骨架视图');const boneSurface=node('div',null,'video-surface'),boneCanvas=document.createElement('canvas');boneCanvas.setAttribute('aria-label','当前源时间的纯骨架');boneSurface.append(boneCanvas);boneHead.append(boneLabel,boneTime,boneClose);bonePane.append(boneHead,boneSurface);$('panes').append(bonePane);
 for(const id of ['primary','compare']){const close=btn('×',()=>{if(id==='primary')sourceVisible=false;else $(id+'-pane').classList.add('studio-view-hidden');update();},'icon-button');close.setAttribute('aria-label',id==='primary'?'关闭原片视图':'关闭对比视图');$(id+'-pane').querySelector('.pane-heading').append(close);const remove=$('remove-'+id);remove.textContent=id==='primary'?'移除当前视频':'移除对比视频';remove.className='';$('record-tools').append(remove);}
 const primaryLabel=$('primary-pane').querySelector('.slot-select');primaryLabel.textContent='本次练习';$('compare-pane').querySelector('.slot-select').textContent='对比练习';
 const help=node('aside',null,'studio-evaluation-empty'),helpTitle=node('h2','分析后可回看'),helpCopy=node('p','在原视频上看骨架，按时间定位要复盘的动作。');
 help.id='studio-evaluation-empty';help.append(helpTitle,helpCopy);document.querySelector('.workspace').append(help);
 let picking=null,drag=null,firstCorner=null,keyboardNavigation=false;
 document.addEventListener('keydown',()=>{keyboardNavigation=true;},true);
 document.addEventListener('pointerdown',()=>{keyboardNavigation=false;},true);
 const picker=btn('框选人物',togglePicker);
 picker.id='motion-pick-subject';
 const pickHint=node('p',null,'motion-pick-hint');pickHint.id='motion-pick-hint';pickHint.setAttribute('role','status');
 picker.setAttribute('aria-describedby',pickHint.id);
 const commandRow=node('div',null,'studio-command-row');commandRow.append($('task'),$('choose-file'),picker,$('analyze'),$('stop'),$('progress'),$('more-tools'));document.querySelector('main').prepend(commandRow,pickHint);
 const sessionHeading=node('header',null,'motion-session-heading'),sourceTitle=node('h2'),sourceMetadata=node('p');
 sessionHeading.append(sourceTitle,sourceMetadata);commandRow.before(sessionHeading);sessionHeading.hidden=true;
 const framing=node('p');framing.id='squat-framing';framing.setAttribute('role','status');sessionHeading.append(framing);
 const tempo=node('p');tempo.id='squat-tempo-preview';tempo.setAttribute('role','status');tempo.hidden=true;sessionHeading.append(tempo);
 let lastTempo=null;
 function showCaptureProgress(s,elapsed,preview){
  if(active()!==s||!state.busy||sessionHeading.hidden)return;
  const n=s.frames.length;
  sourceMetadata.textContent='已处理 '+n+' 帧 · 用时 '+Math.round(elapsed/1000)+' 秒';
  if(!framing.hidden){
   const sample=s.frames.at(-1)?.sample;
   const text=squatTempoHint(preview??lastTempo,sample);
   lastTempo=text?(preview??lastTempo):null;
   tempo.hidden=!text;
   if(tempo.textContent!==text)tempo.textContent=text;
  }
  if(framing.hidden||n<3||n>3&&n%10!==0)return;
  const hint=squatPreviewHint(s.frames.slice(-3).map(f=>f.sample));
  if(hint!==framing.textContent)framing.textContent=hint;
 }
 const twin=node('section',null,'twin-result');
 twin.hidden=true;
 const twinText=node('div'),twinTitle=node('strong'),twinNote=node('span');
 twinText.setAttribute('role','status');twinText.append(twinTitle,twinNote);
 const twinOpen=btn('看我的分身',async()=>{
  const value=twinState,slot=active();
  if(!value.spatial || slot.report!==twinReport)return;
  const {openSquatRoom}=await import('./squat-room-launch.js');
  if(value!==twinState||slot.report!==twinReport)return;
  pause();
  openSquatRoom({packet:value.packet,record:{...value.record,spatial_motion:value.spatial},index:value.index,
    onReturn:async(i,time)=>{if(active()===slot&&slot.report===value.record.report)await moveToGroupFrame(time);}});
 },'primary');
 const twinControl=btn('停止',()=>{
  if(twinState.working){
   twinAbort?.abort();paintTwin({working:false,retry:true,note:'已停止生成，原片和已有结果仍可回看。'});
  }else beginTwin(active());
 });
 twinOpen.id='twin-open';twinControl.id='twin-control';
 twin.append(twinText,twinOpen,twinControl);commandRow.after(twin);
 let twinReport=null,twinAbort=null,twinState={};
 function paintTwin(next){
  Object.assign(twinState,next);
  const {working,retry,note,done,total,spatial,cue}=twinState;
  if(next.spatial){
   const open=document.getElementById('squat-room-dialog');
   if(open?.open&&spatial.runs.length)open.dispatchEvent(new CustomEvent('twinUpdated',{detail:spatial}));
   const indices=next.indices;
   twinState.index=indices[0];twinState.count=indices.length;
   if(readerSnapshot?.report===twinReport)readerFrame.contentWindow?.postMessage({
    type:'motion-studio-twin',token:readerTicket,spatial},location.origin);
  }
  const ready=!!twinState.count;
  twinTitle.textContent=ready?'双侧分身 · 可看 '+twinState.count+' 段':working?'正在生成双侧分身':'先看原片复盘';
  twinNote.textContent=note||(working?(total?'本机处理 '+done+' / '+total+' 帧，可先查看逐次复盘。':'正在核对人物和动作起止…'):
    cue||'请保留全身侧拍，再试一次。');
  twinOpen.textContent=spatial?.preliminary?'先看首段':'看我的分身';
  twinOpen.hidden=!ready;twinControl.hidden=!working&&!retry;
  twinControl.textContent=working?'停止':'重新生成';
 }
 async function beginTwin(slot){
  twinAbort?.abort();
  twinReport=slot.report;twinState={};twin.hidden=false;
  const {signal}=twinAbort=new AbortController();
  const valid=()=>!signal.aborted && slot===active() && slot.report===twinReport;
  paintTwin({working:true});
  try{
   const {reconstruct}=await import('./squat-twin.js');
   if(valid())await reconstruct(slot,signal,change=>{if(valid())paintTwin({working:false,...change});});
  }catch(e){
   if(valid())paintTwin({working:false,retry:true,note:'分身生成中断。可重新生成，或先查看原片和节奏。'});
  }
 }
 window.addEventListener('pagehide',()=>twinAbort?.abort());
 const reader=$('session-reader'),readerFrame=$('session-reader-frame');
 let readerTicket=null,readerSnapshot=null;
 function releaseReader(){
  if(reader.open)reader.close();
  readerTicket=null;readerSnapshot=null;
  readerFrame.src='about:blank';
 }
 function pauseReader(){readerFrame.contentDocument?.querySelectorAll('video').forEach(video=>video.pause());}
 function openReader(moment=null){
  const s=active();
  if(!s.report||state.busy||state.importing||state.exporting)return;
  pause();
  const assessment=s.derivedFor===s.report?s.derivedAssessment:null;
  if(readerSnapshot?.report!==s.report||readerSnapshot.assessment!==assessment){
   readerSnapshot={slot:s,report:s.report,assessment,moment};
   readerTicket=crypto.randomUUID();
   readerFrame.src='/motion-analysis.html?studio=1#'+readerTicket;
  }else if(moment){
   readerSnapshot.moment=moment;
   readerFrame.contentWindow.postMessage({type:'motion-studio-position',token:readerTicket,moment},location.origin);
  }
  reader.showModal();
 }
 const reviewSession=btn('逐次复盘与解读',()=>openReader(),'primary');
 const firstLook=node('section',null,'squat-first-look');
 firstLook.hidden=true;firstLook.id='squat-first-look';
 const firstText=node('div'),firstSummary=node('strong'),firstAdvice=node('p');
 firstText.setAttribute('role','status');firstText.setAttribute('aria-atomic','true');
 firstText.append(firstSummary,firstAdvice);
 let firstReport=null,firstAssessment=null,firstMoment=null,firstTicket=0;
 const jumpFirst=btn('',()=>{if(firstReport===active().report&&firstMoment)openReader(firstMoment);});
 firstLook.append(firstText,jumpFirst);commandRow.after(firstLook);
 function showFirstLook(s,visible){
  const assessment=s.derivedFor===s.report?s.derivedAssessment:null;
  const report=visible&&s.report?.config?.task==='bodyweight_squat'&&s.report.result_lifecycle?.status==='completed'?s.report:null;
  if(report===firstReport&&assessment===firstAssessment)return;
  firstReport=report;firstAssessment=assessment;firstMoment=null;firstLook.hidden=true;
  const ticket=++firstTicket;
  if(!report)return;
  import('./motion-review-desk.js').then(({squatFirstLook})=>squatFirstLook(assessment?{...report,squat_assessment:assessment}:report))
   .then(info=>{
    if(!info||ticket!==firstTicket||report!==active().report)return;
    firstSummary.textContent=info.summary;firstAdvice.textContent=info.advice;
    firstMoment=info.moment;jumpFirst.hidden=!firstMoment;jumpFirst.textContent=info.label||'';
    firstLook.hidden=false;
   }).catch(()=>{if(ticket===firstTicket)firstLook.hidden=true;});
 }
 reviewSession.id='motion-open-session-review';reviewSession.hidden=true;
 commandRow.insertBefore(reviewSession,$('more-tools'));
 const adjustViews=btn('调整视角片段',()=>$('adjust-segments').click());
 adjustViews.id='motion-adjust-views';adjustViews.hidden=true;
 commandRow.insertBefore(adjustViews,$('more-tools'));
 $('session-reader-close').onclick=()=>reader.close();
 reader.addEventListener('close',()=>{pauseReader();if(!reviewSession.hidden)reviewSession.focus();});
 window.addEventListener('message',event=>{
  if(event.origin!==location.origin||event.source!==readerFrame.contentWindow||!readerSnapshot||event.data?.token!==readerTicket)return;
  const {slot:s,report,assessment}=readerSnapshot;
  if(report!==s.report||s!==active()){releaseReader();return;}
  const actions={inEditor:true,pickSubject:!s.resultOnly&&!picker.hidden&&!picker.disabled,adjustView:!s.resultOnly&&!adjustViews.hidden&&!adjustViews.disabled};
  if(event.data.type==='motion-studio-review-adjust'){
   const action=event.data.action;
   if(!reader.open||state.busy||state.importing||state.exporting)return;
   const next=action==='adjustView'&&actions.adjustView?()=>adjustViews.click():
    action==='pickSubject'&&actions.pickSubject?()=>{picker.click();pickLayer.focus();}:null;
   if(next){reader.addEventListener('close',next,{once:true});reader.close();}
   return;
  }
  if(event.data.type!=='squat-analysis-ready')return;
  const record={report:assessment?{...report,squat_assessment:assessment}:report,
   source_identity:s.sourceIdentity,inference:s.inference,
   spatial_motion:twinReport===report?twinState.spatial:null,
   frames:s.frames.filter(f=>typeof f.jpeg==='string'&&f.jpeg.startsWith('/9j/')).map(f=>({
    frame_id:f.sample.frame_id,source_seconds:f.source_seconds,jpeg:f.jpeg}))};
  readerFrame.contentWindow.postMessage({type:'motion-studio-record',token:readerTicket,generation:1,record,
   mediaUrl:s.resultOnly?null:s.video.currentSrc,actions,moment:readerSnapshot.moment},location.origin);
 });
 const workspace=document.querySelector('.workspace');
 const groupReport=createMotionGroupReport({workspace,player:$('stage').parentElement,active,bitmap,overlayBlob:lowOverlayBlob,playClip:playGroupClip,
   openVideo:async time=>{if(quickReview.isOpen())quickReview.close();sourceVisible=true;update();try{await moveToGroupFrame(time);$('stage').scrollIntoView({block:'nearest'});}catch(error){message(error.message);}}});
 const pickLayer=node('div',null,'motion-pick-layer'),pickBox=node('div',null,'motion-pick-box');
 const pickedBox=node('div',null,'motion-selected-box');pickedBox.setAttribute('aria-hidden','true');
 pickedBox.append(node('span','已选人物'));pickedBox.hidden=true;
 pickLayer.hidden=true;pickLayer.append(pickBox);
 pickLayer.tabIndex=0;pickLayer.setAttribute('role','group');pickLayer.setAttribute('aria-label','人物选框');pickLayer.setAttribute('aria-describedby',pickHint.id);
 let keyboardBox=null;

 function stopPicking(){
  picking?.video.parentElement.classList.remove('motion-picking');
  picking=null;drag=null;firstCorner=null;keyboardBox=null;pickLayer.hidden=true;pickBox.hidden=true;delete pickBox.dataset.corner;
 }
 function togglePicker(event){
  if(picking){stopPicking();engineUpdate();return;}
  beginPicking(active(),event.detail===0);engineUpdate();
 }
 function beginPicking(s,focus=false){
  if(quickReview.isOpen())quickReview.close();
  $('more-tools').open=false;
  pause();picking=s;
  if(s.id==='primary')sourceVisible=true;
  else $('compare-pane').classList.remove('studio-view-hidden');
  const surface=s.video.parentElement;surface.classList.add('motion-picking');surface.append(pickLayer);
  pickLayer.hidden=false;pickBox.hidden=true;
  keyboardBox=s.subjectSelection?.box?.slice()||[.25,.05,.75,.95];
  if(focus)pickLayer.focus({preventScroll:true});
  requestAnimationFrame(()=>{
   if(picking===s&&pickLayer.getBoundingClientRect().bottom>document.documentElement.clientHeight){
    pickLayer.scrollIntoView({block:'nearest',inline:'nearest'});
   }
  });
 }
 function videoPoint(event,clamp){
  const video=picking.video,rect=containedVideoRect(video.getBoundingClientRect(),video.videoWidth,video.videoHeight);
  const x=(event.clientX-rect.left)/rect.width,y=(event.clientY-rect.top)/rect.height;
  if(!clamp&&(x<0||x>1||y<0||y>1))return null;
  return {rect,x:Math.min(1,Math.max(0,x)),y:Math.min(1,Math.max(0,y))};
 }
 function drawSelection(event){
  const {rect,x,y}=videoPoint(event,true);
  const box=[Math.min(drag.x,x),Math.min(drag.y,y),Math.max(drag.x,x),Math.max(drag.y,y)];
  displayBox(box,rect);
  return box;
 }
 function displayBox(box,rect){
  delete pickBox.dataset.corner;
  const surface=pickLayer.getBoundingClientRect();
  pickBox.style.left=`${rect.left-surface.left+box[0]*rect.width}px`;
  pickBox.style.top=`${rect.top-surface.top+box[1]*rect.height}px`;
  pickBox.style.width=`${(box[2]-box[0])*rect.width}px`;
  pickBox.style.height=`${(box[3]-box[1])*rect.height}px`;
  pickBox.hidden=false;
 }
 function confirmBox(box,time){
  const s=picking;
  if(!s||s.video.seeking||Math.abs(s.video.currentTime-time)>.005)return;
  stopPicking();applySubjectSelection(s,{seconds:Math.min(time,s.video.duration-.0001),box});
  message('已选好练习者。','quiet');$('analyze').focus();
 }
 function paintPickedSubject(s){
  const selection=s.subjectSelection,video=s.video;
  if(!selection||picking||s.cached||s.report||state.busy||state.playing||video.seeking||
    Math.abs(video.currentTime-selection.seconds)>.005||!video.videoWidth||!sourceVisible){
   pickedBox.hidden=true;return;
  }
  const parent=video.parentElement;
  if(pickedBox.parentElement!==parent)parent.append(pickedBox);
  const surface=parent.getBoundingClientRect(),rect=containedVideoRect(video.getBoundingClientRect(),video.videoWidth,video.videoHeight);
  const [x1,y1,x2,y2]=selection.box;
  pickedBox.style.left=(rect.left-surface.left+x1*rect.width)+'px';
  pickedBox.style.top=(rect.top-surface.top+y1*rect.height)+'px';
  pickedBox.style.width=((x2-x1)*rect.width)+'px';pickedBox.style.height=((y2-y1)*rect.height)+'px';
  pickedBox.hidden=false;
 }
 const updateOutline=()=>{
  if(firstCorner&&picking&&Math.abs(picking.video.currentTime-firstCorner.time)>.005){
   firstCorner=null;pickBox.hidden=true;updatePickHint();
  }
  paintPickedSubject(active());
 };
 for(const id of ['primary-video','compare-video']){
  $(id).addEventListener('timeupdate',updateOutline);
  $(id).addEventListener('seeked',updateOutline);
 }
 new ResizeObserver(updateOutline).observe($('stage'));
 function updatePickHint(){
  const text=firstCorner?'再点选人物的另一个对角。':picking&&keyboardNavigation&&document.activeElement===pickLayer
   ?'方向键移动选框，Shift 加方向键调整大小。回车确认，Esc 取消。'
   :picking?'拖框选人，也可依次点选两个对角。':'点击「框选人物」选择练习者。';
  if(pickHint.textContent!==text)pickHint.textContent=text;
 }
 pickLayer.addEventListener('focus',()=>{
  if(picking&&keyboardNavigation&&keyboardBox)displayBox(keyboardBox,containedVideoRect(picking.video.getBoundingClientRect(),picking.video.videoWidth,picking.video.videoHeight));
  updatePickHint();
 });
 pickLayer.addEventListener('keydown',event=>{
  if(!picking||drag||!keyboardBox)return;
  if(event.key==='Enter'){event.preventDefault();confirmBox(keyboardBox,picking.video.currentTime);return;}
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
  event.preventDefault();
  const axis=event.key==='ArrowLeft'||event.key==='ArrowRight'?0:1;
  firstCorner=null;updatePickHint();
  const delta=['ArrowLeft','ArrowUp'].includes(event.key)?-.025:.025;
  if(event.shiftKey)keyboardBox[axis+2]=Math.min(1,Math.max(keyboardBox[axis]+.04,keyboardBox[axis+2]+delta));
  else {
   const step=Math.max(-keyboardBox[axis],Math.min(1-keyboardBox[axis+2],delta));
   keyboardBox[axis]+=step;keyboardBox[axis+2]+=step;
  }
  displayBox(keyboardBox,containedVideoRect(picking.video.getBoundingClientRect(),picking.video.videoWidth,picking.video.videoHeight));
 });
 pickLayer.onpointerdown=event=>{
  if(!picking||drag||event.button!==0||picking.video.seeking)return;
  const point=videoPoint(event,false);if(!point)return;
  drag={...point,id:event.pointerId,time:picking.video.currentTime};
  pickLayer.setPointerCapture(event.pointerId);drawSelection(event);
 };
 pickLayer.onpointermove=event=>{if(drag?.id===event.pointerId)drawSelection(event);};
 pickLayer.onpointerup=event=>{
  if(drag?.id!==event.pointerId)return;
  const s=picking,time=drag.time;
  let box=drawSelection(event);
  const end=videoPoint(event,true);
  const tap=Math.abs(drag.x-end.x)*end.rect.width<6&&Math.abs(drag.y-end.y)*end.rect.height<6;
  drag=null;pickBox.hidden=true;
  if(tap&&!s.video.seeking&&s.video.currentTime===time){
   if(!firstCorner||Math.abs(firstCorner.time-time)>.005){
    firstCorner={x:end.x,y:end.y,time};
    displayBox([end.x,end.y,end.x,end.y],end.rect);pickBox.dataset.corner='true';updatePickHint();return;
   }
   box=[Math.min(firstCorner.x,end.x),Math.min(firstCorner.y,end.y),Math.max(firstCorner.x,end.x),Math.max(firstCorner.y,end.y)];
  }
  firstCorner=null;
  if(box[2]-box[0]<.01||box[3]-box[1]<.01||s.video.seeking||s.video.currentTime!==time){
   pickHint.textContent='选框太小或画面已移动，请重新框选。';return;
  }
  confirmBox(box,time);
 };
 pickLayer.onlostpointercapture=()=>{if(drag){drag=null;firstCorner=null;pickBox.hidden=true;updatePickHint();}};
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&picking){stopPicking();engineUpdate();picker.focus();}});
 $('progress').setAttribute('aria-label','视频分析进度');
 for(const id of ['assessment-open','fresh-analysis'])commandRow.append($(id));
 const toolsMenu=$('more-tools').querySelector('.tools-menu');toolsMenu.classList.add('studio-tool-menu');$('more-tools').querySelector('summary').textContent='工具';
 toolsMenu.prepend(setup,views);toolsMenu.append(overlay,$('fresh-analysis'),$('assessment-open'),$('view-tabs'));viewSummary.textContent='视图与局部放大';
 $('assessment-open').textContent='逐次分析与示范';toolbar.remove();
 const returnOverview=btn('返回运动复盘',()=>{quickReview.close();engineUpdate();});
 returnOverview.hidden=true;commandRow.insertBefore(returnOverview,$('more-tools'));
 if(embedded&&!personalStudio)$('save-result').hidden=true;
 const guideContent=document.querySelector('.guide-content');
 const captureHelp=node('details',null,'studio-capture-help');
 captureHelp.append(node('summary','拍摄建议'));
 for(const cls of ['capture-layout','capture-footnote'])captureHelp.append(guideContent.querySelector('.'+cls));
 const importLayout=node('div',null,'motion-import-layout');
 const importTask=node('div',null,'motion-import-task');importTask.id='motion-import-task';
 const taskLabel=document.querySelector('label[for=task]');taskLabel.textContent='运动项目';
 const taskPicker=node('div',null,'motion-import-picker');
 const preparation=node('p','选定后准备对应的分析模组。','motion-import-status');
 preparation.id='motion-preparation';preparation.setAttribute('role','status');
 const retryPrepare=node('button','重试准备');retryPrepare.id='motion-prepare-retry';retryPrepare.type='button';retryPrepare.hidden=true;
 importTask.append(taskLabel,taskPicker,preparation,retryPrepare);
 const importForm=node('section',null,'motion-import-form');importForm.append(node('h3','分析设置'),importTask);
 const importTips=node('section',null,'motion-import-tips');
 const tipsHeading=node('h3','拍摄建议');tipsHeading.id='motion-capture-heading';
 importTips.setAttribute('aria-labelledby',tipsHeading.id);importTips.append(tipsHeading);
 const hero=$('motion-intake-hero').content.firstElementChild.cloneNode(true);
 const heroActions=hero.querySelector('.motion-hero-actions');
 const dragPrompt=node('div','松手导入训练视频','motion-drop-prompt');
 dragPrompt.hidden=true;hero.append(dragPrompt);
 let dragDepth=0;
 hero.addEventListener('dragenter',event=>{
  if(!event.dataTransfer?.types.includes('Files'))return;
  event.preventDefault();dragDepth++;
  if(!$('guide-choose').disabled)dragPrompt.hidden=false;
 });
 hero.addEventListener('dragover',event=>{
  if(!event.dataTransfer?.types.includes('Files'))return;
  event.preventDefault();event.dataTransfer.dropEffect=$('guide-choose').disabled?'none':'copy';
 });
 hero.addEventListener('dragleave',()=>{dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)dragPrompt.hidden=true;});
 hero.addEventListener('drop',event=>{
  event.preventDefault();dragDepth=0;dragPrompt.hidden=true;
  if($('guide-choose').disabled)return;
  const files=event.dataTransfer?.files;
  if(files?.length!==1){message('一次只可导入一段视频。','error');return;}
  importVideo(files[0]);
 });
 const openFile=btn('打开复盘文件',()=>{$('cached-target').value='primary';$('open-result').click();},'motion-intake-link');
 const shortcuts=node('div',null,'motion-intake-links');
 const openDemo=btn('查看深蹲示例',()=>{
  if(personalStudio&&embedded&&parent!==window)parent.postMessage({type:'motion-studio-navigate',page:'sample'},location.origin);
  else loadCached('clip2');
 },'motion-intake-link');
 // The studio imports saved reports in Training history. This screen accepts video only.
 if(!personalStudio||!embedded)shortcuts.append(openFile,openDemo);
 else shortcuts.hidden=true;
 const samplingControl=node('label',null,'motion-sampling-control');
 const samplingLabel=node('span','分析精度');
 const samplingSelect=node('select');samplingSelect.id='motion-sampling';
 const fullOption=new Option('精细 · 最多 30 次/秒','full'),quickOption=new Option('快速复盘','quick');
 samplingSelect.append(fullOption,quickOption);
 const samplingNote=node('small');samplingNote.id='motion-sampling-note';
 samplingSelect.setAttribute('aria-describedby',samplingNote.id);
 samplingControl.append(samplingLabel,samplingSelect,samplingNote);
 const trimLabel=node('label',null,'motion-sampling-control');
 const trim=node('input');trim.type='checkbox';trim.id='squat-auto-trim';trim.checked=false;
 const trimStatus=node('small');trimStatus.id='squat-trim-status';
 const trimLine=node('span');trimLine.append(trim,' 自动略过首尾正面站立等待（试用）');
 trimLabel.append(trimLine,trimStatus);
 importForm.append(samplingControl,trimLabel,shortcuts);
 importLayout.append(importForm,importTips);guideContent.append(hero,importLayout,captureHelp);
 const taskSelect=$('task'),chooseVideo=$('guide-choose'),guideSubtitle=$('guide-subtitle');
 const preferredSampling=new Map();
 samplingSelect.onchange=()=>{
  preferredSampling.set(taskSelect.value,samplingSelect.value);
  const slot=active();
  if(slot.file&&!slot.cached){
   slot.samplingTask=taskSelect.value;
   const config={...(slot.pendingConfig||slot.config),analysis_mode:samplingSelect.value};
   config.analysis_hz=analysisRate(config);
   if(slot.report)slot.pendingConfig=config;
   else slot.config=config;
  }
  engineUpdate();
 };
 const cameraPhotos=createCaptureGuide();
 const captureSteps=captureHelp.querySelector('.capture-instructions'),legacyLayout=captureHelp.querySelector('.capture-layout');
 function arrangeImport(has){
  const motion=mode==='motion';
  const inImport=motion&&!has;
  const slot=active(), settings=slot.pendingConfig||slot.config;
  quickOption.disabled=!supportsQuickAnalysis(taskSelect.value);
  const task=taskSelect.value, prior=slot.samplingTask;
  const savedMode=slot.report?(settings.analysis_mode||'full'):(!prior||prior===task)?settings?.analysis_mode:null;
  const selectedMode=selectedSamplingMode(task,savedMode,preferredSampling.get(task)||preferredSampling.get(''));
  samplingSelect.value=selectedMode;
  samplingSelect.disabled=state.busy||state.importing||state.exporting||!!slot.cached;
  const rate=analysisRate({...settings,analysis_mode:'quick'});
  const detailRate=Math.min(30,settings.source_fps||30),adaptive=task==='bodyweight_squat'&&rate<detailRate;
  const fullLabel='精细 · '+(slot.file?'':'最多 ')+Number(detailRate.toFixed(2))+' 次/秒';
  if(fullOption.text!==fullLabel)fullOption.text=fullLabel;
  const quickLabel='快速复盘 · '+(adaptive?'基础 ':'')+Number(rate.toFixed(2))+' 次/秒';
  if(quickOption.text!==quickLabel)quickOption.text=quickLabel;
  const note=quickOption.disabled?'跑步需精细采样，以识别双踝交替。':selectedMode==='full'
    ?'':adaptive
    ?'快速档会在接近深蹲低位时增测原始画面，最高 '+Number(detailRate.toFixed(2))+' 次/秒。'
    :'快速适合规律动作。快动作和短暂停顿请用精细。';
  if(samplingNote.textContent!==note)samplingNote.textContent=note;
  samplingNote.hidden=!note;
  const samplingHome=inImport?importForm:toolsMenu;
  samplingControl.hidden=!motion||!!slot.cached;
  if(samplingControl.parentElement!==samplingHome){
   const before=inImport?shortcuts:setup;
   samplingHome.insertBefore(samplingControl,before);
  }
  trimLabel.hidden=samplingControl.hidden||task!=='bodyweight_squat'||selectedMode!=='quick'||document.documentElement.hasAttribute('data-motion-account');
  trim.disabled=samplingSelect.disabled;
  if(trimLabel.parentElement!==samplingHome)samplingControl.after(trimLabel);
  const range=slot.report?.result_lifecycle?.standing_trim;
  trimStatus.textContent=range?'本次分析 '+range.start.toFixed(2)+' 至 '+range.end.toFixed(2)+' 秒。原片已保留。':'可能改变站姿参考帧。比较站距时请保留整段。侧拍和手动选段不裁剪。';
  const taskHome=inImport?taskPicker:mode==='motion'&&active().report?toolsMenu:commandRow;
  if(taskSelect.parentElement!==taskHome){
   taskHome.prepend(taskSelect);
   if(inImport)importTask.prepend(taskLabel);
   else taskHome.prepend(taskLabel);
  }
  taskLabel.classList.toggle('sr-only',!inImport);
  importLayout.hidden=!motion;hero.hidden=!motion;captureHelp.hidden=motion;
  const portable=mode==='motion'&&(personalStudio||!embedded),withReport=has&&!!active().report&&portable;
  const saveHome=withReport?commandRow:$('record-tools');
  if($('save-result').parentElement!==saveHome)saveHome.insertBefore($('save-result'),withReport?$('more-tools'):null);
  if(motion){
   $('guide-heading').textContent='导入练习视频';
   if(guideSubtitle.parentElement!==importTips)importTips.append(guideSubtitle,captureSteps);
   if(cameraPhotos.parentElement!==importTips)importTips.append(cameraPhotos);
   cameraPhotos.hidden=taskSelect.value!=='bodyweight_squat';
   captureSteps.hidden=!taskSelect.value||!cameraPhotos.hidden;
   if(!taskSelect.value)guideSubtitle.textContent='固定相机并拍全身。选好运动项目后，可查看对应机位。';
   if(chooseVideo.parentElement!==heroActions)heroActions.append(chooseVideo);
   chooseVideo.textContent='导入视频';
  }else{
   if(guideSubtitle.parentElement!==$('guide-heading').parentElement)$('guide-heading').after(guideSubtitle);
   if(captureSteps.parentElement!==legacyLayout)legacyLayout.append(captureSteps);
   captureSteps.hidden=false;
   if(chooseVideo.parentElement!==guideContent)guideContent.insertBefore(chooseVideo,captureHelp);
   chooseVideo.textContent='导入视频';
  }
 }
 const setMode=value=>{mode=value==='skeleton'?'skeleton':'motion';if(mode==='skeleton')quickReview.close();document.body.dataset.studioMode=mode;summary.textContent=mode==='skeleton'?'提取设置':'分析设置';primaryLabel.textContent=mode==='skeleton'?'原片':'本次练习';update();};
 window.addEventListener('message',event=>{
  if(event.origin!==location.origin||event.source!==parent)return;
  const d=event.data;
  if(d?.type==='studio-pause')pauseReader();
  if(d?.type==='studio-mode')setMode(d.mode);
  if(d?.type!=='studio-action')return;
  if(typeof d.action==='object'&&d.action?.openHistory){openHistory(d.action.openHistory);return;}
  if(typeof d.action==='object'&&['clip1','clip2'].includes(d.action?.openCache)){loadCached(d.action.openCache);return;}
  const id=({'import':'choose-file','open-result':'open-result','save-result':'save-result'})[d.action];
  if(!id)return;
  if(!$(id).disabled){$(id).click();return;}
  if(d.action==='import'){
   if(mode==='motion'&&!taskSelect.disabled)taskSelect.focus();
   return;
  }
  message('请先打开或分析一段视频，再保存结果。');
 });
 function ready(){if(embedded)parent.postMessage({type:'studio-ready'},location.origin);}
 function syncRange(){const s=active(),interval=(s.pendingConfig||s.config).analysis_range;start.value=String(interval?.start??0);end.value=String(interval?.end??'');}
 function buildTracks(s){tracks.replaceChildren();const report=s.report,rows=report?.samples||[];if(!rows.length)return;const a=rows[0].source_seconds,b=Math.max(a+.001,rows.at(-1).source_seconds+1/recordedAnalysisRate(s.config));const general=report.config.task==='other';
  const lanes=[['骨架观测',observationIntervals(rows,a,b,general?row=>Number.isInteger(row.track_id):undefined)]];
  if(!general)lanes.unshift(['动作阶段',stageIntervals(report,a,b,s.actionReport===report?s.reviewActions:null)]);
  for(const [name,intervals]of lanes){const row=node('div',null,'studio-track-row'),lane=node('div',null,'studio-track-lane');row.append(node('span',name),lane);lane.setAttribute('aria-label',name);if(!intervals.length)lane.append(node('span',name==='动作阶段'?(report.config?.task==='bodyweight_squat'?(s.actionReport===report?'当前没有可回看的动作片段':'正在整理动作片段'):'未找到完整动作候选'):'待确认','studio-track-empty'));for(const part of intervals){const button=btn(part.caption||part.label,()=>Number.isInteger(part.index)?quickReview.selectTrack(part.index,part.start):moveTo(part.start),'studio-track-part '+part.kind);button.style.left=((part.start-a)/(b-a)*100)+'%';button.style.width=((part.end-part.start)/(b-a)*100)+'%';button.title=`${part.label} ${clock(part.start)}–${clock(part.end)}`;button.setAttribute('aria-label',button.title);if(Number.isInteger(part.index))button.dataset.compact=(part.index+1)+(part.kind==='descent'?'前':'后');lane.append(button);}const marker=node('i',null,'studio-track-marker');lane.append(marker);tracks.append(row);}tracks.title=general?'骨架观测不清的时刻留空。':'阶段为当前二维观测候选；缺测处留空，不补画骨架。';}
 function update(){const s=active(),has=!!s.file,locked=state.busy||state.importing||state.exporting;
  if(readerSnapshot&&readerSnapshot.report!==s.report)releaseReader();
  if(twinReport!==s.report){
   twinAbort?.abort();twinState={};twinReport=null;twin.hidden=true;
   if(!locked && mode==='motion' && !document.documentElement.hasAttribute('data-motion-account') &&
      s.report?.config?.task==='bodyweight_squat' && s.report.result_lifecycle?.status==='completed' &&
      !s.cached && !s.resultOnly && s.frames.some(f=>f.source instanceof Blob))beginTwin(s);
  }
  if(twinReport)twin.hidden=locked||quickReview.isOpen()||!$('analysis-panel').hidden;
  arrangeImport(has);
  document.body.classList.toggle('motion-loading-entry',!has&&(state.busy||state.importing));
  hero.setAttribute('aria-busy',String(!has&&locked));
  openFile.disabled=locked;openDemo.disabled=locked||!state.ready&&!personalStudio;
  sessionHeading.hidden=!has||mode!=='motion'||quickReview.isOpen()||!!s.report;
  if(!sessionHeading.hidden){
   sourceTitle.textContent=state.busy?'正在分析':s.subjectSelection?'准备分析':'选择练习者';
   sourceMetadata.textContent=[s.file.name,Number.isFinite(s.video.duration)?clock(s.video.duration):'',s.video.videoWidth?`${s.video.videoWidth} × ${s.video.videoHeight}`:''].filter(Boolean).join(' · ');
  }
  if(focusVisible&&s.file!==focusSource){focusVisible=false;focusKey='';++focusDraw;}
  if(s.file!==lastSource){lastSource=s.file;sourceVisible=true;boneVisible=false;lastBoneKey='';lastReport=null;lastTrackReport=null;syncRange();setup.open=false;stopPicking();}
  if(state.importing&&s.file&&!s.cached&&!s.subjectSelection)pickOnImport=s.file;
  const finished=s.report&&(!s.report.result_lifecycle||s.report.result_lifecycle.status==='completed');
  const retryPartial=!!s.report && !finished && !s.cached;
  const outputs=finished?(s.report.studio_tasks??(mode==='motion'?['skeleton','motion']:['skeleton'])):[];
  if(s.report!==lastReport){lastReport=s.report;if(s.report){if(s.frames!==lastCompletedFrames&&outputs.includes('skeleton')){boneVisible=mode==='skeleton';lastCompletedFrames=s.frames;}setup.open=false;}}
  const pickAvailable=mode==='motion'&&has&&!s.cached&&s.video.readyState>=2;
  if(picking&&(!pickAvailable||locked||s!==picking))stopPicking();
  if(pickAvailable&&!locked&&pickOnImport===s.file){pickOnImport=null;if(!s.subjectSelection&&!s.report)beginPicking(s,keyboardNavigation);}
  $('primary-pane').classList.toggle('studio-view-hidden',!sourceVisible);bonePane.hidden=!has||!boneVisible;empty.hidden=!has||sourceVisible||boneVisible||!!loaded().find(s=>s.id==='compare'&&!$('compare-pane').classList.contains('studio-view-hidden'));
  focusPane.hidden=!has||!focusVisible;addFocus.disabled=!s.frames.length||focusVisible;if(focusVisible)empty.hidden=true;
  addSource.disabled=!has||sourceVisible;addBone.disabled=!s.frames.length||boneVisible;addCompare.disabled=locked||!has;addCompare.textContent=$('compare-pane').classList.contains('studio-view-hidden')?'恢复对比视图':'对比练习';addCompare.onclick=()=>{if($('compare-pane').classList.contains('studio-view-hidden')){$('compare-pane').classList.remove('studio-view-hidden');views.open=false;update();}else $('add-compare').click();};
  overlay.disabled=!has||$('display').querySelector('[value="overlay"]').disabled;overlay.setAttribute('aria-pressed',String($('display').value==='overlay'));
  for(const input of [start,end])input.disabled=locked||!!s.cached;
  picker.hidden=!pickAvailable;picker.disabled=locked;
  picker.textContent=picking?'取消框选':s.subjectSelection?'重新框选':'框选人物';
  picker.setAttribute('aria-pressed',String(!!picking));
  paintPickedSubject(s);
  document.querySelector('.sync-option').hidden=loaded().length<2;
  if(s.report&&picker.parentElement!==toolsMenu)toolsMenu.append(picker);
  else if(!s.report&&picker.parentElement!==commandRow)commandRow.insertBefore(picker,$('stop'));
  pickHint.hidden=!pickAvailable||locked||!picking&&(!!s.report||!!s.subjectSelection);
  if(!pickHint.hidden)updatePickHint();
  framing.hidden=sessionHeading.hidden||!!picking||!s.subjectSelection||taskSelect.value!=='bodyweight_squat';
  if(framing.hidden||!state.busy||!s.frames.length){lastTempo=null;tempo.textContent='';tempo.hidden=true;}
  if(!framing.hidden){
   if(state.busy&&s.frames.length>=3)showCaptureProgress(s,performance.now()-state.analysisStart);
   else framing.textContent=state.busy?'正在检查取景…':squatFramingHint(s.subjectSelection.box);
  }
  if(picking)$('play').disabled=true;
  $('analyze').disabled=locked||!!picking||!has||!state.ready||!!s.cached||mode==='motion'&&!s.subjectSelection;$('analyze').textContent=s.pendingConfig?'按新设置重新分析':s.report?'重新分析':mode==='skeleton'?'开始提取':'开始分析';
  $('analyze').hidden=!has||state.busy||!!s.cached;$('choose-file').hidden=(embedded&&!personalStudio)||!has;
  $('choose-file').textContent='更换视频';
  if(engine.recordView){
   $('choose-file').hidden=!(s.resultOnly&&s.sourceIdentity?.sha256);
   $('choose-file').textContent='关联原视频';
  }
  if(s.report&&!s.pendingConfig&&!retryPartial){if($('analyze').parentElement!==toolsMenu)toolsMenu.append($('analyze'));}else if($('analyze').parentElement!==commandRow)commandRow.insertBefore($('analyze'),$('stop'));
  $('analyze').classList.toggle('primary',!s.report||!!s.pendingConfig||retryPartial);
  const analytical=mode==='motion'&&outputs.includes('motion');
  const review=mode==='motion'&&!state.busy&&!!s.report?.samples?.length;
  reviewSession.hidden=!review||quickReview.isOpen()||!$('analysis-panel').hidden;
  reviewSession.classList.toggle('primary',!retryPartial&&!s.pendingConfig);
  reviewSession.disabled=locked;
  adjustViews.hidden=!review||s.cached||quickReview.isOpen()||!$('analysis-panel').hidden;
  adjustViews.disabled=locked;
  const detailed=quickReview.isOpen();
  const overview=review&&!detailed&&$('analysis-panel').hidden&&!picking;
  showFirstLook(s,overview&&!state.importing&&!s.pendingConfig);
  jumpFirst.disabled=locked;
  workspace.classList.toggle('motion-review-layout',overview);
  tracks.hidden=!analytical||overview;help.hidden=!state.busy||mode!=='motion'||!has||!!s.report;
  returnOverview.hidden=!detailed;
  groupReport.update(s,review,overview);
  const helpHeading=state.busy?'正在分析':'分析后可回看';if(helpTitle.textContent!==helpHeading)helpTitle.textContent=helpHeading;
  const helpText=state.busy?'完成后会自动打开当前练习的结果。':'在原视频上看骨架，按时间定位要复盘的动作。';if(helpCopy.textContent!==helpText)helpCopy.textContent=helpText;
  document.body.classList.toggle('studio-analysis-visible',mode==='motion'&&!$('analysis-panel').hidden);if(mode==='skeleton'&&!$('analysis-panel').hidden)$('analysis-close').click();
  $('assessment-open').hidden=mode==='skeleton'||!analytical||quickReview.isOpen();$('view-tabs').hidden=!has||!analytical;
  if(!tracks.hidden&&(s.report!==lastTrackReport||s.reviewActions!==lastTrackActions)){lastTrackReport=s.report;lastTrackActions=s.reviewActions;buildTracks(s);}if(embedded)parent.postMessage({type:'studio-can-save',value:!!s.report&&!locked},location.origin);draw();
 }
 async function draw(){const s=active();if(!s.file)return;const t=s.resultOnly?s.position:s.video.currentTime,idx=sampleIndex(s.frames,t),f=s.frames[idx],key=String(s.id)+':'+idx+':'+s.frames.length+':'+String(f?.jpeg?.slice(-20));
  drawFocus(s,f,t,key);
  groupReport.onTime(t);
  if(!tracks.hidden){const rows=s.report?.samples||[],a=rows[0]?.source_seconds??0,b=(rows.at(-1)?.source_seconds??0)+1/recordedAnalysisRate(s.config);for(const marker of tracks.querySelectorAll('.studio-track-marker'))marker.style.left=Math.max(0,Math.min(100,(t-a)/Math.max(.001,b-a)*100))+'%';}
  if(!boneVisible||key===lastBoneKey)return;lastBoneKey=key;const generation=++boneDraw;boneTime.textContent=clock(f?.source_seconds??t);const ctx=boneCanvas.getContext('2d');ctx.clearRect(0,0,boneCanvas.width,boneCanvas.height);if(!f?.jpeg)return;let im;try{im=await bitmap(f.jpeg);if(generation!==boneDraw||!boneVisible)return;boneCanvas.width=s.canvas.width;boneCanvas.height=s.canvas.height;ctx.drawImage(im,0,0,boneCanvas.width,boneCanvas.height);}catch{lastBoneKey='';}finally{im?.close();}}
 function beforeAnalyze(pending){
  if(mode==='motion'&&pending.some(slot=>!slot.subjectSelection))throw Error('请先框选当前视频中的分析人物。');
  const s=active(),interval=end.value!==''||Number(start.value)>0?{start:Number(start.value),end:end.value===''?s.video.duration:Number(end.value)}:null;
  const plans=pending.map(slot=>{
   const settings=slot.pendingConfig||slot.config;
   const config=motionRunConfig(settings,mode,samplingSelect.value,slot===s?interval:settings.analysis_range,slot.subjectSelection);
   slot.samplingTask=taskSelect.value;
   const uniformTimes=motionSampleTimes(slot.video.duration,config.analysis_hz,config.analysis_range,slot.subjectSelection);
   const sourcePlan=config.analysis_mode==='full'&&slot.sourceFrameClock
     ?precisionSourcePlan(slot.sourceFrameClock,slot.video.duration,config.analysis_range,slot.subjectSelection):null;
   if(sourcePlan?.selection)config.subject_selection=sourcePlan.selection;
   const times=sourcePlan?.times??uniformTimes;
   return {s:slot,config,times,sourcePlan,trim:!trimLabel.hidden&&trim.checked};
  });
  lastReport=null;setup.open=false;
  return plans;
 }
 function complete(){for(const slot of loaded())if(slot.report&&!slot.cached&&!slot.report.studio_tasks)slot.report.studio_tasks=slot.report.result_lifecycle?.status==='completed'?(mode==='motion'?['skeleton','motion']:['skeleton']):[];lastReport=null;
  update();
 }
 async function drawFocus(s,f,t,key){
  if(!focusVisible||focusBusy)return;const signature=key+':'+focusPart+':'+focusSide+':'+$('display').value+':'+String(t-(f?.source_seconds??0)>.21);
  if(signature===focusKey)return;focusKey=signature;const ticket=++focusDraw,ctx=focusCanvas.getContext('2d');ctx.fillStyle='#0b1013';ctx.fillRect(0,0,640,480);
  const labels={leg:'髋—膝—踝',knee:'膝关节',ankle:'踝与小腿',trunk:'肩—髋',arm:'肩—肘—腕'};focusTitle.textContent=labels[focusPart]+' · 局部放大';focusTime.textContent=clock(f?.source_seconds??t);
  const sample=f?.sample,n=sample?.squat_observation||s.report?.squat_assessment?.observations?.find(o=>o.frame_id===sample?.frame_id)?.native_evidence;
  const crop=sample&&!sample.reason&&(focusTrack===null||sample.track_id===focusTrack)&&n?detailCrop({evaluation:{reference_leg:focusSide},native_points:n.kpts_xy,joint_eligibility:n.joint_eligibility,width:n.width,height:n.height},focusPart):null;
  if(!crop||!f?.jpeg||t<f.source_seconds-.000001||t-f.source_seconds>.21){ctx.fillStyle='#b8c2c9';ctx.font='18px Microsoft YaHei';ctx.fillText('当前部位缺少同帧观测',185,240);return;}
  let image,source;focusBusy=true;
  try{const overlay=$('display').value!=='skeleton'&&(f.source instanceof Blob||f.verified_overlay)&&f.png;
    image=await bitmap(overlay?f.png:f.jpeg,overlay?'image/png':'image/jpeg');
    if(overlay&&!f.verified_overlay)source=await createImageBitmap(f.source);
    if(ticket!==focusDraw||!focusVisible||s.file!==focusSource)return;
    for(const im of [source,image].filter(Boolean)){const sw=crop.width*im.width,sh=crop.height*im.height,scale=Math.min(640/sw,480/sh);ctx.drawImage(im,crop.x*im.width,crop.y*im.height,sw,sh,(640-sw*scale)/2,(480-sh*scale)/2,sw*scale,sh*scale);}
  }catch{focusKey='';}finally{image?.close();source?.close();focusBusy=false;if(ticket!==focusDraw&&focusVisible)draw();}
 }
 function focus(part,side,track=null){focusPart=['leg','knee','ankle','trunk','arm'].includes(part)?part:'leg';focusSide=side==='left'?'left':'right';focusTrack=track;focusSource=active().file;focusVisible=true;focusKey='';++focusDraw;update();draw();}
 function flow(step){const on=mode==='motion'&&step!=='explore';document.body.classList.toggle('studio-guided-report',on);document.body.dataset.reportStep=step;demoPane.hidden=step!=='teaching'||!demoRange;if(step!=='teaching')demoVideo.pause();if(embedded)parent.postMessage({type:'studio-report-active',value:on},location.origin);if(on){sourceVisible=true;update();}}
 function demonstration(info){if(!/^\/api\/app\/motion\/demos\/(stu2_70|stu2_71|stu3_67)\/video$/.test(info.video_url)||!Number.isFinite(info.start)||!Number.isFinite(info.end)||info.start<0||info.end<=info.start||info.end>60||document.body.dataset.reportStep!=='teaching')return;demoRange=info;demoPane.hidden=false;demoLabel.textContent=info.label+' · 非认证标准';if(demoVideo.getAttribute('src')!==info.video_url)demoVideo.src=info.video_url;else{demoVideo.currentTime=info.start;demoVideo.play().catch(()=>{});}}
 return {ready,update,draw,beforeAnalyze,complete,focus,flow,demonstration,syncRange,beginPicking,showCaptureProgress};
}
