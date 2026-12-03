(() => {
  const account = document.documentElement.dataset.motionAccount;
  if (!account) return;
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = async (input, options) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/app/')) return fetchOriginal(input, options);
    const headers = new Headers(options?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set('X-Motion-Account', account);
    const response = await fetchOriginal(input, { ...options, headers });
    if (response.status === 401 || response.headers.has('X-Motion-Account-Changed')) {
      window.top.location.replace('/');
    }
    return response;
  };
  window.addEventListener('pageshow', event => {
    if (event.persisted) window.fetch('/api/app/motion/version').catch(() => {});
  });
})();
