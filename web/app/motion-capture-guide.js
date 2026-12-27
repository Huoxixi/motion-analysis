// Public squat examples. Keep capture instructions specific to the selected exercise.
const shots = [
  {side:'front',name:'正面机位',instruction:'面向镜头，把两侧肩膀、膝盖和完整鞋尖拍进来。'},
  {side:'side',name:'侧面机位',instruction:'站起后转向侧面。手机保持原位，让靠近镜头的腿和地面都清楚入画。'},
];

// The selection bounds are user input. They can prompt a visual check,
// but only observed joints can support the subsequent feedback.
export function squatFramingHint(box) {
  if (!box) return '';
  if (box[3] >= .97) return '选框贴近画面底边，请检查整只鞋和脚边地面是否入镜。';
  if (box[0] <= .015 || box[2] >= .985) return '选框靠近画面侧边，请检查下蹲时髋、膝和鞋尖是否出画。';
  return '看深度请用侧拍，保留髋、膝和脚边地面。看膝盖走向请用正拍，拍全双脚。';
}

export function squatPreviewHint(samples) {
  const rows=samples.slice(-3);
  if (rows.length<3) return '';
  const id=rows[0]?.track_id;
  const visible=rows.every(s=>Number.isInteger(id)&&s?.track_id===id&&
    s.squat_observation?.track_id===id&&!s.squat_observation.reason);
  if(!visible) return '这几帧还没连续跟上同一人。请检查遮挡，必要时停止并重新框选。';
  const view=rows[0].view;
  if(!['front','side'].includes(view)||rows.some(s=>s.view!==view))
    return '这几帧的机位待确认。看深度请用固定侧拍，拍清脚边地面。';
  const sides=view==='front'?[0,1]:[0,1].filter(i=>rows.every(s=>!s.body_side||s.body_side===['left','right'][i]));
  const complete=sides.filter(i=>rows.every(s=>{
    const o=s.squat_observation;
    return (view==='front'?[5,11,13,15]:[11,13,15]).every(j=>{
      const k=j+i,xy=o.kpts_xy?.[k];
      return o.joint_eligibility?.[k]===true&&xy?.length===2&&xy.every(v=>Number.isFinite(v)&&v>=0&&v<=1);
    });
  }));
  if(complete.length<(view==='front'?2:1)) return view==='front'
    ?'这几帧双侧关节识别不全。请检查双肩、髋、膝和脚踝是否入镜。'
    :'这几帧没能连续识别同侧髋、膝和脚踝。请检查遮挡或换用侧拍。';
  const clearFoot=i=>rows.filter(s=>{
    const foot=s.squat_observation.feet?.[['left','right'][i]];
    return [1,2,3].every(j=>foot?.joint_eligibility?.[j]===true&&
      foot.kpts_xy?.[j]?.length===2&&foot.kpts_xy[j].every(v=>Number.isFinite(v)&&v>.01&&v<.98));
  }).length>=2;
  if(view==='side') return complete.some(clearFoot)?'侧拍已识别同侧髋、膝和踝。判断平行还需在复盘时确认地面线。'
    :'侧拍已识别腿部，鞋尖或脚跟识别不稳。请检查整鞋和脚边地面。';
  return complete.every(clearFoot)
    ?'这几帧已识别正面双侧腿部。判断平行深度需另用侧拍。'
    :'正面已识别双腿，鞋尖或脚跟读数不全。请检查双脚是否被挡住。';
}

export function squatTempoHint(event,sample){
  if(!event?.provisional||event.kind!=='squat_cycle_candidate'||sample?.reason||
     sample?.view!=='side'||!Number.isInteger(sample.track_id)||event.track_id!==sample.track_id||
     !['left','right'].includes(event.body_side)||!Number.isFinite(sample.source_seconds)||
     sample.source_seconds<event.end||![event.start,event.peak,event.end].every(Number.isFinite)||
     !(event.start<event.peak&&event.peak<event.end))return '';
  const down=(event.peak-event.start).toFixed(2),up=(event.end-event.peak).toFixed(2);
  return '初步节奏 · 原片 '+event.start.toFixed(2)+'–'+event.end.toFixed(2)+' 秒\n下蹲 '+down+' 秒，起身 '+up+' 秒';
}

export function createCaptureGuide() {
  const photos = document.createElement('div');
  photos.className = 'motion-shot-pair';
  photos.hidden = true;
  const dialog = document.createElement('dialog');
  dialog.className = 'motion-shot-sheet';
  dialog.setAttribute('aria-labelledby','shot-heading');
  dialog.innerHTML = '<header><h2 id="shot-heading"></h2><button type="button">完成</button></header><img alt=""><p></p><a href="https://doi.org/10.17632/kgbb3yn47p.1" rel="noopener noreferrer" target="_blank">S Ashlesh Pai · CC BY 4.0</a>';
  document.body.append(dialog);
  const close = dialog.querySelector('header button');
  close.onclick = () => dialog.close();
  let opener;
  dialog.addEventListener('close', () => opener?.focus());
  for (const shot of shots) {
    const src = '/assets/motion-guide-' + shot.side + '.webp';
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-haspopup','dialog');
    const image = new Image();
    image.src = src;
    image.loading = 'lazy';
    image.alt = '';
    const label = document.createElement('span');
    label.textContent = shot.name;
    button.append(image,label);
    button.onclick = () => {
      opener = button;
      dialog.querySelector('h2').textContent = shot.name;
      const large = dialog.querySelector('img');
      large.src = src;
      large.alt = shot.name + '的自重深蹲取景示例';
      dialog.querySelector('p').textContent = shot.instruction;
      dialog.showModal();
      close.focus();
    };
    photos.append(button);
  }
  return photos;
}
