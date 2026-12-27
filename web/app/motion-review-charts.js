import {chartAnchorKey} from './motion-analysis-state.js';

const preferences = new WeakMap();
const NS = 'http://www.w3.org/2000/svg';
const finite = Number.isFinite;
const timestamp = time => `${time.toFixed(2)} 秒`;
const display = (value, unit) => `${Number(value.toFixed(unit === '倍' ? 2 : 1))}${unit}`;

function element(tag, parent, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}
function svgElement(tag, parent, attributes) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  parent.append(node);
  return node;
}

// Every series carries its source frame. Missing rows, switches and clock gaps end a run.
export function reviewChartSeries(charts, pose, whole = false) {
  const group = pose && charts?.groups?.find(g => g.key === charts.anchors?.[chartAnchorKey(pose)]);
  if (!group || !group.rows.length) return null;
  const start = whole ? group.rows[0][1] : pose.action?.start ?? pose.start;
  const end = whole ? group.rows.at(-1)[1] : pose.action?.end ?? pose.end;
  if (!finite(start) || !finite(end) || end < start) return null;
  const rows = group.rows.filter(row => row[1] >= start && row[1] <= end);
  const squatMetrics = group.view === 'front'
    ? ['hip_height_image','heel_shoulder_ratio','shoulder_tilt_deg']
    : ['knee_flexion_deg','knee_internal_deg','shank_tilt_deg','trunk_tilt_deg','hip_height_image','hip_internal_deg'];
  const series = charts.metrics.flatMap(([key, label, unit], column) => {
    if (charts.task === 'bodyweight_squat' && !squatMetrics.includes(key)) return [];
    const runs = [];
    let previous = null;
    for (const row of rows) {
      const value = row[3 + column];
      if (!finite(value)) {previous = null; continue;}
      if (!previous || row[2] !== previous[2]+1 || row[1] <= previous[1] ||
          row[1] - previous[1] > charts.max_gap + 1e-6) runs.push([]);
      runs.at(-1).push({frame_id:row[0], time:row[1], value});
      previous = row;
    }
    return runs.length ? [{key,label,unit,runs}] : [];
  });
  let priority;
  if (charts.task === 'lat_pulldown') priority = ['wrist_torso_height_pct','elbow_flexion_deg'];
  else if (group.view === 'front') priority = ['hip_height_image','heel_shoulder_ratio','shoulder_tilt_deg'];
  else if (charts.task === 'other') priority = ['elbow_internal_deg','trunk_tilt_deg'];
  else priority = ['knee_flexion_deg','trunk_tilt_deg'];
  const rank = key => priority.includes(key) ? priority.indexOf(key) : priority.length;
  series.sort((a,b) => rank(a.key) - rank(b.key));
  return {group,start,end,series,maxGap:charts.max_gap};
}

function seriesCard(grid, selected, context, onMetric, onPoint) {
  const article = element('article',grid);
  article.className = 'rc-card';
  const heading = element('header',article);
  const selector = element('select',heading);
  selector.setAttribute('aria-label','选择曲线指标');
  for (const entry of context.series) element('option',selector,entry.label).value = entry.key;
  selector.value = selected.key;
  selector.onchange = () => onMetric(selector.value);
  const reading = element('strong',heading);
  reading.className = 'rc-value';
  const points = selected.runs.flat();
  const values = points.map(p => p.value);
  const min = Math.min(...values), max = Math.max(...values);
  // Add sufficient space around a flat trace and keep rounded axes stable.
  const range = Math.max(max-min, selected.unit === '倍' ? .1 : 2);
  const power = 10 ** Math.floor(Math.log10(range/3));
  const step = [1,2,5,10].map(i => i*power).find(s => s >= range/3) || 10*power;
  let bottom = Math.floor(min/step)*step, top = Math.ceil(max/step)*step;
  if (top === bottom) { if (bottom > 0) bottom -= step; top += step; }
  const plot = element('div',article);
  plot.className='rc-plot-layout';
  const levels = element('div',plot);
  levels.className='rc-levels';
  levels.setAttribute('aria-hidden','true');
  const svg = svgElement('svg',plot,{class:'rc-plot',viewBox:'0 0 400 130',preserveAspectRatio:'none',
    role:'slider',tabindex:'0','aria-label':selected.label+'，左右方向键选择观测帧',
    'aria-valuemin':'1','aria-valuemax':points.length,'aria-valuenow':'1'});
  const left = 5, right = 395, yTop = 12, yBottom = 120;
  const X = t => left + (right-left)*(context.end === context.start ? .5 : (t-context.start)/(context.end-context.start));
  const Y = v => yTop + (yBottom-yTop)*(top-v)/(top-bottom);
  for (let value = bottom; value <= top + step*.01; value += step) {
    const y = Y(value);
    svgElement('line',svg,{x1:left,y1:y,x2:right,y2:y,class:'rc-gridline'});
    const tick = element('span',levels,String(Number(value.toFixed(3))));
    tick.style.top = (100*y/130)+'%';
  }
  const timeAxis=element('div',plot);
  timeAxis.className='rc-time-axis';
  element('span',timeAxis,timestamp(context.start));
  if(context.end!==context.start)element('span',timeAxis,timestamp(context.end));
  for (const run of selected.runs) {
    if (run.length === 1) svgElement('circle',svg,{cx:X(run[0].time),cy:Y(run[0].value),r:2.5,class:'rc-dot'});
    else svgElement('path',svg,{d:run.map((p,i) => `${i?'L':'M'}${X(p.time).toFixed(2)} ${Y(p.value).toFixed(2)}`).join(' '),class:'rc-line'});
  }
  const guide = svgElement('line',svg,{x1:left,x2:left,y1:yTop,y2:yBottom,class:'rc-guide'});
  const marker = svgElement('circle',svg,{r:4.5,class:'rc-marker'});
  let currentIndex = 0;
  const nearest = time => points.reduce((best,p,i) => Math.abs(p.time-time) < Math.abs(points[best].time-time) ? i : best, 0);
  function setCursor(point) {
    currentIndex = nearest(point.time);
    const actual = points[currentIndex], observed = actual.frame_id === point.frame_id && actual.time === point.time;
    marker.style.display = observed ? '' : 'none';
    guide.style.display = point.time >= context.start && point.time <= context.end ? '' : 'none';
    guide.setAttribute('x1',X(point.time)); guide.setAttribute('x2',X(point.time));
    if (observed) {marker.setAttribute('cx',X(actual.time)); marker.setAttribute('cy',Y(actual.value));}
    reading.textContent = observed ? display(actual.value,selected.unit) : '此帧缺测';
    svg.setAttribute('aria-valuenow',currentIndex+1);
    svg.setAttribute('aria-valuetext',timestamp(point.time)+'，'+reading.textContent);
  }
  function selectAt(clientX) {
    const box = svg.getBoundingClientRect();
    const x = (clientX-box.left)/box.width*400;
    const time = context.start + (context.end-context.start)*Math.max(0,Math.min(1,(x-left)/(right-left)));
    const actual = points[nearest(time)];
    if (Math.abs(actual.time-time) <= context.maxGap/2) onPoint(actual);
    else onPoint({frame_id:null,time});
  }
  let drag=null;
  svg.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||event.button!==0)return;
    drag={id:event.pointerId,startX:event.clientX,startY:event.clientY,horizontal:false};
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener('pointermove',event=>{
    if(!drag||event.pointerId!==drag.id)return;
    const dx=Math.abs(event.clientX-drag.startX),dy=Math.abs(event.clientY-drag.startY);
    if(!drag.horizontal&&(dx<5||dx<dy))return;
    drag.horizontal=true;
    selectAt(event.clientX);
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture']){
    svg.addEventListener(type,event=>{if(event.pointerId===drag?.id)drag=null;});
  }
  svg.addEventListener('click',event=>selectAt(event.clientX));
  svg.addEventListener('keydown', event => {
    const index = {ArrowLeft:currentIndex-1,ArrowRight:currentIndex+1,Home:0,End:points.length-1}[event.key];
    if (index === undefined) return;
    event.preventDefault();
    onPoint(points[Math.max(0,Math.min(points.length-1,index))]);
  });
  return setCursor;
}

function stageComparison(grid, packet, pose, onSelect) {
  const task=packet.charts?.task || packet.task || 'bodyweight_squat';
  const stages=task==='lat_pulldown'?['下拉','回程']:task.endsWith('squat')?['下降','起身']:['前段','后段'];
  const timings=(packet.charts?.timings || []).filter(row=>row.track_id===pose.track_id);
  const box=element('article',grid);
  box.className='rc-card rc-timing';
  element('h3',box,'逐次阶段用时');
  const legend=element('div',box);
  legend.className='rc-timing-head';
  for(const text of ['片段',...stages]) element('span',legend,text);
  const list=element('div',box);
  list.className='rc-timing-list';
  if(!timings.length) {
    element('p',list,'没有可复核的阶段边界。');
    return;
  }
  const ceiling=Math.max(.01,...timings.flatMap(row=>row.phases.map(p=>p?.seconds || 0)));
  for(const [i,row] of timings.entries()) {
    const button=element('button',list);
    button.type='button';
    button.className='rc-timing-row';
    const selected=row.id===pose.id && row.anchor_frame_id===pose.frame_id;
    button.setAttribute('aria-pressed',String(selected));
    const name=element('span',button);
    element('strong',name,String(i+1));
    element('small',name,row.view==='side'?'侧面':'正面');
    for (const phase of row.phases) {
      const cell=element('span',button);
      cell.className='rc-timing-cell';
      element('span',cell,phase?timestamp(phase.seconds):'缺测');
      if(phase){const track=element('i',cell);element('b',track).style.width=`${100*phase.seconds/ceiling}%`;}
    }
    const desc=row.phases.map((v,j)=>stages[j]+(v?timestamp(v.seconds):'缺测'));
    button.setAttribute('aria-label',`片段 ${i+1}，${desc.join('，')}`);
    button.onclick=()=>{
      const start=row.phases.find(Boolean),end=row.phases.filter(Boolean).at(-1);
      onSelect?.({anchor_id:row.id,anchor_frame_id:row.anchor_frame_id,track_id:row.track_id,side:row.side,view:row.view,
        frame_id:start?.start_frame_id??row.anchor_frame_id,time:start?.start??row.time,start:start?.start??null,end:end?.end??null});
    };
  }
}

export function renderReviewCharts(container, packet, pose, onSelect) {
  container.replaceChildren();
  container.classList.add('review-charts');
  container.hidden = !pose;
  if (!pose) {preferences.delete(container); return;}
  let state = preferences.get(container);
  if (state?.packet !== packet) {
    state = {packet, whole:false, metricsByGroup:new Map(), extrasByGroup:new Map(), expanded:false};
    preferences.set(container,state);
  }
  state.show = null;
  const title = element('div',container);
  title.className = 'rc-heading';
  element('h2',title,'训练趋势');
  const grid = element('div',container);
  grid.className = 'rc-cards';
  stageComparison(grid,packet,pose,onSelect);
  const measurement=element('div',grid);
  measurement.className='rc-measurement';
  const tools = element('header',measurement);
  tools.className='rc-measurement-head';
  element('h3',tools,'动作曲线');
  const ranges = element('div',tools);
  ranges.className = 'rc-switch';
  ranges.setAttribute('role','group');
  ranges.setAttribute('aria-label','曲线范围');
  for (const [whole,label] of [[false,'这段动作'],[true,'同视角整组']]) {
    const button = element('button',ranges,label);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(whole === state.whole));
    button.onclick = () => {
      if(state.whole===whole)return;
      state.whole = whole;
      renderReviewCharts(container,packet,pose,onSelect);
      container.querySelector('.rc-switch button[aria-pressed="true"]').focus({preventScroll:true});
    };
  }
  const context = reviewChartSeries(packet?.charts,pose,state.whole);
  if (!context?.series.length) {
    element('p',measurement,packet?.charts ? '这段缺少可画成曲线的观测。' : '这份记录未保存逐帧测量值。').className = 'rc-context';
    return;
  }
  const {group,series} = context;
  const preferred = state.metricsByGroup.get(group.key) || [];
  const squat = packet.charts.task === 'bodyweight_squat';
  const ordered = [...new Set([...preferred,...series.map(s=>s.key)])].map(key => series.find(s=>s.key===key)).filter(Boolean);
  const additional = state.extrasByGroup.get(group.key) || [];
  const chosen = squat ? [ordered[0], ...series.filter(s=>s.key!==ordered[0].key && additional.includes(s.key))] : ordered.slice(0,2);
  const firstHost=element('div',measurement);
  const extra=element('details',measurement);
  extra.className='rc-extra';
  element('summary',extra,squat ? '选择更多指标图' : '对照另一项指标');
  extra.hidden=series.length<2;
  extra.open=state.expanded;
  extra.ontoggle=()=>{if(extra.isConnected)state.expanded=extra.open;};
  if(squat){
    for(const s of series.filter(entry=>entry.key!==chosen[0].key)){
      const label=element('label',extra);
      label.className='rc-choice';
      const input=element('input',label);
      input.type='checkbox';input.value=s.key;input.checked=additional.includes(s.key);
      label.append(s.label);
      input.onchange=()=>{
        state.extrasByGroup.set(group.key,input.checked ? [...additional,s.key] : additional.filter(k=>k!==s.key));
        state.expanded=true;
        renderReviewCharts(container,packet,pose,onSelect);
        [...container.querySelectorAll('.rc-choice input')].find(i=>i.value===s.key)?.focus({preventScroll:true});
      };
    }
  }
  const extraHost=squat ? element('div',measurement) : extra;
  const caption = element('p',measurement);
  caption.className = 'rc-context';
  const side = group.side === 'left' ? '左侧' : group.side === 'right' ? '右侧' : '';
  const id = (group.view === 'front'?'正面':'侧面') + (side?' · '+side:'');
  const cursors = chosen.map((s,index) => seriesCard(index?extraHost:firstHost,s,context,key => {
    const keys = chosen.map(c=>c.key), other = keys.indexOf(key);
    if (other !== -1) keys[other] = keys[index];
    keys[index] = key;
    state.metricsByGroup.set(group.key,squat ? keys.slice(0,1) : keys);
    if(squat) state.extrasByGroup.set(group.key,[...additional.filter(k=>!series.some(entry=>entry.key===k)),...keys.slice(1)]);
    renderReviewCharts(container,packet,pose,onSelect);
    [...container.querySelectorAll('.rc-measurement select')].find(select=>select.value===key)?.focus({preventScroll:true});
  }, point => {
    show(point);
    onSelect?.({frame_id:point.frame_id,time:point.time,view:group.view,track_id:group.track_id,side:group.side});
  }));
  function show(point) {
    if (!Number.isFinite(point?.time)) return;
    state.point = {pose:chartAnchorKey(pose),value:point};
    for (const cursor of cursors) cursor(point);
    caption.textContent = `${id} · 原片 ${timestamp(point.time)}${point.frame_id === null ? ' · 此处缺测' : ''}`;
  }
  state.show = show;
  show(state.point?.pose===chartAnchorKey(pose) ? state.point.value : {frame_id:pose.frame_id,time:pose.time});
  return point=>{if(preferences.get(container)===state)state.show?.(point);};
}
