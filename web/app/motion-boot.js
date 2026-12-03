const launch = document.getElementById('motion-launch');
const status = document.getElementById('motion-launch-status');
const retry = document.getElementById('motion-launch-retry');

retry.href = location.href;
retry.onclick = event => {
  event.preventDefault();
  location.reload();
};
retry.hidden = true;

const slowLoad = setTimeout(() => {
  status.textContent = '运动分析仍在载入，可以重新载入。';
  retry.hidden = false;
}, 8000);

try {
  await import('./motion.js');
  delete document.body.dataset.editorLoading;
  launch.remove();
} catch {
  status.textContent = '运动分析未能载入。';
  retry.hidden = false;
} finally {
  clearTimeout(slowLoad);
}
