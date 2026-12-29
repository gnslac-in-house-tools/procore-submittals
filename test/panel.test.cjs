const t = require('node:test'), a = require('node:assert/strict'), p = require('../src/panel.js');
const fs = require('node:fs'), src = fs.readFileSync(require.resolve('../src/panel.js'), 'utf8');
const L = require('../src/recursos/pdf-lib-1.17.1.min.js'), N = L.PDFName.of;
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
  a.equal(p.nombreSeguro('..'), 'unnamed');
  const l = p.nombreSeguro('x'.repeat(300) + '.pdf'); a.equal(l.length, 120); a.ok(l.endsWith('.pdf'));
});
t('nombres repetidos no se pisan', () => a.deepEqual(p.nombresUnicos(['a.pdf', 'A.pdf', 'a.pdf']), ['a.pdf', 'A (2).pdf', 'a (3).pdf']));
t('CSV escapa comillas y fórmulas', () => a.equal(p.aCSV([['a"b', '=1+1']]), '\ufeff"a""b","\'=1+1"'));
t('en Procore solo lee y pide el Cover Sheet en PDF', () => {
  a.deepEqual([...src.matchAll(/method:\s*'(\w+)'/g)].map((m) => m[1]).sort(), ['GET', 'POST']);
  a.equal(src.match(/advanced_exports\.\w+/g).join(), 'advanced_exports.pdf'); a.ok(src.includes("files: ['cover_sheet']"));
  a.ok(!/XMLHttpRequest|sendBeacon|\.zip'/.test(src));
});
t('el panel está en inglés', () => {
  const sinComentarios = src.replace(/\/\*[\s\S]*?\*\//g, '');
  a.ok(!/[áéíóúñ¿¡«»]/i.test(sinComentarios), sinComentarios.match(/.{0,60}[áéíóúñ¿¡«»]/i)?.[0]);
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
/* ---------- PDF único ---------- */
t('nombre de carpeta y PDF', () => {
  a.equal(p.nombreSubmittal({ numero: '102213-1.0', titulo: 'Wire Mesh Mock UP' }), '#102213-1.0 Wire Mesh Mock UP');
  a.equal(p.nombreSubmittal({ numero: '1.0', titulo: 'A/B: "C"' }), '#1.0 A-B- -C-');
  a.ok(p.nombreSubmittal({ numero: '1.0', titulo: 'x'.repeat(200) }).length <= 80);
});
/* JPG mínimo: pdf-lib solo lee el encabezado para saber el tamaño */
const jpg = (w, h, giro) => {
  const exif = giro ? [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, giro, 0, 0, 0, 0, 0, 0, 0] : [];
  return Uint8Array.from([0xff, 0xd8, ...exif, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);
};
async function pdf(tams, extra) {
  const d = await L.PDFDocument.create();
  tams.forEach((t) => d.addPage(t).drawText('x'));
  if (extra) await extra(d);
  return d.save();
}
const unir = (archivos, convertir) => pdf([[612, 792]]).then((c) => p.unirPDF(L, 'T', c, archivos, convertir || (() => { throw new Error('no'); })));
const abrir = async (r) => (await L.PDFDocument.load(r.bytes));
const tams = (d) => d.getPages().map((x) => { const s = x.getSize(); return s.width + 'x' + s.height; });
const indice = (d) => { const o = [], raiz = d.catalog.lookup(N('Outlines')); for (let n = raiz.lookup(N('First')); n; n = n.lookup(N('Next'))) o.push(n.lookup(N('Title')).decodeText()); return o; };
t('tipo por contenido y giro de fotos', () => {
  a.equal(p.tipoArchivo('foto.pdf', jpg(1, 1)), 'jpg'); a.equal(p.tipoArchivo('x.dwg', new Uint8Array(9)), 'otro'); a.equal(p.tipoArchivo('x.bmp', new Uint8Array(9)), 'convertir');
  a.equal(p.giroEXIF(jpg(9, 9)), 1); a.equal(p.giroEXIF(jpg(9, 9, 6)), 6); a.equal(p.giroEXIF(jpg(9, 9, 6).subarray(0, 20)), 1);
});
t('orden: Cover Sheet, PDF e imágenes al final con el tamaño más común de los PDF', async () => {
  const r = await unir([{ nombre: 'a.jpg', bytes: jpg(400, 300) }, { nombre: 'uno.pdf', bytes: await pdf([[2592, 1728], [2592, 1728], [612, 792]]) }, { nombre: '漢 b.JPG', bytes: jpg(300, 400) }, { nombre: 'dos.pdf', bytes: await pdf([[612, 792]]) }]);
  const d = await abrir(r);
  a.deepEqual(tams(d), ['612x792', '2592x1728', '2592x1728', '612x792', '612x792', '2592x1728', '2592x1728']);
  a.deepEqual(indice(d), ['Cover Sheet', 'uno.pdf', 'dos.pdf', 'a.jpg', '漢 b.JPG']);
  a.equal(d.getTitle(), 'T'); a.equal(r.unidos, 4); a.equal(r.sueltos.length, 0);
});
t('tamaño con páginas giradas; sin PDF se usa el del Cover Sheet', async () => {
  const girado = await pdf([[792, 1224]], (d) => d.getPage(0).setRotation(L.degrees(90)));
  a.deepEqual(tams(await abrir(await unir([{ nombre: 'g.pdf', bytes: girado }, { nombre: 'a.jpg', bytes: jpg(4, 3) }]))).slice(-1), ['1224x792']);
  a.deepEqual(tams(await abrir(await unir([{ nombre: 'a.jpg', bytes: jpg(4, 3) }]))), ['612x792', '612x792']);
});
t('las fotos giradas pasan por el convertidor; las demás van sin recomprimir', async () => {
  let n = 0; const conv = () => { n++; return jpg(3, 4); };
  await unir([{ nombre: 'a.jpg', bytes: jpg(4, 3) }], conv); a.equal(n, 0);
  await unir([{ nombre: 'a.jpg', bytes: jpg(4, 3, 6) }, { nombre: 'b.webp', bytes: new Uint8Array(9) }], conv); a.equal(n, 2);
});
t('lo que no se puede unir queda suelto y no ensucia el PDF', async () => {
  const conClave = Buffer.from(Buffer.from(await (await L.PDFDocument.create()).save({ useObjectStreams: false })).toString('latin1').replace('/Root', '/Encrypt 1 0 R\n/Root'), 'latin1');
  const adjunto = await pdf([[612, 792]], (d) => d.attach(Uint8Array.from([1, 2]), 'x.txt'));
  const r = await unir([{ nombre: 'plano.dwg', bytes: new Uint8Array(9) }, { nombre: 'clave.pdf', bytes: new Uint8Array(conClave) }, { nombre: 'roto.pdf', bytes: new TextEncoder().encode('%PDF-1.4 roto') }, { nombre: 'portafolio.pdf', bytes: adjunto }, { nombre: 'x.webp', bytes: new Uint8Array(9) }]);
  a.deepEqual(r.sueltos.map((x) => x.nombre), ['plano.dwg', 'clave.pdf', 'roto.pdf', 'portafolio.pdf', 'x.webp']);
  a.deepEqual(indice(await abrir(r)), ['Cover Sheet', 'portafolio.pdf']);
});
t('sin unir imágenes: quedan aparte, tal como vienen, y el PDF solo lleva los PDF', async () => {
  const foto = jpg(4, 3), r = await p.unirPDF(L, 'T', await pdf([[612, 792]]), [{ nombre: 'a.jpg', bytes: foto }, { nombre: 'uno.pdf', bytes: await pdf([[612, 792]]) }, { nombre: 'b.webp', bytes: new Uint8Array(9) }], () => { throw new Error('no debe convertir'); }, true);
  a.deepEqual(r.sueltos.map((x) => x.nombre), ['a.jpg', 'b.webp']); a.equal(r.sueltos[0].bytes, foto);
  a.deepEqual(indice(await abrir(r)), ['Cover Sheet', 'uno.pdf']);
});
t('cambiar la opción de imágenes vuelve a armar el PDF', async () => {
  const adj = [{ id: 1, name: 'a.pdf' }, { id: 2, name: 'b.JPG' }];
  a.notEqual(await p.firmaAdjuntos(adj, true), await p.firmaAdjuntos(adj));
  a.equal(await p.firmaAdjuntos(adj, false), await p.firmaAdjuntos(adj));
});
t('los campos de formulario conservan su aspecto como sellos', async () => {
  const f = await pdf([[612, 792]], (d) => { const c = d.getForm().createTextField('sello'); c.setText('REVIEWED'); c.addToPage(d.getPage(0), { x: 50, y: 50 }); const k = d.getForm().createCheckBox('ok'); k.addToPage(d.getPage(0), { x: 50, y: 150 }); k.check(); });
  const d = await abrir(await unir([{ nombre: 'f.pdf', bytes: f }])), an = d.getPage(1).node.Annots();
  a.equal(an.size(), 2);
  for (let i = 0; i < 2; i++) { const x = an.lookup(i); a.equal(x.lookup(N('Subtype')), N('Stamp')); a.ok(x.lookup(N('AP')).lookup(N('N')) instanceof L.PDFStream); a.ok(!x.has(N('Parent'))); }
});
t('las capas apagadas siguen apagadas al unir varios PDF', async () => {
  const capas = (base) => pdf([[612, 792]], (d) => {
    const [x, y] = ['ver', 'oculta'].map((n) => d.context.register(d.context.obj({ Type: 'OCG', Name: L.PDFString.of(n) })));
    d.getPage(0).node.normalizedEntries().Resources.set(N('Properties'), d.context.obj({ A: x, B: y }));
    d.catalog.set(N('OCProperties'), d.context.obj({ OCGs: [x, y], D: base === 'OFF' ? { BaseState: 'OFF', ON: [x] } : { OFF: [y], Order: [x, y] } }));
  });
  const d = await abrir(await unir([{ nombre: 'a.pdf', bytes: await capas() }, { nombre: 'b.pdf', bytes: await capas('OFF') }])), oc = d.catalog.lookup(N('OCProperties'));
  a.equal(oc.lookup(N('OCGs')).size(), 4);
  const off = oc.lookup(N('D')).lookup(N('OFF')).asArray();
  a.deepEqual(off.map((r) => d.context.lookup(r).lookup(N('Name')).decodeText()), ['oculta', 'oculta']);
  a.equal(d.getPage(1).node.Resources().lookup(N('Properties')).get(N('B')), off[0]);
});
t('la firma reconoce un PDF propio, uno editado y adjuntos nuevos', async () => {
  const f = await p.firmaAdjuntos([{ id: 2, prostore_file_id: 9 }, { id: 1 }]);
  a.equal(f, await p.firmaAdjuntos([{ id: 1 }, { id: 2, prostore_file_id: 9 }])); a.notEqual(f, await p.firmaAdjuntos([{ id: 1 }]));
  a.equal(p.leerFirma('0\n%%EOF\n%gp-submittals:' + f + '\n'), f);
  a.equal(p.leerFirma('%%EOF\n%gp-submittals:' + f + '\n1 0 obj\n%%EOF'), ''); a.equal(p.leerFirma('%%EOF'), '');
});
t('cada versión dice de quién es', () => {
  const adj = [{ id: 1, name: 'a.pdf' }, { id: 2, name: 'b.pdf' }, { id: 3, name: 'c.pdf' }, { id: 4, name: 'd.pdf' }, { id: 5, name: 'e.pdf' }];
  const personas = [
    { approver_type: 'Submitter', name: 'Ana', company_name: 'Obra', attachment_ids: [2] },
    { approver_type: 'Approver', name: 'Luis Mora', company_name: 'Estudio', attachment_ids: ['3'] },
    { approver_type: 'Approver', name: 'Eva', company_name: null, attachment_ids: [4] },
    { approver_type: 'Approver', name: null, company_name: null, attachment_ids: [5] }, { approver_type: 'Approver', name: 'Sin adjuntos' }];
  a.deepEqual(p.deQuien(adj, personas), ['Original', 'Original', 'Review - Estudio (Luis Mora)', 'Review - Eva', 'Review']);
  a.deepEqual(p.deQuien(adj.slice(0, 1), undefined), ['Original']);
});
t('los marcadores muestran de quién es y el archivo', async () => {
  const x = await pdf([[612, 792]]), r = await unir([{ nombre: 'a.pdf', de: 'Original', bytes: x }, { nombre: 'b.pdf', de: 'Review - Estudio (Luis Mora)', bytes: x }, { nombre: 'c.pdf', bytes: x }]);
  a.deepEqual(indice(await L.PDFDocument.load(r.bytes)), ['Cover Sheet', 'Original: a.pdf', 'Review - Estudio (Luis Mora): b.pdf', 'c.pdf']);
});
t('la búsqueda encuentra por proyecto, número o título', () => {
  const i = { codigo: 'ABC180', proyectoNombre: 'ABC180 - Site_Shell_Room Construction', numero: '467.1', titulo: 'Guard Shack' };
  ['180', 'abc180', ' shell_room ', '467', 'guard', 'abc180 guard', ''].forEach((x) => a.ok(p.coincide(i, x), x));
  ['181', 'abc180 louver'].forEach((x) => a.ok(!p.coincide(i, x), x));
});
t('reconoce el Submittal abierto con la dirección nueva de Procore', () => {
  a.deepEqual(p.idsDeRuta('/webclients/host/companies/9/projects/11/tools/submittals/22'), { proyecto: '11', id: '22' });
  a.equal(p.idsDeRuta('/webclients/host/companies/9/projects/11/tools/submittals'), null);
  a.equal(p.idsDeRuta('/webclients/host/companies/9/projects/11/tools/rfis/22'), null);
});
t('arma el Submittal abierto con el mismo formato de la lista y dice de quién es el turno', () => {
  const s = { formatted_number: '072100-A-1', number: '1', revision: '0', title: ' Aislante ', due_date: '2026-12-24', status: { name: 'Open' }, ball_in_court: [{ name: 'Ana' }, { name: 'Luis' }, { name: 'Eva' }] };
  a.deepEqual(p.submittalAbierto({ proyecto: '11', id: '22' }, s, 'ABC500 - Obra'), { id: '22', proyecto: '11', proyectoNombre: 'ABC500 - Obra', codigo: 'ABC500', numero: '072100-A-1.0', titulo: 'Aislante', estado: 'Open', vence: '12/24/26', abierto: true, turno: ['Ana', 'Luis', 'Eva'] });
  const v = p.submittalAbierto({ proyecto: '11', id: '22' }, { number: '7', revision: null, title: null, due_date: null }, '');
  a.equal(v.numero, '7.0'); a.equal(v.vence, ''); a.deepEqual(v.turno, []);
});
t('texto del turno', () => {
  a.equal(p.textoTurno([]), 'Not in this list. No one has the turn.');
  a.equal(p.textoTurno(['Ana', 'Luis']), 'Not in this list. Waiting on: Ana, Luis');
  a.equal(p.textoTurno(['Ana', 'Luis', 'Eva', 'Leo']), 'Not in this list. Waiting on: Ana, Luis and 2 more');
});
t('pendiente de otra persona: usa la fecha de su paso actual y solo muestra turnos de la empresa', () => {
  const gente = [{ id: 1, name: 'Ana Ruiz' }, { id: 2, name: 'Luis Mora' }], pr = { id: 11, name: 'ABC500 -  Obra' };
  const s = {
    id: 22, formatted_number: '055000-2', revision: '1', title: ' Barandal ', due_date: '2027-01-14', status: { name: 'Open' },
    ball_in_court: [{ id: 1, name: 'Ana Ruiz' }, { id: 9, name: 'Otra Empresa' }, { id: 2, name: 'Luis Mora' }],
    approvers: [
      { user: { id: 2 }, workflow_group_number: 2, sent_date: '2026-10-01', due_date: '2026-10-05' },
      { user: { id: 2 }, workflow_group_number: 4, sent_date: '2026-12-10', due_date: '2026-12-24' },
      { user: { id: 2 }, workflow_group_number: 5, sent_date: null, due_date: '2027-02-01' },
      { user: { id: 1 }, workflow_group_number: 4, sent_date: '2026-12-10', returned_date: '2026-12-11', due_date: '2026-12-01' }]
  };
  a.deepEqual(p.pendienteDe(s, pr, [2], gente), { id: '22', proyecto: '11', proyectoNombre: 'ABC500 - Obra', codigo: 'ABC500', numero: '055000-2.1', titulo: 'Barandal', estado: 'Open', vence: '12/24/26', abierto: false, turno: ['Luis Mora', 'Ana Ruiz'] });
  a.equal(p.pendienteDe({ ...s, approvers: undefined }, pr, [2], gente).vence, '01/14/27');
});
t('junta resultados sin repetir y ordena por fecha; sin fecha al final', () => {
  const r = p.juntar([{ id: '1', vence: '01/05/27' }, { id: '2', vence: '' }, { id: '3', vence: '12/24/26' }, { id: '1', vence: '01/05/27' }]);
  a.deepEqual(r.map((x) => x.id), ['3', '1', '2']);
});
t('nombre de la selección de personas', () => {
  const g = [{ id: 1, name: 'Ana Ruiz' }, { id: 2, name: 'Luis Mora' }];
  a.equal(p.nombreSeleccion([], 1, g, 'Estudio'), 'Me'); a.equal(p.nombreSeleccion([1], 1, g, 'Estudio'), 'Me');
  a.equal(p.nombreSeleccion([2], 1, g, 'Estudio'), 'Luis Mora'); a.equal(p.nombreSeleccion([1, 2], 1, g, 'Estudio'), '2 people');
  a.equal(p.nombreSeleccion(['*'], 1, g, 'Estudio'), 'Everyone at Estudio');
});
