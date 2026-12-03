// Display/workflow state only. These helpers never alter model observations.
export const TASKS=Object.freeze(['skeleton','motion','background']);
export function taskChoices(input){const valid=Array.isArray(input)?TASKS.filter(k=>input.includes(k)):[];return valid.length?valid:['skeleton','motion'];}
export function newTaskRun(choices){return Object.fromEntries(taskChoices(choices).map(k=>[k,{status:k==='background'?'unavailable':'waiting',done:0,total:0}]));}
export function cancelTask(run,key){if(!run[key]||!['waiting','running'].includes(run[key].status))return;run[key].status='cancelled';}
export function activeTasks(run){return Object.values(run).some(t=>['waiting','running'].includes(t.status));}
export function finishTasks(run,lifecycle){for(const task of Object.values(run)){if(!['running','waiting'].includes(task.status))continue;task.status=lifecycle==='completed'?'completed':lifecycle==='stopped'?'cancelled':'failed';}}
export function stageIntervals(report,start,end,poses){
 if(report?.config?.task==='bodyweight_squat'){
   return (poses||[]).flatMap((p,index)=>{
     const a=p.action,label=`动作 ${index+1} · ${a.complete?'完整候选':'观测片段'}`;
     return [[a.start,p.time,'至低位','descent'],[p.time,a.end,'低位后','ascent']]
       .filter(([from,to])=>Number.isFinite(from)&&Number.isFinite(to)&&to>from&&to>start&&from<end)
       .map(([from,to,phase,kind])=>({index,start:Math.max(start,from),end:Math.min(end,to),caption:`动作 ${index+1} · ${phase}`,label:label+' · '+phase,kind}));
   });
 }
 const cycles=report?.action_summary?.cycles||[];return cycles.flatMap(c=>[{start:c.start,end:c.peak,label:'下蹲候选',kind:'descent'},{start:c.peak,end:c.end,label:'起身候选',kind:'ascent'}]).filter(p=>Number.isFinite(p.start)&&Number.isFinite(p.end)&&p.end>p.start&&p.end>start&&p.start<end).map(p=>({...p,start:Math.max(start,p.start),end:Math.min(end,p.end)}));}
export function observationIntervals(samples,start,end,isObserved=s=>!s.reason&&Object.keys(s.metrics||{}).length){const out=[];for(let i=0;i<samples.length;i++){const s=samples[i],a=Math.max(start,s.source_seconds),b=Math.min(end,s.source_seconds+.21,samples[i+1]?.source_seconds??end);if(b<=a||!isObserved(s))continue;const previous=out.at(-1);if(previous&&Math.abs(previous.end-a)<1e-6)previous.end=b;else out.push({start:a,end:b,label:'骨架有可用观测',kind:'observed'});}return out;}
