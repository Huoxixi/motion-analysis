// Public squat examples. Keep capture instructions specific to the selected exercise.
const shots = [
  {side:'front',name:'正面机位',instruction:'面向镜头，把两侧肩膀、膝盖和完整鞋尖拍进来。'},
  {side:'side',name:'侧面机位',instruction:'站起后转向侧面。手机保持原位，让靠近镜头的腿和地面都清楚入画。'},
];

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
