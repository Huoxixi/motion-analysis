import {buildLowReview,kneeCrop,detailCrop,lowGeometryComparison,presentationForPose,sameReviewChannel,matchesOriginalReply,REVIEW_SCHEMA,MAX_REVIEW_BYTES,MAX_REVIEW_POSES,REPORT_STEPS,reportNext} from './motion-analysis-state.js';
import {quickFinding} from './motion-quick-state.js';
import {unpackResult,RESULT_LIMIT} from './motion-result.js';
import {createReviewDesk,packetFromRecord,emptyReviewSummary} from './motion-review-desk.js';
const $=id=>document.getElementById(id),origin=location.origin,token=location.hash.slice(1);
const host=window.opener||(window.parent!==window?window.parent:null),params=new URLSearchParams(location.search),embedded=params.get('embedded')==='1',quickReport=params.has('quick');
document.body.classList.toggle('embedded',embedded);if(embedded){if(!quickReport)$('pose-details').open=false;$('embedded-demo').hidden=false;}
let linked=!!host&&/^[a-zA-Z0-9-]{16,64}$/.test(token),packet=null,generation=0,index=0,bitmap=null,mode='skeleton',drawVersion=0,demos=[],demo=null,originalRequest=null,imageTimer=0,imagePreference='overlay';
let lastGroundRequest=null;
let calibrating=false,groundPoints=[],groundCursor=[.5,.85],calibrationPose=null,demoDraw=0,allDemos=null,demoView=null;
let guided=!quickReport,reportStep='overview',reportSource=null,flowNavigation=0;
const studio=params.has('studio'),trustedHost=linked;
document.body.classList.toggle('studio-review',studio);
let studioLoad=0;
const desk=typeof createReviewDesk==='function'?createReviewDesk({
 defaultTab:embedded&&quickReport?'evidence':'overview',
 markGround(){inspectGround(packet?.poses[index]?.evaluation?.ground?.status!=='candidate');},
 recalibrated(next,record,url){receive(next,generation,record,url);desk.setTab(document.body.classList.contains('example-review')?'overview':'evidence');$('pose-details').open=true;status('地面线已确认，读数已更新。');},
 select(i){if(packet?.poses[i]){index=i;renderPose();}},
 locate(q){const p=packet?.poses[index];if(linked&&p)send('squat-analysis-evidence-seek',{frame_id:p.frame_id,time:p.time,evidence_frame:q.frame_id,evidence_time:q.time});}
}):null;
const add=(p,t,text)=>{const e=document.createElement(t);e.textContent=text;p.append(e);return e;};
function status(text){$('review-status').textContent=text;$('review-status').hidden=!text;}
function clearImages(){bitmap?.close();bitmap=null;$('demo-current-canvas').hidden=true;for(const id of ['pose-canvas','knee-canvas','demo-current-canvas']){const c=$(id);c.getContext('2d').clearRect(0,0,c.width,c.height);}}
function accepted(value){return value?.schema===REVIEW_SCHEMA&&Array.isArray(value.poses)&&value.poses.length<=MAX_REVIEW_POSES&&JSON.stringify(value).length<=MAX_REVIEW_BYTES+2*1024*1024;}
function showEmpty(summary=null,actions={}){
 $('empty-state').classList.toggle('has-record',!!summary);
 $('empty-title').textContent=summary?.headline||'回看你的训练';
 $('empty-description').textContent=summary?.detail||'选择已保存的骨架复盘文件，逐次查看动作、节奏和原始读数。';
 $('empty-open').hidden=!!summary&&actions.inEditor===true;
 $('empty-open').textContent=summary?'选择其他复盘文件':'选择复盘文件';
 $('empty-views').hidden=!(summary&&actions.adjustView===true);
 $('empty-pick').hidden=!(summary&&actions.pickSubject===true);
}
function receive(value,g=0,record=null,mediaUrl='',actions={}){
 if(!accepted(value))throw Error('这份低位分析数据无法读取，请重新打开复盘。');
 ++drawVersion;originalRequest=null;clearTimeout(imageTimer);
 const previous=packet?.poses[index]?.id;
 packet={...value,poses:[...value.poses].sort((a,b)=>a.time-b.time)};generation=g;index=Math.max(0,packet.poses.findIndex(p=>value.selected_frame_id!==undefined?p.frame_id===value.selected_frame_id:p.id===previous));mode='skeleton';clearImages();
 const source=JSON.stringify(packet.source_identity||packet.inference);if(source!==reportSource){reportSource=source;reportStep='overview';guided=desk?false:!quickReport;}
 desk?.load(packet,record,mediaUrl);
 calibrating=false;groundPoints=[];document.body.classList.remove('calibrating');$('ground-hint').hidden=true;
 $('save-evaluation').hidden=!packet.poses.some(p=>p.evaluation);
 $('pose-select').replaceChildren();for(const [i,p]of packet.poses.entries()){const o=add($('pose-select'),'option',`${p.view==='side'?'侧面':'正面'} · ${p.action?.start?.toFixed(2)??p.start.toFixed(2)}—${p.action?.end?.toFixed(2)??p.end.toFixed(2)}秒`);o.value=i;}
 $('empty-state').hidden=!!packet.poses.length;$('evidence-layout').hidden=!packet.poses.length;$('pose-picker').hidden=packet.poses.length<2;
 if(!packet.poses.length){showEmpty(emptyReviewSummary(record?.report),actions);$('action-evidence').hidden=true;$('demo-section').hidden=true;$('evaluation-summary').hidden=true;$('feedback-column').hidden=true;$('ground-tools').hidden=true;$('demo-video').pause();}
 const hasView=v=>packet.poses.some(p=>p.view===v);
 for(const v of ['side','front'])$('view-'+v).hidden=!hasView(v);
 $('view-switch').hidden=!hasView('side')||!hasView('front');
 $('record-details').hidden=!packet.poses.length;status(packet.poses.length||record?'':'没有可显示的动作画面，请返回视频。');
 if(packet.poses[index]?.evaluation?.ground?.status==='confirmed'){if(guided&&!quickReport)$('pose-details').open=false;window.scrollTo(0,0);}
 renderPose();renderFlow();
 if(value.ground_inspect_request&&value.ground_inspect_request!==lastGroundRequest){
   lastGroundRequest=value.ground_inspect_request;inspectGround(packet.poses[index]?.evaluation?.ground?.status!=='candidate');
 }
}
async function decode(base64){const raw=atob(base64),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));}
function paint(p){
 if(!bitmap)return;$('demo-current-canvas').hidden=false;
 for(const [id,crop]of [['pose-canvas',null],['knee-canvas',detailCrop(p,$('detail-part').value)],['demo-current-canvas',detailCrop(p,'leg')]]){
  const c=$(id),ctx=c.getContext('2d');ctx.fillStyle='#0b1013';ctx.fillRect(0,0,c.width,c.height);
  if(id==='knee-canvas'&&!crop)continue;
  const rect=crop||{x:0,y:0,width:1,height:1};const sw=bitmap.width*rect.width,sh=bitmap.height*rect.height;
  const scale=Math.min(c.width/sw,c.height/sh),w=sw*scale,h=sh*scale,x=(c.width-w)/2,y=(c.height-h)/2;
  ctx.drawImage(bitmap,rect.x*bitmap.width,rect.y*bitmap.height,sw,sh,x,y,w,h);
  const line=calibrating?groundPoints:p.evaluation?.ground?.line;
  const map=q=>[x+(q[0]-rect.x)/rect.width*w,y+(q[1]-rect.y)/rect.height*h];
  if(line?.length){ctx.strokeStyle=p.evaluation?.ground?.status==='confirmed'&&!calibrating?'#78d6ba':'#f0c878';ctx.lineWidth=3;ctx.setLineDash(calibrating?[]:[8,5]);ctx.beginPath();line.map(map).forEach((q,i)=>i?ctx.lineTo(...q):ctx.moveTo(...q));ctx.stroke();ctx.setLineDash([]);for(const q of line.map(map)){ctx.beginPath();ctx.arc(...q,5,0,Math.PI*2);ctx.stroke();}}
  if(calibrating&&id==='pose-canvas'){const q=map(groundCursor);ctx.strokeStyle='#f0c878';ctx.beginPath();ctx.moveTo(q[0]-8,q[1]);ctx.lineTo(q[0]+8,q[1]);ctx.moveTo(q[0],q[1]-8);ctx.lineTo(q[0],q[1]+8);ctx.stroke();}
  for(const [side,k]of Object.entries(p.knees)){if(!k.points||p.evaluation?.reference_leg&&side!==p.evaluation.reference_leg)continue;const q=k.points[1],px=x+(q[0]-rect.x)/rect.width*w,py=y+(q[1]-rect.y)/rect.height*h;
   ctx.strokeStyle=side==='left'?'#73c5ff':'#ffb988';ctx.lineWidth=3;ctx.beginPath();ctx.arc(px,py,id==='pose-canvas'?11:16,0,Math.PI*2);ctx.stroke();}
 }
}
function renderEvaluation(p){
 const e=p.evaluation,summary=$('evaluation-summary'),list=$('advice-list'),basis=$('feedback-basis');
 summary.hidden=false;summary.replaceChildren();list.replaceChildren();basis.replaceChildren();
 const side=e.reference_leg==='left'?'左腿':e.reference_leg==='right'?'右腿':null;
 const topics=e.topics||[],primary=topics.length?quickFinding(p):null;
 add(summary,'p',`${p.view==='side'?'侧面':'正面'} · ${p.time.toFixed(2)}秒`).className='reference-label';
 add(summary,'h2',primary?.advice||(e.view==='front'?'正面动作控制':e.headline));
 if(primary)add(summary,'p',primary.basis);
 if(!primary&&e.angle){const reading=add(summary,'div','');reading.className='reference-reading';add(reading,'strong',`膝内角 ≈${e.angle.internal_value.toFixed(0)}°`);add(reading,'span','站直时约180°');}
 const hasGround=e.ground?.status==='confirmed',hasPicture=p.original_available||p.overlay_available;
 const control=linked||desk?.hasPicture();
 $('ground-tools').hidden=e.view!=='side';$('ground-confirm').hidden=e.ground?.status!=='candidate'||!hasPicture||!control;
 $('ground-confirm').disabled=true;
 $('ground-inspect').disabled=$('ground-calibrate').disabled=!control||!hasPicture;
 $('ground-inspect').textContent=hasGround?'查看已确认地面线':'查看地面线';
 if(e.view==='side'&&!hasPicture)add(summary,'p','这份骨架记录没有地面画面；打开原视频分析后可定位地面。').className='reference-label';
 const rows=add(list,'dl','');rows.className='evaluation-list';
 for(const t of topics){const box=add(list,'details','');box.className='specific-evidence';add(box,'summary',t.advice===primary?.advice?t.label:t.label+' · '+t.advice);add(box,'p',t.basis);for(const line of t.details)add(box,'p',line);}
 for(const d of topics.length?[]:e.dimensions||[]){const row=add(rows,'div','');row.className='evaluation-row';add(row,'dt',d.label);add(row,'dd',d.text);}
 const evidence=add(list,'details','');evidence.className='specific-evidence';add(evidence,'summary','这个判断依据什么');
 add(evidence,'p',`${p.time.toFixed(3)}秒的同帧观测；${p.action?.boundary_note||p.completion}`);
 if(e.joint_geometry&&e.ground?.status==='confirmed'){const g=e.joint_geometry;add(evidence,'p',`大腿对地面${g.thigh_above_parallel_deg.toFixed(1)}°，膝内角${g.knee_internal_deg.toFixed(1)}°，对应小腿前倾${g.shank_forward_deg.toFixed(1)}°。先看深度，再在这个深度下解释膝角。`);}
 else if(e.view==='side')add(evidence,'p','膝角来自髋、膝、踝三个当前观测点。确认脚下地面方向后，才能判断大腿平行程度与同深度前倾。');
 const next=add(list,'section','');next.className='evaluation-next';add(next,'h3','下次练习');
 for(const cue of topics.length?[]:e.suggestions||[])add(next,'p',cue.text);
 if(e.view==='front'&&packet.poses.some(p=>p.view==='side')){const sideButton=add(next,'button','查看侧面深度');sideButton.className='jump-evidence';sideButton.addEventListener('click',()=>{index=packet.poses.findIndex(p=>p.view==='side');renderPose();});}
 if(linked){const replay=add(next,'button','回看这一段');replay.className='jump-evidence';replay.addEventListener('click',()=>send('squat-analysis-replay',{frame_id:p.frame_id,time:p.time}));}
 $('feedback-column').hidden=false;$('advice-section').hidden=false;$('evidence-layout').classList.add('has-feedback');
 if(side)add(basis,'li',`本次角度取自画面中的${side}。`);
 if(e.angle)add(basis,'li',`膝内角是髋—膝—踝夹角，屈曲角为180°减膝内角。大腿相对脚下地面方向测量；±8°为练习比较设置，不是已标定真实误差。`);
 if(e.ground)add(basis,'li',e.ground.status==='confirmed'?'地面线由你在本动作原时刻确认；仍是画面方向，未做三维地面标定。':'自动地面线只作候选，确认前不输出蹲深／前倾修改结论。');
 if(e.joint_comparison)add(basis,'li','联合关系：膝内角≈90°＋大腿高于平行的倾角－小腿前倾角；同深度膝内角更小才对应更多前倾。示范依据为A第一段第178—184帧的骨架实测，不再使用文字90°目标。');
 if(e.view==='front')add(basis,'li','膝盖方向取相对本次起始的横向变化；深度对照只在侧面显示。');
 const refs=new Set([...(e.dimensions||[]).flatMap(d=>d.reference_ids||[]),...(e.suggestions||[]).flatMap(d=>d.reference_ids||[])]);
 for(const id of refs){const ref=packet.references[id];if(ref&&/^https:\/\//.test(ref.url)){const row=add(basis,'li',''),a=add(row,'a',ref.title||id);a.href=ref.url;a.target='_blank';a.rel='noopener noreferrer';}}
 $('inference-note').textContent='原分析版本 '+(packet.inference?.app_revision||'未记录')+' · 按本次目标与可测部位复盘';
}
function renderAdvice(p){
 if(packet.generic||p.generic){$('feedback-column').hidden=true;$('ground-tools').hidden=true;
   const summary=$('evaluation-summary');summary.replaceChildren();summary.hidden=false;add(summary,'h2',p.label||'片段读数');
   for(const v of p.values||[])add(summary,'p',v.label+' '+v.value.toFixed(1)+(v.unit||''));return;}
 if(p.evaluation){renderEvaluation(p);return;}
 $('evaluation-summary').hidden=true;
 const view=presentationForPose(p),feedback=view.feedback||[];
 $('feedback-column').hidden=!feedback.length;$('advice-section').hidden=!feedback.length;
 $('evidence-layout').classList.toggle('has-feedback',feedback.length>0);
 const list=$('advice-list'),basis=$('feedback-basis');list.replaceChildren();basis.replaceChildren();
 for(const f of feedback){const box=add(list,'article','');box.dataset.kind=f.kind;if(f.measurement_text)add(box,'p',f.measurement_text).className='measurement-reading';add(box,'p',f.text);
  if(f.kind==='observation'){const row=add(basis,'li',f.measurement_text+' 源时间 '+f.time.toFixed(3)+'秒。');add(row,'p','脚轴角相对图像向下轴，非地面外展角。');for(const id of f.reference_ids){const ref=packet.references[id];if(ref){const a=add(row,'a',ref.title||id);a.href=ref.url;a.target='_blank';a.rel='noopener noreferrer';}}continue;}
  const value=f.values_by_side?`左 ${f.values_by_side.left}°，右 ${f.values_by_side.right}°`:`${f.value}${f.unit}`;
  const row=add(basis,'li',`${f.label}：${value}；${f.classification?'≤90°较浅／90°以上至110°中等／110°以上较深':`目标 ${f.min}—${f.max}${f.unit}`}；${f.time.toFixed(3)}秒。`);
  if(f.observed_bands)add(row,'p',`相邻观测：左 ${f.observed_bands.left.min}—${f.observed_bands.left.max}°，右 ${f.observed_bands.right.min}—${f.observed_bands.right.max}°；${f.evidence.length}帧。`);
  if(f.values_by_side)add(row,'p',f.classification?`两侧分类：左 ${({shallow:'较浅',medium:'中等',deep:'较深',medium_or_deep:'中等及以上'})[f.side_classes.left]}，右 ${({shallow:'较浅',medium:'中等',deep:'较深',medium_or_deep:'中等及以上'})[f.side_classes.right]}。分类取原双侧画面投影；超过135°不自动要求蹲浅。`:'90°—135°是这份旧记录的练习目标；这里比较原始双侧画面投影。');
  for(const id of f.reference_ids){const ref=packet.references[id],link=add(row,'a',ref.title||id);link.href=ref.url;link.target='_blank';link.rel='noopener noreferrer';}}
 $('inference-note').textContent='分析版本 '+(packet.inference?.app_revision||'未记录')+' · '+(packet.inference?.analysis_version||'');
}
async function renderPose({autoOverlay=true}={}){
 clearTimeout(imageTimer);const p=packet?.poses[index];if(!p){++drawVersion;originalRequest=null;clearImages();updateComparison();return;}const ticket=++drawVersion;clearImages();mode='skeleton';originalRequest=null;
 if(calibrating&&p.id!==calibrationPose){calibrating=false;groundPoints=[];document.body.classList.remove('calibrating');$('ground-hint').hidden=true;}
 $('pose-select').value=String(index);for(const v of ['side','front'])$('view-'+v).setAttribute('aria-pressed',String(p.view===v));
 desk?.update(index);
 $('pose-caption').textContent=p.label||(p.view==='side'?'侧面低位':'正面低位');$('pose-time').textContent=p.time.toFixed(3)+'秒';
 renderAction(p);renderDetail(p);
 $('picture-note').textContent='源视频 '+p.time.toFixed(3)+'秒';
 $('picture-missing').hidden=!!p.jpeg;$('picture-missing').textContent='图片未加载，请重试。';
 const control=linked||desk?.hasPicture(),canReplay=linked||desk?.canReplay();
 $('show-original').disabled=!control||!p.original_available;$('replay-source').disabled=!canReplay;
 $('show-overlay').disabled=!control||!p.overlay_available;$('show-overlay').setAttribute('aria-pressed','false');
 $('show-overlay').hidden=!control||!p.overlay_available;$('show-original').hidden=!control||!p.original_available;$('replay-source').hidden=!canReplay;
 $('show-skeleton').setAttribute('aria-pressed','true');$('show-original').setAttribute('aria-pressed','false');
 const value=p.evaluation?.angle?.internal_value;$('knee-values').hidden=!Number.isFinite(value);$('knee-values').textContent=Number.isFinite(value)?`本次膝内角（画面投影）约${value.toFixed(1)}°`:'';
 renderAdvice(p);$('compare-compatible').checked=false;updateComparison();if(!packet.generic){renderTeaching(p);if(!$('demo-section').hidden)loadHistoricalDemos();}renderFlow();
 if(linked)send('squat-analysis-select-pose',{frame_id:p.frame_id,time:p.time});
 if(p.jpeg){try{const next=await decode(p.jpeg);if(ticket!==drawVersion){next.close();return;}bitmap=next;paint(p);}catch{if(ticket===drawVersion)status('图片加载失败，请重试。');}}
 if(ticket===drawVersion&&autoOverlay&&imagePreference!=='skeleton'&&p[imagePreference+'_available']&&linked)requestImage(imagePreference);
}
function send(type,extra={}){if(linked)host.postMessage({type,token,generation,...extra},origin);}
window.addEventListener('message',async e=>{
 if(!trustedHost||!sameReviewChannel(e,{origin,source:host,token}))return;
 try{
   if(e.data.type==='motion-studio-suspend'){desk?.pause();$('demo-video').pause();return;}
  if(studio&&e.data.type==='motion-studio-twin'){desk?.attachTwin(e.data.spatial);return;}
  if(studio&&e.data.type==='motion-studio-position'&&e.data.moment){
     desk?.openMoment(e.data.moment.index,e.data.moment.time);
     return;
   }
  if(studio&&e.data.type==='motion-studio-record'){
     const load=++studioLoad;linked=false;const value=await packetFromRecord(e.data.record);
     if(load===studioLoad){
       receive(value,e.data.generation,e.data.record,e.data.mediaUrl,e.data.actions);
       if(e.data.moment)desk?.openMoment(e.data.moment.index,e.data.moment.time);
     }
     return;
   }
   if(!linked)return;
   if(e.data.type==='squat-analysis-data')receive(e.data.packet,e.data.generation,null,e.data.mediaUrl);
   if(e.data.type==='squat-analysis-state'){desk?.reset();showEmpty();}
  if(e.data.type==='squat-analysis-state'){++drawVersion;clearTimeout(imageTimer);originalRequest=null;packet=null;clearImages();updateComparison();renderFlow();$('demo-video').pause();$('demo-section').hidden=true;$('action-evidence').hidden=true;$('evaluation-summary').hidden=true;$('ground-tools').hidden=true;$('view-switch').hidden=true;$('evidence-layout').hidden=true;$('pose-picker').hidden=true;$('empty-state').hidden=false;$('record-details').hidden=true;status('请先在视频页打开分析结果。');}
  if((e.data.type==='squat-analysis-original'&&mode==='original_pending'||e.data.type==='squat-analysis-overlay'&&mode==='overlay_pending')&&matchesOriginalReply(e.data,originalRequest,generation,packet?.poses[index])&&e.data.blob instanceof Blob){
   const selected=e.data.type==='squat-analysis-overlay'?'overlay':'original',ticket=++drawVersion;let next;
   try{next=await createImageBitmap(e.data.blob);}catch{if(ticket===drawVersion){renderPose({autoOverlay:false});status('叠加图加载失败，请重试。');}return;}
   if(ticket!==drawVersion){next.close();return;}clearTimeout(imageTimer);originalRequest=null;bitmap?.close();bitmap=next;mode=selected;paint(packet.poses[index]);$('show-original').setAttribute('aria-pressed',String(selected==='original'));$('show-overlay').setAttribute('aria-pressed',String(selected==='overlay'));$('show-overlay').disabled=!packet.poses[index].overlay_available;$('show-skeleton').setAttribute('aria-pressed','false');$('ground-confirm').disabled=!$('pose-details').open||calibrating;if(calibrating)$('pose-canvas').focus();status('');$('picture-note').textContent=(selected==='overlay'?'人物＋骨架':'原片')+' · '+packet.poses[index].time.toFixed(3)+'秒';}
  if(e.data.type==='squat-analysis-image-error'&&matchesOriginalReply(e.data,originalRequest,generation,packet?.poses[index])){renderPose({autoOverlay:false});status('叠加图加载失败，请重试。');}
 }catch(err){status(err.message);}
});
for(const view of ['side','front'])$('view-'+view).addEventListener('click',()=>{const next=packet?.poses.findIndex(p=>p.view===view);if(next>=0){index=next;renderPose();}});
$('pose-select').addEventListener('change',()=>{index=Number($('pose-select').value);renderPose();});
function inspectGround(edit=false){const p=packet?.poses[index];if(!p||!linked&&!desk?.hasPicture()||p.view!=='side'||!p.original_available&&!p.overlay_available)return;
 $('pose-details').open=true;calibrating=edit;calibrationPose=p.id;groundPoints=[];groundCursor=p.evaluation?.ground?.line?.[0]||[.4,.85];document.body.classList.toggle('calibrating',edit);document.body.classList.add('flow-ground-inspect');
 const g=p.evaluation?.ground;
 const why=g?.reason==='ground_inconsistent'?'脚边的线在前后帧不一致。':g?.sequence==='limited'?'前后帧的地面参照不足。':g?.sequence==='consistent'?'前后帧有相近的地面线。':'';
 $('ground-hint').hidden=false;$('ground-hint').textContent=why+(edit?'沿脚底前后方向，在地面上点选两点。也可用方向键移动十字、回车选点，Esc取消。':g?.status==='confirmed'?'绿色线是本次已确认的地面方向。':g?.status==='candidate'?'核对黄色虚线是否沿脚边地面。准确时点“确认这条线”，否则重新标出两点。':'请在脚边地面标出两点。');
 requestImage(p.original_available?'original':'overlay');$('pose-details').scrollIntoView({block:'start',behavior:'instant'});
}
$('ground-inspect').addEventListener('click',()=>inspectGround(false));
$('ground-calibrate').addEventListener('click',()=>inspectGround(true));
$('cancel-ground')?.addEventListener('click',()=>{
 if(!calibrating)return;
 calibrating=false;groundPoints=[];document.body.classList.remove('calibrating');
 $('ground-hint').textContent='已取消地面校准。';paint(packet.poses[index]);
 if(document.body.classList.contains('sample-detail'))desk?.setTab('overview');
});
function submitGround(line){const p=packet?.poses[index];if(!p)return;
 const length=Math.hypot((line[1][0]-line[0][0])*p.width,(line[1][1]-line[0][1])*p.height);
 if(length<16){groundPoints=[];$('ground-hint').textContent='两点太近，请沿地面方向选得更远一些。';paint(p);return;}
 if(Math.abs(line[1][1]-line[0][1])*p.height>length*.5){groundPoints=[];$('ground-hint').textContent='这条线过陡。请重选脚边地面，或调平相机后再拍。';paint(p);return;}
 calibrating=false;document.body.classList.remove('calibrating');$('ground-hint').textContent='正在更新大腿倾角与膝内角的联合评价…';
 if(linked)send('squat-analysis-ground-line',{frame_id:p.frame_id,time:p.time,line});
 else desk?.calibrate(p,line).catch(err=>{if(packet?.poses[index]===p)status(err.message);});
}
$('ground-confirm').addEventListener('click',()=>{const p=packet?.poses[index];if(['original','overlay'].includes(mode)&&p?.evaluation?.ground?.line)submitGround(p.evaluation.ground.line);});
function chooseGroundPoint(q){if(!calibrating||!['original','overlay'].includes(mode))return;groundCursor=q;groundPoints.push(q);paint(packet.poses[index]);if(groundPoints.length===2)submitGround(groundPoints);else $('ground-hint').textContent='已选第一点，请沿脚底前后方向再选一个地面点。';}
$('pose-canvas').addEventListener('pointerdown',event=>{if(!calibrating||!bitmap)return;const c=$('pose-canvas'),r=c.getBoundingClientRect(),scale=Math.min(c.width/bitmap.width,c.height/bitmap.height),w=bitmap.width*scale,h=bitmap.height*scale;
 const x=((event.clientX-r.left)*c.width/r.width-(c.width-w)/2)/w,y=((event.clientY-r.top)*c.height/r.height-(c.height-h)/2)/h;
 if(x>=0&&x<=1&&y>=0&&y<=1)chooseGroundPoint([x,y]);
});
$('pose-canvas').addEventListener('keydown',event=>{if(!calibrating)return;
 if(event.key==='Escape'){event.preventDefault();$('cancel-ground').click();return;}
 if(event.key==='Enter'){event.preventDefault();chooseGroundPoint([...groundCursor]);return;}
 const change={ArrowLeft:[-.005,0],ArrowRight:[.005,0],ArrowUp:[0,-.005],ArrowDown:[0,.005]}[event.key];
 if(change){event.preventDefault();groundCursor=groundCursor.map((v,i)=>Math.max(0,Math.min(1,v+change[i]*(event.shiftKey?5:1))));paint(packet.poses[index]);}
});
$('save-evaluation').addEventListener('click',()=>{
 const p=packet?.poses[index],e=p?.evaluation;if(!e)return;
 const text=[`深蹲练习评价 · ${e.view==='side'?'侧面':'正面'} · ${p.time.toFixed(3)}秒`,e.headline,
  ...(p.action?[`源动作时段：${p.action.start.toFixed(3)}—${p.action.end.toFixed(3)}秒；${p.action.label}；${p.action.boundary_note}`]:[]),
  ...(e.angle?[`膝内角画面读数约${e.angle.internal_value.toFixed(1)}°；站直约180°`]:[]),
  ...(e.joint_comparison?[`联合关系：膝内角=90°+大腿倾角-小腿前倾角；示范A第一段178—184帧；比较容差±8°`]:[]),
  ...(e.topics||[]).flatMap(t=>[t.group+' · '+t.label,t.advice,t.basis,...t.details]),
  ...e.dimensions.map(d=>`${d.label}：${d.text}`),'下次练习',...e.suggestions.map(s=>s.text),
  ...(demo?.analysis?['所选实测动作参考（非认证标准）',demo.label,$('demo-features').textContent,$('demo-benefit').textContent,$('demo-comparison').textContent,demo.source_note]:[])].join('\n');
 const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='本次深蹲评价.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
$('show-skeleton').addEventListener('click',()=>{imagePreference='skeleton';renderPose();});
async function requestImage(kind){const p=packet?.poses[index];if(!p?.[kind+'_available'])return;
 if(!linked){
   if(!desk?.hasPicture())return;
   const ticket=++drawVersion;
   try{const next=await desk.sourceFrame(p,kind);if(ticket!==drawVersion){next.close();return;}
     bitmap?.close();bitmap=next;mode=kind;paint(p);
     $('picture-missing').hidden=true;for(const key of ['original','overlay','skeleton'])$('show-'+key).setAttribute('aria-pressed',String(key===kind));
     $('ground-confirm').disabled=calibrating;if(calibrating)$('pose-canvas').focus();
     $('picture-note').textContent=(kind==='overlay'?'人物＋骨架':'原片')+' · '+p.time.toFixed(3)+'秒';
   }catch(err){if(ticket===drawVersion)status(err.message);}
   return;
 }
 $('show-original').setAttribute('aria-pressed','false');$('show-overlay').setAttribute('aria-pressed','false');$('ground-confirm').disabled=true;
 ++drawVersion;clearTimeout(imageTimer);mode=kind+'_pending';$('show-overlay').disabled=true;originalRequest={request_id:crypto.randomUUID(),generation,frame_id:p.frame_id};const pending=originalRequest;
 send('squat-analysis-'+kind+'-request',{frame_id:p.frame_id,time:p.time,request_id:pending.request_id});
 imageTimer=setTimeout(()=>{if(originalRequest===pending){renderPose({autoOverlay:false});status('图片加载超时，请重试。');}},15000);
}
$('show-overlay').addEventListener('click',()=>{imagePreference='overlay';requestImage('overlay');});
$('show-original').addEventListener('click',()=>{imagePreference='original';requestImage('original');});
$('replay-source').addEventListener('click',()=>replayAction());
$('empty-open').addEventListener('click',()=>$('saved-file').click());
for(const [id,action] of [['empty-views','adjustView'],['empty-pick','pickSubject']]){
 $(id).onclick=()=>{if(studio&&trustedHost&&!$(id).hidden)host.postMessage({type:'motion-studio-review-adjust',token,action},origin);};
}
$('open-saved').addEventListener('click',()=>$('saved-file').click());
$('saved-file').addEventListener('change',async e=>{
 const f=e.target.files[0];if(!f)return;try{
  if(f.size>RESULT_LIMIT)throw Error('复盘文件超过64MiB，请选择较短的练习结果。');
  const load=++studioLoad,{payload:p}=await unpackResult(await f.text());
  const evaluation=p.report.squat_assessment?.practice_evaluation;
  if(p.report.config?.task==='bodyweight_squat'&&evaluation?.version!=='squat-practice-evaluation-v8'){
    const chosen=p.report.squat_assessment?.coaching_goal,goal=chosen?.id?{id:chosen.id,selected_by:chosen.selected_by}:null;
    try{const r=await fetch('/api/app/motion/review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({report:p.report,goal})});
      if(r.ok)p.report={...p.report,squat_assessment:await r.json()};
    }catch{/* The saved report and available frames can still be opened offline. */}
  }
  const data=await packetFromRecord(p);
  if(load===studioLoad){linked=false;receive(data,0,p);if(data.poses.length)status('');}
 }catch(err){status(err.message);}finally{e.target.value='';}
});
function renderAction(p){
 const a=p.action||{start:p.start,end:p.end,points:[],boundary_note:p.completion,label:'已观测动作片段'};
 const canReplay=linked||desk?.canReplay(),side=({left:'左侧',right:'右侧'})[p.evaluation?.reference_leg||a.side]||'';
 $('action-evidence').hidden=false;$('action-evidence').querySelector?.('h2')?.replaceChildren(packet.generic?'本段动作':'这次下蹲');$('action-replay').textContent=`${a.start.toFixed(2)}—${a.end.toFixed(2)}秒 · 回看片段`;$('action-replay').disabled=!canReplay;
 $('action-boundary').textContent=`${side}${packet.generic?'观测时刻':'低位'} ${p.time.toFixed(3)}秒 · ${guided&&a.complete?'已记录开始到回站的动作。':a.boundary_note}`;
 $('action-checkpoints').replaceChildren();for(const q of a.points){const b=add($('action-checkpoints'),'button',`${q.label} ${q.time.toFixed(2)}秒`);b.disabled=!canReplay;b.onclick=()=>{if(linked)send('squat-analysis-checkpoint',{frame_id:p.frame_id,time:p.time,checkpoint_frame:q.frame_id,checkpoint_time:q.time});else{desk?.setTab('overview');desk?.seek(q,false);$('review-media').scrollIntoView({block:'center'});}};}
 $('detail-replay').disabled=!linked;$('detail-open').disabled=!detailCrop(p,$('detail-part').value);
}
function renderDetail(p){const crop=detailCrop(p,$('detail-part').value);$('knee-figure').hidden=false;$('knee-canvas').hidden=!crop;$('detail-missing').hidden=!!crop;$('detail-caption').textContent=($('detail-part').selectedOptions?.[0]?.textContent||'髋—膝—踝')+'放大';}
function renderTeaching(p){
 const el=$('teaching-steps');el.replaceChildren();
 const decision=p.evaluation?.joint_comparison?.decision;
 add(el,'h3',p.view==='front'?'跟着看：膝盖沿脚尖方向':decision==='depth_first'?'跟着看：先找到可控深度':decision==='more_forward_than_demo'?'跟着看：比较同深度的小腿方向':'跟着看：下降与起身怎样衔接');
 const steps=p.view==='front'?['下降时保持脚掌位置稳定，观察膝盖朝脚尖方向移动。','起身时继续保持这一方向；侧面深度单独查看。']:['髋向后、向下移动，髋膝一起屈曲，观察小腿方向。','到达本人选择的可控深度，观察髋与躯干怎样一起起身。'];
 const list=add(el,'ol','');for(const text of steps)add(list,'li',text);
 add(el,'p','动作做法参考 ACE 教学，下方可回看对应骨架测量。').className='caption';
}
function updateComparison(){
 const p=packet?.poses[index],a=demo?.analysis,container=$('demo-measurements');container.replaceChildren();
 $('demo-own-time').textContent=p?(p.view==='side'?'侧面':'正面')+' · '+p.time.toFixed(3)+'秒':'';$('demo-own-note').textContent=p?'':'打开练习记录后显示本次姿态。';if(!p)$('demo-current-canvas').hidden=true;
 if(p?.view==='front'){$('demo-features').textContent='正面参考：观察膝盖与脚尖的方向。';$('demo-benefit').textContent='下降与起身时保持脚掌稳定。';$('demo-comparison').textContent='并排回看两侧膝盖的移动方向。';return;}
 if(!a){$('demo-features').textContent='回看参考的下降、低位和起身。';$('demo-benefit').textContent='控制下降，保持足底稳定。';$('demo-comparison').textContent='在左右叠加画面查看动作差别。';return;}
 const g=a.geometry,ref=a.comparison_reference;
 $('demo-features').textContent=`参考低位 ${a.time.toFixed(3)}秒 · 膝内角${a.knee_internal_deg.toFixed(1)}°`+(g?`；沿候选地面，大腿倾角${g.thigh_above_parallel_deg.toFixed(1)}°、小腿前倾${g.shank_forward_deg.toFixed(1)}°。`:'；可先观察髋、膝、踝的位置。');
 $('demo-benefit').textContent=ref?`可借鉴处：这个低位邻域的大腿倾角${ref.thigh_above_parallel_range_deg.map(n=>n.toFixed(1)).join('—')}°，接近平行；小腿前倾${ref.shank_forward_range_deg.map(n=>n.toFixed(1)).join('—')}°。可用来观察“平行深度也不要求膝内角固定90°”。`:g?'观察髋、膝、踝与脚下地面，连着看下蹲深度和小腿前倾。':'回看下降、低位和起身，观察髋膝配合与动作衔接。';
 const own=p?.evaluation,og=own?.joint_geometry,ready=!!(p?.view==='side'&&own?.ground?.status==='confirmed'&&og?.conventional_side_geometry&&g?.conventional_side_geometry);
 $('compare-compatible').disabled=!ready;if(!ready)$('compare-compatible').checked=false;
 const comparable=ready&&$('compare-compatible').checked;
 const table=add(container,'table','');add(table,'caption','各自低位的画面测量');const head=add(table,'thead',''),hr=add(head,'tr','');for(const name of ['指标','本次','参考']){const th=add(hr,'th',name);th.scope='col';}const body=add(table,'tbody','');
 for(const [label,ownValue,demoValue]of [['膝内角',own?.angle?.internal_value,a.knee_internal_deg],['大腿对地面',own?.ground?.status==='confirmed'?og?.thigh_above_parallel_deg:null,g?.thigh_above_parallel_deg],['小腿前倾',own?.ground?.status==='confirmed'?og?.shank_forward_deg:null,g?.shank_forward_deg]]){const tr=add(body,'tr',''),th=add(tr,'th',label);th.scope='row';for(const v of [ownValue,demoValue])add(tr,'td',Number.isFinite(v)?v.toFixed(1)+'°':'待确认');}
 if(!p||p.view!=='side'){$('demo-comparison').textContent='当前正面用于看膝盖方向。切到侧面动作后，再与参考的低位深度对照。';return;}
 if(!ready){$('demo-comparison').textContent='确认本次地面方向后，选择同视角、同阶段的示范进行对比。';return;}
 if(!comparable){$('demo-comparison').textContent='确认两段均为侧面低位，查看差距与练习建议。';return;}
 $('demo-comparison').textContent=lowGeometryComparison(og,g);
}
function chooseDemo(){
 demo=demos[Number($('demo-select').value)];if(!demo)return;
 const v=$('demo-video');v.pause();v.src=demo.video_url;
 ++demoDraw;$('compare-compatible').checked=false;paintDemo();updateComparison();
 $('demo-range').textContent=`${demo.label} · 源片 ${demo.start.toFixed(2)}—${demo.end.toFixed(2)}秒；参考低位 ${demo.bottom.toFixed(2)}秒。`;$('demo-qualification').textContent=demo.qualification+' 地面数值来自候选线，非三维标定。';$('demo-source').textContent=demo.source_note;
 $('demo-error').textContent=demo.available?'':'这段历史参考文件目前不可用，可使用官方教学入口。';$('demo-play').disabled=$('demo-bottom').disabled=!demo.available;
}
async function loadHistoricalDemos(){
 try{if(!allDemos){const r=await fetch('/api/app/motion/demos');if(!r.ok)throw Error();const data=await r.json();allDemos=data.items||[];}
 const view=packet?.poses[index]?.view;if(view!==demoView){demoView=view;demos=allDemos.filter(d=>d.available&&d.retired!==true&&d.view===view&&d.task==='bodyweight_squat');
  $('demo-select').replaceChildren();for(const [i,d]of demos.entries()){const o=add($('demo-select'),'option',d.label);o.value=i;}chooseDemo();
 if(!demos.length){demo=null;$('demo-video').pause();$('demo-video').removeAttribute('src');$('demo-error').textContent='请在分析浮窗导入同视角参考。';}
 }}catch{$('demo-error').textContent='参考列表暂时不可用，请使用官方教学入口。';}
 updateComparison();
}
function showDemos(){desk?.setTab('evidence');$('demo-section').hidden=false;loadHistoricalDemos();$('show-demo').setAttribute('aria-expanded','true');$('demo-section').scrollIntoView({block:'start',behavior:'instant'});}
async function paintDemo(){const ticket=++demoDraw,a=demo?.analysis,c=$('demo-detail-canvas'),ctx=c.getContext('2d');ctx.clearRect(0,0,c.width,c.height);if(!a)return;let im;
 try{const r=await fetch(demo.bottom_image_url);if(!r.ok)throw Error();im=await createImageBitmap(await r.blob());if(ticket!==demoDraw)return;
 const pose={evaluation:{reference_leg:a.side},knees:{[a.side]:{points:a.points}}},crop=kneeCrop(pose);if(!crop)return;
 ctx.fillStyle='#0b1013';ctx.fillRect(0,0,c.width,c.height);const sw=im.width*crop.width,sh=im.height*crop.height,scale=Math.min(c.width/sw,c.height/sh),ox=(c.width-sw*scale)/2,oy=(c.height-sh*scale)/2;ctx.drawImage(im,crop.x*im.width,crop.y*im.height,sw,sh,ox,oy,sw*scale,sh*scale);
 const map=q=>[ox+(q[0]-crop.x)*im.width*scale,oy+(q[1]-crop.y)*im.height*scale];
 if(a.ground?.line){ctx.strokeStyle='#f0c878';ctx.lineWidth=3;ctx.setLineDash([8,5]);ctx.beginPath();a.ground.line.map(map).forEach((q,i)=>i?ctx.lineTo(...q):ctx.moveTo(...q));ctx.stroke();ctx.setLineDash([]);}
 }catch{if(ticket===demoDraw)$('demo-error').textContent='参考局部图暂不可用，可回放视频核对。';}finally{im?.close();}}
$('compare-compatible').addEventListener('change',updateComparison);
$('detail-part').addEventListener('change',()=>{const p=packet?.poses[index];if(p){renderDetail(p);paint(p);$('detail-open').disabled=!detailCrop(p,$('detail-part').value);}});
$('detail-open').addEventListener('click',()=>{const p=packet?.poses[index];if(!p)return;$('pose-details').open=true;renderDetail(p);paint(p);if(linked)send('squat-analysis-focus',{frame_id:p.frame_id,time:p.time,part:$('detail-part').value});$('knee-figure').scrollIntoView({block:'nearest'});});
function replayAction(part){const p=packet?.poses[index];if(!p)return;if(linked)send('squat-analysis-replay',{frame_id:p.frame_id,time:p.time,...(part?{part}:{})});else desk?.playSegment();}
const FLOW_TITLES={overview:'先看本次练习',action:'先回看这次动作',evidence:'看清这一帧的动作',teaching:'对照示范，看看怎样做',comparison:'再看本次与参考的差距',summary:'下一次这样练'};
let lastFlowMessage='';
function renderFlow(){
 const p=packet?.poses[index],available=!!p;
 document.body.classList.toggle('guided-report',guided&&available);document.body.dataset.reportStep=reportStep;
 $('flow-header').hidden=!available;$('flow-navigation').hidden=!available;
 $('flow-overview').hidden=!available||!guided||reportStep!=='overview';$('flow-summary').hidden=!available||!guided||reportStep!=='summary';
 if(!available)return;
 $('flow-explore').textContent=guided?'自由回看':'继续引导复盘';
 $('flow-title').textContent=guided?FLOW_TITLES[reportStep]:'自由回看与详细数据';
 const n=REPORT_STEPS.indexOf(reportStep);$('flow-position').textContent=reportStep==='overview'?'分析已完成':`动作 ${index+1} / ${packet.poses.length} · ${n+1} / ${REPORT_STEPS.length}`;
 $('flow-back').disabled=reportStep==='overview';$('flow-next').textContent=({overview:'开始看动作',action:'看关键证据',evidence:'看示范做法',teaching:'看本次差距',comparison:'记住下一次做法',summary:index+1<packet.poses.length?'看下一次动作':'完成复盘'})[reportStep];
 $('flow-back').hidden=!guided;$('flow-next').hidden=!guided;
 $('flow-skip').hidden=!guided||reportStep==='overview'||reportStep==='summary';
 const hints={overview:'按顺序看完即可；随时可以返回。',action:`源视频 ${p.action?.start.toFixed(2)??p.start.toFixed(2)}—${p.action?.end.toFixed(2)??p.end.toFixed(2)}秒`,evidence:p.evaluation?.ground?.status==='confirmed'||p.view==='front'?'画面已定位到对应低位，局部与读数来自同一观测。':'未确认地面时保留已有读数；可先看示范，稍后再核对。',teaching:'教学做法与本机参考测值分别呈现。',comparison:'不同深度先比深度，相近深度再看前倾。',summary:index+1<packet.poses.length?'这次动作已讲完，继续看下一次。':'复盘已完成，可以保存或回到视频。'};
 $('flow-hint').textContent=guided?hints[reportStep]:'可按需要操作；点“继续引导复盘”返回原环节。';
 if(reportStep==='overview'){
  const el=$('flow-overview');el.replaceChildren();const complete=packet.poses.filter(q=>q.action?.complete).length;
  add(el,'h3',`整理出 ${packet.poses.length} 个动作片段`);add(el,'p',`${complete} 段记录了开始到回站。`+(packet.poses.length>complete?`另有 ${packet.poses.length-complete} 段起止不全，按已录到的部分回看。`:''));
  add(el,'p','接下来带你回看动作、找到关键证据，再对照示范，留下下一次可执行的做法。');
  const list=add(el,'ol','');for(const q of packet.poses.slice(0,3))add(list,'li',`${q.view==='side'?'侧面':'正面'} ${q.action?.start.toFixed(2)??q.start.toFixed(2)}—${q.action?.end.toFixed(2)??q.end.toFixed(2)}秒`);
  if(packet.poses.length>3)add(el,'p',`还有 ${packet.poses.length-3} 个片段，将按源时间依次呈现。`);
 }
 if(reportStep==='summary'){
  const el=$('flow-summary');el.replaceChildren();add(el,'h3','先落实这次的练习要点');
  const cues=p.evaluation?.topics?.map(t=>({text:t.label+' · '+t.advice+' '+t.basis}))||p.evaluation?.suggestions||[{text:'下一次用同一机位拍完整动作。'}];const list=add(el,'ol','');for(const cue of cues)add(list,'li',cue.text);
  const save=add(el,'button','保存本次评价');save.disabled=!p.evaluation;save.onclick=()=>$('save-evaluation').click();
  const replay=add(el,'button','再看这次动作');replay.onclick=()=>goFlow('action');
 }
 const signature=`${generation}:${guided}:${reportStep}:${p.id}`;
 if(signature!==lastFlowMessage){lastFlowMessage=signature;send('squat-analysis-flow-stage',{frame_id:p.frame_id,time:p.time,step:guided?reportStep:'explore'});}
}
async function goFlow(step,{direction='forward',automatic=true}={}){
 if(!packet?.poses[index])return;
 const navigation=++flowNavigation;let committed=false;
 const update=()=>{committed=true;reportStep=step;guided=true;document.body.classList.remove('flow-ground-inspect');$('demo-video').pause();$('demo-section').hidden=false;$('historical-demos').open=true;renderFlow();window.scrollTo(0,0);$('flow-title').focus?.({preventScroll:true});};
 if(document.startViewTransition&&typeof matchMedia==='function'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){try{await document.startViewTransition({update,types:[direction]}).updateCallbackDone;}catch{if(!committed)update();}}else update();
 if(navigation!==flowNavigation||!guided||reportStep!==step||!packet?.poses[index])return;
 const p=packet.poses[index];
 if(step==='action'&&automatic)replayAction();
 if(step==='evidence'){const hasGround=p.evaluation?.ground?.status==='confirmed';$('pose-details').open=true;$('detail-part').value='leg';renderDetail(p);paint(p);if(!hasGround&&p.view==='side'&&(p.original_available||p.overlay_available))inspectGround(false);else send('squat-analysis-focus',{frame_id:p.frame_id,time:p.time,part:'leg'});}
 if(step==='teaching'){loadHistoricalDemos().then(()=>{if(guided&&reportStep==='teaching'&&demo?.available){if(linked)send('squat-analysis-demo',{frame_id:p.frame_id,time:p.time,video_url:demo.video_url,start:demo.start,end:demo.end,label:demo.label});else{$('demo-video').muted=true;$('demo-video').currentTime=demo.start;$('demo-video').play().catch(()=>{});}}});}
 if(step==='comparison'){$('demo-bottom').click();}
}
$('flow-next').addEventListener('click',()=>{if(reportStep==='summary'&&index+1===packet.poses.length){if(linked)send('squat-analysis-flow-finish',{frame_id:packet.poses[index].frame_id,time:packet.poses[index].time});else goFlow('overview');return;}const next=reportNext(reportStep,index,packet.poses.length);if(next.index!==index){index=next.index;renderPose();}goFlow(next.step);});
$('flow-back').addEventListener('click',()=>goFlow(REPORT_STEPS[Math.max(0,REPORT_STEPS.indexOf(reportStep)-1)],{direction:'backward',automatic:false}));
$('flow-skip').addEventListener('click',()=>{if(index+1<packet.poses.length){index++;renderPose();goFlow('action');}else goFlow('summary');});
$('flow-explore').addEventListener('click',()=>{desk?.setTab('evidence');guided=!guided;renderFlow();window.scrollTo(0,0);});
$('action-replay').addEventListener('click',()=>replayAction());$('detail-replay').addEventListener('click',()=>replayAction($('detail-part').value));
$('historical-demos').addEventListener('toggle',()=>{if($('historical-demos').open&&!$('demo-section').hidden)loadHistoricalDemos();else $('demo-video').pause();});
$('show-demo').addEventListener('click',showDemos);
$('embedded-demo').addEventListener('click',showDemos);
$('hide-demo').addEventListener('click',()=>{$('demo-video').pause();$('demo-section').hidden=true;$('show-demo').setAttribute('aria-expanded','false');});
$('demo-select').addEventListener('change',chooseDemo);
$('demo-video').addEventListener('loadedmetadata',()=>{if(demo)$('demo-video').currentTime=demo.start;});
$('demo-video').addEventListener('timeupdate',()=>{if(demo&&$('demo-video').currentTime>=demo.end)$('demo-video').pause();});
$('demo-video').addEventListener('error',()=>{$('demo-error').textContent='参考视频未能读取；可切换片段或打开官方教学。';});
$('demo-play').addEventListener('click',async()=>{if(!demo)return;$('demo-video').currentTime=demo.start;try{await $('demo-video').play();}catch{$('demo-error').textContent='未能开始播放，请使用视频自带播放按钮。';}});
$('demo-bottom').addEventListener('click',()=>{if(demo){$('demo-video').pause();$('demo-video').currentTime=demo.bottom;const p=packet?.poses[index];if(p)send('squat-analysis-select-pose',{frame_id:p.frame_id,time:p.time});}});
window.addEventListener('pagehide',()=>{desk?.dispose();clearTimeout(imageTimer);++drawVersion;originalRequest=null;clearImages();$('demo-video').pause();});
if(linked)send('squat-analysis-ready');else status('');

