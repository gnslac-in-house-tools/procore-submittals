const t = require('node:test'), a = require('node:assert/strict'), p = require('../src/panel.js');
const fs = require('node:fs'), src = fs.readFileSync(require.resolve('../src/panel.js'), 'utf8');
const L = require('../src/recursos/pdf-lib-1.17.1.min.js'), N = L.PDFName.of;
t('código de proyecto', () => {
  a.equal(p.codigoProyecto('ABC150 - Site_Shell_Room Construction'), 'ABC150');
  a.equal(p.codigoProyecto('ABC112-Site_Shell_Room Construction'), 'ABC112');
  a.equal(p.codigoProyecto('ABC070 Otro Nombre'), 'ABC070');
});
t('proyecto sin código de letras y números: se usa su nombre, para no juntar dos distintos', () => {
  a.equal(p.codigoProyecto('Hotel Norte'), 'Hotel Norte');
  a.equal(p.codigoProyecto('24-001 Hospital'), '24-001 Hospital');
  a.equal(p.codigoProyecto('  Torre   Reforma Fase 2 Interiores y Fachada '), 'Torre Reforma Fase 2 Interi\u2026');
  a.equal(p.codigoProyecto(''), 'NO-PROJECT');
});
t('empresa de la página abierta en Procore', () => {
  a.equal(p.empresaDeRuta('/1234567890/company/home/my_open_items'), '1234567890');
  a.equal(p.empresaDeRuta('/webclients/host/companies/1234/tools/opentasks'), '1234');
  a.equal(p.empresaDeRuta('/webclients/host/companies/9/projects/11/tools/submittals/22'), '9');
  a.equal(p.empresaDeRuta('/11/project/submittal_logs/22'), '');
  a.equal(p.empresaDeRuta('/11/company'), '11'); a.equal(p.empresaDeRuta(''), '');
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
/* Excel mínimo de prueba, con datos inventados */
function zip(partes) {
  const z = require('node:zlib'), loc = [], cen = []; let pos = 0;
  Object.entries(partes).forEach(([n, t], i) => {
    const nom = Buffer.from(n), crudo = Buffer.from(t), dat = i % 2 ? crudo : z.deflateRawSync(crudo), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(i % 2 ? 0 : 8, 8); h.writeUInt32LE(dat.length, 18); h.writeUInt16LE(nom.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(i % 2 ? 0 : 8, 10); c.writeUInt32LE(dat.length, 20); c.writeUInt16LE(nom.length, 28); c.writeUInt32LE(pos, 42);
    loc.push(h, nom, dat); cen.push(c, nom); pos += 30 + nom.length + dat.length;
  });
  const dir = Buffer.concat(cen), f = Buffer.alloc(22);
  f.writeUInt32LE(0x06054b50, 0); f.writeUInt16LE(Object.keys(partes).length, 10); f.writeUInt32LE(dir.length, 12); f.writeUInt32LE(pos, 16);
  const b = Buffer.concat([...loc, dir, f]); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}
t('lee la tabla del Excel aunque no empiece en la fila 1', async () => {
  const txt = ['Building', '#', 'Rev.', 'Type', 'Title', 'Responsible', 'Comments', 'XYZ100', '054000-1', 'SUBMITTAL', 'Marcos &amp; más', 'Persona'];
  const s = (c, i) => `<c r="${c}" t="s"><v>${txt.indexOf(i)}</v></c>`;
  const hoja = `<sheetData><row r="1">${s('A1', 'Persona')}</row><row r="7">${s('A7', 'Building') + s('B7', '#') + s('C7', 'Rev.') + s('D7', 'Type') + s('E7', 'Title') + s('F7', 'Responsible') + s('G7', 'Comments')}</row><row r="8">${s('A8', 'XYZ100') + s('B8', '054000-1')}<c r="C8"><v>2</v></c>${s('D8', 'SUBMITTAL') + s('E8', 'Marcos &amp; más') + s('F8', 'Persona')}<c r="G8" s="3"/></row></sheetData>`;
  const r = await p.leerLog(zip({ 'xl/workbook.xml': '<sheets><sheet name="Otra" sheetId="1" r:id="rId1"/><sheet name="LOG" sheetId="2" r:id="rId2"/></sheets>', 'xl/_rels/workbook.xml.rels': '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/>', 'xl/sharedStrings.xml': txt.map((x) => `<si><r><t>${x}</t></r></si>`).join(''), 'xl/worksheets/sheet1.xml': '<sheetData/>', 'xl/worksheets/sheet2.xml': hoja }));
  a.deepEqual(r, { hoja: 'LOG', filas: [{ fila: 8, celda: 'G8', edificio: 'XYZ100', numero: '054000-1', revision: '2', tipo: 'SUBMITTAL', titulo: 'Marcos & más', responsable: 'Persona', comentario: '' }] });
  await a.rejects(p.leerLog(new ArrayBuffer(40)), /no password/);
});
t('cruza Procore con el Excel', () => {
  const F = (edificio, numero, revision, comentario, titulo = 'T', tipo = 'SUBMITTAL') => ({ edificio, numero, revision, comentario, titulo, tipo, responsable: '', fila: 1 });
  const c = (codigo, numero, filas, titulo = 'T') => p.cruzar({ codigo, numero, titulo }, filas);
  a.equal(c('ABC150', '054000-1.2', [F('ABC150', '054000-1', '2', '')]).estado, 'falta');
  a.equal(c('ABC100', '079500-1.0', [F('XYZ100', '079500-1', '0', 'Attachment downloaded - Ask')]).estado, 'hecho');
  /* El equipo cambia «Attachment downloaded» por «TBR» en el siguiente paso: ya se descargó */
  a.equal(c('ABC100', '079500-1.0', [F('ABC100', '079500-1', '0', 'TBR')]).estado, 'hecho'); a.equal(c('ABC100', '079500-1.0', [F('ABC100', '079500-1', '0', 'TBRX pending')]).estado, 'otro');
  a.equal(c('ABC111', '142413-02.01', [F('ABC111', '142413-02', '1', 'CAB')]).estado, 'otro');
  a.equal(c('ABC150', '91.0', [F('ABC150', '91', '0', '', 'T', 'RFI')]).estado, 'no');
  a.deepEqual(c('ABC150', '054000-1.3', [F('ABC150', '054000-1', '2', '')]), { estado: 'no', texto: 'No row for this revision; Excel has 2' });
  a.equal(c('ABC079', '1.0', [F('ABC079TI', '1', '0', '', 'Otro')]).estado, 'no');
  a.equal(c('ABC079', '1.0', [F('ABC079TI', '1', '0', '')]).estado, 'falta');
  /* Otras letras y el mismo número: solo si también coincide el título, y sin dos candidatos. */
  a.equal(c('ABC100', '1.0', [F('XYZ100', '1', '0', '', 'Otro')]).estado, 'no');
  a.equal(c('ABC100', '1.0', [F('XYZ100', '1', '0', ''), F('QRS100', '1', '0', '')]).estado, 'no');
  a.equal(c('ABC100', '1.0', [F('XYZ100', '1', '0', ''), F('ABC100', '1', '0', 'TBR', 'Otro')]).texto, 'TBR');
  a.equal(c('Hotel Norte', '1.0', [F('XYZ100', '1', '0', '')]).estado, 'no');
});
t('estado en el Excel: cada Submittal cae en un grupo y solo se proponen celdas vacías ya descargadas', () => {
  const i = (id, estado, fila) => ({ id, codigo: 'ABC1', numero: '1.0', titulo: 't', log: { estado, fila, celda: fila && 'L' + fila, texto: '' } });
  const r = p.resumenExcel([i(1, 'falta', 41), i(2, 'no'), i(3, 'otro', 39), i(4, 'hecho', 5), i(5, 'falta', 9), i(6, 'falta', 7)], { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 });
  a.deepEqual(Object.fromEntries(Object.entries(r.grupos).map(([k, v]) => [k, v.map((x) => x.id)])), { sinfila: [2], pegar: [5, 1], otro: [3], bajar: [6], hecho: [4] });
  a.deepEqual(r.celdas, ['L9,L41']);
  const L = Array.from({ length: 120 }, (_, k) => i(k + 1, 'falta', k + 100)), g = p.resumenExcel(L, Object.fromEntries(L.map((x) => [x.id, 1]))).celdas;
  a.ok(g.length > 1 && g.every((x) => x.length <= 250)); a.equal(g.join(',').split(',').length, 120);
  /* Excel mide la lista en su formato largo (L80 es R80C12). Si se pasa, la corta y «R80» queda como toda la fila 80. */
  const largo = (x) => x.split(',').map((q) => { const m = /^([A-Z]+)(\d+)$/.exec(q); return 'R' + m[2] + 'C' + [...m[1]].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0); }).join(',').length;
  a.deepEqual(g.map(largo).filter((n) => n > 250), []);
  const col = (c, desde) => { const M = Array.from({ length: 90 }, (_, k) => { const x = i(k + 1, 'falta', k + desde); x.log.celda = c + (k + desde); return x; }); return p.resumenExcel(M, Object.fromEntries(M.map((x) => [x.id, 1]))).celdas; };
  a.deepEqual([...col('L', 8), ...col('AB', 1500), ...col('A', 8)].map(largo).filter((n) => n > 250), []);
});

/* ---------- PDF único ---------- */
t('nombre de carpeta y PDF', () => {
  a.equal(p.nombreSubmittal({ numero: '102213-1.0', titulo: 'Wire Mesh Mock UP' }), '#102213-1 Revision 0 Wire Mesh Mock UP'); a.equal(p.nombreSubmittal({ numero: '284611.25-7.12', titulo: 'x' }), '#284611.25-7 Revision 12 x'); a.equal(p.nombreSubmittal({ numero: '055113-3B', titulo: 'x' }), '#055113-3B x');
  a.equal(p.nombreSubmittal({ numero: '1.0', titulo: 'A/B: "C"' }), '#1 Revision 0 A-B- -C-');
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

/* ---------- Carpetas de los proyectos (datos inventados) ---------- */
const R1 = '\\\\srv\\Projects\\02\\02.0001.000\\Documentation\\6S - Submittals', R2 = '\\\\srv\\Projects\\02\\02.0002.000\\Documentation\\6S - Submittals', R3 = R2 + '\\ABC081';
const LISTA = [{ codigos: ['ABC110', 'XYZ110'], ruta: R1 }, { codigos: ['ABC079TI'], ruta: R2 }, { codigos: ['ABC081'], ruta: R3 }];
/* Imita las carpetas del navegador: un objeto es carpeta, un texto es archivo */
const falla = (n) => Object.assign(new Error(n), { name: n });
const dir = (arbol, name = 'raiz') => ({
  kind: 'directory', name, arbol,
  async getDirectoryHandle(n, o) { if (!(n in arbol)) { if (!o?.create) throw falla('NotFoundError'); arbol[n] = {}; } if (typeof arbol[n] === 'string') throw falla('TypeMismatchError'); return dir(arbol[n], n); },
  async *entries() { for (const n of Object.keys(arbol)) yield [n, { kind: typeof arbol[n] === 'string' ? 'file' : 'directory' }]; }
});
t('lista de carpetas: acepta la salida de los accesos directos y el formato simple', () => {
  const crudo = `ABC079TI - 002.0002.000 - SUBM -> \\\\SRV\\PROJECTS | 02\\02.0002.000 | ${R2} | \\\\srv\\Projects | 02 (\\\\srv\\Projects) | \\\\srv\\Projects\\02\\02.9999.200`;
  a.deepEqual(p.leerLista(`${crudo}\r\n\r\nABC110, xyz110 -> ${R1}\\\nuna nota sin ruta\nABC081 = ${R3}`), [{ codigos: ['ABC079TI'], ruta: R2 }, { codigos: ['ABC110', 'XYZ110'], ruta: R1 }, { codigos: ['ABC081'], ruta: R3 }]);
  a.deepEqual(p.leerLista('nada'), []);
});
t('carpeta de un proyecto: exacta, con duda o ninguna', () => {
  a.deepEqual(p.buscarRuta('XYZ110', LISTA), { codigo: 'XYZ110', ruta: R1 });
  a.deepEqual(p.buscarRuta('ABC079', LISTA), { codigo: 'ABC079TI', ruta: R2, duda: true });
  a.equal(p.buscarRuta('ABC11', LISTA), null); a.equal(p.buscarRuta('ABC1100', LISTA), null); a.equal(p.buscarRuta('NO-PROJECT', LISTA), null);
});
/* Arma un acceso directo de Windows como los del servidor: lista de identificadores, recurso de red y resto de la ruta */
const acceso = (red, resto, { local = false, unicode = false } = {}) => {
  const z = (x, u) => Buffer.from(x + '\0', u ? 'utf16le' : 'latin1'), n = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32LE(x, i * 4)); return b; };
  const cab = Buffer.alloc(76); cab.writeUInt32LE(76, 0); cab.writeUInt32LE(3, 20);
  const ids = Buffer.from([5, 0, 3, 0, 9, 0, 0]), h = unicode ? 36 : 28, base = z(red), fin = z(unicode ? '?' : resto), finU = unicode ? z(resto, true) : Buffer.alloc(0);
  const cuerpo = local ? base : Buffer.concat([n(20 + base.length, 2, 20, 0, 0x20000), base]);
  const datos = [h + cuerpo.length + fin.length + finU.length, h, local ? 1 : 2, 0, local ? h : 0, local ? 0 : h, h + cuerpo.length].concat(unicode ? [0, h + cuerpo.length + fin.length] : []);
  return new Uint8Array(Buffer.concat([cab, ids, n(...datos), cuerpo, fin, finU]));
};
t('acceso directo: lee la carpeta de red a la que apunta', () => {
  a.equal(p.leerAcceso(acceso('\\\\SRV\\PROJECTS', '02\\02.0001.000\\Año 6S')), '\\\\SRV\\PROJECTS\\02\\02.0001.000\\Año 6S');
  a.equal(p.leerAcceso(acceso('\\\\SRV\\PROJECTS', '02\\Ωmega', { unicode: true })), '\\\\SRV\\PROJECTS\\02\\Ωmega');
  a.equal(p.leerAcceso(acceso('C:\\local', '', { local: true })), '');
  a.equal(p.leerAcceso(new Uint8Array([1, 2, 3])), ''); a.equal(p.leerAcceso(acceso('\\\\SRV\\P', 'x').slice(0, 90)), '');
});
t('accesos directos: solo los de Submittals, y no elige entre dos carpetas distintas del mismo proyecto', () => {
  const r = p.listaDeAccesos([['ABC110 - 002.0001.000 - SUBM.lnk', R1], ['abc081 - SUB.lnk', R3], ['ABC110 - 002.0001.000 - RFI.lnk', R2], ['ABC079TI - SUBMITTALS.lnk', ''], ['ABC200 - SUB.lnk', R1], ['ABC200 - SUBM.lnk', R2], ['ABC081 - copia SUBM.lnk', R3.toUpperCase()], ['SUBASTAS.lnk', R1]]);
  a.deepEqual(r, { lista: [{ codigos: ['ABC110'], ruta: R1 }, { codigos: ['ABC081'], ruta: R3 }], fuera: ['ABC079TI', 'ABC200'] });
});
t('reconoce las carpetas hechas a mano: «#054000-1 Revision 2» es 054000-1.2', () => {
  const l = ['#054000-1 Revision 2 Marcos', '054000-1 Rev. 2', '#054000-1 REV 02 x', '#054000-1 Revision 0 Marcos', '#054000-1 Revision 20', '#054000-11 Revision 2', '#054000-1 Marcos 2'];
  a.deepEqual(p.deSubmittal(l, '054000-1.2'), l.slice(0, 3));
  a.deepEqual(p.deSubmittal(['#1 Revision 4 Generador', '#1 Revision 3 Generador', '#11 Revision 4'], '1.4'), ['#1 Revision 4 Generador']);
  a.deepEqual(p.deSubmittal(['#284611.25-7 Revision 0 Aire'], '284611.25-7.0'), ['#284611.25-7 Revision 0 Aire']);
});
t('mismo número con otro prefijo: lo propone, pero con duda', () => {
  a.deepEqual(p.buscarRuta('QRS081', LISTA), { codigo: 'ABC081', ruta: R3, duda: true });
  a.deepEqual(p.buscarRuta('QRS110', LISTA), { codigo: 'ABC110', ruta: R1, duda: true });
  a.equal(p.buscarRuta('QRS081', LISTA.concat({ codigos: ['XYZ081'], ruta: R2 })), null);
});
t('una equivalencia aceptada se recuerda, también al volver a leer los accesos', () => {
  const l = p.recordar(LISTA, 'QRS081', R3);
  a.deepEqual(p.buscarRuta('QRS081', l), { codigo: 'QRS081', ruta: R3 }); a.equal(LISTA[2].codigos.length, 1);
  const nueva = p.conservar([{ codigos: ['ABC081'], ruta: R3 }, { codigos: ['XYZ110'], ruta: R2 }], l);
  a.deepEqual(nueva, [{ codigos: ['ABC081', 'QRS081'], ruta: R3 }, { codigos: ['XYZ110', 'ABC079TI'], ruta: R2 }]);
});
t('desde la carpeta elegida llega a la del proyecto, y no adivina si el nombre se repite', () => {
  a.deepEqual(p.pasosDesde('projects', R1, LISTA), ['02', '02.0001.000', 'Documentation', '6S - Submittals']);
  a.deepEqual(p.pasosDesde('02.0001.000', R1, LISTA), ['Documentation', '6S - Submittals']);
  a.deepEqual(p.pasosDesde('ABC081', R3, LISTA), []);
  a.equal(p.pasosDesde('02.0001.000', R2, LISTA), null);
  a.equal(p.pasosDesde('6S - Submittals', R1, LISTA), null); a.equal(p.pasosDesde('Documentation', R1, LISTA), null); a.equal(p.pasosDesde('', R1, LISTA), null);
});
t('abre la carpeta sin crear nada y dice cuál falta', async () => {
  const arbol = { '02': { a: { sub: {} }, b: {} } };
  a.equal((await p.abrirPasos(dir(arbol), ['02', 'a', 'sub'])).dir.name, 'sub');
  const f = await p.abrirPasos(dir(arbol), ['02', 'b', 'sub']); a.equal(f.falta, 'sub'); a.equal(f.padre.name, 'b'); a.equal(f.ultimo, true);
  a.equal((await p.abrirPasos(dir(arbol), ['02', 'c', 'sub'])).ultimo, false);
  a.deepEqual(arbol, { '02': { a: { sub: {} }, b: {} } });
  await a.rejects(p.abrirPasos({ getDirectoryHandle: async () => { throw falla('NotAllowedError'); } }, ['x']), /NotAllowed/);
});
t('reconoce lo que ya hay de un Submittal, aunque tenga otro título, sin confundir números', () => {
  const l = ['#054000-1.2 Marcos.pdf', '054000-1.2', '#054000-1.2 - viejo', '#054000-1.20 Otro.pdf', '#054000-1.2.1 x', '#054000-11.2', 'notas.txt', '#1054000-1.2'];
  a.deepEqual(p.deSubmittal(l, '054000-1.2'), ['#054000-1.2 Marcos.pdf', '054000-1.2', '#054000-1.2 - viejo']);
});
t('nombre libre: no parte los números con punto', () => {
  a.equal(p.nombreLibre(['otro'], '#1.2 Marcos', '.pdf'), '#1.2 Marcos');
  a.equal(p.nombreLibre(['#1.2 marcos.PDF', '#1.2 Marcos (2).pdf'], '#1.2 Marcos', '.pdf'), '#1.2 Marcos (3)');
  a.equal(p.nombreLibre(['#1.2 Marcos'], '#1.2 Marcos', ''), '#1.2 Marcos (2)');
});
t('el PDF lleva el sufijo del equipo al final y nunca se corta', () => {
  a.equal(p.sufijoSeguro('_GEN'), '_GEN'); a.equal(p.sufijoSeguro(''), ''); a.equal(p.sufijoSeguro('   '), ''); a.equal(p.sufijoSeguro(null), '');
  a.equal(p.sufijoSeguro(' - rev/1:.pdf '), ' - rev-1-'); a.equal(p.sufijoSeguro('_GEN. '), '_GEN'); a.equal(p.sufijoSeguro('x'.repeat(60)).length, 20);
  a.equal(p.nombrePDF([], '#146-2 Revision 0 Elevator', '_GEN', 120), '#146-2 Revision 0 Elevator_GEN.pdf');
  a.equal(p.nombrePDF([], '#1 Revision 0 A', '', 120), '#1 Revision 0 A.pdf');
  const l = p.nombrePDF([], 'x'.repeat(80), '_GEN', 40); a.equal(l.length, 40); a.ok(l.endsWith('x_GEN.pdf'));
  /* Ocupado: el número va antes, para que el nombre siga terminando en el sufijo */
  a.equal(p.nombrePDF(['#1 a_gen.pdf'], '#1 A', '_GEN', 120), '#1 A (2)_GEN.pdf');
  a.equal(p.nombrePDF(['#1 A.pdf'], '#1 A', '_GEN', 120), '#1 A_GEN.pdf');
  const o = p.nombrePDF([l], 'x'.repeat(80), '_GEN', 40); a.ok(o.length <= 40); a.ok(o.endsWith(' (2)_GEN.pdf'));
});
t('la descarga usa el sufijo solo en el PDF unido', () => {
  a.ok(src.includes('id="sufijo"')); a.ok(src.includes('value="_GEN"'));
  a.ok(/nombrePDF\([^\n]*op\.sufijo/.test(src)); a.ok(!/nombresSeparados[^\n]*sufijo/.test(src));
});
t('las rutas largas caben en el límite de Windows', () => {
  const m = p.limites('x'.repeat(135)); a.ok(135 + 1 + m.carpeta + 1 + m.archivo + '.crswap'.length <= 259); a.ok(m.carpeta >= 40 && m.archivo >= 40);
  a.deepEqual(p.limites(''), { carpeta: 80, archivo: 120 });
});
t('raíz común de la lista', () => { a.equal(p.raizComun([{ ruta: R1 }, { ruta: '\\\\otro\\Obras\\x' }]), ''); a.equal(p.raizComun([{ ruta: R1 }, { ruta: '\\\\srv\\Obras\\x' }]), ''); a.equal(p.raizComun(LISTA), '\\\\srv\\Projects\\02'); a.equal(p.raizComun([{ ruta: R1 }, { ruta: '\\\\SRV\\projects\\03\\x' }]), '\\\\srv\\Projects'); });
