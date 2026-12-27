import {getAppearance,setAppearance} from './appearance.js';

import {initAtlas} from './motion-atlas.js';

const el = id => document.getElementById(id);
const pages = ['atlas','twin','train','sample','history'];
const train = el('train'), sample = el('sample'), history = el('history');
const messageBox = el('load-message');
const room=el('room');
let roomReady=false, roomTimer;
function roomState(){
  if(roomReady)send(room,{type:'squat-room-visibility',active:page==='twin',appearance:getAppearance().mode});
}
function mountRoom(){
  if (room.hasAttribute('src')) return roomState();
  room.src='/squat-room.html';
  roomTimer=setTimeout(()=>{
    el('room-loading').querySelector('p').textContent='三维示范加载较慢，可先看示例复盘。';
  },12000);
}
function showSample(index,time){
  if (Number.isInteger(index) && Number.isFinite(time)) {
    sampleMoment={index,time};
    if (sampleReady && sampleRecord) {
      send(sample,{type:'motion-studio-position',token:sampleKey,moment:sampleMoment});
      sampleMoment=null;
    }
  }
  navigate('sample');
}
document.addEventListener('studio-appearance',roomState);
const inWorkspace = parent !== window && new URLSearchParams(location.search).get('workspace') === '1';
if (inWorkspace) document.documentElement.dataset.workspaceEmbedded = 'true';
// Only the active training editor owns the workbench's shared video. A saved
// record and the example use the same reader but have independent sources.
const trainingUpdates = new Set(['studio-ready','studio-source-ready','studio-source-state',
  'studio-local-source','studio-source-rejected','studio-import-request','studio-local-file-request',
  'studio-report-active','studio-notice']);
let page, editorReady = false, recordFrame = null;
let sampleKey, sampleReady = false, sampleRecord = null, sampleError = '', sampleRequest = null, sampleTimer, sampleMoment=null;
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
    send(sample, {type:'motion-studio-record', token:sampleKey, generation:1, record:sampleRecord, mediaUrl:'/assets/motion-sample.mp4',moment:sampleMoment});
    sampleMoment=null;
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
    if (page==='twin' && next==='sample') window.history.pushState({fromTwin:true},'','#sample');
    else if (page==='history' && recordId(next)) window.history.pushState({fromRecordList:true},'','#'+next);
    else location.hash = next;
  }
  render(next);
}
function render(next) {
  if (next === page) {
    if(next==='atlas') atlas.show(location.hash.slice(1));
    return;
  }
  const prior = page;
  if(prior==='atlas' && el('atlas-player').open)el('atlas-player').close();
  const id = recordId(next), previousId = recordId(page);
  const tab = id ? 'history' : next==='sample' ? 'twin' : next;
  if (page === 'train' && editorReady) send(train,{type:'studio-pause'});
  if (page === 'sample' && sampleReady) send(sample,{type:'motion-studio-suspend',token:sampleKey});
  if (recordFrame) {recordFrame.remove();recordFrame=null;}
  page = next;
  if (prior==='twin') roomState();
  document.querySelectorAll('.top nav a').forEach(a => {
    a.dataset.target ||= a.hash;
    const selected=a.dataset.target==='#'+tab;
    if(selected)a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
    // Only the explicit back control returns from a child to its parent.
    if(selected && (id||next==='sample')){
      a.removeAttribute('href');
      a.setAttribute('aria-disabled','true');
    }else{
      a.href=a.dataset.target;
      a.removeAttribute('aria-disabled');
    }
  });
  pages.forEach(key => { el(key).hidden = key !== next; });
  el('record-back').hidden = !id;
  el('sample-back').hidden = next!=='sample';
  el('brand').hidden = Boolean(id)||next==='sample';
  if (next==='sample') el('sample-back').focus({preventScroll:true});
  if (next==='twin') mountRoom();
  if (next==='atlas') atlas.show(location.hash.slice(1));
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
  document.title = (id ? '训练记录复盘' : {atlas:'动作百科',twin:'数字分身',train:'视频分析',sample:'示例复盘',history:'训练记录'}[next]) + ' · 运动复盘';
}
function renderLocation() {
  const route = location.hash.slice(1);
  render(pages.includes(route) || recordId(route) ? route : route.startsWith('atlas/') || !inWorkspace ? 'atlas' : 'train');
}
window.addEventListener('hashchange',renderLocation);
el('sample-back').addEventListener('click',event=>{
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if(window.history.state?.fromTwin)window.history.back();
  else {
    window.history.replaceState(null,'','#twin');
    render('twin');
  }
});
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
  if (event.source===room.contentWindow) {
    if(d.type==='squat-room-ready'){
      clearTimeout(roomTimer);
      roomReady=true;
      send(room,{type:'squat-room-open',host:'studio',studio:true,embedded:true,appearance:getAppearance().mode});
      roomState();
      el('room-loading').hidden=true;
    }
    if(d.type==='squat-room-failed'){
      clearTimeout(roomTimer);
      el('room-loading').querySelector('p').textContent='三维视图加载失败，请刷新页面或查看示例原片。';
    }
    if(page==='twin' && d.type==='squat-room-return'){
      if(d.route==='sample'||d.route==='evidence') showSample(d.index,d.time);
      else if(['train','history','atlas'].includes(d.route))navigate(d.route);
    }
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
const coachSettings = el('coach-api-settings');
const coachForm = el('coach-api-form');
const coachBase = el('coach-base-url');
const coachKey = el('coach-api-key');
const coachStatus = el('coach-api-status');
const coachConfigUrl = '/api/app/motion/coach-config';

function renderCoachConfig(config) {
  coachBase.replaceChildren(...config.bases.map(base=>new Option(base,base)));
  if(config.base_url)coachBase.value=config.base_url;
  el('coach-model').value=config.model||'';
  el('clear-coach-api').hidden=!config.configured;
  coachStatus.textContent=config.configured?'API 已配置，发送问题时启用。':'当前使用本地解读。';
}
async function changeCoachConfig(body) {
  coachForm.setAttribute('aria-busy','true');
  coachStatus.textContent='正在保存…';
  try {
    const response=await fetch(coachConfigUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!response.ok)throw Error('invalid');
    renderCoachConfig(await response.json());
  } catch {
    coachStatus.textContent='配置未保存，请检查 API 地址、模型名称和 Key。';
  } finally {
    coachKey.value='';
    coachForm.removeAttribute('aria-busy');
  }
}
coachSettings.addEventListener('toggle',async()=>{
  if(!coachSettings.open)return;
  try {
    const response=await fetch(coachConfigUrl);
    if(!response.ok)throw Error('unavailable');
    renderCoachConfig(await response.json());
  } catch {
    coachStatus.textContent='连接分析服务后可配置 API。';
  }
});
coachForm.addEventListener('submit',event=>{
  event.preventDefault();
  if(coachForm.hasAttribute('aria-busy'))return;
  changeCoachConfig({base_url:coachBase.value,model:el('coach-model').value.trim(),api_key:coachKey.value.trim()});
});
el('clear-coach-api').addEventListener('click',()=>{
  if(!coachForm.hasAttribute('aria-busy'))changeCoachConfig({action:'clear'});
});
el('settings').onclick = () => {
  const appearance = getAppearance();
  preferences.querySelector('input[value="' + appearance.mode + '"]').checked = true;
  el('tint').value = 100 - appearance.tint;
  preferences.showModal();
};
el('done').onclick = () => preferences.close();
preferences.addEventListener('close', () => {coachKey.value='';el('settings').focus();});
preferences.addEventListener('click', event => {
  if (event.target !== preferences) return;
  const r = preferences.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) preferences.close();
});
preferences.addEventListener('change', e => {
  if (e.target.name === 'appearance') setAppearance({mode:e.target.value});
});
el('tint').oninput = e => setAppearance({tint:100 - Number(e.target.value)});
const atlas=initAtlas();
renderLocation();
if (inWorkspace) parent.postMessage({type:'studio-shell-ready'},location.origin);
