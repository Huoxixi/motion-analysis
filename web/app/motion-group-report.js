import {actionEvidence, lowPositions} from './motion-analysis-state.js';
import {priorityIndex, quickFinding, viewLabel} from './motion-quick-state.js';
import {TASK_LABELS,recordedAnalysisRate,reportSampling,samplingLabel} from './motion-state.js';
import {wristReturnEvidence} from './motion-review.js';

const KNEE = ['knee_flexion_deg', '膝屈曲'];
const TRUNK = ['trunk_tilt_deg', '躯干倾斜'];
const ELBOW = ['elbow_internal_deg', '肘内角'];
const FLEXION = ['elbow_flexion_deg', '肘屈曲'];
const REACH = ['wrist_torso_height_pct', '腕相对肩高度'];
const KNEE_INTERNAL = ['knee_internal_deg', '膝内角'];
const HIP = ['hip_internal_deg', '髋内角'];
const SHANK = ['shank_tilt_deg', '小腿倾斜'];
const SHOULDER = ['shoulder_tilt_deg', '肩线倾斜'];
const HIP_HEIGHT = ['hip_height_image','髋部投影高度'];
const timeOf = row => row.source_seconds;
const seconds = n => `${n.toFixed(2)} 秒`;
const degrees = n => `${n.toFixed(1)}°`;
const graphValue = (n,g) => `${n.toFixed(g.unit==='倍'?2:1)}${g.unit||'°'}`;
const validTrack = s => Number.isInteger(s.track_id) && s.track_id > 0;

export function groupTrace(samples, key, maxGap) {
  const runs = [];
  let current = [];
  for (const row of samples) {
    const value = row?.metrics?.[key];
    const previous = current.at(-1);
    if (!Number.isFinite(value)) { current = []; continue; }
    if (!previous || timeOf(row) - timeOf(previous.row) > maxGap) {
      current = [];
      runs.push(current);
    }
    current.push({row, value});
  }
  return runs;
}

export function motionTimeline(report) {
  const rows=report.samples||[], config=report.config;
  if (!rows.length) return [];
  const interval=1/recordedAnalysisRate(config);
  const last=timeOf(rows.at(-1)), limit=config.analysis_range?.end??config.duration_seconds??last+interval;
  const end=Math.max(last+1e-6,Math.min(limit,report.result_lifecycle?.status==='completed'?limit:last+interval));
  const start=Math.min(config.analysis_range?.start??0,timeOf(rows[0]));
  const spans=[];
  function append(view, track, a, b, row=null) {
    if(b<=a)return;
    const prev=spans.at(-1);
    if(prev?.view===view&&prev.track===track&&Math.abs(prev.end-a)<1e-6){prev.end=b;if(row)prev.rows.push(row);}
    else spans.push({view,track,start:a,end:b,rows:row?[row]:[]});
  }
  append('unknown',null,start,timeOf(rows[0]));
  rows.forEach((row,i)=>{
    const t=timeOf(row),next=i+1<rows.length?timeOf(rows[i+1]):end;
    // Keep real missing intervals visible and never merge a different subject with a known span.
    const stop=next-t>interval*1.75?Math.min(next,t+interval):next;
    const known=validTrack(row)&&['front','side'].includes(row.view)&&!row.reason;
    const view=known?row.view:row.view==='turn'&&validTrack(row)?'turn':'unknown';
    append(view,view==='unknown'?null:row.track_id,t,stop,row);
    append('unknown',null,stop,next);
  });
  return spans;
}

export function motionGroups(report, assessment = report.squat_assessment, segment = null, positions = null) {
  const rows = segment?.rows ?? report.samples ?? [];
  const task = report.config.task;
  const pulldown=task==='lat_pulldown';
  const fps = recordedAnalysisRate(report.config);
  positions ??= task === 'bodyweight_squat' ? lowPositions({...report, squat_assessment: assessment}) : [];
  const windows = new Map((assessment?.low_windows || []).map(w => [w.id, w]));
  const evaluations = new Map((assessment?.practice_evaluation?.results || []).map(e => [e.window_id, e]));
  const measured = new Map((assessment?.observations || []).map(row=>[row.frame_id,row]));
  const positionsById = new Map(positions.map(p => {
    const e = evaluations.get(p.id);
    if (e?.frame_id === p.frame_id && e.time === p.time && e.view === p.view) p.evaluation = e;
    return [p.frame_id, p];
  }));
  const groups = new Map();
  for (const row of rows) {
    if (row.reason || !validTrack(row) || !['front', 'side'].includes(row.view)) continue;
    for (const side of row.view === 'front' && !pulldown ? [null] : ['left','right']) {
      let observation = row;
      if (side && side !== (row.body_side || report.config.side)) {
        const other = row.side_measurements?.[side];
        if (!other?.metrics || other.reason || other.track_id !== row.track_id || !Object.keys(other.metrics).length) continue;
        const metrics=row.view==='front'?{...row.metrics,...Object.fromEntries([REACH,FLEXION,ELBOW].flatMap(([key])=>Number.isFinite(other.metrics[key])?[[key,other.metrics[key]]]:[]))}:other.metrics;
        observation = {...row, body_side:side, metrics};
      }
      const extra=measured.get(row.frame_id);
      if(extra&&!extra.reason&&extra.view===row.view&&extra.track_id===row.track_id&&extra.source_seconds===timeOf(row)){
        const values={...extra.values};
        if(Number.isFinite(values[HIP_HEIGHT[0]])){
          if(side&&side!==extra.body_side)delete values[HIP_HEIGHT[0]];
          else values[HIP_HEIGHT[0]]*=100;
        }
        observation={...observation,metrics:{...observation.metrics,...values}};
      }
      const key = `${row.track_id}/${row.view}/${side || ''}`;
      if (!groups.has(key)) groups.set(key, {key, view: row.view, side, track: row.track_id, selected: new Map()});
      groups.get(key).selected.set(row.frame_id, observation);
    }
  }
  if (!groups.size) {
    const selected = new Map(rows.filter(validTrack).map(row => [row.frame_id, row]));
    groups.set('observed', {key: 'observed', view: null, selected});
  }
  return [...groups.values()].map(group => {
    const {selected, view, side} = group;
    const observations = [...selected.values()];
    const scope = rows.map(row => selected.get(row.frame_id) || null);
    const body=[KNEE,TRUNK,KNEE_INTERNAL,HIP,SHANK,ELBOW];
    const definitions = !view ? [] : pulldown ? [REACH,FLEXION,...(view==='front'?[SHOULDER,ELBOW]:body)] :
      view==='front'?(task==='bodyweight_squat'?[HIP_HEIGHT,SHOULDER]:[SHOULDER]):task.endsWith('squat')||task.endsWith('_run')?body:[ELBOW,TRUNK,KNEE,KNEE_INTERNAL,HIP,SHANK];
    const known=new Set(definitions.map(([key])=>key));
    const registered={...report.metric_definitions,...assessment?.definitions};
    const imported=Object.entries(registered).filter(([key,d])=>!known.has(key)&&['度','倍','画面高'].includes(d?.unit)).map(([key,d])=>[key,d.label||key]);
    const graphs = [...definitions,...(view?imported:[])].map(([key, label]) => ({key, label,
      unit:[REACH[0],HIP_HEIGHT[0]].includes(key)?'%':registered[key]?.unit==='倍'?'倍':'°',
      runs:groupTrace(scope,key,Math.min(.21,1.75/fps))})).filter(g=>g.runs.length);
    const actions = [];
    for (const row of observations) {
      const pose = positionsById.get(row.frame_id);
      if (!pose || pose.view !== view) continue;
      const action = side ? actionEvidence({...windows.get(pose.id), body_side: side}, row, rows) : pose.action;
      const points = action.points.map(p => selected.get(p.frame_id));
      const complete = !!side && action.complete && points.length === 3 && points.every(Boolean);
      actions.push({row, pose, start: complete ? points[0] : null, end: complete ? points[2] : null, complete});
    }
    if (task === 'bodyweight_squat' && view === 'front') {
      for (const event of assessment?.front_projection_cycles?.events || []) {
        if (event.track_id !== group.track || event.view !== 'front') continue;
        const [start,row,end]=[event.start_frame_id,event.peak_frame_id,event.end_frame_id].map(id=>selected.get(id));
        if (!start || !row || !end || timeOf(start)!==event.start || timeOf(row)!==event.peak || timeOf(end)!==event.end) continue;
        if (!(event.start < event.peak && event.peak < event.end)) continue;
        const span=rows.filter(sample=>timeOf(sample)>=event.start&&timeOf(sample)<=event.end);
        if (span.some((sample,i)=>!selected.has(sample.frame_id)||(i&&timeOf(sample)-timeOf(span[i-1])>.2))) continue;
        const previous=actions.find(action=>action.row.frame_id===row.frame_id);
        if (previous) Object.assign(previous,{start,end,event,complete:true});
        else actions.push({start,row,end,event,complete:true});
      }
      actions.sort((a,b)=>timeOf(a.row)-timeOf(b.row));
    }
    // Earlier recordings stored complete squat candidates separately from low-position
    // observations. Recover their original timeline and original measured leg only.
    if (task === 'bodyweight_squat' && view === 'side') {
      const times = new Map(rows.map((r,i)=>[timeOf(r),i]));
      for (const event of report.events || []) {
        if (event.kind!=='squat_cycle_candidate') continue;
        const [a,b,c]=[event.start,event.peak,event.end].map(t=>times.get(t));
        if (!(a<b && b<c)) continue;
        const partitioned = (assessment?.low_windows || []).filter(w=>w.height_partition && w.view==='side' &&
          w.track_id===group.track && event.start<w.anchor_seconds && w.anchor_seconds<event.end);
        if (partitioned.length>1) continue;
        if (actions.some(rep=>rep.complete && timeOf(rep.start)<event.end && timeOf(rep.end)>event.start)) continue;
        const segment=rows.slice(a,c+1);
        if (!segment.every((r,i)=>r.view==='side' && !r.reason && r.track_id===group.track &&
          (r.body_side||report.config.side)===side && Number.isFinite(r.metrics?.knee_flexion_deg) &&
          (!i || (timeOf(r)>timeOf(segment[i-1]) && timeOf(r)-timeOf(segment[i-1])<=1.75/fps)))) continue;
        actions.push({start:rows[a],row:rows[b],end:rows[c],event,complete:true});
      }
      actions.sort((a,b)=>timeOf(a.row)-timeOf(b.row));
    }
    if (task === 'goblet_squat' && view === 'side') {
      const byTime = new Map(observations.map(row => [timeOf(row), row]));
      for (const cycle of report.action_summary?.cycles || []) {
        const [start, row, end] = [cycle.start, cycle.peak, cycle.end].map(t => byTime.get(t));
        if (start && row && end) actions.push({row, start, end, complete: true});
      }
    }
    if(pulldown){
      for(const e of report.events||[]){
        if(e.kind!=='lat_pulldown_rep_candidate'||e.view!==view||e.side!==side||e.track_id!==group.track)continue;
        const [start,row,end]=[e.start_frame_id,e.peak_frame_id,e.end_frame_id].map(id=>selected.get(id));
        if(start&&row&&end&&timeOf(start)===e.start&&timeOf(row)===e.peak&&timeOf(end)===e.end)actions.push({start,row,end,event:e,complete:e.status!=='incomplete'});
      }
    }
    const complete = actions.filter(action => action.complete);
    complete.forEach((action, i) => { action.number = action.event?.number??i+1; });
    const first = complete[0], last = complete.at(-1);
    const formatLow = action => action.complete ? `第 ${action.number} 次 · ${pulldown?'下拉末端':'低位'}` : '观测片段 · 转折处';
    const frontTravel=task==='bodyweight_squat'&&view==='front';
    const keyframes = first ? [[pulldown?'起点':frontTravel?'下蹲前':'起始站姿', first.start], [formatLow(first), first.row], first === last ? [pulldown?'回程结束':frontTravel?'回到高位':'回到站姿', first.end] : [formatLow(last), last.row]] :
      [['片段起始', observations[0]], actions.length ? [formatLow(actions[0]), actions[0].row] : ['片段中段', observations[Math.floor(observations.length / 2)]], ['片段末段', observations.at(-1)]];
    const unique = new Set();
    const frames = keyframes.filter(([, row]) => row && !unique.has(row.frame_id) && unique.add(row.frame_id));
    const candidates = actions.filter(a => a.pose?.evaluation && (!side || a.pose.evaluation.reference_leg === side));
    const pose = candidates[priorityIndex(candidates.map(a => a.pose))]?.pose;
    const reading = pose ? quickFinding(pose) : null;
    const evidence = reading && observations.find(row => timeOf(row) === reading.time);
    const comparison = first && last !== first && !rows.some(row => timeOf(row) > timeOf(first.row) && timeOf(row) < timeOf(last.row) && validTrack(row) &&
      (row.track_id!==group.track || (row.view && row.view!==view)))
      ? graphs.slice(0,2).flatMap(graph => {
        const {key,label}=graph;
        const a = first.row.metrics?.[key], b = last.row.metrics?.[key];
        return Number.isFinite(a) && Number.isFinite(b) ? [`${label} ${graphValue(a,graph)} → ${graphValue(b,graph)}`] : [];
      }) : [];
    const markers = actions.map(a => ({row: a.row, label: a.complete ? String(a.number) : '片段'}));
    const tempo=complete.map(a=>({start:timeOf(a.start),peak:timeOf(a.row),end:timeOf(a.end),row:a.row,number:a.number,event:a.event}));
    const originalSides=new Map(rows.map(row=>[timeOf(row),row.body_side||report.config.side]));
    const alternations=(report.events||[]).filter(e=>e.kind==='ankle_alternation_candidate'&&view==='side'&&originalSides.get(e.time)===side&&e.time>=timeOf(observations[0]||{})&&e.time<=timeOf(observations.at(-1)||{}));
    const alternateTempo=alternations.flatMap((e,i)=>i&&Number.isFinite(e.interval_seconds)?[{time:e.time,value:e.interval_seconds}]:[]);
    return {...group, frames, graphs, complete, actions, markers, comparison, tempo, alternateTempo, advice: evidence ? {...reading, row: evidence} : null,
      label: view ? `${viewLabel(view)}${side ? ` · ${side === 'left' ? '左' : '右'}侧标记` : ''}` : '骨架回看',
      start: segment?.start??timeOf(observations[0] || rows[0] || {source_seconds: 0}),
      end: segment?.end??timeOf(observations.at(-1) || rows.at(-1) || {source_seconds: 0}), sampleCount: observations.length};
  }).sort((a, b) => b.complete.length - a.complete.length || Number(b.view === 'side') - Number(a.view === 'side') || Number(!!b.advice)-Number(!!a.advice) || b.sampleCount - a.sampleCount);
}

export function focusMotionGroup(group, range) {
  const {start,end,peak}=range;
  const selected=new Map([...group.selected].filter(([,row])=>timeOf(row)>=start&&timeOf(row)<=end));
  const rows=[...selected.values()];
  const graphs=group.graphs.map(g=>({...g,runs:g.runs.map(run=>run.filter(p=>selected.has(p.row.frame_id))).filter(run=>run.length)}));
  const middle=rows.find(row=>timeOf(row)===peak)||rows[Math.floor(rows.length/2)];
  const values=[['起点',rows[0]],[peak===undefined?'中段':'转折处',middle],['终点',rows.at(-1)]];
  const frames=values.filter(([,row],i)=>row&&values.findIndex(([,candidate])=>candidate===row)===i);
  return {...group,start,end,selected,graphs:graphs.filter(g=>g.runs.length),frames,
    markers:group.markers.filter(m=>selected.has(m.row.frame_id)),comparison:[],
    tempo:group.tempo.filter(p=>p.start>=start&&p.end<=end),alternateTempo:group.alternateTempo.filter(p=>p.time>=start&&p.time<=end),sampleCount:rows.length,
    advice:group.advice&&selected.has(group.advice.row.frame_id)?group.advice:null};
}

function plot(canvas, graph, group, cursor, palette) {
  const ctx = canvas.getContext('2d'), width = canvas.clientWidth, height = canvas.clientHeight;
  if (width < 120 || height < 80) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * ratio);canvas.height = Math.round(height * ratio);
  ctx.scale(ratio, ratio);
  const left = 46, top = 27, right = width - 21, bottom = height - 28;
  const observations = graph.runs.flat();
  const low = Math.min(...observations.map(p => p.value)), high = Math.max(...observations.map(p => p.value));
  const isTempo=graph.unit==='秒', unit=graph.unit||'°';
  const step = isTempo||unit==='倍'?Math.max(.1,Math.ceil((high-low)*5)/10):Math.max(1,Math.ceil((high-low)/12)*3);
  const lowTick=Math.floor(low/step)*step-step;
  const min=low<0?lowTick:Math.max(0,lowTick), max=Math.ceil(high/step)*step+step;
  const X = t => left + (t - group.start) / Math.max(.000001, group.end - group.start) * (right-left);
  const Y = n => bottom - (n - min) / (max - min) * (bottom-top);
  ctx.font='12px "Segoe UI", "Microsoft YaHei", sans-serif';ctx.fillStyle=palette.text;ctx.textBaseline='middle';
  for (let i=0;i<=4;i++) {
    const value = min + (max-min)*i/4, y = Y(value);
    ctx.strokeStyle=palette.line;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();
    ctx.textAlign='right';ctx.fillText(`${Number(value.toFixed(isTempo?2:1))}${unit}`,left-7,y);
  }
  ctx.fillStyle=palette.text;
  for (let i=0;i<=4;i++) {
    const time=group.start+(group.end-group.start)*i/4;
    ctx.textAlign=i===0?'left':i===4?'right':'center';ctx.fillText(`${time.toFixed(1)} 秒`,X(time),height-10);
  }
  const ink=graph.key===TRUNK[0]?palette.secondary:palette.primary;
  ctx.strokeStyle=ctx.fillStyle=ink;ctx.lineWidth=2;
  for (const [index,run] of graph.runs.entries()) {
    ctx.strokeStyle=ctx.fillStyle=graph.alternateColors && index % 2 ? palette.secondary : ink;
    ctx.beginPath();
    if (run.length === 1) { ctx.arc(X(timeOf(run[0].row)),Y(run[0].value),2.5,0,Math.PI*2);ctx.fill();continue; }
    run.forEach(({row,value},i)=>i ? ctx.lineTo(X(timeOf(row)),Y(value)) : ctx.moveTo(X(timeOf(row)),Y(value)));
    ctx.stroke();
  }
  if (cursor && timeOf(cursor)>=group.start && timeOf(cursor)<=group.end) {
    const x=X(timeOf(cursor));ctx.strokeStyle=palette.text;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,top-6);ctx.lineTo(x,bottom);ctx.stroke();
  }
  ctx.textAlign='center';ctx.font='600 12px "Segoe UI", "Microsoft YaHei", sans-serif';
  let lastLabel=-100;
  for (const {row,label} of isTempo?[]:group.markers) {
    const value=row.metrics?.[graph.key];if (!Number.isFinite(value)) continue;
    const x=X(timeOf(row)), y=Y(value);
    ctx.beginPath();ctx.arc(x,y,3,0,Math.PI*2);ctx.fill();
    if (x-lastLabel>30) {ctx.fillText(label,x,y-11);lastLabel=x;}
  }
  return {left,right};
}

const SPAN_LABELS={front:'正面',side:'侧面',turn:'转身',unknown:'待确认'};
const spanTime=span=>span.start.toFixed(2)+'–'+span.end.toFixed(2)+' 秒';
const nearest=(rows,time)=>rows.reduce((best,row)=>!best||Math.abs(timeOf(row)-time)<Math.abs(timeOf(best)-time)?row:best,null);

export function createMotionGroupReport({workspace, player, active, bitmap, overlayBlob, openVideo, playClip}) {
  const panel=document.createElement('aside');panel.className='motion-group-report';panel.id='motion-group-report';
  panel.setAttribute('aria-labelledby','motion-group-title');panel.hidden=true;
  panel.innerHTML=`<header class="motion-group-head"><h2 id="motion-group-title">运动复盘</h2><p data-field="context"></p></header>
    <nav class="motion-group-spans" aria-label="按原视频时间查看片段"></nav>
    <section class="motion-group-detail" aria-label="当前片段结果">
      <div class="motion-group-filter"><h3 data-field="summary"></h3><label>测量侧 <select data-field="scope"></select></label></div>
      <div class="motion-repetition-select" data-field="reps"></div>
      <div class="motion-group-frames" data-field="frames"></div>
      <section class="motion-group-note" data-field="insight" aria-label="本段观察和练习建议"></section>
    </section>
    <details data-field="measurement-details" hidden><summary>分析信息</summary><p></p></details>`;
  const timeline=document.createElement('section');timeline.className='motion-overview';timeline.hidden=true;
  timeline.innerHTML=`<div class="motion-overview-heading"><h3>分析时间线</h3><output aria-label="当前读数"></output></div>
    <div class="motion-overview-lane" aria-label="全片视角分段"></div>
    <div class="motion-overview-actions" aria-label="当前片段动作"></div>
    <dl class="motion-overview-metrics" aria-label="本段各项运动指标"></dl>
    <div class="motion-overview-charts" aria-label="当前片段的角度和节奏"></div>`;
  workspace.append(panel);
  player.append(timeline);
  const field=name=>panel.querySelector('[data-field="'+name+'"]');
  const scope=field('scope'),thumbs=field('frames'),insight=field('insight'),nav=panel.querySelector('nav');
  const charts=timeline.querySelector('.motion-overview-charts'), readout=timeline.querySelector('output');
  const lane=timeline.querySelector('.motion-overview-lane'), actions=timeline.querySelector('.motion-overview-actions');
  const metrics=timeline.querySelector('.motion-overview-metrics'), repControls=field('reps');
  let slot=null,report=null,assessment=null,spans=[],span=null,group=null,groups=[],positions=[],cursor=null;
  let plots=[],shown=[],generation=0,lastTime=-Infinity,requested=null,seeking=false;
  let focal=null,manualStart=null,metricCells=[];
  function el(tag,text,parent) {const node=document.createElement(tag);if(text)node.textContent=text;parent?.append(node);return node;}
  function button(text,parent,onClick){const b=el('button',text,parent);b.type='button';b.onclick=onClick;return b;}
  const savePulldown=button('导出下拉复盘',panel.querySelector('header'),()=>document.getElementById('save-readable')?.click());
  savePulldown.hidden=true;
  function chartPalette(){
    const style=getComputedStyle(timeline);
    const color=key=>style.getPropertyValue(key).trim();
    return {text:color('--secondary'),line:color('--separator'),primary:color('--tint'),secondary:color('--aux')};
  }
  let palette=chartPalette();
  function redraw(){for(const item of plots)item.bounds=plot(item.canvas,item.graph,group,cursor,palette);}
  function refreshPalette(){palette=chartPalette();redraw();}
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change',refreshPalette);
  document.addEventListener('studio-appearance',refreshPalette);
  new ResizeObserver(redraw).observe(charts);

  function setCursor(time) {
    cursor={source_seconds:time};
    const row=nearest(span.rows,time), fps=recordedAnalysisRate(report.config);
    const sample=row&&Math.abs(time-timeOf(row))<=Math.min(.21,.55/fps)?group.selected.get(row.frame_id):null;
    readout.textContent=seconds(time);
    for(const [metric,read] of metricCells){
      const value=sample?.metrics?.[metric.key];
      read.textContent=Number.isFinite(value)?graphValue(value,metric):'—';
    }
    const a=spans[0].start,b=spans.at(-1).end;
    lane.style.setProperty('--playhead',Math.max(0,Math.min(100,100*(time-a)/(b-a)))+'%');
    redraw();
  }

  async function jump(time) {
    if(active()!==slot||slot.report!==report)return;
    requested={time,slot,report};setCursor(time);
    if(seeking)return;
    seeking=true;
    try{
      while(requested){
        const ticket=requested;
        if(active()===ticket.slot&&ticket.slot.report===ticket.report)await openVideo(ticket.time);
        if(requested===ticket)requested=null;
      }
    }finally{seeking=false;}
  }

  async function thumbnail(frame, canvas, label, ticket) {
    let picture;
    try {
      if (frame && (frame.verified_overlay || frame.source instanceof Blob) && frame.png) {
        try {picture=await createImageBitmap(await overlayBlob(frame,slot));}
        catch { /* Historical results may lack a verified source frame. */ }
      }
      const overlay=!!picture;
      if (!picture && frame?.jpeg) picture=await bitmap(frame.jpeg);
      if (ticket!==generation) return;
      if (!picture) throw Error('frame_unavailable');
      canvas.width=picture.width;canvas.height=picture.height;
      canvas.getContext('2d').drawImage(picture,0,0);
      label.textContent=overlay?'原片＋骨架':'纯骨架';
    } catch { if (ticket===generation) {canvas.hidden=true;label.textContent='同帧画面暂不可用';} }
    finally {picture?.close();}
  }

  function addPlot(graph, heading, parent=charts) {
    const section=el('section',null,parent), header=el('header',null,section);
    heading(header);
    const canvas=el('canvas',null,section);canvas.setAttribute('aria-label',graph.label+'随源时间变化');canvas.setAttribute('role','img');
    const item={canvas,graph,bounds:null};plots.push(item);
    canvas.onclick=event=>{
      const b=item.bounds;if(!b)return;
      const x=event.clientX-canvas.getBoundingClientRect().left;
      const time=group.start+Math.max(0,Math.min(1,(x-b.left)/(b.right-b.left)))*(group.end-group.start);
      const row=nearest(span.rows.filter(row=>timeOf(row)>=group.start&&timeOf(row)<=group.end),time);
      jump(row?timeOf(row):time);
    };
  }

  function focusRange(base,range,time=range?.start){
    focal=range;manualStart=null;render(base);if(Number.isFinite(time))jump(time);
  }

  function renderRepControls(base){
    repControls.replaceChildren();
    const reps=base.actions.filter(a=>a.start&&a.end&&timeOf(a.start)<timeOf(a.end));
    if(reps.length){
      const label=el('label','动作',repControls), picker=el('select',null,label);
      el('option','整段',picker).value='';
      const byStatus={full:'长行程',short:'短行程',incomplete:'边界待确认'};
      for(const [i,rep] of reps.entries()){
        const title=rep.complete?'第 '+rep.number+' 次':'未完整片段';
        const status=byStatus[rep.event?.status];
        el('option',title+(status?' · '+status:''),picker).value=String(i);
        if(focal?.action===rep)picker.value=String(i);
      }
      picker.onchange=()=>{
        const rep=picker.value===''?null:reps[Number(picker.value)];
        focusRange(base,rep?{start:timeOf(rep.start),peak:timeOf(rep.row),end:timeOf(rep.end),action:rep,
          label:rep.complete?'第 '+rep.number+' 次':'未完整片段'}:null);
        repControls.querySelector('select')?.focus();
      };
    }
    if(focal){
      button('播放这段',repControls,()=>playClip(focal.start,focal.end));
      button('看整段',repControls,()=>focusRange(base,null));
    }else if(span.rows.length>1){
      const mark=button(manualStart===null?'标记动作起点':'标记动作终点',repControls,()=>{
        const point=nearest(span.rows,cursor?.source_seconds??span.start);
        if(!point)return;
        if(manualStart===null){
          manualStart=timeOf(point);
          renderRepControls(base);
          repControls.querySelector('[data-mark-boundary]')?.focus();
          return;
        }
        if(timeOf(point)<=manualStart){manualStatus.textContent='请把播放头移到起点之后。';return;}
        focusRange(base,{start:manualStart,end:timeOf(point),label:'手动选段'});
      });
      mark.dataset.markBoundary='';
      const manualStatus=el('small',manualStart!==null?'起点 '+seconds(manualStart)+'，拖动播放头后标记终点。':'',repControls);
      manualStatus.setAttribute('role','status');
      if(manualStart!==null){button('取消标记',repControls,()=>{manualStart=null;renderRepControls(base);});mark.setAttribute('aria-label','把当前视频时刻设为动作终点');}
    }
  }

  function pulldownNotes(base){
    const event=focal?.action?.event;
    if(event){
      el('h4','这一回的行程',insight);
      el('p',`腕部下移 ${event.wrist_travel_pct.toFixed(1)}% 躯干长，肘屈曲增加 ${degrees(event.elbow_flexion_change_deg)}。`,insight);
      if(event.missing_boundary)el('p',(event.missing_boundary==='start'?'下拉起点':'回程终点')+'待确认。',insight);
      return;
    }
    const best=base.complete.reduce((a,b)=>!a||b.event.wrist_travel_pct>a.event.wrist_travel_pct?b:a,null);
    if(!best){
      el('p',base.actions.length?'这一段的起点或回程终点待确认，可标记片段回看。':'可将肩、肘、手腕和髋部放进同一机位画面，以便识别往返。',insight);
      return;
    }
    el('h4','本段行程最大 · 第 '+best.number+' 次',insight);
    el('p',`腕部下移 ${best.event.wrist_travel_pct.toFixed(1)}% 躯干长，下拉 ${seconds(best.event.pull_seconds)}，回程 ${seconds(best.event.return_seconds)}。`,insight);
    button('看第 '+best.number+' 次',insight,()=>focusRange(base,{start:timeOf(best.start),peak:timeOf(best.row),end:timeOf(best.end),action:best,label:'第 '+best.number+' 次'}));
    const short=base.complete.reduce((a,b)=>!a||b.event.wrist_travel_pct<a.event.wrist_travel_pct?b:a,null);
    if(best.event.wrist_travel_pct-short.event.wrist_travel_pct>=15){
      const height=row=>row.metrics[REACH[0]];
      const startGap=height(best.start)-height(short.start), endGap=height(short.row)-height(best.row);
      if(Number.isFinite(startGap)&&Number.isFinite(endGap)){
        const endpoint=startGap>=endGap?'起点':'下拉末端', difference=Math.max(startGap,endGap);
        const cue=endpoint==='起点'?'回到相近的起点再开始下一次。':'下拉到相近的末端位置再回程。';
        el('h4','下一遍怎么做',insight);
        el('p',`第 ${short.number} 次的${endpoint}手腕比第 ${best.number} 次${endpoint==='起点'?'低':'高'} ${difference.toFixed(1)} 个百分点（按躯干长）。如果目标是每次幅度一致，可对照第 ${best.number} 次，${cue}`,insight);
        button('回看第 '+short.number+' 次'+endpoint,insight,()=>{
          focusRange(base,{start:timeOf(short.start),peak:timeOf(short.row),end:timeOf(short.end),action:short,label:'第 '+short.number+' 次'},
            timeOf(endpoint==='起点'?short.start:short.row));
        });
      }
    }
  }

  function render(next, firstKey) {
    group=focal?focusMotionGroup(next,focal):next;const ticket=++generation;
    const [primary,secondary]=group.graphs;
    shown=[group.graphs.find(g=>g.key===firstKey)||primary,secondary].filter(Boolean);
    const images=new Map(slot.frames.map(f=>[f.sample.frame_id,f]));
    const squat=report.config.task.endsWith('squat'),pulldown=report.config.task==='lat_pulldown',partial=next.actions.length-next.complete.length;
    const full=next.complete.filter(a=>a.event?.status==='full').length;
    const short=next.complete.filter(a=>a.event?.status==='short').length;
    const spanLabel=SPAN_LABELS[span.view]+' · '+spanTime(span);
    const summary=pulldown&&next.actions.length?[full?full+' 次长行程':'',short?short+' 次短行程':'',partial?partial+' 段边界待确认':''].filter(Boolean).join(' · '):
      squat&&group.view==='side'?[group.complete.length?group.complete.length+' 次完整深蹲候选':'完整次数待确认',partial?partial+' 段低位观测':''].filter(Boolean).join(' · '):
      report.config.task==='bodyweight_squat'&&group.view==='front'?[group.complete.length?'正面上下往返 '+group.complete.length+' 次':'正面',partial?partial+' 个低位待确认':'',group.complete.length?'':'完整次数待确认'].filter(Boolean).join(' · '):
      spanLabel;
    const measuredSide=group.view==='side'&&group.side?(group.side==='left'?'左侧':'右侧'):'';
    const summaryText=focal?focal.label+' · '+spanTime(focal):summary;
    field('summary').textContent=[summaryText,measuredSide].filter(Boolean).join(' · ');
    // Multiple spans already label the active range in the selector. When the
    // whole clip has an unknown view the note beneath its frames explains why.
    field('summary').hidden=!focal && !measuredSide && summary===spanLabel && (spans.length>1 || span.view==='unknown');
    field('summary').parentElement.hidden=field('summary').hidden && scope.parentElement.hidden;
    thumbs.replaceChildren();charts.replaceChildren();actions.replaceChildren();insight.replaceChildren();metrics.replaceChildren();plots=[];
    metricCells=group.graphs.map(metric=>{
      const block=el('div',null,metrics);el('dt',metric.label,block);
      const values=metric.runs.flat().map(p=>p.value), lo=Math.min(...values),hi=Math.max(...values);
      const read=el('dd','—',block);read.title='选段观察范围 '+graphValue(lo,metric)+'–'+graphValue(hi,metric);
      return [metric,read];
    });
    renderRepControls(next);
    for(const [title,row] of group.frames){
      const card=button('',thumbs,()=>jump(timeOf(row)));
      const canvas=el('canvas',null,card);canvas.setAttribute('aria-hidden','true');
      el('strong',title,card);
      el('small',seconds(timeOf(row)),card);const label=el('small','读取同帧画面…',card);
      const values=shown.flatMap(g=>Number.isFinite(row.metrics?.[g.key])?[g.label+' '+graphValue(row.metrics[g.key],g)]:[]);
      if(values.length)el('small',[measuredSide,...values].filter(Boolean).join(' · '),card);
      const frame=images.get(row.frame_id);
      thumbnail(frame?.source_seconds===timeOf(row)?frame:null,canvas,label,ticket);
    }

    for(const graph of shown) addPlot(graph, header=>{
      if(graph===shown[0]&&group.graphs.length>2){
        const selector=el('select',null,header);selector.setAttribute('aria-label','选择角度曲线');
        for(const option of group.graphs.filter(g=>g!==secondary))el('option',option.label,selector).value=option.key;
        selector.value=graph.key;
        selector.onchange=()=>{render(next,selector.value);charts.querySelector('select')?.focus();};
      }else el('h4',graph.label,header);
      const values=graph.runs.flat().map(point=>point.value);
      el('small',graphValue(Math.min(...values),graph)+'–'+graphValue(Math.max(...values),graph),header);
    });
    if(group.tempo.length){
      const phases=el('div',null,actions);phases.className='motion-overview-phases';phases.setAttribute('aria-label','动作阶段');
      for(const rep of group.tempo){
        const duration=group.end-group.start;
        for(const [key,label,start,end] of [['down',pulldown?'下拉':'下蹲',rep.start,rep.peak],['up',pulldown?'回程':'起身',rep.peak,rep.end]]){
          const phase=button(rep.number+' '+label,phases,()=>jump(start));
          phase.dataset.phase=key;phase.title='第 '+rep.number+' 次 '+label+' · '+spanTime({start,end});phase.setAttribute('aria-label',phase.title);
          phase.style.left=100*(start-group.start)/duration+'%';phase.style.width=100*(end-start)/duration+'%';
        }
      }
      const reps=group.tempo;
      const runs=[reps.map(a=>({row:a.row,value:a.peak-a.start})),reps.map(a=>({row:a.row,value:a.end-a.peak}))];
      const tempo=el('details',null,charts);el('summary','每次用时曲线',tempo);
      addPlot({label:pulldown?'下拉节奏':'深蹲节奏',unit:'秒',runs,alternateColors:true},header=>{
        const legend=el('small',null,header);el('span',pulldown?'● 下拉':'● 下蹲',legend).className='motion-tempo-down';el('span',pulldown?'● 回程（秒）':'● 起身（秒）',legend).className='motion-tempo-up';
      },tempo);
      tempo.ontoggle=redraw;
      if(reps.length===1){
        const a=reps[0];el('p',(pulldown?'下拉 ':'下蹲 ')+seconds(a.peak-a.start)+(pulldown?' · 回程 ':' · 起身 ')+seconds(a.end-a.peak),actions);
      }
    }else if(group.alternateTempo.length){
      const runs=group.alternateTempo.map(e=>[{row:{source_seconds:e.time},value:e.value}]);
      const tempo=el('details',null,charts);el('summary','双踝交替间隔（候选）',tempo);
      addPlot({label:'双踝交替间隔',unit:'秒',runs},()=>{},tempo);tempo.ontoggle=redraw;
    }

    if(group.comparison.length){
      el('h4',pulldown?'首末两次下拉末端':'首末两次低位',insight);el('p',group.comparison.join(' · '),insight);
    }
    if(group.advice){
      el('h4','下一遍怎么做',insight);el('strong',group.advice.advice,insight);el('p',group.advice.basis,insight);
      button('回看依据 '+seconds(timeOf(group.advice.row)),insight,()=>jump(timeOf(group.advice.row)));
    }else if(pulldown){
      pulldownNotes(next);
    }else if(!squat&&shown.length){
      const graph=shown[0], high=graph.runs.flat().reduce((a,b)=>b.value>a.value?b:a);
      el('h4','重点回看',insight);
      el('p',graph.label+'最大读数 '+graphValue(high.value,graph)+'，出现在 '+seconds(timeOf(high.row))+'。',insight);
      button('回看这一帧',insight,()=>jump(timeOf(high.row)));
    }
    if(!group.graphs.length)el('p',span.view==='turn'?'这个转身片段可回看视频。':span.view==='unknown'?'这段视角待确认。':'该片段没有可靠的角度读数。',insight);
    else {
      const crossModeHint=measuredSide&&squat&&report.config.analysis_mode==='quick'&&report.config.side==='auto'
        ?' 跨次比较角度时，可在「分析设置 → 视角与采样设置 → 身体侧」固定同一侧。':'';
      el('p',(pulldown?'腕高度以同侧躯干长为单位。行程和角度来自画面投影。':'角度为二维画面读数。曲线断开处缺少可用观测。')+crossModeHint,insight).className='motion-group-limit';
    }
    actions.hidden=!actions.children.length;
    setCursor(cursor?.source_seconds??span.start);
  }

  function selectSpan(next) {
    if(!next||next===span)return;
    span=next;
    focal=manualStart=null;
    groups=motionGroups(report,assessment,span,positions);
    scope.replaceChildren();
    for(const g of groups)el('option',g.side==='left'?'左侧标记':g.side==='right'?'右侧标记':'当前视角',scope).value=g.key;
    scope.parentElement.hidden=groups.length<2;
    for(const node of [...nav.children,...lane.children])node.setAttribute('aria-pressed',String(spans[Number(node.dataset.index)]===next));
    scope.value=groups[0].key;render(groups[0]);
  }
  function locate(time){return spans.find((part,i)=>time>=part.start-1e-6&&(time<part.end||i===spans.length-1));}
  function onTime(time) {
    if(panel.hidden||requested||Math.abs(time-lastTime)<.065)return;
    lastTime=time;
    selectSpan(locate(time));
    if(span)setCursor(time);
  }
  function update(s,enabled,visible) {
    const next=enabled&&s.report?.samples?.length?s.report:null, nextAssessment=next&&(s.derivedFor===next?s.derivedAssessment:null)||next?.squat_assessment;
    panel.hidden=timeline.hidden=!next||!visible;
    if(!next){
      if(!report)return;
      ++generation;slot=report=assessment=span=group=cursor=requested=null;plots=[];spans=[];
      thumbs.replaceChildren();charts.replaceChildren();nav.replaceChildren();lane.replaceChildren();
      return;
    }
    if(next===report&&nextAssessment===assessment&&slot===s)return;
    const currentTime=s.resultOnly?s.position:s.video.currentTime;
    slot=s;report=next;assessment=nextAssessment;cursor={source_seconds:currentTime};span=null;lastTime=-Infinity;requested=null;
    spans=motionTimeline(report);
    positions=report.config.task==='bodyweight_squat'?lowPositions({...report,squat_assessment:assessment}):[];
    const task=TASK_LABELS[report.config.task]||'练习';
    const official=report.config.task==='lat_pulldown'&&Number.isInteger(report.candidate_cycles)?' · 正侧面下拉候选 '+report.candidate_cycles+' 次':'';
    const wrist=wristReturnEvidence(report)?.text;
    const lowOnly=report.repetition_analysis?.low_reach_only?' · '+report.action_summary.text:'';
    const count=official+(wrist?' · '+wrist:'')+lowOnly;
    savePulldown.hidden=report.config.task!=='lat_pulldown';
    const run=report.result_lifecycle;
    const timing=run?.status==='completed'&&Number.isFinite(run.time_to_report_ms)
      ?'测量 '+run.returned_frames+' 次 · 报告用时 '+(run.time_to_report_ms/1000).toFixed(1)+' 秒':'';
    const sampling=samplingLabel(reportSampling(report));
    field('context').textContent=task+' · '+spanTime({start:spans[0].start,end:spans.at(-1).end})+count;
    const technical=[timing,sampling].filter(Boolean).join(' · ');
    const details=field('measurement-details');
    details.querySelector('p').textContent=technical;
    details.hidden=!technical;
    details.open=false;
    nav.replaceChildren();lane.replaceChildren();
    nav.hidden=spans.length<2;
    for(const [i,part] of spans.entries()){
      const visit=()=>{selectSpan(part);jump(part.start);};
      const card=button('',nav,visit);card.dataset.index=i;card.dataset.view=part.view;
      el('strong',SPAN_LABELS[part.view],card);el('small',spanTime(part),card);
      const tab=button('',lane,visit);tab.dataset.index=i;tab.dataset.view=part.view;
      tab.title=SPAN_LABELS[part.view]+' '+spanTime(part);tab.setAttribute('aria-label',tab.title);tab.style.flexGrow=part.end-part.start;
    }
    selectSpan(locate(currentTime)||spans[0]);
  }
  scope.onchange=()=>{focal=manualStart=null;render(groups.find(g=>g.key===scope.value));};
  return {update,onTime};
}
