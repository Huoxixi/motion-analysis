// The index is compiled from the teaching draft and the enabled training cards.
// Search runs entirely in this document. Only IDs of opened topics are remembered.
const $=id=>document.getElementById(id);
const categories=['全部动作','徒手力量','拉伸放松','体态练习'];
const names=[/自重双脚深蹲|自重深蹲|徒手深蹲|深蹲|蹲起|squat/,/俯卧撑|伏地挺身|pushup/,/平板支撑|平板|肘撑|plank/,/臀桥|桥式|glutebridge|bridge/,/猫牛式|猫牛|猫式|牛式|catcow/];
const aliases=[
  ['屁股往哪 髋轨迹','屈膝 弯腿','回站 起身'],
  ['肘部 双肘 肘往哪 下落','身体起落 侧面 推起'],
  ['手肘 肘部 支点','塌腰 髋部 对齐','吸气 呼气 呼吸'],
  ['多高 桥顶 抬髋 高度','脚掌 着地 支撑 贴地'],
  ['吸气 呼气 拱背 呼吸','四点支撑 手和膝 膝盖放']
];
const cardAliases={depth:'多深 蹲多低 平行',capture:'怎么拍 机位 手机位置',knee_check:'内扣 膝内扣',heel:'抬跟 脚后跟',tempo:'速度 快慢',technique:'怎么做 标准姿势'};
const lookupSections=[
  ['muscles',/^(主要肌群|肌群|肌肉|主要肌肉|锻炼部位|练什么|练哪里|练哪儿|练哪块肌肉|发力部位|目标肌群)$/],
  ['steps',/^(怎么做|如何做|做法|怎么练|如何练|步骤|动作步骤|动作分解|动作演示|教学|白模|示范)$/],
  ['checks',/^(动作要点|动作要领|要领|标准动作|正确动作|标准姿势|标准|动作标准|正确姿势|注意事项|怎么做才标准)$/]
];
const normal=text=>text.toLowerCase().replace(/[\s，、。？?！!\-]/g,'');
const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

export function searchAtlas(entries,text,category=0){
  const query=normal(text);
  const named=names.findIndex(re=>re.test(query));
  const term=named<0?query:query.replace(names[named],'');
  const subject=term.replace(/^的/,'').replace(/(有哪些|是什么|是什么样的|如何|怎样|是什么样|怎么判断)$/,'');
  const section=lookupSections.find(([,pattern])=>pattern.test(subject))?.[0];
  if(section || (named>=0&&term==='知识库')){
    return entries.filter(item=>item.kind==='move'&&(named<0||named===item.id)&&(!category||item.action.cats.includes(category)))
      .map(item=>({...item,section}));
  }
  const ranked=[];
  for(const item of entries){
    if(category && !item.action.cats.includes(category)) continue;
    if(named>=0 && named!==item.id)continue;
    let score=0;
    if(!term)score=item.kind==='move'?100:0;
    else {
      const title=normal(item.title);
      const body=normal(item.search);
      if(title===term || title===query)score=100;
      else if(title.includes(term))score=75;
      else if(body.includes(term))score=55;
      else {
        const hits=item.words.filter(w=>w.length>1&&term.includes(w));
        if(hits.length)score=25+Math.max(...hits.map(w=>w.length));
      }
    }
    if(item.kind==='move'&&term.length>=2){
      const match=item.sections?.find(([,content])=>content.includes(term));
      if(match && score<60){
        ranked.push({item:{...item,section:match[0]},score:60});
        continue;
      }
    }
    if(score)ranked.push({item,score});
  }
  const matched=new Set();
  const exact=ranked.some(r=>r.score===100);
  return ranked.filter(r=>!exact||r.score===100).sort((a,b)=>b.score-a.score).map(r=>r.item)
    .filter(item=>!matched.has(item.id)&&matched.add(item.id));
}
function indexOf({actions,cards}){
  const entries=[];
  function add(id,kind,key,title,hint,terms,extra={}){
    const words=terms.filter(Boolean).flatMap(s=>s.split(' ')).map(normal);
    entries.push({action:actions[id],kind,key,title,hint,id,words,search:words.join(' '),...extra});
  }
  actions.forEach((a,i)=>{
    const sections=[['muscles',[...a.m,...a.lesson.roles]],['checks',a.lesson.standards.flat()],['steps',a.lesson.steps.flat()]]
      .map(([key,parts])=>[key,parts.map(normal).join(' ')]);
    add(i,'move','move-'+i,a.name,a.use,[a.tags,a.sub,a.use,...a.m,...a.cats.map(n=>categories[n])],{sections});
    a.q.forEach((title,j)=>add(i,'question','ask-'+i+'-'+j,title,a.name,[a.focus[j],aliases[i][j]],{part:j}));
  });
  for(const card of cards)add(0,'card','card-'+card.key,card.title,'自重深蹲 · '+card.category,
    [card.name,card.body,card.category,cardAliases[card.key],...(card.terms||[])],{card});
  return entries;
}
const chevron='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>';
// Search can locate an exercise section without turning the reading page into a Q&A.
const coreCards={basics:'muscles',technique:'steps',knees:'checks',practice:'checks',alignment:'checks'};
function sectionFor(item){
  if(item.section)return item.section;
  if(item.card)return coreCards[item.card.key]||'note';
  if(item.kind==='question'){
    const step=(item.id===0 && item.part<2)||(item.id===4 && item.part===0);
    return step?'steps':'checks';
  }
  return 'muscles';
}
function noteTitle(card){
  return card.key==='limits'?'录像的适用范围':card.name;
}
function sectionName(item){
  const section=sectionFor(item);
  if(section==='note')return noteTitle(item.card);
  if(item.kind==='move'&&!item.section)return item.action.use;
  return {muscles:'主要肌群',steps:'动作步骤',checks:'动作标准'}[section];
}
function row(item){
  return '<a href="#atlas/'+item.key+'" data-section="'+sectionFor(item)+'" class="atlas-row"><span aria-hidden="true" class="pose pose-'+item.id+'"></span>'+
    '<span>'+esc(item.action.name)+'<small>'+esc(sectionName(item))+'</small></span>'+chevron+'</a>';
}
function block(title,content,action=''){
  return '<section class="atlas-group"><header><h2>'+title+'</h2>'+action+'</header>'+content+'</section>';
}
// The same front/back artwork, mirrored highlights and anchors as in the five-action atlas.
const regions={
  chest:['M73 81Q80 62 99 63Q105 64 103 85Q101 93 85 93Q78 92 73 81Z',88,79],
  arm:['M222 83Q224 93 215 115L209 123Q211 111 206 106Q206 93 222 83Z',299,101],
  abs:['M91 95Q96 91 103 91L103 101Q98 103 92 103ZM92 105L103 103L103 115L92 116ZM92 118L103 117L103 128L93 128ZM93 130L103 130L103 160Q95 151 93 130Z',97,115],
  hip:['M250 142Q231 146 228 166L229 183Q233 179 246 178Q256 178 256 165Q256 149 250 142Z',274,161],
  spine:['M250 63Q255 60 256 66L256 145L253 152Q245 138 247 117Z',260,112],
  quad:['',78,201],glute:['',274,161]
};
function bodyMap({action:a,id}){
  const keys=[['quad','glute'],['chest','arm'],['abs','hip'],['abs','hip'],['abs','spine']][id];
  const marks=keys.map((key,i)=>{
    const [d,x,y]=regions[key],edge=i?344:16,c=key==='spine'?'#176ad4':'#c52032';
    const line='M'+x+' '+y+' L'+edge+' '+(y+42)+' V366 H'+(i?320:40);
    return (d?'<g fill="'+c+'" opacity=".8"><path d="'+d+'"/><path transform="translate('+(i?512:208)+' 0) scale(-1 1)" d="'+d+'"/></g>':'')+
      '<path d="'+line+'" stroke="white" stroke-width="4" fill="none"/><path d="'+line+'" stroke="'+c+'" stroke-width="1.6" fill="none"/><circle cx="'+x+'" cy="'+y+'" r="4" stroke="white" fill="'+c+'"/>';
  }).join('');
  const roles=a.lesson.roles.map((role,i)=>'<div><dt>'+esc(a.m[i])+'</dt><dd>'+esc(role)+'</dd></div>').join('');
  return '<section class="atlas-figure" data-lesson="muscles"><div class="lesson-copy">'+
    '<h2>'+(id===4?'主要肌群与活动部位':'主要肌群')+'</h2>'+
    '<p class="atlas-purpose">'+esc(a.use)+'</p><dl class="atlas-roles">'+roles+'</dl></div>'+
    '<figure class="atlas-muscles"><div class="atlas-body"><img '+(id?'class="neutral" ':'')+'src="/assets/motion-atlas-body.webp" alt="'+esc(a.m.join('和'))+'的正背面位置示意图"><svg viewBox="0 0 360 376" aria-hidden="true">'+marks+'</svg></div>'+
    '<figcaption aria-hidden="true">'+a.m.map(name=>'<span>'+esc(name)+'</span>').join('')+'</figcaption></figure></section>';
}
// The points are in the 512 × 384 illustration,
// not measured coordinates. Use the matching edition when outlining the joints.
const guides=[
  {focus:'下蹲时，髋向后下方移动',
   line:'M76 124 Q36 160 25 223 M10 198 L25 223 L49 206',points:[[118,259],[111,259]]},
  {focus:'双手撑稳，胸和髋一起起落',
   points:[[118,166,479,160],[118,154,478,152]]},
  {focus:'从侧面看，肩、髋、踝大致成线',
   points:[[39,244,220,213,373,187],[36,235,228,196,376,172]]},
  {focus:'髋抬到肩和膝的连线附近',
   points:[[98,128,232,186,346,235],[97,118,235,179,366,238]]},
  {focus:'呼气拱背，吸气舒展',
   line:'M195 131 Q275 21 374 91',points:[[284,64],[294,60]]}
];
// Only a targeted search adds a short technical note to the shared lesson.
const notes={
  capture:'手机放稳、镜头保持水平。看下蹲深度，从正侧面拍全近侧腿和脚边地面。看膝盖走向，从正面拍全双肩、双膝和双脚。',
  reference:'先对照同一目标下每次动作的表现。另一组更稳定时，由你决定是否更换个人参考组。',
  depth:'暂停在最低点，用侧面画面比较髋膝连线和脚边地面。取点不清时，前后拖动几帧再确认。',
  stance:'用正面画面比较两脚跟间距和肩宽，下次可以据此复现站姿。',
  angle:'膝盖越弯，膝内角越小，屈曲角越大，两者相加为 180°。',
  heel:'在侧面原片中慢放，观察鞋跟和地面有没有空隙。画面看不清时，无法确认脚跟是否抬起。',
  toe_travel:'分别找到髋部最低和膝盖最靠前的画面，比较两帧的时间。单凭膝盖超过鞋尖的距离无法判断动作好坏。',
  tempo:'从站稳后连续下降的第一刻计到低位，再从低位计到回站。阶段内的停顿也算在用时里。',
  compare:'在同一机位和目标下比较。两次都进入目标区间就都算达标，再看多次练习能否稳定做到。',
  asymmetry:'正面画面可以比较两侧膝盖相对脚踝的横向移动。两边的峰值可能出现在不同时间。',
  boundary:'接近目标边界时，取点稍有偏移就可能改变结果。先核对低位原图中的髋、膝和地面。',
  height:'髋到踝的画面高度下蹲时变小，起身时变大。可以用它找转折点，不能直接换算成厘米。',
  limits:'录像可用来核对动作时刻、画面位置、关节投影角度和用时。足底压力与肌肉出力无法据此测得。',
  trunk:'角度变大只表示肩髋连线更偏离竖直方向。判断背部形态还要回看原片。',
  hip:'髋内角变小，表示画面中躯干和大腿更靠近了。'
};
function withPose(id){
  const guide=guides[id];
  const marks=guide.points.map((p,i)=>{
    const line=p.length===6?'<path stroke-dasharray="9 8" d="M'+p[0]+' '+p[1]+' L'+p[4]+' '+p[5]+'"/>':'';
    return '<g class="guide-'+i+'">'+line+p.map((x,j)=>j%2?'':'<circle cx="'+x+'" cy="'+p[j+1]+'" r="9"/>').join('')+'</g>';
  }).join('');
  return '<div class="pose pose-'+id+'" role="img" aria-label="'+guide.focus+'"><svg viewBox="0 0 512 384" aria-hidden="true">'+
    (guide.line?'<path d="'+guide.line+'"/>':'')+marks+'</svg></div>';
}
function topic(item){
  const {action:a,id,card}=item;
  const credit=id?'<details class="atlas-source"><summary>示范依据</summary><p>'+esc(a.evidence)+'</p><a href="https://www.acefitness.org/resources/everyone/exercise-library/'+esc(a.ref)+'/" target="_blank" rel="noopener noreferrer">ACE · '+esc(a.refTitle)+'</a>'+
    (id===3?'<a href="https://www.mayoclinic.org/healthy-lifestyle/fitness/in-depth/core-strength/art-20546851" target="_blank" rel="noopener noreferrer">Mayo Clinic · Bridge</a>':
      id===4?'<a href="https://blogs.nyit.edu/cfe-weekly-teaching-notes/simple_stress_relief" target="_blank" rel="noopener noreferrer">New York Tech · Cat-Cow</a>':'')+'</details>':'';
  const lesson=a.lesson;
  const line=([label,copy])=>'<li><strong>'+esc(label)+'</strong><span>'+esc(copy)+'</span></li>';
  const note=sectionFor(item)==='note'?'<section class="atlas-note" data-lesson="note"><h2>'+esc(noteTitle(card))+'</h2><p>'+
    esc(notes[card.key]||card.explanation.split('。')[0]+'。')+'</p></section>':'';
  return '<div class="atlas-reading"><header><button type="button" data-back class="atlas-back">'+chevron+'返回</button>'+
    '<h1 tabindex="-1">'+esc(a.name)+'</h1></header>'+
    bodyMap(item)+
    '<section class="atlas-guide" data-lesson="steps"><div class="lesson-copy"><h2>动作步骤</h2>'+
    '<ol>'+lesson.steps.map(line).join('')+'</ol></div><div class="guide-art">'+withPose(id)+'</div></section>'+
    '<section class="atlas-checks" data-lesson="checks"><h2>动作标准</h2><ul>'+lesson.standards.map(line).join('')+'</ul></section>'+
    note+credit+
    '<footer><p>'+(a.sample?'可在演示中对照 1 段真人实拍':'暂无实拍素材，视频对照不可用')+'</p>'+
    '<button type="button" data-demo><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14l12-7Z"/></svg>观看白模演示</button></footer></div>';
}
export function initAtlas(){
  const root=$('atlas'),input=$('atlas-input'),browse=$('atlas-browse'),detail=$('atlas-detail'),list=$('atlas-list'),cats=$('atlas-categories');
  const account=document.documentElement.dataset.motionAccount||'local';
  const guest=document.documentElement.hasAttribute('data-motion-demo');
  const storage='motion-atlas-v1-'+account;
  let entries,moves,recent=[],category=0,route='',request,figure='female',lastFocus;
  if(!guest)try{
    const pref=JSON.parse(localStorage.getItem(storage)||'{}');
    if(Array.isArray(pref.recent))recent=pref.recent.slice(0,4);
    if(pref.figure==='male')figure='male';
  }catch{}
  function save(){
    if(!guest)try{localStorage.setItem(storage,JSON.stringify({recent,figure}));}catch{}
  }
  root.dataset.figure=figure;
  document.querySelectorAll('[name=illustration]').forEach(r=>{
    r.checked=r.value===figure;
    r.onchange=()=>{root.dataset.figure=figure=r.value;save();};
  });
  function showList(){
    if(!entries)return;
    const text=input.value.trim(),filter=category!==0||route==='all'||text;
    browse.classList.toggle('filtering',Boolean(filter));
    $('atlas-clear').hidden=!input.value;

    cats.innerHTML=[1,2,3,0].map((n,i)=>'<button type="button" data-cat="'+n+'" aria-pressed="'+(!text&&category===n&&!!filter)+'"><span class="cat-'+i+'"></span>'+categories[n]+'</button>').join('');
    const suggested=recent.map(k=>moves[entries.find(e=>e.key===k)?.id])
      .filter((e,i,items)=>e&&items.findIndex(item=>item?.id===e.id)===i);
    if(!filter){
      const items=suggested.length?suggested:['move-0','move-3','move-4'].map(k=>entries.find(e=>e.key===k));
      list.innerHTML=block(suggested.length?'最近查看':'常用动作',items.map(row).join(''));
    }else{
      const matches=searchAtlas(entries,text,category);
      const content=matches.length?matches.map(row).join(''):
        '<p class="no-match">暂未收录相关内容。试试「臀桥」「手肘」或「深蹲怎么拍」。</p>';
      list.innerHTML=block(text?'搜索结果 · '+matches.length:categories[category],content,text?'':'<button type="button" data-home>返回首页</button>');
    }
  }
  const player=$('atlas-player');
  function closeDemo(){
    if(history.state?.atlasDemo)history.back();
    else{
      history.replaceState({},'','#atlas/'+route);
      player.close();
    }
  }
  player.addEventListener('cancel',e=>{e.preventDefault();closeDemo();});
  $('demo-close').onclick=closeDemo;
  async function openDemo(item){
    player.showModal();
    $('demo-name').textContent=item.action.name+' · 白模演示';
    $('demo-loading').hidden=false;
    $('demo-loading').textContent='正在加载白模…';
    $('demo-controls').hidden=$('demo-stage').hidden=true;
    try{
      const {start}=await import('./motion-atlas-player.js');
      if(player.open && item.key===route)await start(item,figure);
    }catch(error){
      console.error(error);
      $('demo-loading').hidden=false;
      $('demo-loading').textContent='白模加载失败，请检查网络和浏览器的 WebGL 支持后重试。';
    }
  }
  function draw(){
    const demo=location.hash==='#atlas/'+route+'/demo';
    if(player.open&&!demo){player.close();if(detail.dataset.reading===route)return;}
    const item=entries.find(e=>e.key===route);
    detail.hidden=!item;browse.hidden=!!item;
    if(item){
      const seen=new Set([item.id]);
      recent=[moves[item.id].key,...recent.filter(k=>{
        const prev=entries.find(e=>e.key===k);
        return prev && !seen.has(prev.id) && seen.add(prev.id);
      })].slice(0,4);save();
      if(demo && detail.dataset.reading===route){if(!player.open)openDemo(item);return;}
      detail.dataset.reading=route;
      detail.innerHTML=topic(item);
      root.scrollTop=0;
      const target=history.state?.lesson||sectionFor(item);
      const anchor=target!=='muscles'&&detail.querySelector('[data-lesson="'+target+'"]');
      const heading=anchor?anchor.querySelector('h2'):detail.querySelector('h1');
      heading.tabIndex=-1;
      heading.focus({preventScroll:true});
      if(anchor){
        anchor.classList.add('located');
        const offset=anchor.getBoundingClientRect().top-root.getBoundingClientRect().top;
        root.scrollTop=Math.max(0,offset-detail.querySelector('header').offsetHeight-24);
      }
      if(demo)openDemo(item);
    }else{
      delete detail.dataset.reading;
      category=Number(/^cat-([123])$/.exec(route)?.[1]||0);
      if(route!=='search')input.value='';
      showList();
      root.scrollTop=history.state?.atlasScroll||0;
      if(lastFocus){
        [...list.querySelectorAll('a')].find(a=>a.hash===lastFocus)?.focus({preventScroll:true});
        lastFocus=null;
      }
    }
  }
  async function show(hash){
    route=hash.split('/')[1]||'';
    if(route==='cards')route='move-0';
    if(entries)return draw();
    if(request)return;
    try{
      request=fetch('/assets/motion-atlas.json');
      const res=await request;
      if(!res.ok)throw Error();
      entries=indexOf(await res.json());
      moves=entries.filter(e=>e.kind==='move');
      draw();
    }catch{
      list.innerHTML='<p>知识库未能加载。</p><button type="button" data-retry>重新加载</button>';
    }finally{request=null;}
  }
  function change(next){
    history.replaceState({},'','#atlas'+(next?'/'+next:''));
    show(location.hash.slice(1));
    root.scrollTop=0;
  }
  function search(){
    change(input.value.trim()?'search':'');
  }
  input.addEventListener('input',e=>{if(!e.isComposing)search();});
  input.addEventListener('compositionend',search);
  $('atlas-clear').onclick=()=>{change('');input.focus();};
  $('atlas-search').onsubmit=e=>{
    e.preventDefault();
    if(!input.value.trim())return input.focus();
    search();
    list.querySelector('a.atlas-row')?.focus();
  };
  root.addEventListener('click',e=>{
    const button=e.target.closest('button');
    const link=e.target.closest('a');
    if(link?.hash.startsWith('#atlas/')&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){
      e.preventDefault();
      history.replaceState({...history.state,atlasScroll:root.scrollTop},'');
      if(!browse.hidden)lastFocus=link.hash;
      history.pushState({fromAtlas:true,lesson:link.dataset.section},'',link.hash);
      show(link.hash.slice(1));
    }
    if(!button)return;
    const data=button.dataset;
    if('cat' in data)change(+data.cat?'cat-'+data.cat:'all');
    if('home' in data)change('');
    if('retry' in data)show(location.hash.slice(1));
    if('back' in data)history.state?.fromAtlas?history.back():change('');
    if('demo' in data){
      history.pushState({atlasDemo:true},'','#atlas/'+route+'/demo');
      draw();
    }

  });
  return {show};
}
