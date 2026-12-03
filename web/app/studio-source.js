// In-memory source handoff only. No observations, credentials or persistent media.
export function createStudioSource({channel,readSource,snapshot,load,clear,pause,refresh}) {
  if(parent===window||!new URLSearchParams(location.search).has('workspace'))return null;
  let sourceId='',lastSource=readSource(),signature='',receiving=false,externalBusy=false;
  const send=data=>parent.postMessage({...data,channel},location.origin);
  function publish(){
    const source=readSource();
    if(!receiving&&source!==lastSource){
      lastSource=source;sourceId='';
      send({type:'studio-local-source',file:source instanceof File?source:null,name:source?.name||'',contextOnly:!!source&&!(source instanceof File)});
    }
    const data={...snapshot(),sourceId,name:source?.name||''};
    const next=JSON.stringify(data);
    if(next!==signature){signature=next;send({type:'studio-source-state',...data});}
  }
  window.addEventListener('message',async event=>{
    if(event.origin!==location.origin||event.source!==parent)return;
    const d=event.data;
    if(d?.type==='studio-availability'){
      if(externalBusy!==!!d.blocked){externalBusy=!!d.blocked;refresh();}return;
    }
    if(d?.type==='studio-pause'){pause();return;}
    if(d?.type==='studio-source-ack'&&typeof d.id==='string'){sourceId=d.id;signature='';publish();return;}
    if(d?.type!=='studio-source'||typeof d.id!=='string'||d.id.length>100||!(d.file===null||d.file instanceof File))return;
    if(receiving||snapshot().busy){send({type:'studio-source-rejected',id:d.id,text:'当前模块正在处理，请结束后再更换视频。'});return;}
    receiving=true;sourceId=d.id;signature='';
    try{
      if(d.file!==readSource()){if(d.file)await load(d.file);else clear();}
      if(d.file&&readSource()!==d.file)send({type:'studio-source-rejected',id:d.id,text:'本模块未能读取视频，请查看画面中的说明。'});
    }catch(error){send({type:'studio-source-rejected',id:d.id,text:error.message||'视频读取失败，请重新选择。'});}
    finally{lastSource=readSource();receiving=false;signature='';publish();}
  });
  publish();send({type:'studio-source-ready'});
  return {publish,get blocked(){return externalBusy;}};
}
