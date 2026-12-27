export const TASK_LABELS = Object.freeze({bodyweight_squat:'自重双脚深蹲',goblet_squat:'哑铃杯式深蹲',lat_pulldown:'高位下拉',treadmill_run:'跑步机跑步',outdoor_run:'户外跑步',other:'其他运动'});
const CAPTURE_GUIDES = {
  bodyweight_squat:{title:'一次录制即可',subtitle:'固定相机，全身与双脚保持入画',icon:'squat',caption:'侧面深蹲示意 · 正面也需拍摄',imageLabel:'侧面深蹲火柴人，屈髋屈膝、双臂前伸',steps:[
    {title:'正面蹲一次',detail:'从站直拍到站起，双肩和鞋尖入镜'},
    {title:'站直后转向侧面',detail:'保持相机水平，拍到脚边地面'},
    {title:'侧面蹲一次',detail:'按平时的节奏下蹲、起身'}]},
  goblet_squat:{title:'一次录制即可',subtitle:'双手持铃，全身与双脚保持入画',icon:'squat',caption:'侧面深蹲示意 · 正面也需拍摄',imageLabel:'侧面深蹲火柴人，屈髋屈膝、双臂前伸',steps:[
    {title:'正面杯式深蹲',detail:'保持姿势 5 秒'},
    {title:'站起转身',detail:'相机保持不动'},
    {title:'侧面杯式深蹲',detail:'保持姿势 5 秒'}]},
  treadmill_run:{title:'跑步机拍摄说明',subtitle:'固定相机，从侧面拍摄，全身与双脚保持入画',icon:'run',caption:'侧面跑步示意',imageLabel:'侧面跑步火柴人，弯臂与前后腿分开',steps:[
    {title:'固定相机',detail:'侧面固定机位'},
    {title:'自然跑动',detail:'全身与双脚入画'},
    {title:'导入视频',detail:'保留连续跑步片段'}]},
  outdoor_run:{title:'户外跑步拍摄说明',subtitle:'固定相机，选择开阔路段，全身与双脚保持入画',icon:'run',caption:'侧面跑过镜头示意',imageLabel:'户外侧面跑步火柴人，弯臂与前后腿分开',steps:[
    {title:'固定相机',detail:'侧面朝向跑道'},
    {title:'跑过镜头',detail:'按自然速度通过'},
    {title:'导入视频',detail:'保留经过镜头片段'}]},
  lat_pulldown:{subtitle:'固定正面或侧面机位，拍清肩、肘、手腕和髋部。',steps:[
    {title:'拍到最高处',detail:'手腕举到最高时也留在画面内'},
    {title:'保留整组',detail:'从第一次下拉前拍到末次回程结束'},
    {title:'减少遮挡',detail:'避开器械立柱挡住同一侧手臂'}]},
  other:{subtitle:'保持目标人物清晰入镜，便于回看骨架和身体角度。',steps:[
    {title:'固定相机',detail:'尽量拍到全身和动作范围'},
    {title:'保留完整动作',detail:'从准备到结束连续拍摄'},
    {title:'框选练习者',detail:'在清楚的一帧框住你要分析的人'}]},
};
export function captureGuide(task){return CAPTURE_GUIDES[task];}
export function analysisRate(config) {
  const fullRate=Math.min(30,config?.source_fps || 30);
  if(config?.analysis_mode!=='quick')return fullRate;
  // Taking an integer stride keeps every quick observation on the precision time grid.
  return fullRate/Math.max(1,Math.min(4,Math.floor(fullRate/7.49)));
}
export function recordedAnalysisRate(config) {
  return config?.analysis_hz ?? analysisRate(config);
}
export function reportSampling(report) {
  const config=report?.config;
  if(!Number.isFinite(config?.source_fps)||config.source_fps<1)return null;
  if(['quick','full'].includes(config.analysis_mode)&&Number.isFinite(config.analysis_hz)){
    const sampling=report.result_lifecycle?.sampling;
    if(sampling?.method==='source_presentation_times_v1')return {hz:config.analysis_hz,mode:config.analysis_mode,sourceClock:true};
    return sampling?.method==='squat_observed_low_v1'
      ? {hz:config.analysis_hz,mode:config.analysis_mode,detailHz:sampling.detail_hz,
         ...(sampling.boundary_frames>0?{boundaryFrames:sampling.boundary_frames}:{})}
      : {hz:config.analysis_hz,mode:config.analysis_mode};
  }
  // Old archives can contain only selected frames. Check the recorded times before labeling their cadence.
  const rows=report.samples||[], configured=Math.min(config.source_fps,30), interval=1/configured;
  let matched=0;
  for(let i=1;i<rows.length;i++){
    const delta=rows[i].source_seconds-rows[i-1].source_seconds;
    if(Math.abs(delta-interval)<Math.max(.001,interval*.02))matched++;
  }
  return matched>=(rows.length-1)*.75 && matched>=2 ? {hz:configured,mode:'legacy'} : null;
}
export function samplingLabel(info) {
  if(info?.sourceClock)return '精细 · 按原片画面时刻采样';
  if(Number.isFinite(info?.detailHz))return '快速 · 基础 '+Number(info.hz.toFixed(2))+' 次/秒 · '+(info.boundaryFrames?'低位和回站':'低位')+'加密至 '+Number(info.detailHz.toFixed(2))+' 次/秒';
  return info ? ({quick:'快速',full:'精细',legacy:'历史采样'}[info.mode])+' · '+Number(info.hz.toFixed(2))+' 次/秒' : '';
}
export function supportsQuickAnalysis(task) {
  return !['outdoor_run','treadmill_run'].includes(task);
}
export function selectedSamplingMode(task,savedMode,preference) {
  if(!supportsQuickAnalysis(task))return 'full';
  return savedMode || preference || 'full';
}
export function motionRunConfig(settings,studioMode,samplingMode,range,selection) {
  const config={...settings,analysis_mode:studioMode==='motion'?samplingMode:'full',analysis_range:range};
  config.analysis_hz=analysisRate(config);
  // The box belongs to the current source and must be chosen again when reopening a saved report.
  delete config.subject_pose_scope;
  delete config.subject_selection;
  delete config.sampling_strategy;
  if(selection){
    config.subject_selection=selection;
    config.subject_mode='foreground_v2';
    if(studioMode==='motion')config.subject_pose_scope='selected_subject_only';
  }
  return config;
}
export function prepareAnalysisDecoder(decoder,slot) {
  const source=slot.video.currentSrc||slot.video.getAttribute('src')||slot.url;
  if(source){decoder.src=source;decoder.load();}
}
// A portable replay has no source video and must never become new inference.
export function freshAnalysisInput(slot){
  if(!slot?.cached||slot.resultOnly||!slot.file||!Number.isFinite(slot.video?.duration)||slot.video.duration<=0||!slot.sourceIdentity?.sha256)return null;
  const saved=slot.report?.config||slot.config||{};
  const config={view:'auto',side:'auto',source_fps:saved.source_fps||30,analysis_mode:saved.analysis_mode||'full',segments:[],subject_mode:'foreground_v2',analysis_range:null};
  if(saved.source_rate_basis)config.source_rate_basis=saved.source_rate_basis;
  config.analysis_hz=analysisRate(config);
  return {config,sourceIdentity:structuredClone(slot.sourceIdentity)};
}
export function sampleTimes(duration, hz, interval=null) {
  if (!Number.isFinite(duration)||duration<.1||duration>60||!Number.isFinite(hz)||hz<1||hz>30) throw Error('视频需在 0.1—60 秒内，采样频率在 1—30 帧/秒内。');
  const start=interval?.start??0,end=interval?.end??duration;
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>duration||end-start<.1)throw Error('分析片段需在当前视频内，且至少0.1秒。');
  // Reports store microseconds. A fractional-rate grid may fall a fraction of
  // a microsecond before EOF and round onto the exclusive end of the clip.
  return Array.from({length:Math.ceil((end-start)*hz-1e-7)},(_,i)=>start+i/hz)
    .filter(t=>t<end&&Math.round(t*1e6)/1e6<end);
}
export function motionSampleTimes(duration, hz, interval, selection) {
  const times=sampleTimes(duration,hz,interval);
  if(!selection)return times;
  const t=selection.seconds;
  const end=interval?.end??duration;
  if(!Number.isFinite(t)||t<(interval?.start??0)||t>=end||Math.round(t*1e6)/1e6>=end)throw Error('框选帧须在分析片段内，请调整片段或重新框选。');
  const nearest=times.reduce((index,value,i)=>Math.abs(value-t)<Math.abs(times[index]-t)?i:index,0);
  if(Math.abs(times[nearest]-t)<.0002||times.length===1800)times[nearest]=t;
  else{
    const following=times.findIndex(value=>value>t);
    times.splice(following===-1?times.length:following,0,t);
  }
  return times;
}

// Expand only the capture schedule. Every added timestamp goes back to the source
// decoder and the pose model through the ordinary /frame path.
export function squatCapturePlan(times,config,duration,selection,standingReference=0){
  const detailHz=Math.min(30,config.source_fps),baseHz=config.analysis_hz;
  if(config.task!=='bodyweight_squat'||config.analysis_mode!=='quick'||!(detailHz>baseHz))return null;
  const detail=motionSampleTimes(duration,detailHz,config.analysis_range,selection);
  const anchor=selection?.seconds;
  const baseCount=times.length;
  let cursor=0,standingHeight=0,lastTrack=null,lastTime=null;
  let boundaryFrames=0;
  const knees=new Map();

  function includeThrough(fromIndex,until){
    const from=times[fromIndex]??-Infinity;
    let position=fromIndex+1,added=0;
    while(cursor<detail.length&&detail[cursor]<=until+.000001){
      const t=detail[cursor++];
      if(t<=from+.000001||times.length===1800)continue;
      // A box can be set between nominal frame times. Preserve the exact anchor
      // and leave a half-frame margin around it when adding new observations.
      if(Number.isFinite(anchor)&&Math.abs(t-anchor)<.5/detailHz)continue;
      while(position<times.length&&times[position]<t-.000001)position++;
      if(position<times.length&&Math.abs(times[position]-t)<=.000001)continue;
      times.splice(position++,0,t);added++;
    }
    return added;
  }
  // The identity scan and its replay must visit exactly the same inputs and IDs
  // up through the box, even when the user picks the person midway through.
  if(Number.isFinite(anchor))includeThrough(-1,anchor);
  return {
    observe(index,row){
      const t=times[index],native=row.squat_observation;
      if(row.track_id!==lastTrack||lastTime===null||t-lastTime>.21){
        standingHeight=0;knees.clear();
      }
      if(index===0&&row.track_id!=null&&!native?.reason&&row.view==='front'&&
         Number.isFinite(standingReference)&&standingReference>0&&standingReference<1){
        standingHeight=standingReference;
      }
      lastTrack=row.track_id;lastTime=t;
      if(native?.reason||row.track_id==null){knees.clear();return 0;}
      const bend=[],heights=[];
      let nearReturn=false;
      for(const [side,hip,ankle] of [['left',11,15],['right',12,16]]){
        const chain=row.side_measurements?.[side];
        const angle=chain?.metrics?.knee_flexion_deg;
        if(!chain?.reason&&Number.isFinite(angle))bend.push(angle);
        // A coarse sample just above the 20-degree return threshold can miss
        // a brief extension. Probe at most once per leg until it bends again.
        // This requests frames only. The original measured-side rules decide.
        if(row.view!=='side'||row.reason||chain?.reason||!Number.isFinite(angle)){
          knees.delete(side);
        }else{
          const previous=knees.get(side);
          let seen=previous?.seen??false;
          if(angle>=40)seen=false;
          if(angle<=20)seen=true;
          // At the very start an opening stance can already be in this band.
          // Otherwise require a continuous approach. The speed cap only
          // bounds the decoding budget, it never grades the movement.
          const approaching=previous&&previous.angle<40&&angle<=previous.angle&&
            previous.angle-angle<=100*(t-previous.time);
          if(!seen&&angle>20&&angle<=25&&(index===0||approaching)){
            nearReturn=true;seen=true;
          }
          knees.set(side,{angle,seen,time:t});
        }
        if(native?.joint_eligibility?.[hip]&&native.joint_eligibility[ankle]){
          const height=native.kpts_xy?.[ankle]?.[1]-native.kpts_xy?.[hip]?.[1];
          if(height>0)heights.push(height);
        }
      }
      const height=heights.length?heights.reduce((a,b)=>a+b,0)/heights.length:null;
      if(height!==null)standingHeight=Math.max(standingHeight,height);
      if(nearReturn){
        const added=includeThrough(index,t+2/baseHz);
        boundaryFrames+=added;
        return added;
      }
      // Either visible knee can call for more images. Frontal knee flexion is
      // foreshortened, so also watch the image-space hip-to-ankle height.
      if(!bend.some(value=>value>=85)&&!(height!==null&&height<=.70*standingHeight))return 0;
      return includeThrough(index,t+1/baseHz);
    },
    receipt(){return {method:'squat_observed_low_v1',base_hz:baseHz,detail_hz:detailHz,
      base_frames:baseCount,additional_planned_frames:times.length-baseCount,
      ...(boundaryFrames?{boundary_frames:boundaryFrames,boundary_method:'observed_extension_v1'}:{})};}
  };
}

export function containedVideoRect(surface, width, height) {
  const scale=Math.min(surface.width/width,surface.height/height);
  const w=width*scale,h=height*scale;
  return {left:surface.left+(surface.width-w)/2,top:surface.top+(surface.height-h)/2,width:w,height:h};
}
export function sampleIndex(samples, time) {
  let lo=0, hi=samples.length-1, found=-1;
  while(lo<=hi){const mid=(lo+hi)>>1;if(samples[mid].source_seconds<=time+.000001){found=mid;lo=mid+1;}else hi=mid-1;}
  return found>=0 && time-samples[found].source_seconds<=.21 ? found : -1;
}
export function comparison(previous, current, confirmed) {
  if (!confirmed) return {error:'请确认两段是同一人的可比较练习，且动作、机位和速度条件一致。'};
  if (!previous||!current||['task','view','side','subject_mode'].some(k=>previous.config[k]!==current.config[k])||previous.analysis_version!==current.analysis_version||previous.reference_library_version!==current.reference_library_version||previous.app_revision!==current.app_revision) return {error:'动作、视角、身体侧或分析版本不同，暂不作数值对比。'};
  const sampling=[previous,current].map(reportSampling);
  if(sampling.every(Boolean)&&sampling[0].hz!==sampling[1].hz)return {error:'两段练习的采样频率不同，请分别查看各自的观测数值。'};
  const finalSides=r=>[...new Set((r.samples||[]).filter(s=>s.view==='side').map(s=>s.body_side))];
  const sides=[finalSides(previous),finalSides(current)];
  if([previous,current].some(r=>r.measurement_consistency?.anatomical_side_verified!==true||r.capture_comparability_verified!==true||r.phase_correspondence_verified!==true)||sides.some(s=>s.length!==1||!['left','right'].includes(s[0]))||sides[0][0]!==sides[1][0])return {error:'最终测量链、实际同侧、机位或阶段对应未确认，暂不计算跨片角差。'};
  return {error:'尚无按阶段配准的比较实现；可并列回看各自测量与节奏，不计算全片角度中位差。'};
}
export function selectedFrameBox(report,index,frame){
  if(!report?.config?.subject_selection||!Number.isInteger(frame?.frame_id))return null;
  const owner=report.foreground_subject, rows=owner?.samples;
  if(!Array.isArray(rows))return null;
  const at=rows[index];
  const status=at?.frame_id===frame.frame_id?at:rows.find(s=>s?.frame_id===frame.frame_id);
  const box=status?.box;
  if(!Number.isInteger(owner?.track_id)||owner.track_id<=0||status?.status!=='locked'||
     status.track_id!==owner.track_id||(frame.track_id!=null && frame.track_id!==owner.track_id)||
     status.source_seconds!==frame?.source_seconds||!Array.isArray(box)||box.length!==4||
     !box.every(n=>Number.isFinite(n)&&n>=0&&n<=1)||box[0]>=box[2]||box[1]>=box[3])return null;
  return box;
}

export function clock(seconds) {return `${String(Math.floor(seconds/60)).padStart(2,'0')}:${(seconds%60).toFixed(2).padStart(5,'0')}`;}
export function stepTime(time,delta,duration){return Math.round(Math.max(0,Math.min(duration,time+delta))*1000000)/1000000;}
export function validateSegments(input,duration){
  const segments=input.map(s=>({view:s.view,start:Number(s.start),end:Number(s.end)})).sort((a,b)=>a.start-b.start);
  if(input.some(s=>s.start===''||s.end==='')||segments.some(s=>!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start<0||s.start>=s.end||s.end>duration)||segments[0].end>segments[1].start)throw Error('请填写正面、侧面的起止时间，两个片段不能重叠或超出视频。');
  return segments;
}
export function resolveFrameSamples(frames,report){
  const samples=new Map(report.samples.map(sample=>[sample.frame_id,sample]));
  for(const frame of frames){const sample=samples.get(frame.sample.frame_id),key=sample.view==='front'?'front':sample.body_side;
    frame.sample={...sample,angle_geometry:frame.angleCandidates?.[key]||{}};delete frame.angleCandidates;}
}
export function measurementValue(sample,key){
  const show=n=>Number.isFinite(n)?`${n.toFixed(1)}°`:'—';
  if(sample?.side_selection_state==='pending')return ['left','right'].map((side,i)=>`${i?'右':'左'}标记 ${show(sample.side_measurements?.[side]?.metrics?.[key])}`).join('\n');
  return show(sample?.metrics?.[key]);
}
export function measurementStatus(sample){
  if(!sample)return '二维画面测量 · 缺测保留为空';
  if(sample.side_selection_state==='pending')return '处理中：两侧分别显示，完成后统一选侧；左右为模型标记。';
  if(sample.view==='side'&&sample.body_side)return `最终测量：${sample.body_side==='left'?'左':'右'}侧标记；角标、曲线与报告使用相同结果。`;
  return '当前视角的二维测量；未确认处保留为空。';
}
export function motionRuntimeCompatible(runtime,status){
  return runtime?.current===true&&runtime.app_revision===runtime.disk_revision&&
    runtime.app_revision===status?.app_revision&&runtime.default_subject_mode==='foreground_v2'&&
    runtime.subject_only_output===true&&status.model_version?.motion_analysis?.foreground_subject_default==='foreground_v2'&&
    status.model_version.motion_analysis.profile_head_arms_default===true;
}
// Presentation cadence only. Missing/changed qualifications and paused seeks
// bypass the interval; this never filters, averages or edits measurements.
export function shouldRefreshMeasurements({now,last,interval=100,playing=false,force=false,statusChanged=false,testing=false}){
  return force||!playing||testing||statusChanged||now-last>=interval;
}
