// Sets the colours before the page is drawn, so it never flashes. Navy is the store's own look.
(function () {
  var key = 'mako.theme', root = document.documentElement, read = function () { try { return localStorage.getItem(key); } catch (e) { return null; } };
  window.makoTheme = function (t) {
    if (t) { try { localStorage.setItem(key, t); } catch (e) { /* private window */ } }
    var now = t || read() || 'navy'; root.dataset.theme = now;
    var light = now === 'light' || (now === 'auto' && matchMedia('(prefers-color-scheme: light)').matches), m = document.querySelector('meta[name=theme-color]'); if (m) m.content = light ? '#eaf0f3' : '#142536';
    return now;
  };
  window.makoTheme(); matchMedia('(prefers-color-scheme: light)').addEventListener('change', function () { window.makoTheme(); });
})();
