// A purpose-built projection of the existing review. No image, file identifier,
// account, conversation or raw keypoint array is handed to the 3D viewer.
import {chartAnchorKey} from './motion-analysis-state.js';

const finite = value => Number.isFinite(value) ? value : null;
const names = ['knee_flexion_deg','trunk_tilt_deg','hip_height_image','knee_internal_deg'];

export function roomReading(packet, index = 0, record = null) {
  if (!packet?.poses?.length || packet.task !== 'bodyweight_squat') return null;
  const charts = packet.charts;
  const columns = names.map(key => {
    const col = charts?.metrics?.findIndex(m => m[0] === key) ?? -1;
    return col < 0 ? -1 : col + 3;
  });
  const segments = packet.poses.map((p,i) => {
    const a = p.action || {};
    const side = p.evaluation?.reference_leg || a.side || null;
    const key = charts?.anchors?.[chartAnchorKey(p)];
    const g = key && charts.groups?.find(g => g.key === key && g.view === p.view &&
      g.track_id === p.track_id && (p.view !== 'side' || (side && g.side === side)));
    const low = finite(p.time), start = finite(a.start), end = finite(a.end);
    const complete = Boolean(a.complete && start !== null && low !== null && end !== null &&
      start < low && low < end && a.start_observed !== false && a.end_observed !== false &&
      (!a.side || !side || a.side===side) && (p.view==='front' || (p.view==='side' && side)) &&
      (!Number.isFinite(a.low) || Math.abs(low-a.low)<0.00001));
    const points = (g?.rows || []).filter(r => Number.isFinite(r[1]) &&
      (complete ? r[1] >= start && r[1] <= end : r[0] === p.frame_id && r[1] === low))
      .map(r => [r[1], ...columns.map(col => col === -1 ? null : finite(r[col]))]);
    const peak = points.find(row => row[0] === low);
    const k = side === 'left' ? '左' : side === 'right' ? '右' : '';
    const windows=record?.report?.squat_assessment?.low_windows||[];
    const window=windows.find(w=>w.anchor_frame_id===p.frame_id && w.track_id===p.track_id);
    const chain=window?.knee_chains?.[side];
    const turn=chain?.peak;
    const timingKnown=chain?.complete_cycle_candidate===true && chain.start===start && chain.end===end &&
      start<turn && turn<end && points.some(r=>r[0]===turn) && Math.abs(turn-low)<=.15;
    const pause=window?.hold_candidates?.some(h=>h.start<end && h.end>start);
    const tempo=Boolean(complete && timingKnown && !pause && p.view==='side' && a.start_observed===true &&
      a.end_observed===true && side && points.some(r=>r[0]===start) && points.some(r=>r[0]===end) && peak);
    return {i, tempo, turn:tempo?turn:null, person:Number.isInteger(p.track_id)?p.track_id:null, start, low, end, complete, points, view:p.view==='front'?'正面':p.view==='side'?'侧面':'待确认',
      side:k, knee:peak?.[4]??null, grounded:p.evaluation?.ground?.status==='confirmed'};
  });
  const runs=recordedRuns(record?.report?.samples || [],segments);
  return attachSpatial({segments, runs, index:segments[index]?index:0},record,record?.spatial_motion);
}

// Coordinates in the report are normalized independently for width and height.
// Only export segment orientations in radians. Never bridge a foreground loss,
// a missing joint, a camera cut marked by a change of view, or a different leg.
function recordedRuns(samples, segments) {
  const runs = [];
  const mapped = new Set();
  for (const part of segments) {
    if (part.view !== '侧面' || !part.side || part.person == null || !part.points.length) continue;
    const key = part.person + '/' + part.side;
    if (mapped.has(key)) continue;
    mapped.add(key);
    const offset = part.side === '左' ? 0 : 1;
    const ids = [0,3+offset,5+offset,7+offset,9+offset,11+offset,13+offset,15+offset];
    let batch = [];
    function flush() {
      if (batch.length < 3) { batch=[]; return; }
      // Infer the facing direction from the visible face across the run.
      const votes=batch.map(({xy})=>Math.sign(xy[0][0]-xy[1][0])).reduce((a,b)=>a+b,0);
      if (Math.abs(votes) < .65*batch.length) { batch=[]; return; }
      const sign = Math.sign(votes);
      const frames = batch.map(({time,xy})=>{
        const bearing = (a,b,vertical=-1) => Math.atan2(sign*(xy[b][0]-xy[a][0]), vertical*(xy[b][1]-xy[a][1]));
        const shin=bearing(7,6), thigh=bearing(6,5), trunk=bearing(5,2);
        const upper=bearing(2,3,1), lower=bearing(3,4,1);
        const head=Math.max(-.3,Math.min(.95,Math.PI/2-bearing(1,0,1)-.35));
        // The head is a constrained visual estimate, not a reported neck angle.
        return [time,shin,thigh,trunk,upper,lower,head];
      });
      const stable = frames.map((f,i)=>{
        const a=frames[i-1],b=frames[i+1];
        if (!a || !b) return f;
        // Preserve measured leg/trunk angles. Suppress isolated ear and wrist jitter.
        return f.map((x,k)=>k<4 ? x : .25*a[k]+.5*x+.25*b[k]);
      });
      runs.push({person:part.person,side:part.side,frames:stable});
      batch=[];
    }
    for (const row of samples) {
      const o=row.squat_observation, time=row.source_seconds;
      if (row.track_id!==part.person || row.view!=='side' || row.reason || o?.reason ||
          o?.track_id!==part.person || !(o.width>0 && o.height>0) || !Number.isFinite(time) ||
          !ids.every(i=>o.joint_eligibility?.[i]===true && Number.isFinite(o.kpts_xy?.[i]?.[0]) &&
            Number.isFinite(o.kpts_xy[i][1]))) { flush(); continue; }
      const xy=ids.map(i=>[o.kpts_xy[i][0]*o.width,o.kpts_xy[i][1]*o.height]);
      if ([[0,1],[2,3],[3,4],[2,5],[5,6],[6,7]].some(([i,j])=>
        Math.hypot(xy[i][0]-xy[j][0],xy[i][1]-xy[j][1])<2)) { flush(); continue; }
      const last=batch.at(-1)?.time;
      if (last!=null && (time-last>.15 || time<=last)) flush();
      batch.push({time,xy});
    }
    flush();
  }
  for (const p of segments) {
    if (p.view!=='侧面' || !p.points.length || !p.complete) continue;
    const run=runs.find(r=>r.person===p.person && r.side===p.side &&
      r.frames[0][0]<=p.start && r.frames.at(-1)[0]>=p.end);
    if (run) p.run=runs.indexOf(run);
  }
  return runs.map((r,i)=>segments.some(p=>p.run===i) ? r : null);
}


// Join by registered source, subject and original timestamps. Only derived
// constraints, never identifiers, raw pixels or model files, enter the room.
export function attachSpatial(scope,record,spatial) {
  if(!scope || spatial?.version!=='squat-mhr70-v1' || !Array.isArray(spatial.runs) ||
     !spatial.source || spatial.source!==record?.source_identity?.sha256) return scope;
  for(const run of scope.runs){
    if(!run || run.spatial)continue;
    const match=spatial.runs.find(r=>r.person===run.person && r.frames?.length===run.frames.length &&
      r.frames.every((row,i)=>Array.isArray(row) && row.length===55 && row[0]===run.frames[i][0] &&
        row.every(Number.isFinite) && row.slice(1).every(x=>Math.abs(x)<3)));
    if(!match)continue;
    run.frames=run.frames.map((frame,i)=>frame.concat(match.frames[i].slice(1)));
    run.spatial=true;
  }
  // A live preview can cover a strict subset. Give it a separate run;
  // never extend that interval into a gap or promote other clips to 3D.
  if(spatial.partial===true)for(const run of scope.runs.slice()){
    if(!run||run.spatial)continue;
    for(const r of spatial.runs){
      if(r.person!==run.person||!Array.isArray(r.frames)||r.frames.length<5)continue;
      const start=run.frames.findIndex(f=>f[0]===r.frames[0]?.[0]);
      if(start<0||!r.frames.every((row,i)=>Array.isArray(row)&&row.length===55&&
          row[0]===run.frames[start+i]?.[0]&&row.every(Number.isFinite)&&row.slice(1).every(x=>Math.abs(x)<3)))continue;
      const parts=scope.segments.filter(p=>scope.runs[p.run]===run &&
        p.start>=r.frames[0][0]&&p.end<=r.frames.at(-1)[0]);
      if(!parts.length)continue;
      const frames=r.frames.map((f,i)=>run.frames[start+i].concat(f.slice(1)));
      const index=scope.runs.push({...run,frames,spatial:true})-1;
      for(const p of parts)p.run=index;
    }
  }
  return scope;
}
export async function sampleSpatial(scope,record) {
  if(!scope)return scope;
  try{
    const response=await fetch('/assets/squat-sample-rig3d.json');
    return response.ok?attachSpatial(scope,record,await response.json()):scope;
  }catch{return scope;}
}
