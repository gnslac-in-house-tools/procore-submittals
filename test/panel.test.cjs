const t = require('node:test'), a = require('node:assert/strict'), p = require('../src/panel.js');
const fs = require('node:fs'), src = fs.readFileSync(require.resolve('../src/panel.js'), 'utf8');
const medir = (s, tam) => s.length * tam * 0.5;
t('código de proyecto', () => {
  a.equal(p.codigoProyecto('ABC150 - Site_Shell_Room Construction'), 'ABC150');
  a.equal(p.codigoProyecto('ABC112-Site_Shell_Room Construction'), 'ABC112');
  a.equal(p.codigoProyecto('ABC070 Otro Nombre'), 'ABC070');
});
t('número y título', () => {
  a.deepEqual(p.partirDetalle('#054000-1.2: Cold-Formed: Grid C'), { numero: '054000-1.2', titulo: 'Cold-Formed: Grid C' });
});
t('ids: acepta submittals y descarta RFI', () => {
  a.deepEqual(p.idsDeRuta('https://us02.procore.com/11/project/submittal_logs/22'), { proyecto: '11', id: '22' });
  a.equal(p.idsDeRuta('/11/project/rfi/show/22'), null);
});
t('nombres válidos en Windows', () => {
  a.equal(p.nombreSeguro('a/b:c?.pdf'), 'a-b-c-.pdf');
  a.equal(p.nombreSeguro('CON'), '_CON');
  a.equal(p.nombreSeguro('..'), 'sin-nombre');
  const l = p.nombreSeguro('x'.repeat(300) + '.pdf'); a.equal(l.length, 120); a.ok(l.endsWith('.pdf'));
});
t('nombres repetidos no se pisan', () => a.deepEqual(p.nombresUnicos(['a.pdf', 'A.pdf', 'a.pdf']), ['a.pdf', 'A (2).pdf', 'a (3).pdf']));
t('CSV escapa comillas y fórmulas', () => a.equal(p.aCSV([['a"b', '=1+1']]), '\ufeff"a""b","\'=1+1"'));
t('PDF: xref correcto, varias páginas, acentos', () => {
  const s = p.crearPDF(Array.from({ length: 90 }, (_, i) => ({ t: 'Revisión (' + i + ') – ñ 漢' })), medir);
  const x = +s.match(/startxref\n(\d+)/)[1]; a.ok(s.slice(x).startsWith('xref'));
  [...s.slice(x).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => a.ok(s.slice(+m[1]).startsWith((i + 1) + ' 0 obj')));
  a.ok(+s.match(/\/Count (\d+)/)[1] > 1); a.ok(s.includes('Revisi\\363n \\(0\\) \\226 \\361 ?'));
  a.ok(!/[^\x00-\x7f]/.test(s));
});
t('portada tolera datos vacíos', () => a.ok(p.bloquesPortada({ numero: '1', titulo: 't' }, {}, {}, String).length > 5));
t('solo lecturas en Procore', () => {
  a.ok(!/method:\s*'(POST|PUT|PATCH|DELETE)'/i.test(src)); a.ok(!/advanced_exports|XMLHttpRequest|sendBeacon/.test(src));
});
t('cuenta vencidos y próximos 7 días', () => {
  const v = ['12/22/26', '12/23/26', '12/30/26', '12/31/26', '', '01/02/2026'].map((vence) => ({ vence }));
  a.deepEqual(p.contarFechas(v, new Date(2026, 11, 23, 23, 50)), { vencidos: 2, semana: 2 });
});
t('el favorito carga el panel una vez, sin mandar la página de origen, y luego lo oculta', () => {
  const codigo = fs.readFileSync(require.resolve('../src/cargador.js'), 'utf8').replaceAll('{{SITIO}}', 'https://sitio/');
  const correr = (host) => {
    const o = { agregados: [], avisos: [], panel: null };
    const document = { getElementById: () => o.panel, createElement: () => ({ remove() {} }), head: { appendChild: (s) => o.agregados.push(s) } };
    o.clic = new Function('document', 'location', 'window', 'alert', codigo).bind(null, document, { hostname: host }, {}, (m) => o.avisos.push(m));
    return o;
  };
  const o = correr('us02.procore.com');
  o.clic(); o.clic();
  a.equal(o.agregados.length, 1);
  a.match(o.agregados[0].src, /^https:\/\/sitio\/panel\.js\?\d+$/); a.equal(o.agregados[0].referrerPolicy, 'no-referrer');
  o.agregados[0].onerror(); a.equal(o.avisos.length, 1); o.clic(); a.equal(o.agregados.length, 2);
  o.panel = { style: { display: '' } }; o.clic(); a.equal(o.panel.style.display, 'none'); a.equal(o.agregados.length, 2);
  const f = correr('ejemplo.com'); f.clic(); a.equal(f.agregados.length, 0); a.equal(f.avisos.length, 1);
});
