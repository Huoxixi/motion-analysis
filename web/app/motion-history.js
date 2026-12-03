import {RESULT_LIMIT, unpackResult} from './motion-result.js';
import {compareLaneLabel, compareHistory, intervalSummary, listHistory, readHistoryFile, rememberResult, removeHistory} from './motion-history-store.js';

const $ = id => document.getElementById(id);
const embedded = window.parent !== window && new URLSearchParams(location.search).get('embedded') === '1';
if (embedded) document.body.classList.add('embedded');
const viewNames = {side:'侧面',front:'正面'};
const fmt = n => Number.isFinite(n) ? n.toFixed(2) + ' 秒' : '待确认';
const timeOrRate = (n,unit) => Number.isFinite(n) ? n.toFixed(2) + ' ' + unit : '待确认';
const dateLabel = raw => raw && Number.isFinite(Date.parse(raw)) ?
  new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'short',day:'numeric'}).format(new Date(raw)) : '日期未记录';
let records = [], choosing = false, selected = [], sheetGeneration = 0, refreshTicket = 0;
function el(tag, text, css) {
  const n = document.createElement(tag);
  if (text !== null && text !== undefined) n.textContent = text;
  if (css) n.className = css;
  return n;
}
function button(label, action, css) {
  const b = el('button',label,css); b.type = 'button'; b.addEventListener('click',action); return b;
}
function message(t) { $('message').textContent = t; }
function glyph(item) {
  const node = el('span',null,'glyph');
  node.setAttribute('aria-hidden','true');
  if (item.preview) {
    const image=el('img'); image.alt=''; image.loading='lazy';
    image.src='data:image/jpeg;base64,'+item.preview; node.append(image);
    return node;
  }
  node.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3 13h4l3-8 4 14 3-9 2 3h2"/></svg>';
  return node;
}
function section(title, items, empty) {
  const sec = el('section'), list = el('ul',null,'group'); sec.append(el('h2',title),list);
  if (!items.length) list.append(el('li',empty,'empty'));
  for (const item of items) {
    const row = el('li',null,'row'), description = el('span',null,'description');
    const detail = [item.taskName,item.frontProjection?.text,item.kind === 'personal' ? dateLabel(item.dateTime) : null].filter(Boolean);
    description.append(el('strong',item.title), el('small',detail.join(' · ')));
    if (choosing) {
      const i = selected.indexOf(item.id);
      const label = !item.available ? '暂不可用' : i < 0 ? '选择' : i === 0 ? '第一组' : '第二组';
      const act = button('', () => {
        if (i !== -1) selected.splice(i,1);
        else if (selected.length < 2) selected.push(item.id);
        render();
      },'record-main record-choice');
      act.setAttribute('aria-pressed',String(i >= 0));
      act.setAttribute('aria-label',label+' '+item.title);
      act.disabled = !item.available || (i < 0 && selected.length === 2);
      act.dataset.record = item.id;
      act.append(glyph(item),description,el('span',label,'action'));
      row.append(act);
    } else {
      const main = item.available ? actionLink(item) : el('span');
      main.className = 'record-main';
      main.replaceChildren(glyph(item),description,el('span',item.available?'打开':'暂不可用','record-cue'));
      if (item.available) {
        main.dataset.record = item.id;
        main.setAttribute('aria-label','打开复盘 '+item.title);
        const info = button('详情',()=>details(item),'action');
        info.dataset.details = item.id;
        info.setAttribute('aria-label','查看详情 '+item.title);
        row.append(main,info);
      } else row.append(main);
    }
    list.append(row);
  }
  return sec;
}
function render() {
  const focused = $('records').contains(document.activeElement) ? document.activeElement.dataset : null;
  const personal = records.filter(r=>r.kind === 'personal');
  const query = $('filter').value.trim().toLocaleLowerCase();
  const filtered = records.filter(r=>[r.title,r.taskName,r.kind==='cache'?'示例训练':'我的训练'].some(v=>v?.toLocaleLowerCase().includes(query)));
  $('count').textContent = personal.length ? '已保存 '+personal.length+' 份复盘' : '';
  $('records').replaceChildren();
  const mine = filtered.filter(r=>r.kind==='personal');
  if (mine.length || (!query && $('retry-history').hidden)) $('records').append(section('我的训练',mine,'分析并保存后，复盘会出现在这里。'));
  const examples = filtered.filter(r=>r.kind==='cache');
  if (examples.length) $('records').append(section('示例训练',examples,''));
  if (query && !filtered.length) $('records').append(el('p','没有找到匹配的训练。','empty'));
  $('compare').disabled = records.filter(r=>r.available).length < 2 && !choosing;
  $('compare').textContent = choosing ? '取消对比' : '对比训练';
  $('compare').setAttribute('aria-pressed',String(choosing));
  $('compare-tray').hidden = !choosing;
  $('selection').textContent = selected.length ? '已选 ' + selected.length + ' / 2 组' : '选择两组训练';
  $('compare-go').disabled = selected.length!==2;
  if (focused?.record || focused?.details) {
    const key = focused.record ? 'record' : 'details';
    const target = [...$('records').querySelectorAll('[data-'+key+']')].find(n=>n.dataset[key]===focused[key]);
    target?.focus({preventScroll:true});
  }
}
async function refresh() {
  const ticket = ++refreshTicket;
  const [saved, catalog] = await Promise.allSettled([listHistory(), fetch('/api/app/motion/cached').then(r=>{
    if (!r.ok) throw Error(); return r.json();
  })]);
  if (ticket!==refreshTicket) return;
  if (saved.status==='fulfilled') {
    records = saved.value.sort((a,b)=>String(b.dateTime||'').localeCompare(String(a.dateTime||'')));
    if (!$('retry-history').hidden) message('');
    $('retry-history').hidden = true;
  } else {
    records = records.filter(r=>r.kind==='personal');
    message('本机训练记录暂时无法读取。');
    $('retry-history').hidden = false;
  }
  if (catalog.status==='fulfilled') records.push(...(catalog.value.results || []).filter(i=>/^clip[12]$/.test(i.id)).map(i=>({
    id:i.id,title:i.title,sourceSha:i.source_sha256,available:i.available,taskName:'自重双脚深蹲',kind:'cache'
  })));
  selected = selected.filter(id=>records.some(r=>r.id===id));
  render();
}
async function loadDetails(item) {
  if (item.kind==='personal') {
    const file=await readHistoryFile(item.id);
    const result=await unpackResult(await file.text());
    const p=result.payload;
    const images=new Map(p.frames.map(f=>[f.frame_id,f.jpeg]));
    return {...item,...intervalSummary(p.report),sourceSha:p.source_identity?.sha256 || null,
      imageAt:id=>images.get(id)?'data:image/jpeg;base64,'+images.get(id):null};
  }
  const response=await fetch('/api/app/motion/cached/'+item.id+'/report');
  if (!response.ok) throw Error('这份示例训练暂时无法读取。');
  const {report,frames}=await response.json();
  const images=new Map(frames.map(f=>[f.sample.frame_id,f.jpeg_url]));
  return {...item,...intervalSummary(report), imageAt:id=>images.get(id)||null};
}
function startSheet(title) {
  const ticket=++sheetGeneration;
  $('sheet-title').textContent=title;
  if (!$('sheet').open) $('sheet').showModal();
  $('sheet-body').replaceChildren(el('p','正在读取记录…','muted'));
  return ticket;
}
function actionLink(item) {
  const a=el('a','打开完整复盘','open-link');
  a.href='/motion-studio.html#history/'+encodeURIComponent(item.id);
  if (embedded) a.addEventListener('click',event=>{
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if ($('sheet').open) $('sheet').close();
    parent.postMessage({type:item.kind==='personal'?'motion-studio-open-history':'motion-studio-open-cache',id:item.id}, location.origin);
  });
  return a;
}
function detailRow(name,value) {
  const row=el('div'); row.append(el('dt',name),el('dd',value)); return row;
}
async function details(item) {
  const ticket=startSheet(item.title);
  try {
    const r=await loadDetails(item);
    if (ticket!==sheetGeneration) return;
    const dl=el('dl',null,'detail-list');
    dl.append(detailRow('动作',r.taskName),detailRow('分析采样',Number.isFinite(r.analysisHz)?Number(r.analysisHz.toFixed(2))+' 次/秒':'未记录'),detailRow('有效视角',r.views.map(v=>viewNames[v]).join('、')||'待确认'),
      detailRow('原片时长',fmt(r.duration)),detailRow(r.alternations!==null?'双踝交替候选':r.frontProjection?'侧面完整周期':'动作候选',(r.alternations??r.total)===null?'待确认':(r.alternations??r.total)+' 次'));
    const acts=el('div',null,'sheet-actions'); acts.append(actionLink(r));
    if(r.frontProjection)dl.append(detailRow('正面上下往返',r.frontProjection.count==null?'待确认':r.frontProjection.count+' 次'));
    $('sheet-body').replaceChildren(dl,acts);
    if (item.kind==='personal') {
      acts.append(button('从记录移除',()=>{
        const confirm=el('div'); confirm.append(el('p','移除这份记录？已下载的复盘文件仍可使用。'));
        confirm.append(button('保留',()=>details(item),'secondary'), button('确认移除',async()=>{
          try { await removeHistory(item.id); $('sheet').close(); message('已移除记录。'); await refresh(); }
          catch(e){ confirm.append(el('p',e.message)); }
        },'danger'));
        acts.replaceChildren(confirm);
      },'secondary'));
    }
  } catch(e) { if (ticket===sheetGeneration) $('sheet-body').textContent=e.message; }
}
function showEvidenceImage(frame,url,description) {
  const img=el('img');
  img.alt=description;
  img.onload=()=>{ if (frame.contains(img)) frame.toggleAttribute('data-portrait',img.naturalHeight>img.naturalWidth); };
  img.onerror=()=>{ if (frame.contains(img)) frame.replaceChildren(el('span','该帧图像不可用')); };
  frame.append(img);
  img.src=url;
}
function evidenceCard(entry,group,order) {
  const article=el('article');
  article.append(el('small',order?'第二组':'第一组','muted'),el('h3',entry.title));
  const frame=el('div',null,'frame'), info=el('p');
  article.append(frame,info);
  const open=actionLink(entry); open.className='record-link'; open.textContent='打开复盘';
  open.setAttribute('aria-label','打开'+(order?'第二组':'第一组')+'完整复盘');
  if (!group.length) {
    const first=entry.firstObserved, url=first && entry.imageAt(first.frame);
    if (url) {
      showEvidenceImage(frame,url,entry.title+'首个可回看观测');
      info.textContent='单独回看 · '+viewNames[first.view]+' '+fmt(first.time);
    } else frame.append(el('span','无可比的观测帧'));
    article.append(open);return article;
  }
  const select=el('select');
  select.setAttribute('aria-label',(order?'第二组':'第一组')+'动作');
  group.forEach((c,i)=>{const o=el('option','第 '+c.index+' 次 · '+fmt(c.peak));o.value=i;select.append(o);});
  function show(index) {
    const c=group[index], url=entry.imageAt(c.frame), label=c.lane==='ankles'?'交替时刻':'低位';
    frame.replaceChildren();frame.removeAttribute('data-portrait');
    if (url) {
      showEvidenceImage(frame,url,entry.title+' 第 '+c.index+' 次'+label+'骨架');
    } else frame.append(el('span','该帧没有骨架图'));
    info.textContent=label+' '+fmt(c.peak)+' · '+compareLaneLabel(c.lane);
  }
  if (group.length>1) { select.addEventListener('change',()=>show(+select.value)); article.append(select); }
  show(0);article.append(open);return article;
}
function comparison(a,b) {
  const body=$('sheet-body'), select=el('select',null,'side'), sideLabel=el('label','测量条件　');
  sideLabel.append(select); select.setAttribute('aria-label','测量条件');
  const lanes=[...new Set([...a.cycles,...b.cycles].map(c=>c.lane))];
  for (const s of lanes) {const o=el('option',compareLaneLabel(s));o.value=s;select.append(o);}
  if (lanes.length) select.value=lanes.find(s=>[a,b].every(r=>r.cycles.some(c=>c.lane===s))) || lanes[0];
  else sideLabel.hidden=true;
  const condition=el('label',null,'condition'), checkbox=el('input');
  checkbox.type='checkbox';condition.append(checkbox,document.createTextNode('我确认是同一练习者、相同机位和测量方向'));
  const result=el('div'), note=el('p',null,'muted');
  body.replaceChildren(sideLabel,result,condition,note);
  function update() {
    const data=compareHistory(a,b,select.value,checkbox.checked);
    const pair=el('div',null,'pair');
    pair.append(evidenceCard(a,data.groups[0],0),evidenceCard(b,data.groups[1],1));
    const table=el('table',null,'comparison'), head=el('thead'), tr=el('tr');
    ['指标','第一组','第二组','变化'].forEach(v=>tr.append(el('th',v))); head.append(tr);
    const rows=el('tbody');
    for(const m of data.metrics){const row=el('tr');row.append(el('td',m.label+(m.key==='cadence'?'':'中位数')),...m.values.map(v=>el('td',timeOrRate(v,m.unit))),
      el('td',m.delta===null?'—':(m.delta>0?'+':'')+timeOrRate(m.delta,m.unit)));rows.append(row);}
    table.append(head,rows);
    const count='第一组 '+data.groups[0].length+' 次、第二组 '+data.groups[1].length+' 次符合所选测量条件。';
    result.replaceChildren(pair,el('p',count,'muted'));
    if (a.task===b.task && data.groups.some(g=>g.length)) result.append(table);
    const eligible=!compareHistory(a,b,select.value,true).reason;
    condition.hidden=!eligible;
    note.textContent=data.reason||'变化为第二组减第一组。';
  }
  select.addEventListener('change',()=>{checkbox.checked=false;update();});
  checkbox.addEventListener('change',update);update();
}
$('compare-go').onclick=async()=>{
  if(selected.length!==2)return;
  const ticket=startSheet('训练对比');
  try{
    const [a,b]=await Promise.all(selected.map(id=>loadDetails(records.find(r=>r.id===id))));
    if(ticket===sheetGeneration)comparison(a,b);
  }catch(e){if(ticket===sheetGeneration)$('sheet-body').textContent=e.message;}
};
$('close').onclick=()=>$('sheet').close();
$('sheet').addEventListener('close',()=>{sheetGeneration++;$('sheet-body').replaceChildren();});
$('sheet').addEventListener('click',e=>{if(e.target===$('sheet')){
  const r=$('sheet').getBoundingClientRect();
  if (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) $('sheet').close();
}});
$('compare').onclick=()=>{choosing=!choosing;selected=[];render();};
$('retry-history').onclick=refresh;
$('filter').addEventListener('input',render);
$('import').onclick=()=>$('file').click();
$('file').onchange=async()=>{
  const file=$('file').files[0];$('file').value='';if(!file)return;
  $('import').disabled=true; message('正在校验复盘文件…');
  try{
    if(file.size>RESULT_LIMIT)throw Error('复盘文件超过 64 MiB。');
    const result=await unpackResult(await file.text());
    await rememberResult(result,file.name,file); await refresh();message('复盘已加入训练记录。');
  }catch(e){message(e.message);}finally{$('import').disabled=false;}
};
window.addEventListener('pageshow',refresh);
window.addEventListener('message',event=>{
  if (embedded && event.origin===location.origin && event.source===parent && event.data?.type==='motion-history-refresh') {
    const opener=[...$('records').querySelectorAll('[data-record]')].find(n=>n.dataset.record===event.data.focus);
    opener?.focus({preventScroll:true});
    refresh();
  }
});
window.addEventListener('focus',()=>{if(!$('sheet').open)refresh();});

