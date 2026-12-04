// Applies the saved theme before first paint to avoid a flash. Mirrors ThemeProvider.
// A separate file (not inline) so the Content-Security-Policy can forbid inline scripts.
(function () {
  try {
    var t = localStorage.getItem('vaultline-theme') || 'system';
    var dark =
      t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
  } catch {
    /* storage unavailable: the system theme applies */
  }
})();
