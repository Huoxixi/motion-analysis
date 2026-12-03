// Display/export the same source-timed backend evidence, with no second formula.
export const ASSESSMENT_VERSION='squat-evidence-assessment-v8';
export const isSupportedAssessment=a=>['squat-descriptive-assessment-v1','squat-evidence-assessment-v2','squat-evidence-assessment-v3','squat-evidence-assessment-v4','squat-evidence-assessment-v5','squat-evidence-assessment-v6','squat-evidence-assessment-v7',ASSESSMENT_VERSION].includes(a?.version);
const safeSummary=(u,a)=>['squat-evidence-assessment-v6','squat-evidence-assessment-v7',ASSESSMENT_VERSION].includes(a?.version)?u:u?{...u,actions:[],body:[],next:'本次没有确认需要纠正的动作，不要求改变脚距、脚尖、蹲深或腰背姿态。',scope:'没有提出纠正建议，不代表动作已经达标。'}:null;
const safeFeet=f=>f?{...f,observed_facts:f.observed_facts||f.recommendations||[],recommendations:[],next_observation:'当前只保留脚位事实，不据此要求调整。'}:null;
export const depthClassLabel=c=>({shallow:'较浅',medium:'中等深蹲',deep:'较深下蹲',medium_or_deep:'中等及以上',boundary_crossing:'跨90°分界'}[c]||c);
const labels={front:'正面',side:'侧面'};
export function assessmentAt(report,time){
  const values=isSupportedAssessment(report?.squat_assessment)?report.squat_assessment.observations:[];
  let found=null;for(const x of values){if(x.source_seconds<=time+1e-6)found=x;else break;}
  return found&&time-found.source_seconds<=.21?found:null;
}
export function assessmentModel(report){
  const a=report?.squat_assessment;
  if(!isSupportedAssessment(a))return {version:null,title:'这份记录没有可读取的低位／双足分析',facts:[],focus:[],items:[],suggestions:[],goal_status:'goal_not_selected',goal_unavailable:[],next:'原回放和双侧测量仍可使用；缺少原生足点的旧文件不能从骨架图片补算。',limits:['未重新推理，也没有把旧结果标成新分析。']};
  const windows=a.low_windows||[];
  const facts=windows.map(w=>({time:w.anchor_seconds,end:w.end,text:`${labels[w.view]||'待确认'}：${w.start.toFixed(3)}–${w.end.toFixed(3)}秒。${w.completion_text||(w.complete_candidate?'旧版高度回升候选；尚未核对站立边界。':'旧版已见运动片段。')}髋踝投影低位候选 ${w.anchor_seconds.toFixed(3)}秒。${w.hold_candidates.length?w.hold_candidates.map(h=>`连续停留候选 ${h.start.toFixed(3)}–${h.end.toFixed(3)}秒，观测约${h.observed_seconds.toFixed(2)}秒。`).join(''):'没有满足当前连续观测判据的停留候选；不代表没有短暂停留。'}`}));
  const counts=a.reconciliation;
  for (const step of report.excluded_squat_events || []) {
    if (step.reason !== 'observed_stepping' || ![step.start,step.peak,step.end].every(Number.isFinite)) continue;
    facts.push({time:step.peak,end:step.end,text:`${step.start.toFixed(2)}–${step.end.toFixed(2)} 秒，一脚迈出时对侧膝保持伸直，髋部没有明显下降。这段迈步已从深蹲次数中排除。`});
  }
  facts.unshift({time:null,text:counts?`观察到侧面动作片段 ${counts.side_motion_episodes} 段，其中同一原选侧的完整循环候选 ${counts.complete_selected_chain_candidates} 次；原膝角计数 ${report.candidate_cycles??'待确认'} 保留。正面投影片段 ${counts.frontal_projection_episodes} 段另列，均不是合格次数。`:`原膝角循环候选 ${report.candidate_cycles??'待确认'} 次，原计数未改。这份文件保留旧版高度回升说明，可更新复盘以核对起止边界。`});
  if(!windows.length)facts.push({time:report.samples?.[0]?.source_seconds??null,text:'未形成可描述的低位片段；原视频时刻、双侧测量和缺测仍保留。'});
  const items=a.items.filter(x=>x.item_id!=='SQ-PHASE-001').map(x=>({...x,suggestion:null,
    status:x.decision==='instruction_available'?'已有观测，未确认错误':x.decision==='descriptive_only'?'已有描述，暂不判标准':x.decision==='partial_evidence'?'部分可测，暂不判标准':'证据不足',
    missing_explanation:x.fact_available?'':x.item_id==='SQ-SIDE-003'?'当前没有独立腰椎／骨盆观测。':!report.samples?.some(s=>s.view===x.view)?`本段没有${labels[x.view]}观测，无法判断这一项。`:a.observations.filter(o=>o.view===x.view).every(o=>o.reason==='native_observation_not_saved')?'这份旧记录未保存所需原生坐标。':'所需关节缺测或资格不足；不能据此判断动作错误。',
    readings:Object.entries(x.observed_values||{}).map(([key,value])=>({key,label:a.definitions[key]?.label||key,value,unit:a.definitions[key]?.unit||'',definition:a.definitions[key]?.definition||'',summary:x.summary?.[key]}))}));
  const focus=windows.slice(0,2).map(w=>({time:w.anchor_seconds,text:`先看${labels[w.view]}低位 ${w.anchor_seconds.toFixed(3)}秒及前后，核对本次投影观测是否可信。`}));
  const missing=a.observations.find(x=>x.reason&&windows.some(w=>x.source_seconds>=w.start&&x.source_seconds<=w.end));
  if(missing)focus.push({time:missing.source_seconds,text:'这段动作内有缺测／待确认；该处不判断，不能当动作错误。'});
  if(!focus.length)focus.push(...facts.filter(x=>Number.isFinite(x.time)).slice(0,1));
  const evaluation=a.practice_evaluation;
  const current=['squat-practice-evaluation-v6','squat-practice-evaluation-v7','squat-practice-evaluation-v8'].includes(evaluation?.version);
  const depth=current?[]:a.depth_goal_feedback?.results||[];
  const measured=(evaluation?.results||[]).flatMap((r,i)=>r.topics?.length?r.topics.map(t=>({
    label:`动作 ${i+1} · ${labels[r.view]} · ${t.label}`,fact:t.basis,try_next:t.advice,limit:t.details.join(' '),time:t.time
  })):(r.coaching?.items||[]).map(c=>({
    label:`动作 ${i+1} · ${labels[r.view]}`,fact:c.text,try_next:c.cue,limit:'',time:c.time
  })));
  const userSummary=current?{
    headline:measured.length?'各动作的观测与回看时刻':'这份记录缺少可判断的动作片段。',
    goal_text:a.depth_goal==='parallel'?'本次深度目标为大腿接近平行地面。':'正面看脚尖、站距和双膝走向，侧面看膝盖前移、低位深度和蹲起节奏。',
    actions:[],body:measured,unknown:a.user_summary?.unknown?.filter(x=>!x.includes('蹲深'))||[],
    next:'',scope:'数字来自固定机位下的画面投影。'
  }:safeSummary(a.user_summary,a);
  const suggestions=a.goal_feedback?.suggestions||[],foot=safeFeet(a.foot_feedback);
  return {version:a.version,title:'这次深蹲的表现',current_coaching:current,user_summary:userSummary,facts,focus:focus.slice(0,3),items,suggestions,depth,
    goal_status:a.goal_feedback?.status||'goal_not_selected',goal_unavailable:a.goal_feedback?.unavailable||[],foot,
    next:current?(measured[0]?.try_next||'保留原动作回看。'):depth.length?depth[0].text:'本次没有确认需要纠正的动作，不要求改变脚距、脚尖、蹲深或腰背姿态。',
    limits:['低位与停留为实验候选；模型资格不证明实际可见或定位正确。','脚距和脚轴为图像投影；教学提示不等于姿势认证，不输出厘米或真实地面脚角。','腰椎／骨盆缺少独立测量；该项不足不阻断其他提示。']};
}
export function assessmentMarkdown(report){
  const m=assessmentModel(report),a=report?.squat_assessment;
  return ['## 低位与双足复盘',`派生版本：${m.version||'旧文件无此分析'}；原推理：${report.app_revision} / ${report.analysis_version}`,
    ...(m.user_summary?['### 本次反馈',m.user_summary.headline,...(m.user_summary.actions.length?['### 有依据的纠正建议',...m.user_summary.actions.flatMap(x=>[x.title,x.text,'回看依据：'+x.time+'秒；规则：'+x.rule_id])]:m.current_coaching||m.depth?.length?[]:['本次未确认具体动作错误，不生成调整建议。']),...m.user_summary.body.flatMap(x=>[x.label+(Number.isFinite(x.time)?' · 原视频 '+x.time.toFixed(2)+' 秒':''),x.fact,x.try_next,...(x.limit?[x.limit]:[])]),'### 这次暂时判断不了',...m.user_summary.unknown,m.user_summary.next,m.user_summary.scope]:[]),
    ...(m.user_summary?.front_reviews?.length?['### 正面脚位分析',...m.user_summary.front_reviews.flatMap(f=>[f.measurement_text,f.text,`回看：${f.time}秒；画面脚轴不是地面脚尖角，不给转脚或厘米处方。`,...f.reference_ids.map(id=>`资料：[${a.references[id]?.title||id}](${a.references[id]?.url||''})`)])]:[]),
    ...(m.depth?.length?['### 深度目标的原值与依据',...m.depth.flatMap(d=>[d.text,`源时间 ${d.time}秒；左膝屈曲 ${d.values_by_side.left}°，右膝屈曲 ${d.values_by_side.right}°；${d.classification?`左侧 ${depthClassLabel(d.side_classes.left)}，右侧 ${depthClassLabel(d.side_classes.right)}；≤90°较浅，90°以上至110°中等，110°以上较深`:`练习目标 ${d.min}—${d.max}°`}。`,...d.reference_ids.map(id=>`资料：[${a.references[id].title}](${a.references[id].url})`),d.classification?'分类采用文献90°/110°分界；90°轻提醒是本次练习设置；超过135°延续较深标签，不据此要求蹲浅或确认安全。当前比较双侧2D投影。':'范围来自文献深度分类的项目练习目标；当前比较双侧2D投影，不是已验证的三维姿势合格判断。'])]:[]),
    '### 测量与阶段详情',...m.facts.map(x=>x.text),'### 先看哪1—3处',...m.focus.map(x=>x.text),
    '### 可选节奏练习目标（不是动作纠错）',...(m.suggestions.length?m.suggestions.flatMap(s=>[s.text,`依据源时间：${s.start}–${s.end}秒；规则：${s.rule_id}；${s.limits}`,`资料：[${a.references?.['REF-SQUAT-TEMPO-001']?.title||'ACE受控动作练习'}](${a.references?.['REF-SQUAT-TEMPO-001']?.url||'https://www.acefitness.org/continuing-education/certified/september-2026/9193/body-weight-training-by-design-programming-for-every-fitness-goal/'})；2秒来自用户选择，不是资料规定的合格线。`]):m.goal_unavailable.length?m.goal_unavailable.map(x=>x.text):['尚未选择节奏练习目标；不自动要求改变速度。']),
    '### 脚位观测（不据此要求调整）',...(m.foot?.observed_facts?.map(c=>c.fact+' 回看源时间 '+c.evidence_seconds+'秒。')||['本次没有可用脚位观测。']),
    ...(m.foot?.catalog?['### 知识库中的不同起始方案',...m.foot.catalog.profiles.map(p=>`${p.label}：${p.width_instruction}；${p.heading_instruction}。`),m.foot.limits]:[]),
    ...m.items.flatMap(x=>[`### ${x.label}：${x.status}`,
      ...x.readings.map(v=>`${v.label}：${Number.isFinite(v.value)?v.value.toFixed(3)+v.unit:'缺测'}（源时间 ${x.evidence_seconds??'待确认'}秒）；定义：${v.definition}。本视角有效／缺测 ${v.summary?.count??0}/${v.summary?.missing??0}。`),
      ...(x.missing_explanation?[x.missing_explanation]:[]),...(x.suggestion?[`本次教学提示：${x.suggestion}`]:[]),`限制：${x.limitation}`,`参考：${x.reference_ids.map(id=>{const ref=a?.references?.[id];return ref?`[${ref.title}](${ref.url})（${id}; ${ref.version}）${ref.correction_url?` [勘误](${ref.correction_url})`:''}`:id;}).join('、')}；适用判断：${x.reference_applicability}。`,
      `下次观察：${x.next_observation}`]),'### 下次观察什么',m.next,...m.limits,
    a?`厘米／真实脚角处方：${a.numeric_prescriptions_enabled?'已启用':'关闭'}；动作标准自动判断：${a.automatic_correctness_enabled?'已启用':'关闭'}。`:'旧结果不推定新观测。'].join('\n\n');
}
export function assessmentComparison(a,b){
  if(!a||!b)return '添加另一份复盘后可分别回看；当前没有第二份结果。';
  const x=a.squat_assessment,y=b.squat_assessment;
  return `低位分析版本：${x?.version||'旧文件未保存'} / ${y?.version||'旧文件未保存'}。原推理${a.app_revision===b.app_revision&&a.analysis_version===b.analysis_version?'版本相同':'版本不同'}；两次各自回看，不自动配准阶段、不计算改善分数或脚距调整量。`;
}
