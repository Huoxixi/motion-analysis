import {RESULT_LIMIT, RESULT_SCHEMA, unpackResult} from './motion-result.js';
import {TASK_LABELS,recordedAnalysisRate,reportSampling} from './motion-state.js';
import {frontProjectionEvidence} from './motion-review.js';

export function compareLaneLabel(key) {
  if (key === 'ankles') return '侧面 · 双踝';
  const [view, side, range] = key.split('/');
  const fields = [view === 'front' ? '正面' : '侧面',side === 'left' ? '左侧' : '右侧'];
  if (range) fields.push(range === 'full' ? '长行程' : '短行程');
  return fields.join(' · ');
}

const isRun = task => ['outdoor_run','treadmill_run'].includes(task);

function pulldownCycles(report, timeIndex) {
  const cycles = [];
  for (const rep of report.events || []) {
    const {side,view,status,start,peak,end} = rep;
    if (rep.kind!=='lat_pulldown_rep_candidate' || !['full','short'].includes(status) ||
        !['left','right'].includes(side) || !['front','side'].includes(view) || !(start<peak && peak<end)) continue;
    const first=timeIndex.get(start), mid=timeIndex.get(peak), last=timeIndex.get(end);
    if (!(first<mid && mid<last) || report.samples[mid].frame_id!==rep.peak_frame_id ||
        report.samples[first].frame_id!==rep.start_frame_id || report.samples[last].frame_id!==rep.end_frame_id) continue;
    if (![rep.pull_seconds,rep.return_seconds].every(v=>Number.isFinite(v)&&v>0) ||
        Math.abs(peak-start-rep.pull_seconds)>.005 || Math.abs(end-peak-rep.return_seconds)>.005) continue;
    const rows = report.samples.slice(first,last+1), maxGap=Math.min(.2,1.75/recordedAnalysisRate(report.config));
    if (rows.some((s,i)=>{
      const arm=s.side_measurements?.[side];
      return !Number.isInteger(s.track_id) || s.track_id<=0 || s.track_id!==rep.track_id || s.view!==view ||
        s.reason || arm?.reason || arm?.track_id!==s.track_id ||
        ![arm?.metrics?.wrist_torso_height_pct,arm?.metrics?.elbow_flexion_deg].every(Number.isFinite) ||
        (i && s.source_seconds-rows[i-1].source_seconds>maxGap);
    })) continue;
    cycles.push({index:rep.number,side,lane:[view,side,status].join('/'),start,peak,end,frame:rep.peak_frame_id,
      descent:rep.pull_seconds,ascent:rep.return_seconds});
  }
  return cycles;
}

function runningIntervals(report,timeIndex) {
  if (!Number.isFinite(report.ankle_alternation_rate_per_minute)) return [];
  const out=[];
  for (const [i,event] of (report.events||[]).entries()) {
    const anchor=report.samples[timeIndex.get(event.time)];
    if (event.kind!=='ankle_alternation_candidate' || anchor?.view!=='side' || anchor.reason ||
        !(event.interval_seconds>0) || !Number.isFinite(event.interval_seconds)) continue;
    out.push({index:i+1, lane:'ankles',peak:event.time,frame:anchor.frame_id,interval:event.interval_seconds});
  }
  return out;
}

const accountScope = globalThis.document?.documentElement?.dataset?.motionAccount;
const demo = globalThis.document?.documentElement?.hasAttribute('data-motion-demo');
const useLegacyDatabase = globalThis.document?.documentElement?.hasAttribute('data-motion-legacy');
const DB_NAME = 'motion-training-history' + (accountScope && !useLegacyDatabase ? `-${accountScope}` : '');
const STORES = ['entries', 'files'];

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      for (const name of STORES) request.result.createObjectStore(name, {keyPath: 'id'});
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(Error('无法打开本机训练记录。请检查浏览器的存储权限。'));
    request.onblocked = () => reject(Error('请关闭其他旧版训练记录窗口，再重新打开。'));
  });
}

async function transaction(stores, mode, operation) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const request = operation(tx);
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = tx.onabort = () => reject(Error(
        tx.error?.name === 'QuotaExceededError' ? '本机存储空间不足。' : '读写本机记录失败。'
      ));
    });
  } finally { db.close(); }
}

export function intervalSummary(report) {
  const samples = Array.isArray(report.samples) ? report.samples : [];
  const views = [...new Set(samples.filter(x => !x.reason && Number.isInteger(x.track_id) && x.track_id > 0)
    .map(x => x.view).filter(x => ['front', 'side'].includes(x)))];
  const task = report.config?.task;
  const firstObserved=samples.find(s=>!s.reason && Number.isInteger(s.track_id) && s.track_id>0 &&
    Number.isFinite(s.source_seconds) && Number.isInteger(s.frame_id) && ['front','side'].includes(s.view));
  let cycles = [];
  const phase = report.action_summary;
  const timeIndex = new Map(samples.map((row, index) => [row.source_seconds, index]));
  // Compare the existing side-view measurements only when every sample from
  // start to return belongs to the same person and measurement side.
  for (const rep of phase?.cycles || []) {
    const {start, peak, end} = rep;
    if (![start, peak, end].every(Number.isFinite) || !(start < peak && peak < end)) continue;
    const first = timeIndex.get(start), middle = timeIndex.get(peak), last = timeIndex.get(end);
    if (!(first < middle && middle < last)) continue;
    const group = samples.slice(first, last + 1);
    const anchor = samples[middle], side = anchor.body_side;
    const maxGap = Math.min(.2, 1.75 / recordedAnalysisRate(report.config));
    if (!Number.isInteger(anchor.track_id) || anchor.track_id < 1 || !['left','right'].includes(side)) continue;
    if (group.some((s, i) => s.reason || s.view !== 'side' || s.track_id !== anchor.track_id ||
        s.body_side !== side || !Number.isFinite(s.metrics?.knee_flexion_deg) ||
        (i && (s.source_seconds <= group[i-1].source_seconds || s.source_seconds - group[i-1].source_seconds > maxGap)))) continue;
    if (![rep.descent_seconds, rep.ascent_seconds].every(n => Number.isFinite(n) && n > 0) ||
        Math.abs(rep.descent_seconds - (peak - start)) > .005 ||
        Math.abs(rep.ascent_seconds - (end - peak)) > .005) continue;
    cycles.push({index: rep.index, side, lane:'side/'+side, start, peak, end, frame: anchor.frame_id,
      descent: rep.descent_seconds, ascent: rep.ascent_seconds});
  }
  if (task==='lat_pulldown') cycles=pulldownCycles(report,timeIndex);
  if (isRun(task)) cycles=runningIntervals(report,timeIndex);
  const metric=report.metric_definitions?.[task==='lat_pulldown'?'wrist_torso_height_pct':'knee_flexion_deg'];
  const phaseVersion=task==='lat_pulldown'?report.repetition_analysis?.version:
    isRun(task)?report.analysis_version:phase?.version;
  const front=frontProjectionEvidence(report);
  return {task, analysisHz:reportSampling(report)?.hz??null, taskName:TASK_LABELS[task] || '运动训练', views, cycles,
    frontProjection:front?{count:front.count,text:front.text}:null,
    firstObserved:firstObserved ? {frame:firstObserved.frame_id,time:firstObserved.source_seconds,view:firstObserved.view} : null,
    total: Number.isInteger(report.candidate_cycles) && report.candidate_cycles >= 0 ? report.candidate_cycles : null,
    version: report.analysis_version || null, phaseVersion: phaseVersion || null,
    revision: report.app_revision || null, lifecycle: report.result_lifecycle?.status || null,
    definition: isRun(task)?'ankle_alternation_candidate/interval_seconds':metric?.definition || null,
    unit: isRun(task)?'秒':metric?.unit || null,
    cadence: Number.isFinite(report.ankle_alternation_rate_per_minute)?report.ankle_alternation_rate_per_minute:null,
    alternations: Number.isInteger(report.candidate_ankle_alternations)?report.candidate_ankle_alternations:null,
    duration: Number.isFinite(report.config?.duration_seconds) ? report.config.duration_seconds : null};
}

export async function rememberResult(result, name, originalFile) {
  if (result?.schema !== RESULT_SCHEMA || !/^[a-f0-9]{64}$/.test(result.sha256)) throw Error('复盘文件格式有误。');
  const blob = originalFile || new Blob([JSON.stringify(result)], {type:'application/json'});
  if (blob.size > RESULT_LIMIT) throw Error('复盘文件超过 64 MiB。');
  // WebKit may reject Blob values inside IndexedDB in an ephemeral session.
  // Store the same portable file bytes, so reopening keeps its original digest.

  const summary = intervalSummary(result.payload.report);
  const frames=result.payload.frames;
  const previewFrame=summary.cycles[0]?.frame;
  const preview=frames.find(f=>f.frame_id===previewFrame)?.jpeg;
  const id = result.sha256;
  const rawName = typeof name === 'string' ? name.split(/[\\/]/).pop() : '';
  const title = rawName.replace(/(?:\.skeleton)?\.[a-z0-9]{2,5}$/i, '').slice(0,100) || summary.taskName;
  if (await saveOnDevice(result,title) === 'saved') return id;
  if (accountScope) throw Error('此记录未能保存到账号，可保留导出的复盘文件。');
  const bytes=await blob.arrayBuffer();
  const date = new Date(result.created_at);
  const dateTime = Number.isFinite(date.getTime()) ? date.toISOString() : null;
  await transaction(STORES, 'readwrite', tx => {
    tx.objectStore('files').put({id, bytes});
    return tx.objectStore('entries').put({id, title, dateTime, ...summary,
      sourceSha: result.payload.source_identity?.sha256 || null, kind:'personal', available:true,
      preview:typeof preview==='string' && preview.length<=96*1024 ? preview : null});
  });
  return id;
}

const historyAPI = '/api/app/motion/history';
const localEntries = () => demo ? [] : transaction(['entries'], 'readonly', tx => tx.objectStore('entries').getAll());
const removeLocal = id => transaction(STORES, 'readwrite', tx => {
  tx.objectStore('files').delete(id);
  return tx.objectStore('entries').delete(id);
});

async function saveOnDevice(result, title, migration = false) {
  const response = await fetch(historyAPI+'/save', {
    method:'POST', headers:{'Content-Type':'application/json','X-Review-Id':result.sha256,
      'X-Review-Title':encodeURIComponent(title), 'X-Review-Date':String(result.created_at||'').slice(0,35),
      'X-Review-Migration':migration ? '1' : '0'},
    body:JSON.stringify(result.payload)
  });
  // Previously installed servers only support portable files and browser storage.
  if (response.status===404) return 'legacy';
  if (!response.ok) {
    if(response.status===507) throw Error(demo?'演示存储空间不足，请先导出并移除旧记录。':'本机复盘存储已满。可以先导出并移除旧记录。');
    throw Error(response.status===400 ? '复盘内容未通过本机文件校验。' : '本机训练记录暂时无法写入。');
  }
  return (await response.json()).available===false ? 'removed' : 'saved';
}

export async function listHistory() {
  const [local, remote] = await Promise.allSettled([localEntries(),fetch(historyAPI).then(async r=>{
    if (!r.ok) throw Error(r.status===404?'legacy':'unavailable');
    return (await r.json()).results.map(e=>({...e,taskName:TASK_LABELS[e.task]||'运动训练'}));
  })]);
  if (remote.status==='rejected' && (local.status==='rejected' ||
      (!local.value.length && remote.reason?.message!=='legacy'))) throw Error('无法读取训练记录。');
  const entries = new Map((remote.status==='fulfilled'?remote.value:[]).map(r=>[r.id,r]));
  for (const record of local.status==='fulfilled'?local.value:[]) {
    if (remote.status==='fulfilled') {
      try {
        if (!entries.has(record.id)) {
          const file=await localFile(record.id);
          const result=await unpackResult(await file.text());
          const state=await saveOnDevice(result,record.title,true);
          if (state==='legacy') throw Error();
          if (state==='removed') { await removeLocal(record.id); continue; }
        }
        // Remove browser copies only after the durable entry exists.
        await removeLocal(record.id);
      } catch { /* Keep the original readable if migration cannot complete. */ }
    }
    if (!entries.has(record.id)) entries.set(record.id,record);
  }
  return [...entries.values()];
}

async function localFile(id) {
  const entry = await transaction(['files'], 'readonly', tx => tx.objectStore('files').get(id));
  const content=entry?.bytes || entry?.blob;
  if (!content) throw Error('此设备找不到这份训练记录。可以重新导入 .skeleton.json 文件。');
  return new File([content], 'training.skeleton.json', {type:'application/json'});
}

export async function readHistoryFile(id) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error('训练记录编号无效。');
  let response;
  try {
    response=await fetch(historyAPI+'/'+id);
  } catch { /* During an update a browser record may still be present. */ }
  if (!response?.ok && demo) throw Error('本次演示找不到这份记录。');
  if (!response?.ok) return localFile(id);
  return new File([await response.blob()], 'training.skeleton.json', {type:'application/json'});
}

export async function removeHistory(id) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error('训练记录编号无效。');
  const response=await fetch(historyAPI+'/remove',{method:'POST',body:'{}',
    headers:{'Content-Type':'application/json','X-Review-Id':id}});
  if (!response.ok && response.status!==404) throw Error('本机训练记录暂时无法移除。');
  if (demo) return;
  try { await removeLocal(id); } catch(e) { if (!response.ok) throw e; }
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b) => a-b), middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function compareHistory(a, b, lane, confirmed=false) {
  const groups = [a,b].map(r => r.cycles.filter(c => c.lane === lane));
  const running=isRun(a.task), pulldown=a.task==='lat_pulldown';
  const fields=running?[['interval','双踝交替间隔']]:[['descent',pulldown?'下拉用时':'下蹲用时'],['ascent',pulldown?'回程用时':'起身用时']];
  const metrics = fields.map(([key,label]) => ({key, label, unit:'秒',values:groups.map(g=>median(g.map(c=>c[key]).filter(Number.isFinite)))}));
  if (running) metrics.push({key:'cadence',label:'双踝交替频率',unit:'次/分',values:[a,b].map(r=>r.cadence??null)});
  let reason = '';
  if (!a.task || a.task !== b.task) reason='两次练习的动作不同，可以分别回看。';
  else if (!['bodyweight_squat','goblet_squat','lat_pulldown','outdoor_run','treadmill_run'].includes(a.task)) reason='此动作还没有可跨片比较的阶段用时。';
  else if (a.id === b.id || (a.sourceSha && a.sourceSha === b.sourceSha)) reason='两份记录来自同一个视频。请选择另一组练习。';
  else if (a.analysisHz!==b.analysisHz) reason='两次练习的采样频率不同。可以分别回看，或用相同精度重新分析。';
  else if (!Number.isFinite(a.analysisHz)) reason='原记录未保存采样频率，可以分别回看各自结果。';
  else if (!groups.every(g => g.length)) reason='至少一组缺少同一测量条件下的连续观测。';
  else if (!a.version || a.version!==b.version || !a.phaseVersion || a.phaseVersion!==b.phaseVersion ||
           !a.definition || a.definition!==b.definition || !a.unit || a.unit!==b.unit || !a.revision || a.revision!==b.revision)
    reason='测量版本或指标定义不同，保留各自读数。';
  else if (!confirmed) reason='确认两段为同一练习者、相同机位和测量方向后，可查看差值。';
  return {groups, metrics:metrics.map(m=>({...m, delta:reason || !m.values.every(Number.isFinite) ? null : m.values[1]-m.values[0]})), reason};
}

