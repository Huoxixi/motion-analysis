// A single lazily mounted teaching surface. The selected exercise owns both
// its pose and its optional sample. Playback never touches an analysis session.
import {makeStudio} from './motion-atlas-model.js';

const $=id=>document.getElementById('demo-'+id);
const dialog=document.getElementById('atlas-player');
const view=$('view'),bar=$('time'),play=$('play'),compare=$('compare');
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const durations=[4,4,7,5,8];
const teaching=[
  ['看髋部怎样向后下方移动，起身时再回到原位。','看大腿和小腿的夹角怎样随下蹲变小。','回站时看肩和髋怎样一起上移。'],
  ['从上方看，双手留在原地，手肘向后、向外移动。','推地时，胸和髋一起离开地面。'],
  ['让手肘位于肩膀下方，前臂和脚尖撑地。','对照肩和踝的连线，留意髋有没有下沉。','保持支撑，自然呼吸。'],
  ['抬髋时，看髋是否接近肩和膝的连线。','肩背和脚掌贴地，髋部离开地面。'],
  ['跟着呼吸，呼气拱背，吸气舒展。','双手在肩下，双膝在髋下。']
];
let studio,pose,action,clip,frame,previous,playing=false,ready=false,drag,session=0;
let video,timeout;
const startView=()=>({deg:90,pitch:pose.id===1&&pose.part===0?60:[8,10,12,8,7][pose.id],zoom:1});
function draw(){
  if(!ready || !dialog.open)return;
  const {id,u}=pose;
  const steps=action.steps||['站立','下蹲','低位','起身','回站'];
  const phase=id===2?(u<.5?'吸气':'呼气'):steps[u<.025?0:u>.975?4:Math.abs(u-.5)<.045?2:u<.5?1:3];
  $('phase').textContent=phase;
  bar.value=Math.round(u*1000);
  bar.setAttribute('aria-valuetext',phase);
  studio.draw(pose);
}
function setPlay(value){
  playing=value;
  play.setAttribute('aria-label',value?'暂停':'播放');
  play.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+(value?'M6 5h4v14H6zM14 5h4v14h-4z':'M6 4v16l14-8Z')+'"/></svg>';
  if(!value){
    cancelAnimationFrame(frame);
    video?.pause();
  }
}
// A real squat has unequal descent/ascent times. Share the turning point,
// not the duration of an arbitrary white-model frame.
function rawTime(u){
  return u<=.5?clip.start+2*u*(clip.turn-clip.start):clip.turn+(2*u-1)*(clip.end-clip.turn);
}
function showVideoTime(){
  const t=video.currentTime;
  pose.u=clamp(t<=clip.turn?.5*(t-clip.start)/(clip.turn-clip.start):.5+.5*(t-clip.turn)/(clip.end-clip.turn),0,1);
  if(t>=clip.end){video.currentTime=clip.end;setPlay(false);}
}
function tick(now){
  if(!playing)return;
  if(video)showVideoTime();
  else pose.u=Math.min(1,pose.u+(now-previous)/(durations[pose.id]*1000));
  previous=now;
  draw();
  if(pose.u>=1)setPlay(false);
  else if(playing)frame=requestAnimationFrame(tick);
}
function resume(){
  if(!ready || !dialog.open)return;
  if(pose.u>=.995)seek(0);
  setPlay(true);
  previous=performance.now();
  if(video){
    const current=video;
    current.play().catch(e=>{if(current===video&&playing&&e.name!=='AbortError')unavailable();});
  }
  frame=requestAnimationFrame(tick);
}
function seek(u){
  setPlay(false);
  pose.u=u;
  if(video && video.readyState>=1)video.currentTime=rawTime(u);
  draw();
}
play.onclick=()=>playing?setPlay(false):resume();
bar.oninput=()=>seek(+bar.value/1000);
function detach(){
  clearTimeout(timeout);
  if(video){
    const old=video;
    video=null;
    old.onerror=old.onloadedmetadata=old.onloadeddata=old.onseeked=null;
    old.pause();
    old.removeAttribute('src');
    old.load();
    old.remove();
  }
  $('recording').hidden=$('credit').hidden=true;
  compare.setAttribute('aria-pressed','false');
  compare.disabled=play.disabled=bar.disabled=false;
  compare.textContent='视频对照';
  $('note').textContent='';
}
function unavailable(){
  setPlay(false);
  detach();
  compare.hidden=true;
  $('note').textContent='实拍样片暂时无法播放，可继续看白模。';
  draw();
}
compare.onclick=()=>{
  setPlay(false);
  if(video){detach();draw();return;}
  if(!clip)return;
  compare.disabled=play.disabled=bar.disabled=true;
  compare.textContent='正在载入实拍…';
  const current=document.createElement('video');
  video=current;
  current.muted=current.playsInline=true;
  current.preload='auto';
  current.setAttribute('aria-label','自重深蹲侧面实拍');
  current.onerror=unavailable;
  timeout=setTimeout(unavailable,15000);
  current.onloadedmetadata=()=>{
    if(!(current.videoWidth>0&&current.duration>=clip.end))return unavailable();
    current.playbackRate=.5;
    current.currentTime=rawTime(pose.u);
  };
  current.onseeked=()=>{
    if(current!==video || !compare.disabled || current.readyState<2)return;
    clearTimeout(timeout);
    $('recording').hidden=$('credit').hidden=false;
    compare.disabled=play.disabled=bar.disabled=false;
    compare.setAttribute('aria-pressed','true');
    compare.textContent='结束对照';
    current.onseeked=current.onloadeddata=null;
    draw();
  };
  current.onloadeddata=current.onseeked;
  $('recording').append(current);
  current.src=clip.src;
};
$('reset').onclick=()=>{Object.assign(pose,startView());draw();};
view.onpointerdown=e=>{
  if(!ready)return;
  view.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,deg:pose.deg,pitch:pose.pitch};
};
view.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return;
  pose.deg=drag.deg+(e.clientX-drag.x)*.55;
  pose.pitch=clamp(drag.pitch+(e.clientY-drag.y)*.37,-6,82);
  draw();
};
view.onlostpointercapture=()=>{drag=null;};
view.onkeydown=e=>{
  if(!ready||!e.key.startsWith('Arrow'))return;
  e.preventDefault();
  pose.deg+=e.key==='ArrowRight'?10:e.key==='ArrowLeft'?-10:0;
  pose.pitch=clamp(pose.pitch+(e.key==='ArrowUp'?5:e.key==='ArrowDown'?-5:0),-6,82);
  draw();
};
view.onwheel=e=>{
  if(!ready || e.ctrlKey)return;
  e.preventDefault();
  pose.zoom=clamp(pose.zoom*Math.exp(-e.deltaY*.001),.76,1.65);
  draw();
};
new ResizeObserver(draw).observe(view);
document.addEventListener('visibilitychange',()=>{if(document.hidden)setPlay(false);});
dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  session++;
  ready=false;
  drag=null;
  setPlay(false);
  detach();
});
export async function start(item,figure){
  const token=++session;
  ready=false;
  setPlay(false);
  detach();
  action=item.action;
  clip=action.sample;
  compare.hidden=!clip;
  if(!clip)$('note').textContent='暂无实拍，无法视频对照';
  const id=item.id;
  const part=item.part??({angle:1,shank:1,practice:2,trunk:2}[item.card?.key])??(id===2?2:0);
  pose={id,part,q:part+1,u:[.5,.42,.25,.5,.25][id]};
  if(!id&&part===2)pose.u=.7;
  Object.assign(pose,startView());
  $('cue').textContent=teaching[id][part];
  let mesh;
  if(!studio?.has(figure)){
    const response=await fetch('/assets/motion-atlas-'+figure+'.bin');
    if(!response.ok)throw Error('Trainer unavailable');
    mesh=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
  }
  if(!dialog.open||token!==session)return;
  studio??=makeStudio($('canvas'),$('marks'));
  studio.select(figure,mesh);
  $('loading').hidden=true;
  $('stage').hidden=$('controls').hidden=false;
  ready=true;
  draw();
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
    pose.u=0;
    resume();
  }
}
