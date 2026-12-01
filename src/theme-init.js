try {
  const mode = localStorage.getItem('simple-loop-theme') || 'system';
  document.documentElement.dataset.theme = mode === 'system'
    ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : mode;
} catch {}
