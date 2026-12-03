// Self-hosted controls; native controls remain available if the library fails.
try{
  const {setLanguage}=await import('./vendor/media-chrome/utils/i18n.js');
  await import('./vendor/media-chrome/lang/zh-CN.js');
  setLanguage('zh-CN');
  await import('./vendor/media-chrome/index.js');
  await customElements.whenDefined('media-controller');
  for(const p of document.querySelectorAll('media-controller'))p.querySelector('video')?.removeAttribute('controls');
}catch{
  for(const p of document.querySelectorAll('media-controller'))p.dataset.fallback='true';
}
