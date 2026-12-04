// Applies the saved theme before the first paint (no flash of the default theme). See src/theme.ts.
(function () {
  var colors = { graphite: '#1b1c1f', paper: '#f2efe9', steel: '#212224' };
  var t = 'graphite';
  try {
    var saved = localStorage.getItem('riffforge_theme');
    if (saved && colors[saved]) t = saved;
  } catch (e) {}
  document.documentElement.setAttribute('data-theme', t);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', colors[t]);
})();
