import {getAppearance,setAppearance} from './appearance.js';

const el = id => document.getElementById(id);
const pages = ['train','sample','history'];
const train = el('train'), sample = el('sample'), history = el('history');
const messageBox = el('load-message');
const inWorkspace = parent !== window && new URLSearchParams(location.search).get('workspace') === '1';
if (inWorkspace) document.documentElement.dataset.workspaceEmbedded = 'true';
// Only the active training editor owns the workbench's shared video. A saved
// record and the example use the same reader but have independent sources.
const trainingUpdates = new Set(['studio-ready','studio-source-ready','studio-source-state',
  'studio-local-source','studio-source-rejected','studio-import-request','studio-local-file-request',
  'studio-report-active','studio-notice']);
let page, editorReady = false, recordFrame = null;
let sampleKey, sampleReady = false, sampleRecord = null, sampleError = '', sampleRequest = null, sampleTimer;
let tabMotion;

function send(frame, data) {
  frame.contentWindow.postMessage(data, location.origin);
}
function showSampleStatus() {
  messageBox.hidden = page !== 'sample' || (sampleReady && sampleRecord && !sampleError);
  messageBox.querySelector('p').textContent = sampleError || '正在打开示例录像与复盘…';
  el('retry').hidden = !sampleError;
}
function deliverSample() {
  if (sampleRecord && sampleReady) {
    send(sample, {type:'motion-studio-record', token:sampleKey, generation:1, record:sampleRecord, mediaUrl:'/assets/motion-sample.mp4'});
  }
  showSampleStatus();
}
async function loadSample() {
  if (sampleRequest) return;
  if (!sample.hasAttribute('src')) {
    sampleKey = crypto.randomUUID().replaceAll('-','');
    sample.src = '/motion-analysis.html?studio=1#' + sampleKey;
    clearTimeout(sampleTimer);
    sampleTimer = setTimeout(() => {
      if (sampleReady) return;
      sampleError = '复盘窗口尚未就绪，请重新加载。';
      showSampleStatus();
    }, 12000);
  }
  if (sampleRecord) return;
  sampleError = '';
  showSampleStatus();
  sampleRequest = fetch('/assets/motion-sample.json');
  try {
    const response = await sampleRequest;
    if (!response.ok) throw Error('missing');
    sampleRecord = await response.json();
    if (!sampleRecord?.report?.samples?.length) throw Error('sample');
    deliverSample();
  } catch {
    sampleRecord = null;
    sampleError = '示例没有加载完成。可以重试，或返回训练导入自己的录像。';
    showSampleStatus();
  } finally {
    sampleRequest = null;
  }
}
function recordId(route) {
  return /^history\/(clip[12]|[a-f0-9]{64})$/.exec(route)?.[1];
}
function workspaceCommand(d) {
  switch (d.type) {
    case 'studio-source':
    case 'studio-source-ack':
    case 'studio-availability':
      send(train,d);
      break;
    case 'studio-pause':
      send(train,d);
      if (sampleReady) send(sample,{type:'motion-studio-suspend',token:sampleKey});
      if (recordFrame) send(recordFrame,d);
      break;
    case 'studio-action': {
      const action=d.action;
      if (action==='open-history') navigate('history');
      else if (['clip1','clip2'].includes(action?.openCache)) navigate('history/'+action.openCache);
      else if (typeof action?.openHistory==='string' && /^[a-f0-9]{64}$/.test(action.openHistory)) navigate('history/'+action.openHistory);
      else if (['import','open-result','save-result'].includes(action)) {
        navigate('train');
        send(train,d);
      }
      break;
    }
  }
}
function navigate(next) {
  if (!pages.includes(next) && !recordId(next)) return;
  if (location.hash !== '#' + next) {
    if (page==='history' && recordId(next)) window.history.pushState({fromRecordList:true},'','#'+next);
    else location.hash = next;
  }
  render(next);
}
function render(next) {
  if (next === page) return;
  const prior = page;
  const id = recordId(next), previousId = recordId(page);
  const tab = id ? 'history' : next;
  if (page === 'train' && editorReady) send(train,{type:'studio-pause'});
  if (page === 'sample' && sampleReady) send(sample,{type:'motion-studio-suspend',token:sampleKey});
  if (recordFrame) {recordFrame.remove();recordFrame=null;}
  page = next;
  document.querySelectorAll('nav a').forEach(a => {
    if (a.hash === '#' + tab) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  });
  pages.forEach(key => { el(key).hidden = key !== next; });
  el('record-back').hidden = !id;
  document.querySelector('.brand[href="#train"]').hidden = Boolean(id);
  if (id) {
    // The current training session may contain an unsaved report or a running
    // analysis. Load this saved record in its own editor with its own state.
    recordFrame = document.createElement('iframe');
    recordFrame.id = 'record';
    recordFrame.title = '训练记录复盘';
    const params = new URLSearchParams(id.startsWith('clip')?{cache:id}:{history:id});
    recordFrame.src = '/motion.html?workspace=1&studio=1#'+params;
    el('studio-content').append(recordFrame);
    el('record-back').focus({preventScroll:true});
  }
  if (next === 'train' && !train.hasAttribute('src')) train.src = '/motion.html?workspace=1&studio=1';
  if (next === 'history') {
    if (!history.hasAttribute('src')) history.src = '/motion-history.html?embedded=1';
    else send(history,{type:'motion-history-refresh',focus:previousId});
  }
  if (next === 'sample') loadSample();
  if (prior && document.documentElement.hasAttribute('data-motion-account')) {
    tabMotion?.cancel();
    const active = recordFrame || el(next);
    if (active?.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      tabMotion = active.animate([{ opacity: .8, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
        { duration: 190, easing: 'cubic-bezier(.16,1,.3,1)' });
    }
  }
  showSampleStatus();
  document.title = (id ? '训练记录复盘' : {train:'训练',sample:'示例复盘',history:'训练记录'}[next]) + ' · 运动复盘';
}
function renderLocation() {
  const route = location.hash.slice(1);
  render(pages.includes(route) || recordId(route) ? route : 'train');
}
window.addEventListener('hashchange',renderLocation);
el('record-back').addEventListener('click',event=>{
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (window.history.state?.fromRecordList) window.history.back();
  else {
    window.history.replaceState(null,'','#history');
    render('history');
  }
});
window.addEventListener('message', event => {
  if (event.origin !== location.origin || !event.data) return;
  const d = event.data;
  if (inWorkspace && event.source === parent) {
    workspaceCommand(d);
    return;
  }
  if (event.source === sample.contentWindow && d.type === 'squat-analysis-ready' && d.token === sampleKey) {
    clearTimeout(sampleTimer);
    if (sampleRecord) sampleError = '';
    sampleReady = true;
    deliverSample();
  }
  if (event.source === train.contentWindow) {
    if (d.type === 'studio-ready') editorReady = true;
    if (d.type === 'motion-studio-navigate') navigate(d.page);
    if (inWorkspace && trainingUpdates.has(d.type)) parent.postMessage(d,location.origin);
  }
  if (recordFrame && event.source === recordFrame.contentWindow && d.type === 'motion-studio-navigate') navigate(d.page);
  if (page === 'history' && event.source === history.contentWindow) {
    if (d.type === 'motion-studio-open-history' && /^[a-f0-9]{64}$/.test(d.id)) {
      navigate('history/'+d.id);
    }
    if (d.type === 'motion-studio-open-cache' && ['clip1','clip2'].includes(d.id)) {
      navigate('history/'+d.id);
    }
    if (d.type === 'motion-studio-navigate') navigate(d.page);
  }
});
el('retry').onclick = () => {
  sampleError = '';
  if (!sampleReady) sample.removeAttribute('src');
  showSampleStatus();
  loadSample();
};
document.querySelector('.skip').onclick = event => {
  event.preventDefault();
  el('studio-content').focus();
};
const preferences = el('preferences');
el('settings').onclick = () => {
  const appearance = getAppearance();
  preferences.querySelector('input[value="' + appearance.mode + '"]').checked = true;
  el('tint').value = 100 - appearance.tint;
  preferences.showModal();
};
el('done').onclick = () => preferences.close();
preferences.addEventListener('close', () => el('settings').focus());
preferences.addEventListener('click', event => {
  if (event.target !== preferences) return;
  const r = preferences.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) preferences.close();
});
preferences.addEventListener('change', e => {
  if (e.target.name === 'appearance') setAppearance({mode:e.target.value});
});
el('tint').oninput = e => setAppearance({tint:100 - Number(e.target.value)});
renderLocation();
if (inWorkspace) parent.postMessage({type:'studio-shell-ready'},location.origin);
