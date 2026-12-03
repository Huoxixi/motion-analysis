/* The close button, Escape and the mobile grabber share the native dialog lifecycle. */
function prepareSheet(dialog) {
  if (dialog.firstElementChild?.classList.contains('sheet-grip')) return;
  const grip = document.createElement('button');
  grip.type = 'button';
  grip.className = 'sheet-grip';
  grip.setAttribute('aria-label', '关闭面板');
  // Keep the original field or close button first in the keyboard sequence.
  grip.tabIndex = -1;
  let startY = null, dragged = false;
  const dismiss = () => dialog.requestClose ? dialog.requestClose() : dialog.close();

  grip.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    startY = event.clientY;
    dragged = false;
    grip.setPointerCapture(event.pointerId);
  });
  grip.addEventListener('pointermove', event => {
    if (startY === null || !grip.hasPointerCapture(event.pointerId)) return;
    const distance = Math.max(0, event.clientY - startY);
    if (distance > 5) dragged = true;
    if (dragged && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      dialog.style.translate = '0 ' + Math.min(distance, dialog.clientHeight) + 'px';
    }
  });
  grip.addEventListener('pointerup', event => {
    if (startY === null || !grip.hasPointerCapture(event.pointerId)) return;
    const distance = event.clientY - startY;
    startY = null;
    dialog.style.removeProperty('translate');
    if (dragged && distance > Math.min(80, dialog.clientHeight * .25)) dismiss();
  });
  grip.addEventListener('lostpointercapture', () => {
    startY = null;
    dialog.style.removeProperty('translate');
  });
  grip.addEventListener('click', event => {
    if (!dragged || event.detail === 0) dismiss();
    dragged = false;
  });
  dialog.prepend(grip);
}
document.querySelectorAll('dialog').forEach(prepareSheet);
document.addEventListener('beforetoggle', event => {
  if (event.target instanceof HTMLDialogElement && event.newState === 'open') prepareSheet(event.target);
}, true);

// The visual selection moves between real controls. Focus and accessible state stay on those controls.
const segmentGroups = '.input-switch,.segments,.media-options,.view-switch,.framing';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const ongoing = new WeakMap();
function selected(group) {
  return group.querySelector('button[aria-pressed=true],label:has(input:checked),input:checked + label');
}
function prepareSelection(event) {
  if (reducedMotion.matches || matchMedia('(forced-colors: active)').matches) return;
  const group = event.target.closest?.(segmentGroups);
  if (!group) return;
  const old = selected(group);
  if (!old) return;
  const from = (ongoing.get(group)?.pill || old).getBoundingClientRect();
  requestAnimationFrame(() => {
    const next = selected(group);
    if (!next || old === next || !group.isConnected) return;
    const to = next.getBoundingClientRect(), host = group.getBoundingClientRect();
    if (!from.width || !to.width) return;
    const previous = ongoing.get(group);
    if (previous) {
      previous.animation.cancel();
      previous.pill.remove();
      group.classList.remove('selection-in-motion');
    }
    const pill = document.createElement('span');
    pill.className = 'moving-selection';
    pill.setAttribute('aria-hidden','true');
    const style = getComputedStyle(next);
    Object.assign(pill.style,{
      top: (to.top-host.top-group.clientTop)+'px', left: (to.left-host.left-group.clientLeft)+'px',
      width: to.width+'px', height: to.height+'px', backgroundColor: style.backgroundColor,
      borderRadius: style.borderRadius, boxShadow: style.boxShadow
    });
    group.prepend(pill);
    group.classList.add('selection-in-motion');
    const animation = pill.animate([
      {transform: 'translate('+(from.left-to.left)+'px,'+(from.top-to.top)+'px) scale('+from.width/to.width+','+from.height/to.height+')'},
      {transform: 'none'}
    ],{duration: 240,easing: 'cubic-bezier(.2,.82,.24,1)'});
    ongoing.set(group,{animation,pill});
    function finish() {
      pill.remove();
      if (ongoing.get(group)?.animation === animation) {
        group.classList.remove('selection-in-motion');
        ongoing.delete(group);
      }
    }
    animation.onfinish = finish;
    animation.oncancel = finish;
  });
}
document.addEventListener('click',prepareSelection,true);
document.addEventListener('keydown',event => {
  if (event.key.startsWith('Arrow')) prepareSelection(event);
},true);

