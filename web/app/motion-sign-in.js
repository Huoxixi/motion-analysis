for (const toggle of document.querySelectorAll('.auth-toggle')) {
  const input = document.getElementById(toggle.getAttribute('aria-controls'));
  toggle.hidden = false;
  toggle.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggle.setAttribute('aria-pressed', String(show));
  });
}

const form = document.querySelector('[data-auth-form]');
if (form) {
  const submit = form.querySelector('[type=submit]');
  const label = submit.textContent;
  form.addEventListener('submit', () => {
    form.setAttribute('aria-busy', 'true');
    submit.disabled = true;
    submit.textContent = form.dataset.busy;
  });
  window.addEventListener('pageshow', () => {
    form.removeAttribute('aria-busy');
    submit.disabled = false;
    submit.textContent = label;
  });
}

const copy = document.getElementById('copy-code');
if (copy) {
  const code = document.getElementById('new-code');
  copy.hidden = false;
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.value);
      copy.textContent = '已复制';
    } catch {
      code.focus();
      code.select();
      copy.textContent = '请手动复制';
    }
  });
}

const root = document.documentElement;
if (root.matches('[data-motion-auth]:not([data-auth-management])')) {
  const ns = 'http://www.w3.org/2000/svg';
  const make = (name, attrs) => {
    const element = document.createElementNS(ns, name);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    return element;
  };
  const layer = document.createElement('div');
  layer.className = 'auth-portal';
  layer.setAttribute('aria-hidden', 'true');
  const orbits = make('svg', { class: 'auth-orbits', viewBox: '0 0 1200 1200', focusable: 'false' });
  const gradient = make('linearGradient', { id: 'motion-orbit-light', x1: '0%', y1: '15%', x2: '100%', y2: '85%' });
  gradient.append(make('stop', { 'stop-color': '#62e5f3' }), make('stop', { offset: '1', 'stop-color': '#879dff' }));
  const definitions = make('defs', {});
  definitions.append(gradient);
  orbits.append(definitions, make('circle', { class: 'orbit-pulse', cx: 600, cy: 600, r: 270 }));
  for (const [index, radius] of [178, 219, 266, 318, 375, 435, 498].entries()) {
    const common = { cx: 600, cy: 600, r: radius };
    const arc = make('circle', { ...common, class: 'orbit-arc', pathLength: 100,
      'stroke-dasharray': `${7 + index % 3 * 3} ${93 - index % 3 * 3}`,
      transform: `rotate(${index * 63} 600 600)` });
    arc.style.setProperty('--orbit-duration', `${39 + index * 9}s`);
    if (index % 2) arc.setAttribute('data-reverse', '');
    orbits.append(make('circle', { ...common, class: 'orbit-track' }), arc);
  }
  layer.append(orbits);
  document.body.prepend(layer);

  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const pointer = matchMedia('(hover: hover) and (pointer: fine)');
  const pause = document.createElement('button');
  pause.type = 'button';
  pause.className = 'auth-motion';
  pause.setAttribute('aria-label', '暂停背景动效');
  document.querySelector('.auth-bar').append(pause);
  let paused = false;
  let frame = 0, x = 0, y = 0, targetX = 0, targetY = 0;
  function settle() {
    x += (targetX - x) * .15;
    y += (targetY - y) * .15;
    orbits.style.setProperty('--orbit-x', `${x}px`);
    orbits.style.setProperty('--orbit-y', `${y}px`);
    frame = Math.abs(targetX - x) + Math.abs(targetY - y) > .15 ? requestAnimationFrame(settle) : 0;
  }
  function visibility() {
    pause.hidden = reduce.matches;
    root.toggleAttribute('data-auth-idle', document.hidden || paused);
    if (!document.hidden && !reduce.matches && !paused) return;
    cancelAnimationFrame(frame);
    frame = x = y = targetX = targetY = 0;
    orbits.style.removeProperty('--orbit-x');
    orbits.style.removeProperty('--orbit-y');
  }
  window.addEventListener('pointermove', e => {
    if (paused || reduce.matches || !pointer.matches || document.hidden) return;
    targetX = (e.clientX / innerWidth - .5) * -24;
    targetY = (e.clientY / innerHeight - .5) * -18;
    if (!frame) frame = requestAnimationFrame(settle);
  }, { passive: true });
  pause.addEventListener('click', () => {
    paused = !paused;
    pause.setAttribute('aria-label', paused ? '恢复背景动效' : '暂停背景动效');
    pause.toggleAttribute('data-paused', paused);
    visibility();
  });
  document.addEventListener('visibilitychange', visibility);
  reduce.addEventListener('change', visibility);
  visibility();
}
