import {matchingReferences,validAction,phaseTime,priorityIndex,quickFinding,viewLabel,retestReading} from './motion-quick-state.js';
import {sampleIndex,clock} from './motion-state.js';
import {lowPositions} from './motion-analysis-state.js';
import {createLowDetail} from './motion-low-detail.js';

// The video player remains usable while this non-modal inspector is open.
export function createQuickReview(engine){
 const {$,active,state,pause,moveTo,paint,bitmap,reviewFor,details,analyzeReference,message}=engine;
 let slot=null,report=null,poses=[],index=0,refs=[],reference=null,visible=false,minimized=false,playing=false,epoch=0,playback=0,loading=false,navigating=false,custom=[],drawKey='',drawing=false,runStarted=0,ownOrigin=0,refOrigin=0,bonesOnly=false,cycleEnded=true;
 const stage=$('stage'),card=document.createElement('section');card.id='motion-quick-card';card.className='motion-quick-card';card.hidden=true;card.setAttribute('aria-labelledby','quick-title');
 card.innerHTML=`
 <header class="quick-header">
   <h2><button type="button" class="quick-drag" aria-label="动作复盘，拖动或用方向键移动报告" title="拖动可切换为浮窗">
     <span class="quick-header-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h4l3-6 4 12 3-6h4"/></svg></span>
     <span id="quick-title">动作复盘</span>
   </button></h2>
   <button type="button" id="quick-reset" aria-label="回到报告布局" title="回到报告布局"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M14 5v14"/></svg></button>
   <button type="button" id="quick-minimize" aria-label="最小化分析结果" title="最小化"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12"/></svg></button>
 </header>
 <div id="quick-content">
   <div class="quick-action-row" hidden>
     <label class="sr-only" for="quick-action">选择动作</label>
     <select id="quick-action"></select><span id="quick-view" hidden></span>
   </div>
   <section id="quick-tempo" aria-labelledby="quick-tempo-title" hidden>
     <h3 id="quick-tempo-title">阶段用时</h3>
     <dl class="quick-tempo-readings">
       <div id="quick-descent"><dt>下蹲</dt><dd></dd></div>
       <div id="quick-ascent"><dt>起身</dt><dd></dd></div>
     </dl>
     <div id="quick-tempo-bar" aria-hidden="true"><span></span><span></span></div>
   </section>
   <div id="quick-topics" role="group" aria-label="选择分析项目" hidden></div>
   <section class="quick-finding-block" aria-labelledby="quick-finding">
     <h3 id="quick-finding" aria-live="polite"></h3><p id="quick-cue"></p>
     <button type="button" id="quick-evidence" class="quick-evidence" hidden></button>
   </section>
   <div class="quick-main-actions">
     <button id="quick-bones" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><path d="M6 7v7m-4-4 4 2 4-2m-7 10 3-6 3 6M18 7v7m-4-4 4 2 4-2m-7 10 3-6 3 6"/></svg><span>纯骨架对比</span></button>
     <button id="quick-next">下一动作<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg></button>
   </div>
   <details id="quick-options">
     <summary>对比设置</summary>
     <label id="quick-depth-setting">深度目标<select id="quick-depth"><option value="">仅复盘幅度</option><option value="parallel">大腿接近平行地面</option></select></label>
     <label>示范<select id="quick-reference"></select></label>
     <label>播放方式<select id="quick-sync"><option value="phase">动作阶段同步</option><option value="original">各自原速</option></select></label>
     <div class="quick-reference-tools"><button id="quick-import">导入我的参考</button><button id="quick-save-reference" hidden>保存到本机参考库</button></div>
     <label id="quick-import-view" hidden>参考视角<select id="quick-custom-view"><option value="front">正面</option><option value="side">侧面</option></select></label>
     <p id="quick-reference-note"></p><a id="quick-source" target="_blank" rel="noopener noreferrer" hidden>查看教练与示范来源 ↗</a>
     <div class="quick-retest">
       <button type="button" id="quick-prior-open">对照本人上次练习</button>
       <input type="file" id="quick-prior-file" hidden accept=".json">
       <label id="quick-prior-label" hidden>上次动作<select id="quick-prior-action"></select></label>
       <label id="quick-prior-confirm-label" hidden><input id="quick-prior-confirm" type="checkbox">两遍都是本人，机位与站姿相近</label>
       <p id="quick-prior-note" role="status"></p>
     </div>
     <div class="quick-detail-tools"><button id="quick-details">测量与局部回看</button></div>
   </details>
   <p id="quick-status" role="status"></p><span id="quick-moved" class="sr-only" aria-live="polite"></span>
 </div>`;
 stage.closest('.workspace').append(card);const q=id=>card.querySelector('#quick-'+id);
 const replayHeader=document.createElement('header');
 replayHeader.className='motion-replay-heading';
 replayHeader.innerHTML='<h2>动作回看</h2><span>同视角对比</span>';
 stage.before(replayHeader);
 let prior=null,priorSource=null,priorEpoch=0,topicId=null;
 q('prior-open').onclick=()=>q('prior-file').click();
 q('prior-file').onchange=async()=>{
   const input=q('prior-file'),file=input.files[0];input.value='';
   if(!file)return;
   const ticket=++priorEpoch,source=slot.file;
   try{
     const packet=await engine.readPriorPractice(file);
     if(ticket!==priorEpoch||slot?.file!==source||active().file!==source)return;
     prior=packet;priorSource=source;q('prior-confirm').checked=false;renderRetest();
   }catch(error){if(ticket===priorEpoch&&slot?.file===source){prior=null;renderRetest();q('prior-note').textContent=error.message;}}
 };
 function renderRetest(){
   const p=poses[index],select=q('prior-action'),last=select.value;select.replaceChildren();
   q('prior-label').hidden=true;q('prior-confirm-label').hidden=true;q('prior-note').textContent='';
   if(!p||!prior||slot.file!==priorSource)return;
   const peers=prior.poses.filter(r=>r.view===p.view&&(p.view==='front'&&topicId||r.evaluation?.reference_leg===p.evaluation?.reference_leg));
   for(const r of peers){const option=document.createElement('option');option.value=r.id;option.textContent=`${r.time.toFixed(2)} 秒 · ${viewLabel(r.view)}低位`;select.append(option);}
   if(peers.some(r=>r.id===last))select.value=last;
   q('prior-label').hidden=!peers.length;
   const reading=retestReading(p,peers.find(r=>r.id===select.value),topicId);
   q('prior-confirm-label').hidden=!reading;
   q('prior-note').textContent=reading?(q('prior-confirm').checked?reading:'确认两遍的拍摄条件后，查看同一指标。'):'两次记录缺少同视角、同侧且可比较的读数。';
 }
 q('prior-action').onchange=renderRetest;
 q('prior-confirm').onchange=renderRetest;
 const lowButton=document.createElement('button');lowButton.type='button';lowButton.id='quick-low-detail';lowButton.className='quick-low-button';lowButton.textContent='动作详情';lowButton.setAttribute('aria-haspopup','dialog');q('options').before(lowButton);
 const lowDetail=createLowDetail({measure:p=>details(p),seekEvidence,changeView:async i=>{await select(i);lowButton.click();}});
 q('depth').onchange=()=>{
   slot.preferredFrame=poses[index]?.frame_id;
   $('depth-goal').value=q('depth').value;
   $('apply-coaching-goal').click();
 };
 q('evidence').onclick=()=>{const f=quickFinding(poses[index],topicId);seekEvidence(f.time,f.topic||f.items[0]);};
 function seekEvidence(time,item){
   if(!Number.isFinite(time)||loading||navigating||!visible||active()!==slot)return;
   slot.evidenceMark=null;
   const p=poses[index],side=item?.measured_side||p.evaluation?.reference_leg;
   const left=side==='left',knee=left?13:14,ankle=left?15:16,hip=left?11:12;
   const ids=({knees:[knee,ankle],toe_travel:[knee],depth:[hip,knee],stance:[5,6],tempo:p.view==='front'?[11,12,15,16]:[hip,knee,ankle]})[item?.id]||
     (item?.metric==='knee_path_peak'?[knee,ankle]:item?.metric==='thigh_above_parallel_deg'?[hip,knee]:item?.metric==='knee_internal_deg'?[hip,knee,ankle]:[]);
   if(ids.length||item?.id==='heading'){
     const observation=slot.derivedAssessment?.observations?.find(o=>o.frame_id===item.frame_id&&o.source_seconds===time&&o.track_id===p.track_id);
     const n=observation?.native_evidence;
     if(n&&!n.reason&&ids.every(i=>n.joint_eligibility?.[i]&&n.kpts_xy?.[i]?.every(Number.isFinite))){
       const points=ids.map(i=>n.kpts_xy[i]);
       const feet=item?.id==='toe_travel'?[side]:item?.id==='heading'||item?.id==='stance'?['left','right']:[];
       for(const foot of feet){
         if(item.id==='heading'&&!item.values?.[foot])continue;
         const f=n.feet?.[foot],indices=item.id==='stance'?[3]:[1,2,3];
         for(const i of indices)if(f?.joint_eligibility?.[i]&&f.kpts_xy?.[i]?.every(Number.isFinite))points.push(f.kpts_xy[i]);
       }
       if(points.length)slot.evidenceMark={frame:item.frame_id,points};
     }
   }
   cycleEnded=false;
   seekPair(time).then(()=>{if(!floating&&matchMedia('(max-width:900px)').matches)stage.scrollIntoView({block:'nearest'});}).catch(error=>{q('status').textContent=error.message;});
 }
 lowButton.onclick=async()=>{if(loading||navigating)return;const ticket=epoch,p=poses[index],r=reference;if(!p)return;stop();slot.evidenceMark=null;await land();if(ticket===epoch&&p===poses[index]&&visible)lowDetail.open(p,r,quickFinding(p).items,poses,topicId);};
 const icon=document.createElement('button');icon.id='motion-quick-restore';icon.className='motion-quick-restore';icon.hidden=true;icon.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zM8 10h8m-8 4h5"/></svg><span>动作分析</span>';icon.setAttribute('aria-label','动作分析，点击展开；拖动或用方向键移动');icon.title='点击展开；拖动或用方向键移动';stage.append(icon);
 const pane=document.createElement('article');pane.id='quick-reference-pane';pane.className='video-pane quick-reference-pane';pane.hidden=true;
 pane.innerHTML='<div class="pane-heading"><strong>教练示范</strong><span id="quick-reference-time"></span></div><div class="video-surface"><video muted playsinline preload="auto"></video><canvas aria-label="参考视频与同帧骨架叠加"></canvas><span class="pane-state" hidden></span></div>';
 $('panes').prepend(pane);const video=pane.querySelector('video'),canvas=pane.querySelector('canvas'),note=pane.querySelector('.pane-state');
 const file=document.createElement('input');file.type='file';file.accept='video/*';file.hidden=true;card.append(file);
 q('import').onclick=()=>{q('import-view').hidden=false;q('custom-view').value=poses[index]?.view||'front';file.click();};
 file.onchange=async()=>{const f=file.files[0];file.value='';if(!f)return;stop();const ticket=++epoch,source=active().file;loading=true;controls();q('status').textContent='正在分析参考骨架…';
  try{const item=await analyzeReference(f,q('custom-view').value,text=>q('status').textContent=text);if(ticket!==epoch||active().file!==source)return;custom.push(item);q('status').textContent='参考已加入本次会话';renderReferences(item.id);}
  catch(e){q('status').textContent=e.message;}finally{loading=false;controls();}
 };
 q('save-reference').onclick=async()=>{if(!reference?.file)return;try{await saveReference(reference);q('status').textContent=demoReferences?'已保留在本次演示页面，刷新后清除':'已保存到这台电脑';}catch{q('status').textContent='本机空间不足，参考仍保留在本次会话中。';}};
 q('reference').onchange=()=>selectReference(q('reference').value,true).catch(e=>q('status').textContent=e.message);
 q('sync').onchange=()=>{stop();land();};q('action').onchange=()=>select(Number(q('action').value),true);
 q('bones').onclick=()=>setBones(!bonesOnly);q('next').onclick=()=>select((index+1)%poses.length,true);
 q('minimize').onclick=()=>minimize();q('details').onclick=()=>{stop();details(poses[index]);};
 card.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();minimize();}});
 let x=12,y=12,floating=false;
 function setFloating(value){
   floating=value;
   card.classList.toggle('quick-floating',value);
   document.body.classList.toggle('quick-docked',visible&&!minimized&&!value);
 }
 function position(left,top){const target=minimized?icon:card;x=Math.max(8,Math.min(left,innerWidth-target.offsetWidth-8));y=Math.max(8,Math.min(top,innerHeight-target.offsetHeight-8));card.style.left=icon.style.left=x+'px';card.style.top=icon.style.top=y+'px';icon.classList.toggle('expand-left',x+150>innerWidth-8);}
 function resetPosition(){setFloating(false);}
 function draggable(handle,click){let origin=null,moved=false,suppress=false;
  handle.onpointerdown=e=>{if(e.button!==0||!e.isPrimary)return;const rect=(minimized?icon:card).getBoundingClientRect();suppress=false;moved=false;origin={px:e.clientX,py:e.clientY,x:rect.left,y:rect.top};handle.setPointerCapture(e.pointerId);};
  handle.onpointermove=e=>{if(!origin||!handle.hasPointerCapture(e.pointerId))return;const dx=e.clientX-origin.px,dy=e.clientY-origin.py;if(!moved&&Math.hypot(dx,dy)<4)return;moved=true;handle.classList.add('dragging');setFloating(true);position(origin.x+dx,origin.y+dy);};
  handle.onpointerup=e=>{suppress=moved;if(handle.hasPointerCapture(e.pointerId))handle.releasePointerCapture(e.pointerId);if(moved)q('moved').textContent='动作分析已移到新位置';};
  handle.onlostpointercapture=()=>{origin=null;handle.classList.remove('dragging');};
  handle.onclick=e=>{if(suppress&&e.detail!==0){e.preventDefault();suppress=false;return;}click?.();};
  handle.onkeydown=e=>{const d={ArrowLeft:[-15,0],ArrowRight:[15,0],ArrowUp:[0,-15],ArrowDown:[0,15]}[e.key];if(d){e.preventDefault();const rect=(minimized?icon:card).getBoundingClientRect();setFloating(true);position(rect.left+d[0],rect.top+d[1]);q('moved').textContent=({ArrowLeft:'已向左移动',ArrowRight:'已向右移动',ArrowUp:'已向上移动',ArrowDown:'已向下移动'})[e.key];}};
 }
 draggable(card.querySelector('.quick-drag'));draggable(icon,show);
 q('reset').onclick=()=>{resetPosition();card.querySelector('.quick-drag').focus();};
 new ResizeObserver(()=>{if(visible&&!minimized&&floating)position(x,y);}).observe(card);
 window.addEventListener('resize',()=>{if(visible&&(minimized||floating))position(x,y);});
 for(const b of document.querySelectorAll('[data-view]'))b.addEventListener('click',e=>{if(!visible)return;const i=poses.findIndex(p=>p.view===b.dataset.view);if(i>=0){e.preventDefault();e.stopImmediatePropagation();select(i,true);}},true);
 for(const id of ['play','previous','next'])$(id).addEventListener('click',e=>{const restoring=id==='play'&&visible&&reference&&poses[index]&&pane.hidden&&!state.busy;if(!paired()&&!restoring)return;e.preventDefault();e.stopImmediatePropagation();if(navigating||loading)return;if(restoring)cycleEnded=true;if(id==='play')playing?stop():replay();else seekPair((slot.resultOnly?slot.position:slot.video.currentTime)+(id==='previous'?-.2:.2));},true);
 $('timeline').addEventListener('input',e=>{if(!paired())return;e.stopImmediatePropagation();seekPair(Number(e.target.value));},true);
 $('speed').addEventListener('change',()=>{if(playing){stop();replay();}},true);
 function paired(){return visible&&!pane.hidden&&!!reference&&!!poses[index]&&!state.busy;}
 function controls(){card.setAttribute('aria-busy',String(loading||navigating));for(const id of ['action','reference','bones','next','import','sync','save-reference','details','low-detail','depth','evidence'])q(id).disabled=loading||navigating||state.busy||state.exporting||state.importing||!poses.length;q('bones').disabled||=!reference||!reference.skeleton_url&&!reference.frames?.every(f=>f.jpeg);q('bones').setAttribute('aria-pressed',String(bonesOnly));q('bones').querySelector('span').textContent=bonesOnly?'人物＋骨架':'纯骨架对比';q('next').hidden=poses.length<2;if(paired()){$('play').textContent=playing?'Ⅱ':'▶';$('play').setAttribute('aria-label',playing?'暂停对比':'播放动作对比');}}
 function stop(){if(playing)cycleEnded=false;++playback;playing=false;video.pause();slot?.video.pause();pause();controls();}
 function close(){++epoch;if(slot)slot.evidenceMark=null;stop();lowDetail.close();visible=false;card.hidden=icon.hidden=pane.hidden=true;resetPosition();document.body.classList.remove('quick-review-active','quick-paired');}
 function minimize(){minimized=true;card.hidden=true;icon.hidden=false;setFloating(floating);position(floating?x:innerWidth-icon.offsetWidth-20,floating?y:innerHeight-icon.offsetHeight-20);$('assessment-open').setAttribute('aria-expanded','false');icon.focus({preventScroll:true});}
 function show(){if(!visible)return;const restoreFocus=minimized;minimized=false;card.hidden=false;icon.hidden=true;setFloating(floating);$('assessment-open').setAttribute('aria-expanded','true');if(floating)position(x,y);if(restoreFocus)card.querySelector('.quick-drag').focus();}
 async function open(){
  const s=active();if(!s.report)return;
  if(slot===s&&report===s.report&&visible){show();return;}
  close();poses=[];reference=null;if(priorSource!==s.file){prior=null;priorSource=null;++priorEpoch;}slot=s;report=s.report;bonesOnly=false;const ticket=epoch;visible=true;document.body.classList.add('quick-review-active');show();q('action').closest('.quick-action-row').hidden=true;q('tempo').hidden=q('topics').hidden=q('evidence').hidden=true;q('finding').textContent='正在整理本次动作…';q('cue').textContent=q('evidence').textContent=q('status').textContent='';q('options').open=false;controls();
  try{const [packet,catalog,saved]=await Promise.all([reviewFor(s),fetch('/api/app/motion/demos').then(r=>r.json()),readReferences().catch(()=>[])]);if(ticket!==epoch||s.report!==report||active()!==s)return;
   poses=[...(packet?.poses||[])].sort((a,b)=>a.time-b.time);refs=catalog.items||[];for(const r of saved)if(!custom.some(c=>c.id===r.id))custom.push(r);
   s.reviewActions=poses;s.actionReport=report;engine.actionsReady();
   q('action').replaceChildren();for(const [i,p]of poses.entries()){const o=document.createElement('option');o.value=i;o.textContent=`动作 ${String(i+1).padStart(2,'0')} · ${(p.action?.start??p.start).toFixed(2)}–${(p.action?.end??p.end).toFixed(2)} 秒${p.action?.complete?'':' · 片段'}`;q('action').append(o);}
   q('action').closest('.quick-action-row').hidden=!poses.length;
   if(!poses.length){q('finding').textContent='自由回看这次练习';q('cue').textContent='点击播放查看骨架，测量与时间线可随时展开。';q('evidence').textContent='';pane.hidden=true;controls();q('details').disabled=false;return;}
   const preferred=poses.findIndex(p=>p.frame_id===s.preferredFrame);s.preferredFrame=null;
   await select(preferred>=0?preferred:priorityIndex(poses),preferred<0&&!matchMedia('(prefers-reduced-motion: reduce)').matches);
  }catch(e){q('finding').textContent='继续回看本次练习';q('status').textContent=e.message;}
 }
 function renderTempo(topics){
   const values=topics?.find(t=>t.id==='tempo')?.values;
   const bar=q('tempo-bar');
   const durations=[['descent','下蹲'],['ascent','起身']].map(([id,key],i)=>{
     const seconds=values?.[key]?.seconds;
     const available=Number.isFinite(seconds)&&seconds>0;
     q(id).hidden=!available;
     q(id).querySelector('dd').textContent=available?`${seconds.toFixed(2)} 秒`:'';
     bar.children[i].style.flexGrow=available?seconds:0;
     return available;
   });
   q('tempo').hidden=!durations.some(Boolean);
   bar.hidden=!durations.every(Boolean);
 }
 function renderFinding(p){
   const f=quickFinding(p,topicId), e=p.evaluation,buttons=q('topics');
   topicId=f.topic?.id??null;renderRetest();buttons.hidden=!e?.topics?.length;buttons.replaceChildren();
   for(const t of e?.topics||[]){
     const b=document.createElement('button');b.type='button';b.textContent=t.label;
     b.setAttribute('aria-pressed',String(t.id===topicId));
     b.onclick=()=>{topicId=t.id;renderFinding(p);buttons.querySelector('[aria-pressed="true"]')?.focus();};
     buttons.append(b);
   }
   q('view').textContent=viewLabel(p.view);q('view').hidden=false;q('finding').textContent=f.advice;
   q('evidence').hidden=!Number.isFinite(f.time);
   q('evidence').textContent=q('evidence').hidden?'':`回看 ${f.time.toFixed(2)} 秒`;
   q('evidence').setAttribute('aria-label',`回看 ${f.evidence}`);
   q('cue').textContent=f.basis;q('depth-setting').hidden=p.view!=='side';
   q('depth').value=slot.derivedAssessment?.depth_goal||e?.depth_goal||'';
   renderTempo(e?.topics);
 }
 async function select(i,autoplay=false){if(!poses.length)return;navigating=true;stop();slot.evidenceMark=null;topicId=null;index=i;q('action').value=i;const p=poses[index];renderFinding(p);
  try{q('status').textContent=slot.resultOnly?'导入原视频可显示人物与骨架叠加':p.view==='side'&&!p.action?.complete?'当前回看已观测片段':'';await renderReferences();await land();}finally{navigating=false;controls();}if(autoplay&&reference&&validAction(p.action))await replay();
 }
 async function renderReferences(preferred){
  const p=poses[index];if(!p)return;const candidates=matchingReferences([...custom,...refs],report.config.task,p.view),previous=preferred||reference?.id;q('reference').replaceChildren();
  for(const r of candidates){const o=document.createElement('option');o.value=r.id;o.textContent=r.label;q('reference').append(o);}
  if(!candidates.length){const o=document.createElement('option');o.textContent=`添加${viewLabel(p.view)}参考`;o.value='';q('reference').append(o);}
  await selectReference(candidates.find(r=>r.id===previous)?.id||candidates[0]?.id,false);
 }
 async function selectReference(id,autoplay){
  const priorNavigation=navigating;navigating=true;
  try{
  stop();reference=[...custom,...refs].find(r=>r.id===id&&matchingReferences([r],report.config.task,poses[index]?.view).length)||null;
  document.body.classList.toggle('quick-paired',!!reference);pane.hidden=!reference;q('reference').value=reference?.id||'';
  q('save-reference').hidden=!reference?.file;q('reference-note').textContent=reference?.coach?`${reference.coach.name} · ${reference.coach.credential}`:reference?.source_note||`导入${viewLabel(poses[index]?.view)}的同类动作，加入左右对照。`;q('source').hidden=!reference?.source_url;if(reference?.source_url)q('source').href=reference.source_url;
  if(reference){if(bonesOnly&&!reference.skeleton_url&&!reference.frames?.every(f=>f.jpeg))bonesOnly=false;await referenceMedia();pane.querySelector('strong').textContent=`${reference.coach?'教练示范':'参考动作'} · ${viewLabel(reference.view)}`;
   applyOwnMode();$('primary-pane').querySelector('.slot-select').textContent=slot.resultOnly?'本次练习 · 骨架':'本次练习';}
  if(autoplay){await land();await replay();}
  }finally{navigating=priorNavigation;controls();}
 }
 async function ready(){if(video.readyState>=1)return;await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{clean();reject(Error('参考视频读取超时，请重试。'));},10000);const clean=()=>{clearTimeout(timer);video.removeEventListener('loadedmetadata',ok);video.removeEventListener('error',bad);};const ok=()=>{clean();resolve();};const bad=()=>{clean();reject(Error('参考视频无法播放，请更换参考。'));};video.addEventListener('loadedmetadata',ok,{once:true});video.addEventListener('error',bad,{once:true});});}
 function applyOwnMode(){const mode=bonesOnly?'skeleton':'overlay';if(!$('display').querySelector(`[value="${mode}"]`).disabled){$('display').value=mode;$('display').dispatchEvent(new Event('change'));}paint(slot,true);}
 async function referenceMedia(){if(!reference)return;const src=reference.file?(reference.url||=URL.createObjectURL(reference.file)):bonesOnly?reference.skeleton_url:reference.overlay_url;canvas.hidden=!reference.frames;video.style.visibility=reference.frames?'hidden':'visible';if(video.getAttribute('src')!==src){video.src=src;video.load();}drawKey='';await ready();}
 async function setBones(value){if(!reference||loading)return;const running=playing,t=video.currentTime,current=reference,ended=cycleEnded;stop();bonesOnly=value;loading=true;controls();try{await referenceMedia();if(current!==reference)return;video.currentTime=t;applyOwnMode();drawReference();}catch(e){q('status').textContent=e.message;}finally{loading=false;cycleEnded=ended;controls();}if(running&&current===reference)replay();}
 async function land(){const p=poses[index];if(!p)return;cycleEnded=true;await moveTo(p.time);if(reference){try{await ready();video.currentTime=reference.bottom;drawReference();}catch(e){q('status').textContent=e.message;}}}
 async function seekPair(t){stop();const p=poses[index];t=Math.max(p.action.start,Math.min(p.action.end,t));await moveTo(t);if(reference&&validAction(p.action)){const selected=reference;await ready();if(p!==poses[index]||reference!==selected)return;video.currentTime=phaseTime(t,p.action,reference);drawReference();}}
 async function replay(){
  if(reference){pane.hidden=false;document.body.classList.add('quick-paired');}
  const p=poses[index];if(!p)return;if(!reference||!validAction(p.action)){await moveTo(p.action?.start??p.start);$('play').click();return;}
  const ticket=epoch,restart=cycleEnded;stop();const run=playback;try{await ready();if(restart){await moveTo(p.action.start);video.currentTime=reference.start;}if(ticket!==epoch||run!==playback||!visible)return;ownOrigin=restart?p.action.start:slot.resultOnly?slot.position:slot.video.currentTime;refOrigin=restart?reference.start:video.currentTime;runStarted=performance.now();cycleEnded=false;playing=true;controls();frame(run);}catch(e){playing=false;q('status').textContent=e.message;controls();}
 }
 // Seek both source clocks from one phase clock. This avoids media-rate limits
 // and pauses buffering rather than advancing one side without the other.
 async function frame(run){
  if(!playing||run!==playback)return;const p=poses[index],r=reference,ticket=epoch,speed=Number($('speed').value),elapsed=(performance.now()-runStarted)/1000*speed;
  const rt=refOrigin+elapsed,ot=q('sync').value==='phase'?phaseTime(rt,r,p.action):ownOrigin+elapsed;
  if(rt>=r.end&&(q('sync').value==='phase'||ot>=p.action.end)){stop();await land();return;}
  if(!slot.video.seeking&&!video.seeking){video.currentTime=Math.min(r.end,rt);if(slot.resultOnly)slot.position=Math.min(p.action.end,ot);else slot.video.currentTime=Math.min(p.action.end,ot);paint(slot,true);drawReference();}
  if(playing&&ticket===epoch&&run===playback)requestAnimationFrame(()=>frame(run));
 }
 async function drawReference(){
  if(!reference||pane.hidden)return;pane.querySelector('#quick-reference-time').textContent=clock(video.currentTime);
  if(!reference.frames)return;const i=sampleIndex(reference.frames,video.currentTime),f=reference.frames[i],key=reference.id+':'+i;
  if(drawing||key===drawKey)return;drawKey=key;canvas.width=reference.width;canvas.height=reference.height;const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);note.hidden=true;
  if(!f||!(bonesOnly?f.jpeg:f.png)||video.currentTime-f.source_seconds>.21){video.style.visibility=bonesOnly?'hidden':'visible';note.hidden=false;note.textContent='当前骨架缺测';return;}
  const current=reference,mode=bonesOnly;let image,source;drawing=true;try{image=await bitmap(mode?f.jpeg:f.png,mode?'image/jpeg':'image/png');if(!mode)source=await createImageBitmap(f.source);if(current!==reference||mode!==bonesOnly)return;if(source)ctx.drawImage(source,0,0);ctx.drawImage(image,0,0);video.style.visibility='hidden';}catch{drawKey='';note.hidden=false;note.textContent='骨架帧暂不可用';}finally{image?.close();source?.close();drawing=false;if(current!==reference||mode!==bonesOnly){drawKey='';if(reference&&!pane.hidden)drawReference();}}
 }
 video.addEventListener('seeked',()=>{drawReference();pane.querySelector('#quick-reference-time').textContent=clock(video.currentTime);});
 function update(){if(visible&&(active()!==slot||slot.report!==report||!slot.file||document.body.dataset.studioMode==='skeleton'||state.busy&&!loading)){close();}if(state.exporting&&playing)stop();if(visible)controls();}
 function onTime(t){if(!paired()||playing||loading||navigating)return;const p=poses[index];if(t<p.action.start-.03||t>p.action.end+.03){pane.hidden=true;document.body.classList.remove('quick-paired');q('status').textContent='自由回看 · 播放时返回当前动作对比';}}
 document.addEventListener('click',e=>{if(visible&&e.target.closest('.studio-track-part,#view-segments button'))stop();},true);
 async function selectTrack(i,time){
   if(loading||navigating||state.busy||state.importing||state.exporting||!visible||!poses[i])return;
   if(i!==index)await select(i,false);
   if(visible&&index===i)seekEvidence(time);
 }
 function refreshReadings(s,updated){
   if(!visible||slot!==s||report!==s.report)return;
   const byId=new Map(updated.map(p=>[p.id,p]));
   for(const p of poses){const next=byId.get(p.id);if(next)p.evaluation=next.evaluation;}
   if(poses[index])renderFinding(poses[index]);
 }
 return {open,close,update,minimize,onTime,selectTrack,refreshReadings,pause:stop,isOpen:()=>visible};
}

function referenceDB(){const page=document.documentElement, scope=page.dataset.motionAccount;const key='skeleton-local-references-v1'+(scope&&!page.hasAttribute('data-motion-legacy')?`-${scope}`:'');return new Promise((resolve,reject)=>{const r=indexedDB.open(key,1);r.onupgradeneeded=()=>r.result.createObjectStore('references',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
const demoReferences=globalThis.document?.documentElement?.hasAttribute('data-motion-demo')?new Map():null;
async function readReferences(){
 if(demoReferences)return [...demoReferences.values()];
 const db=await referenceDB();try{return await new Promise((resolve,reject)=>{const r=db.transaction('references').objectStore('references').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}finally{db.close();}
}
async function saveReference(item){
 const {url,...saved}=item;
 if(demoReferences){demoReferences.set(item.id,saved);return;}
 const db=await referenceDB();try{await new Promise((resolve,reject)=>{const tx=db.transaction('references','readwrite');tx.objectStore('references').put(saved);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{db.close();}
}

export function referenceFromAnalysis(file,view,report,frames,width,height,sha){
 const p=lowPositions(report).find(p=>p.view===view&&validAction(p.action));if(!p)throw Error(`参考中还没有可用的${viewLabel(view)}动作片段，请换一段完整的同视角动作。`);
 p.evaluation=report.squat_assessment?.practice_evaluation?.results?.find(e=>e.frame_id===p.frame_id&&e.time===p.time&&e.view===p.view)||null;
 return {id:'local-'+sha,task:report.config.task,view,label:file.name,available:true,start:p.action.start,bottom:p.time,end:p.action.end,pose:p,overlay_url:'local',file,frames,width,height,source_sha256:sha,source_note:'你导入的参考 · 本机骨架分析 · '+viewLabel(view),inference:report.inference_provenance||{app_revision:report.app_revision}};
}
