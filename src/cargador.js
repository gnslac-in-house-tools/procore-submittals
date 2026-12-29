/* Favorito: en cada clic baja la versión más reciente del panel. No manda datos a GitHub. */
(function () {
  var p = document.getElementById('gp-submittals');
  if (p) { p.style.display = p.style.display === 'none' ? '' : 'none'; return; }
  if (!/(^|\.)procore\.com$/.test(location.hostname)) { alert('Open Procore in this tab and click the button again.'); return; }
  if (window.gpCargando) return;
  window.gpCargando = true;
  var s = document.createElement('script');
  s.referrerPolicy = 'no-referrer';
  s.src = '{{SITIO}}panel.js?' + Date.now();
  s.onload = function () { window.gpCargando = false; };
  s.onerror = function () { window.gpCargando = false; s.remove(); alert('Could not load Submittals. Check your connection or use the fixed version at {{SITIO}}'); };
  document.head.appendChild(s);
})();
