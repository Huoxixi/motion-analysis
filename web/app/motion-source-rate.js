// Inspect container metadata without loading the compressed video stream into memory.
// A nominal or average rate can schedule observations, but does not prove a regular clock.
const METADATA_LIMIT = 8 * 1024 * 1024;
const HEADER_LIMIT = 512;
const tag = (view, at) => String.fromCharCode(...new Uint8Array(view.buffer,view.byteOffset+at,4));
const read = async (file,start,end) => new DataView(await file.slice(start,end).arrayBuffer());
const rate = (fps,basis) => Number.isFinite(fps) && fps>=1 && fps<=240 ? {fps,basis} : null;

function atom(view,pos,limit) {
  if(pos+8>view.byteLength)return null;
  let size=view.getUint32(pos), header=8;
  if(size===1){
    if(pos+16>view.byteLength)return null;
    size=Number(view.getBigUint64(pos+8));header=16;
  }else if(size===0)size=limit-pos;
  if(!Number.isSafeInteger(size)||size<header||size>limit-pos)return null;
  return {name:tag(view,pos+4),start:pos+header,end:pos+size};
}
function children(view,parent) {
  const boxes=[];
  for(let p=parent.start;p<parent.end;){
    const box=atom(view,p,parent.end);
    if(!box||boxes.length>=HEADER_LIMIT)return [];
    boxes.push(box);p=box.end;
  }
  return boxes;
}
// Map a continuous 1× media edit to the movie clock. Complex edits keep their
// average-rate fallback until their presentation timeline can be established.
function presentationClock(view,track,root,scale,pts,ticks) {
  if(pts.length<2||pts.some((v,i)=>i && pts[i-1]>=v))return null;
  const edts=children(view,track).find(b=>b.name==='edts');
  let mediaStart=0,lead=0,duration=ticks/scale;
  if(edts){
    const list=children(view,edts).find(b=>b.name==='elst');
    const movie=root.find(b=>b.name==='mvhd');
    if(!list||!movie||movie.start>=movie.end||list.start+8>list.end)return null;
    const mv=view.getUint8(movie.start),clockAt=movie.start+(mv===1?20:12);
    if(mv>1||clockAt+4>movie.end)return null;
    const movieScale=view.getUint32(clockAt),v=view.getUint8(list.start),n=view.getUint32(list.start+4);
    const width=v===1?20:12;
    if(!movieScale||v>1||n<1||n>2||list.start+8+n*width>list.end)return null;
    for(let i=0;i<n;i++){
      const p=list.start+8+i*width;
      const span=v?Number(view.getBigUint64(p)):view.getUint32(p);
      const start=v?Number(view.getBigInt64(p+8)):view.getInt32(p+4);
      if(view.getInt32(p+width-4)!==65536||!Number.isSafeInteger(span)||!Number.isSafeInteger(start)||!span)return null;
      if(n===2 && i===0){
        if(start!==-1)return null;
        lead=span/movieScale;
      }else{
        if(start<0)return null;
        mediaStart=start;duration=span/movieScale;
      }
    }
  }
  // An edit which opens inside a displayed image needs its previous presentation
  // retained as the first visible frame. This implementation supports exact starts.
  if(!pts.includes(mediaStart))return null;
  const videoEnd=lead+duration;
  const frameTimes=pts.filter(t=>t>=mediaStart).map(t=>lead+(t-mediaStart)/scale).filter(t=>t<videoEnd-1e-8);
  return frameTimes.length>=2?{frameTimes,videoEnd}:null;
}
function mp4Rate(view) {
  const root=children(view,{start:0,end:view.byteLength});
  if(root.some(b=>b.name==='mvex'))return null;
  const child=(parent,name)=>parent && children(view,parent).find(b=>b.name===name);
  const video=root.filter(b=>b.name==='trak').filter(track=>{
    const h=child(child(track,'mdia'),'hdlr');
    return h && h.start+12<=h.end && tag(view,h.start+8)==='vide';
  });
  if(video.length!==1)return null;
  const media=child(video[0],'mdia');
  const mdhd=child(media,'mdhd');
  const stbl=child(child(media,'minf'),'stbl');
  const table=child(stbl,'stts');
  if(!mdhd||mdhd.start>=mdhd.end||!table||table.start+8>table.end)return null;
  const version=view.getUint8(mdhd.start);
  const clockAt=mdhd.start+(version===1?20:12);
  if(version>1||clockAt+4>mdhd.end)return null;
  const scale=view.getUint32(clockAt),runs=view.getUint32(table.start+4);
  if(!scale||!runs||runs>(table.end-table.start-8)/8)return null;
  let frames=0,ticks=0,shortest=Infinity,longest=0;
  for(let i=0;i<runs;i++){
    const p=table.start+8+8*i,count=view.getUint32(p),delta=view.getUint32(p+4);
    if(!count||!delta)return null;
    frames+=count;ticks+=count*delta;
    shortest=Math.min(shortest,delta);longest=Math.max(longest,delta);
  }
  if(frames<2||!Number.isSafeInteger(ticks))return null;
  // Decode time and display time can differ for reordered frames.
  // Only a uniform presentation interval certifies a fixed source clock.
  const variableRate=pts=>{
    const average=rate(frames*scale/ticks,'average');
    return average?Object.assign(average,presentationClock(view,video[0],root,scale,pts,ticks)):null;
  };
  const offsets=child(stbl,'ctts');
  if(offsets){
    if(offsets.start+8>offsets.end||frames>100000)return null;
    const n=view.getUint32(offsets.start+4),v=view.getUint8(offsets.start);
    if(!n||v>1||n>(offsets.end-offsets.start-8)/8)return null;
    const pts=[],readOffset=(p)=>v?view.getInt32(p):view.getUint32(p);
    let decode=0,run=0,left=0,delta=0;
    for(let i=0;i<n;i++){
      const p=offsets.start+8+8*i,count=view.getUint32(p),offset=readOffset(p+4);
      if(!count||pts.length+count>frames)return null;
      for(let j=0;j<count;j++){
        if(!left){
          const at=table.start+8+8*run++;
          left=view.getUint32(at);delta=view.getUint32(at+4);
        }
        pts.push(decode+offset);decode+=delta;left--;
      }
    }
    if(pts.length!==frames)return null;
    pts.sort((a,b)=>a-b);
    shortest=Infinity;longest=0;
    for(let i=1;i<pts.length;i++){
      const dt=pts[i]-pts[i-1];shortest=Math.min(shortest,dt);longest=Math.max(longest,dt);
    }
    if(shortest===longest && shortest>0)return rate(scale/shortest,'constant');
    return variableRate(pts);
  }
  if(shortest===longest)return rate(scale/shortest,'constant');
  if(frames>100000)return rate(frames*scale/ticks,'average');
  const pts=[];let time=0;
  for(let i=0;i<runs;i++){
    const p=table.start+8+8*i,count=view.getUint32(p),delta=view.getUint32(p+4);
    for(let j=0;j<count;j++){pts.push(time);time+=delta;}
  }
  return variableRate(pts);
}
function aviRate(view) {
  function chunks(start,end) {
    const list=[];
    for(let p=start;p+8<=end;){
      const size=view.getUint32(p+4,true),next=p+8+size;
      if(next>end||list.length>=HEADER_LIMIT)return [];
      list.push({name:tag(view,p),start:p+8,end:next});p=next+(size%2);
    }
    return list;
  }
  const video=[];
  for(const box of chunks(0,view.byteLength)){
    if(box.name!=='LIST'||box.start+4>box.end||tag(view,box.start)!=='strl')continue;
    const h=chunks(box.start+4,box.end).find(b=>b.name==='strh');
    if(h && h.start+28<=h.end && tag(view,h.start)==='vids'){
      video.push(rate(view.getUint32(h.start+24,true)/view.getUint32(h.start+20,true),'declared'));
    }
  }
  return video.length===1?video[0]:null;
}
function ebmlElement(view,start,limit) {
  function integer(at,max,stripMarker) {
    if(at>=view.byteLength)return null;
    const first=view.getUint8(at);let marker=128,width=1;
    while(marker && !(first & marker)){marker>>=1;width++;}
    if(width>max||at+width>view.byteLength)return null;
    let value=stripMarker?first-marker:first,unknown=stripMarker && value===marker-1;
    for(let i=1;i<width;i++){
      const next=view.getUint8(at+i);value=value*256+next;unknown=unknown && next===255;
    }
    return {value,width,unknown};
  }
  const id=integer(start,4,false);
  const size=id && integer(start+id.width,8,true);
  if(!size)return null;
  const body=start+id.width+size.width,end=size.unknown?limit:body+size.value;
  return Number.isSafeInteger(end) && end<=limit?{id:id.value,start:body,end}:null;
}
async function webmRate(file) {
  function elements(data,start,end) {
    const result=[];
    while(start<end){
      const box=ebmlElement(data,start,end);
      if(!box||result.length>=HEADER_LIMIT)return [];
      result.push(box);start=box.end;
    }
    return result;
  }
  let limit=file.size;
  for(let pos=0,count=0;pos<limit && count<HEADER_LIMIT;count++){
    const box=ebmlElement(await read(file,pos,pos+12),0,limit-pos);
    if(!box)return null;
    if(box.id===0x18538067){limit=pos+box.end;pos+=box.start;continue;}
    if(box.id===0x1654ae6b){
      if(box.end-box.start>METADATA_LIMIT)return null;
      const data=await read(file,pos+box.start,pos+box.end);
      const tracks=elements(data,0,data.byteLength).filter(b=>b.id===0xae);
      const durations=[];
      for(const track of tracks){
        const fields=elements(data,track.start,track.end);
        const uint=id=>{
          const b=fields.find(x=>x.id===id);
          if(!b||b.end<=b.start||b.end-b.start>7)return null;
          let n=0;for(let i=b.start;i<b.end;i++)n=n*256+data.getUint8(i);
          return n;
        };
        if(uint(0x83)===1)durations.push(uint(0x23e383));
      }
      return durations.length===1?rate(1e9/durations[0],'declared'):null;
    }
    pos+=box.end;
  }
  return null;
}
export async function readSourceRate(file) {
  try{
    const first=await read(file,0,16);
    if(first.byteLength<12)return null;
    if(first.getUint32(0)===0x1a45dfa3)return await webmRate(file);
    const avi=tag(first,0)==='RIFF' && tag(first,8)==='AVI ';
    for(let pos=avi?12:0,count=0;pos+8<=file.size && count<HEADER_LIMIT;count++){
      const header=await read(file,pos,pos+16);
      if(avi){
        const size=header.getUint32(4,true),end=pos+8+size;
        if(end>file.size)return null;
        if(tag(header,0)==='LIST' && size>=4 && tag(header,8)==='hdrl'){
          return size<=METADATA_LIMIT?aviRate(await read(file,pos+12,end)):null;
        }
        pos=end+(size%2);
      }else{
        const box=atom(header,0,file.size-pos);
        if(!box)return null;
        if(box.name==='moov'){
          if(box.end-box.start>METADATA_LIMIT)return null;
          return mp4Rate(await read(file,pos+box.start,pos+box.end));
        }
        pos+=box.end;
      }
    }
  }catch{/* A truncated or unsupported container keeps the rate unverified. */}
  return null;
}

// Existing practice recordings are served with ranges. Recover their clocks
// on a fresh analysis without fetching another copy of the compressed video.
export async function registeredSourceRate(source,origin,request=fetch){
  try{
    const url=new URL(source,origin);
    if(url.origin!==origin||!/^\/api\/app\/motion\/cached\/[\w-]+\/original$/.test(url.pathname)||url.search)return null;
    async function segment(start,end){
      const r=await request(url,{headers:{Range:`bytes=${start}-${end-1}`},redirect:'error'});
      const match=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers.get('content-range')||'');
      if(r.status!==206||!match||Number(match[1])!==start||Number(match[2])!==end-1){
        await r.body?.cancel();throw Error('Range not available');
      }
      const data=await r.arrayBuffer();
      if(data.byteLength!==end-start)throw Error('Incomplete metadata range');
      return {data,size:Number(match[3])};
    }
    const head=await segment(0,16);
    if(!Number.isSafeInteger(head.size)||head.size<16)return null;
    const file={size:head.size,slice:(a,b)=>({arrayBuffer:async()=>{
      const end=Math.min(b,head.size);
      if(a===0&&end<=16)return head.data.slice(0,end);
      const part=await segment(a,end);
      if(part.size!==head.size)throw Error('Source changed');
      return part.data;
    }})};
    return await readSourceRate(file);
  }catch{return null;}
}

// Seeking exactly to e.g. 4 * 1001 / 30000 can truncate to the last
// microsecond of frame 3. Move only boundary seeks inside the intended
// presentation, never the reported source time or an arbitrary user seek.
export function constantFrameSeek(config,duration,t){
  const fps=config?.source_fps;
  if(config?.source_rate_basis!=='constant'||!Number.isFinite(fps)||fps<1||fps>240||
     !Number.isFinite(duration)||!Number.isFinite(t)||t<=0||t>=duration)return t;
  const start=Math.round(t*fps)/fps;
  if(Math.abs(t-start)>1e-6||start>=duration)return t;
  return start+Math.min(.002,.5/fps,(duration-start)/2);
}

export function precisionSourcePlan(frameTimes,duration,interval,selection){
  if(!Array.isArray(frameTimes)||frameTimes.length<2||!Number.isFinite(duration)||duration<=0||duration>60)return null;
  const start=interval?.start??0,end=interval?.end??duration;
  if(!(0<=start && start<end && end<=duration) ||
    frameTimes.some((t,i)=>!Number.isFinite(t)||t<0||t>=duration||i>0&&frameTimes[i-1]>=t))return null;
  function frameAt(t){
    let lo=0,hi=frameTimes.length;
    while(lo<hi){
      const mid=Math.floor((lo+hi)/2);
      if(frameTimes[mid]<=t)lo=mid+1;else hi=mid;
    }
    return lo-1;
  }
  let selected=null,anchor=null;
  if(selection){
    const t=selection.seconds,idx=frameAt(t);
    if(!Number.isFinite(t)||t<start||t>=end||idx<0)return null;
    anchor=frameTimes[idx]>=start?frameTimes[idx]:t;
    if(Math.round(anchor*1e6)/1e6>=end)return null;
    selected={...selection,seconds:anchor};
  }
  let times=frameTimes.filter(t=>t>=start && t<end && Math.round(t*1e6)/1e6<end);
  if(anchor!==null&&!times.includes(anchor))times.unshift(anchor);
  if(!times.length)return null;
  const max=Math.min(1800,Math.ceil((end-start)*30-1e-7));
  if(times.length>max){
    const buckets=new Map();
    for(const t of times){
      const bucket=Math.min(max-1,Math.floor((t-start)*30+1e-7));
      if(!buckets.has(bucket)||t===anchor)buckets.set(bucket,t);
    }
    times=[...buckets.values()];
  }
  function decodeSeconds(t){
    let i=frameAt(t);
    // Archived observation seconds are rounded to six decimals.
    if(i+1<frameTimes.length && Math.abs(frameTimes[i+1]-t)<=.000001){i++;t=frameTimes[i];}
    if(i<0)return t;
    // Some video seek implementations round down at a frame boundary. Seek
    // inside this same presentation while keeping the original PTS on the row.
    const next=frameTimes[i+1]??duration;
    return t+Math.min(.002,Math.max(0,next-t)/2);
  }
  return {times,selection:selected,decodeSeconds};
}
