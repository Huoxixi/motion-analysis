import {roomReading,sampleSpatial} from './squat-room-data.js';

/** Keep the source viewer alive and return to its own segment, without uploading data. */
export function openSquatRoom({packet, record, index, sample, onReturn, route}) {
  const mounted=document.getElementById('squat-room-dialog');
  if (mounted) return;
  const dialog=document.createElement('dialog');
  dialog.id='squat-room-dialog';
  dialog.setAttribute('aria-label','数字分身 · 三维教学与复盘');
  const frame=document.createElement('iframe');
  frame.title='数字分身教学与动作观察';
  let scope=roomReading(packet,index,record);
  dialog.addEventListener('twinUpdated',event=>{
    const spatial=event.detail;
    if(!dialog.open||!scope||spatial?.source!==record?.source_identity?.sha256)return;
    const next=roomReading(packet,index,{...record,spatial_motion:spatial});
    if(!next?.runs.some(r=>r?.spatial))return;
    scope=next;
    frame.contentWindow.postMessage({type:'squat-room-update',scope},location.origin);
  });
  const prepared=sample?sampleSpatial(scope,record):Promise.resolve(scope);
  const onMessage=async event=>{
    if (event.source!==frame.contentWindow || event.origin!==location.origin || !dialog.open) return;
    const q=event.data;
    if(q?.type==='squat-room-ready') {
      await prepared;
      if(!dialog.open)return;
      close.hidden=true;
      frame.contentWindow.postMessage({type:'squat-room-open',scope, sample:!!sample,host:route?'studio':'desk',
        studio:!!(route || studioFrame),appearance:document.documentElement.dataset.appearance||'system'},location.origin);
    } else if(q?.type==='squat-room-return'){
      dialog.close();
      if (route && ['train','sample','history'].includes(q.route)) route(q.route,q.index,q.time);
      if (!route && studioFrame && ['train','history'].includes(q.route)) {
        studioFrame.ownerDocument.defaultView.location.hash='#'+q.route;
      }
      if (onReturn && scope && Number.isInteger(q.index)) {
        const seg=scope.segments[q.index];
        if (!seg) return;
        const time=seg.complete && Number.isFinite(q.time)&&q.time>=seg.start&&q.time<=seg.end?q.time:seg.low;
        if (Number.isFinite(time)) onReturn(q.index,time,q.route==='coach'?'coach':q.route==='charts'?'overview':'evidence');
      }
    }
  };
  // Make space in the same-origin studio shell while preserving its video and scroll position.
  let studioFrame=window.frameElement;
  while(studioFrame && !studioFrame.closest('#studio-content')){
    studioFrame=studioFrame.ownerDocument.defaultView.frameElement;
  }
  const release=()=>studioFrame?.classList.remove('room-expanded');
  window.addEventListener('message',onMessage);
  dialog.addEventListener('close',()=>{
    release();
    window.removeEventListener('pagehide',release);
    window.removeEventListener('message',onMessage);dialog.remove();
  },{once:true});
  const close=document.createElement('button');
  close.type='button';close.textContent='返回复盘';close.className='room-escape';
  close.addEventListener('click',()=>dialog.close());
  dialog.append(close,frame);
  frame.addEventListener('load',()=>{
    try{if(frame.contentDocument.getElementById('head')?.childElementCount)close.hidden=true;}catch{}
  });
  frame.src='/squat-room.html';
  document.body.append(dialog);dialog.showModal();
  studioFrame?.classList.add('room-expanded');
  window.addEventListener('pagehide',release,{once:true});
}
