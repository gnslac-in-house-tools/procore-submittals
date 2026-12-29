/* Procore: descarga de Submittals. Lee y pide el Cover Sheet en PDF. Nunca responde ni edita en Procore. */
(function (root) {
  'use strict';

  /* ---------- Funciones puras (se prueban con node) ---------- */
  function codigoProyecto(nombre) {
    var m = String(nombre || '').trim().match(/^[A-Za-z0-9]+/);
    return m ? m[0].toUpperCase() : 'NO-PROJECT';
  }
  function partirDetalle(texto) {
    var m = String(texto || '').trim().match(/^#(.+?):\s*([\s\S]*)$/);
    return m ? { numero: m[1].trim(), titulo: m[2].trim() } : { numero: String(texto || '').replace(/^#/, '').trim(), titulo: '' };
  }
  function idsDeRuta(ruta) {
    var m = String(ruta || '').match(/\/(\d+)\/(?:project\/submittal_logs|tools\/submittals)\/(\d+)/);
    return m ? { proyecto: m[1], id: m[2] } : null;
  }
  function coincide(i, texto) {
    var donde = [i.codigo, i.proyectoNombre, i.numero, i.titulo].join(' ').toLowerCase();
    return String(texto || '').toLowerCase().split(/\s+/).every(function (p) { return donde.indexOf(p) >= 0; });
  }
  /* Submittal abierto en la página que no está en «My Open Items» porque el turno es de otra persona */
  function submittalAbierto(ids, s, proyectoNombre) {
    var f = String(s.due_date || '').match(/^\d\d(\d\d)-(\d\d)-(\d\d)/);
    return {
      id: ids.id, proyecto: ids.proyecto, proyectoNombre: proyectoNombre, codigo: codigoProyecto(proyectoNombre),
      numero: (s.formatted_number || s.number || '') + '.' + (s.revision || 0), titulo: String(s.title || '').trim(),
      estado: s.status && s.status.name || '', vence: f ? f[2] + '/' + f[3] + '/' + f[1] : '',
      abierto: true, turno: (s.ball_in_court || []).map(function (b) { return b.name; })
    };
  }
  /* Submittal que espera a alguna de las personas elegidas. La fecha es la de su paso actual. */
  function pendienteDe(s, proyecto, elegidas, gente) {
    var mias = function (id) { return elegidas.indexOf('*') >= 0 || elegidas.indexOf(id) >= 0; }, paso = null;
    (s.approvers || []).forEach(function (a) {
      if (!a.user || !mias(a.user.id) || a.returned_date || !a.sent_date || !a.due_date) return;
      if (!paso || a.workflow_group_number > paso.workflow_group_number) paso = a;
    });
    var i = submittalAbierto({ proyecto: String(proyecto.id), id: String(s.id) }, paso ? Object.assign({}, s, { due_date: paso.due_date }) : s, proyecto.name.replace(/\s+/g, ' ').trim());
    var turno = (s.ball_in_court || []).filter(function (b) { return gente.some(function (g) { return g.id === b.id; }); });
    i.abierto = false;
    i.turno = turno.filter(function (b) { return mias(b.id); }).concat(turno.filter(function (b) { return !mias(b.id); })).map(function (b) { return b.name; });
    return i;
  }
  function juntar(lista) {
    var vistos = {}, orden = function (i) { var m = i.vence.split('/'); return m.length === 3 ? m[2] + m[0] + m[1] : '~'; };
    return lista.filter(function (i) { return !vistos[i.id] && (vistos[i.id] = 1); }).sort(function (a, b) { return orden(a) < orden(b) ? -1 : orden(a) > orden(b) ? 1 : 0; });
  }
  function nombreSeleccion(ids, yo, gente, empresa) {
    if (!ids.length || ids.length === 1 && ids[0] === yo) return 'Me';
    if (ids.indexOf('*') >= 0) return 'Everyone at ' + empresa;
    if (ids.length > 1) return ids.length + ' people';
    return gente.filter(function (g) { return g.id === ids[0]; }).map(function (g) { return g.name; })[0] || '';
  }
  function nombres2(turno) { return turno.slice(0, 2).join(', ') + (turno.length > 2 ? ' and ' + (turno.length - 2) + ' more' : ''); }
  function textoTurno(turno) {
    return 'Not in this list. ' + (turno.length ? 'Waiting on: ' + nombres2(turno) : 'No one has the turn.');
  }
  function nombreSeguro(nombre, max) {
    max = max || 120;
    var s = String(nombre || '').replace(/[<>:"\/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim();
    if (!s) s = 'unnamed';
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)) s = '_' + s;
    if (s.length > max) {
      var p = s.lastIndexOf('.');
      var ext = p > 0 && s.length - p <= 8 ? s.slice(p) : '';
      s = s.slice(0, max - ext.length).replace(/[. ]+$/, '') + ext;
    }
    return s;
  }
  function nombresUnicos(nombres) {
    var vistos = {};
    return nombres.map(function (n) {
      var base = n, i = 2, p = n.lastIndexOf('.');
      while (vistos[n.toLowerCase()]) {
        n = p > 0 ? base.slice(0, p) + ' (' + i + ')' + base.slice(p) : base + ' (' + i + ')';
        i++;
      }
      vistos[n.toLowerCase()] = 1;
      return n;
    });
  }
  function diasPara(vence, hoy) {
    var m = String(vence || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
    if (!m) return NaN;
    return Math.round((Date.UTC(m[3].length === 2 ? 2000 + +m[3] : +m[3], m[1] - 1, +m[2]) - Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())) / 864e5);
  }
  function contarFechas(items, hoy) {
    var r = { vencidos: 0, semana: 0 };
    items.forEach(function (i) { var d = diasPara(i.vence, hoy); if (d < 0) r.vencidos++; else if (d <= 7) r.semana++; });
    return r;
  }
  function aCSV(filas) {
    return '\ufeff' + filas.map(function (f) {
      return f.map(function (c) {
        var s = String(c == null ? '' : c);
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return '"' + s.replace(/"/g, '""') + '"';
      }).join(',');
    }).join('\r\n');
  }

  /* ---------- Un solo PDF por Submittal (usa pdf-lib, que llega como L) ---------- */
  function nombreSubmittal(item) { return nombreSeguro('#' + item.numero + ' ' + item.titulo, 80); }
  /* El contenido manda; la extensión solo cuenta para las imágenes que hay que convertir. */
  function tipoArchivo(nombre, b) {
    if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
    if (new TextDecoder('latin1').decode(b.subarray(0, 1024)).indexOf('%PDF-') >= 0) return 'pdf';
    return /\.(webp|gif|bmp)$/i.test(nombre) ? 'convertir' : 'otro';
  }
  /* Las fotos de celular guardan el giro en EXIF y el PDF no lo respeta. 1 = sin giro. */
  function giroEXIF(b) {
    try {
      var d = new DataView(b.buffer, b.byteOffset, b.byteLength), p = 2;
      while (b[p] === 0xff && b[p + 1] !== 0xda) {
        if (b[p + 1] === 0xe1 && d.getUint32(p + 4) === 0x45786966) {
          var t = p + 10, le = d.getUint16(t) === 0x4949, q = t + d.getUint32(t + 4, le);
          for (var i = 0, n = d.getUint16(q, le); i < n; i++) if (d.getUint16(q + 2 + i * 12, le) === 0x112) return d.getUint16(q + 10 + i * 12, le);
        }
        p += 2 + d.getUint16(p + 2);
      }
    } catch (e) { /* EXIF incompleto: se usa como viene */ }
    return 1;
  }
  /* Identifica los adjuntos con los que se armó un PDF, para saber después si cambió algo. */
  async function firmaAdjuntos(adj, sinImagenes) {
    var t = adj.map(function (a) { return a.id + '-' + (a.prostore_file_id || ''); }).sort().join(',') + (sinImagenes ? ',no-images' : ''), h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
    return Array.from(new Uint8Array(h), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }
  function leerFirma(cola) { var m = cola.match(/%%EOF\s+%gp-submittals:([0-9a-f]{64})\s*$/); return m ? m[1] : ''; }
  /* Los campos de formulario dependen de datos que no se copian: se vuelven sellos con el mismo aspecto. */
  async function fijarCampos(L, src) {
    var N = L.PDFName.of, ctx = src.context;
    if (!src.catalog.lookup(N('AcroForm'))) return;
    try {
      var form = src.getForm(), letra = form.getDefaultFont();
      form.getFields().forEach(function (f) { try { if (f.needsAppearancesUpdate()) f.defaultUpdateAppearances(letra); } catch (e) { /* firmas y campos raros: se quedan con el aspecto que traen */ } });
    } catch (e) { /* formulario dañado: igual se conserva lo que ya se ve */ }
    src.getPages().forEach(function (p) {
      var an = p.node.Annots();
      for (var i = an ? an.size() - 1 : -1; i >= 0; i--) {
        var d = an.lookup(i);
        if (!(d instanceof L.PDFDict) || d.lookup(N('Subtype')) !== N('Widget')) continue;
        var ap = d.lookup(N('AP')), ref = ap instanceof L.PDFDict ? ap.get(N('N')) : null, n = ref && ctx.lookup(ref);
        if (n instanceof L.PDFDict) { var est = d.lookup(N('AS')); ref = est ? n.get(est) : null; }
        if (!ref) { an.remove(i); continue; }
        d.set(N('AP'), ctx.obj({ N: ref }));
        d.set(N('Subtype'), N('Stamp'));
        ['FT', 'Parent', 'Kids', 'T', 'TU', 'TM', 'Ff', 'V', 'DV', 'MK', 'A', 'AA', 'AS', 'DA', 'Q', 'MaxLen', 'Opt'].forEach(function (k) { d.delete(N(k)); });
      }
    });
    await src.flush();
  }
  /* Sin esto, las capas que el plano trae apagadas se verían en el PDF unido. */
  function unirCapas(L, out, capas) {
    var N = L.PDFName.of, ctx = out.context, todas = ctx.obj([]), d = ctx.obj({ BaseState: 'ON' });
    if (!capas.length) return;
    function lista(dic, k) { var a = dic.lookup(N(k)); return a instanceof L.PDFArray ? a.asArray() : []; }
    capas.forEach(function (oc) {
      var suyas = lista(oc, 'OCGs'), cfg = oc.lookup(N('D')), off = [];
      suyas.forEach(function (r) { todas.push(r); });
      if (!(cfg instanceof L.PDFDict)) return;
      off = lista(cfg, 'OFF');
      if (cfg.lookup(N('BaseState')) === N('OFF')) { var on = lista(cfg, 'ON').map(String); off = suyas.filter(function (r) { return on.indexOf(String(r)) < 0; }); }
      [['OFF', off], ['Order', lista(cfg, 'Order')], ['RBGroups', lista(cfg, 'RBGroups')], ['Locked', lista(cfg, 'Locked')], ['AS', lista(cfg, 'AS')]].forEach(function (x) {
        if (!x[1].length) return;
        if (!d.has(N(x[0]))) d.set(N(x[0]), ctx.obj([]));
        x[1].forEach(function (r) { d.lookup(N(x[0])).push(r); });
      });
    });
    out.catalog.set(N('OCProperties'), ctx.obj({ OCGs: todas, D: d }));
  }
  /* Un adjunto ligado a un revisor es su copia con comentarios. Lo que sube el contratista, o Procore no liga a nadie, es el original. */
  function deQuien(adj, personas) {
    return adj.map(function (a) {
      var q = (personas || []).find(function (x) { return x.approver_type !== 'Submitter' && (x.attachment_ids || []).some(function (id) { return String(id) === String(a.id); }); });
      if (!q) return 'Original';
      var quien = q.company_name && q.name ? q.company_name + ' (' + q.name + ')' : q.company_name || q.name;
      return 'Review' + (quien ? ' - ' + quien : '');
    });
  }
  function marcador(a) { return (a.de ? a.de + ': ' : '') + a.nombre; }
  function ponerIndice(L, out, partes) {
    var ctx = out.context, raiz = ctx.nextRef(), refs = partes.map(function () { return ctx.nextRef(); });
    partes.forEach(function (p, i) {
      var o = { Title: L.PDFHexString.fromText(p.nombre), Parent: raiz, Dest: [p.ref, 'Fit'] };
      if (i) o.Prev = refs[i - 1];
      if (refs[i + 1]) o.Next = refs[i + 1];
      ctx.assign(refs[i], ctx.obj(o));
    });
    ctx.assign(raiz, ctx.obj({ Type: 'Outlines', First: refs[0], Last: refs[refs.length - 1], Count: refs.length }));
    out.catalog.set(L.PDFName.of('Outlines'), raiz);
  }
  /* Orden: Cover Sheet, los PDF como vienen en Procore y al final las imágenes, una por página y del tamaño de los PDF.
     Lo que no se puede unir, y las imágenes si así se pide, regresa en «sueltos» para guardarlo aparte. */
  async function unirPDF(L, titulo, portada, archivos, convertir, sinImagenes) {
    var N = L.PDFName.of, out = await L.PDFDocument.create(), sueltos = [], partes = [], capas = [], medidas = {}, fotos = [], base;
    async function agregar(nombre, bytes) {
      var src = await L.PDFDocument.load(bytes, { updateMetadata: false, parseSpeed: L.ParseSpeeds.Fast });
      if (String(src.catalog.lookup(N('NeedsRendering'))) === 'true') throw new Error('dynamic form');
      var pags = src.getPages();
      if (!pags.length) throw new Error('no pages');
      await fijarCampos(L, src);
      var cop = L.PDFObjectCopier.for(src.context, out.context), refs = pags.map(function (p) { return cop.copy(p.ref); }), oc = src.catalog.lookup(N('OCProperties'));
      if (oc instanceof L.PDFDict) capas.push(cop.copy(oc));
      var tam = refs.map(function (r) {
        var pag = out.addPage(L.PDFPage.of(out.context.lookup(r), r, out)), c = pag.getCropBox();
        return pag.getRotation().angle % 180 ? [c.height, c.width] : [c.width, c.height];
      });
      partes.push({ nombre: nombre, ref: refs[0] });
      /* Los archivos incrustados (portafolios) no viajan con las páginas. */
      var nom = src.catalog.lookup(N('Names'));
      return { tam: tam, incrustados: src.catalog.has(N('Collection')) || (nom instanceof L.PDFDict && nom.has(N('EmbeddedFiles'))) };
    }
    base = (await agregar('Cover Sheet', portada)).tam[0];
    for (var i = 0; i < archivos.length; i++) {
      var a = archivos[i], tipo = tipoArchivo(a.nombre, a.bytes);
      if (tipo === 'otro' || sinImagenes && tipo !== 'pdf') { sueltos.push(a); continue; }
      try {
        if (tipo === 'pdf') {
          var r = await agregar(marcador(a), a.bytes);
          r.tam.forEach(function (t) { var k = t.map(Math.round).join('x'); (medidas[k] = medidas[k] || { n: 0, t: t }).n++; });
          if (r.incrustados) sueltos.push(a);
        } else if (tipo === 'png') fotos.push({ nombre: a.nombre, marca: marcador(a), img: await out.embedPng(a.bytes) });
        else fotos.push({ nombre: a.nombre, marca: marcador(a), img: await out.embedJpg(tipo === 'jpg' && giroEXIF(a.bytes) === 1 ? a.bytes : await convertir(a.bytes)) });
      } catch (e) { sueltos.push(a); }
    }
    Object.keys(medidas).map(function (k) { return medidas[k]; }).sort(function (x, y) { return y.n - x.n; }).slice(0, 1).forEach(function (m) { base = m.t; });
    var letra = fotos.length ? await out.embedFont('Helvetica') : null, k = Math.max(1, Math.min(base[0], base[1]) / 612), M = 36 * k, tam = 8 * k;
    fotos.forEach(function (f, n) {
      var pag = out.addPage([base[0], base[1]]), an = base[0] - 2 * M, al = base[1] - 2 * M - 2 * tam, e = Math.min(an / f.img.width, al / f.img.height, k), w = f.img.width * e, h = f.img.height * e;
      var pie = Array.from('Image ' + (n + 1) + ' of ' + fotos.length + ' - ' + f.nombre, function (c) { try { letra.encodeText(c); return c; } catch (x) { return '?'; } }).join('');
      if (letra.widthOfTextAtSize(pie, tam) > an) { while (letra.widthOfTextAtSize(pie + '...', tam) > an) pie = pie.slice(0, -1); pie += '...'; }
      pag.drawImage(f.img, { x: (base[0] - w) / 2, y: M + 2 * tam + (al - h) / 2, width: w, height: h });
      pag.drawText(pie, { x: M, y: M, size: tam, font: letra, color: L.rgb(0.35, 0.35, 0.35) });
      partes.push({ nombre: f.marca, ref: pag.ref });
    });
    unirCapas(L, out, capas);
    ponerIndice(L, out, partes);
    out.setTitle(titulo);
    return { bytes: await out.save({ objectsPerTick: 200 }), sueltos: sueltos, unidos: partes.length - 1 };
  }

  var puras = { codigoProyecto: codigoProyecto, partirDetalle: partirDetalle, idsDeRuta: idsDeRuta, coincide: coincide, submittalAbierto: submittalAbierto, textoTurno: textoTurno, pendienteDe: pendienteDe, juntar: juntar, nombreSeleccion: nombreSeleccion, nombreSeguro: nombreSeguro, nombresUnicos: nombresUnicos, aCSV: aCSV, contarFechas: contarFechas, nombreSubmittal: nombreSubmittal, tipoArchivo: tipoArchivo, giroEXIF: giroEXIF, firmaAdjuntos: firmaAdjuntos, deQuien: deQuien, leerFirma: leerFirma, unirPDF: unirPDF };
  if (typeof module !== 'undefined' && module.exports) { module.exports = puras; return; }

  /* ---------- Procore ---------- */
  var EMPRESA = '562949953433542';
  var SOLO = 'Done: Cover Sheet only';
  if (!/(^|\.)procore\.com$/.test(location.hostname)) { alert('Open Procore in this tab and click the button again.'); return; }
  var previo = document.getElementById('gp-submittals');
  if (previo) { previo.style.display = previo.style.display === 'none' ? '' : 'none'; return; }

  function espera(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function leer(url) {
    var r = await fetch(url, { method: 'GET', credentials: 'same-origin' });
    if (r.status === 401 || /\/login|\/sign_in/.test(r.url)) throw new Error('Your Procore session ended. Log in again.');
    if (!r.ok) throw new Error('Procore returned ' + r.status);
    return r;
  }
  async function leerJSON(url) { return (await leer(url)).json(); }
  async function listar() {
    var url = '/' + EMPRESA + '/company/home/my_open_items', items = [], vistos = {};
    for (var p = 0; url && p < 40; p++) {
      var doc = new DOMParser().parseFromString(await (await leer(url)).text(), 'text/html');
      if (!p && !/my open items/i.test(doc.body.textContent)) throw new Error('Could not find "My Open Items". Check that you are still logged in.');
      doc.querySelectorAll('tr').forEach(function (tr) {
        var c = tr.children;
        if (c.length < 6) return;
        var a = c[3].querySelector('a'), ids = a && idsDeRuta(a.getAttribute('href'));
        if (!ids || vistos[ids.id]) return;
        vistos[ids.id] = 1;
        var d = partirDetalle(a.textContent), pn = c[0].textContent.replace(/\s+/g, ' ').trim();
        items.push({ id: ids.id, proyecto: ids.proyecto, proyectoNombre: pn, codigo: codigoProyecto(pn), numero: d.numero, titulo: d.titulo, estado: c[4].textContent.trim(), vence: c[5].textContent.trim() });
      });
      var sig = doc.querySelector('a.next_page');
      url = sig ? sig.getAttribute('href') : null;
    }
    return items;
  }
  async function bajar(adj) {
    if (adj.file_unavailable) throw new Error('Procore marks this file as unavailable');
    for (var i = 0; i < 8; i++) {
      var r = await leer(adj.download_url);
      if (!/json/.test(r.headers.get('content-type') || '')) return r.blob();
      var j = await r.json();
      if (j.completedDownloadUrl) {
        var f = await fetch(j.completedDownloadUrl);
        if (f.ok && !/json/.test(f.headers.get('content-type') || '')) {
          var b = await f.blob();
          if (/\.pdf$/i.test(adj.name) && (await b.slice(0, 1024).text()).indexOf('%PDF-') < 0) throw new Error('The file received is not a valid PDF');
          if (b.size) return b;
        }
      }
      await espera(1500);
    }
    throw new Error('Procore did not finish preparing the file');
  }

  /* ---------- Guardado ---------- */
  var carpeta = null, modoDescargas = false;
  async function existe(dir, nombre) { try { return (await (await dir.getFileHandle(nombre)).getFile()).size > 0; } catch (e) { return false; } }
  async function guardar(item, dir, nombre, blob) {
    if (dir) {
      var w = await (await dir.getFileHandle(nombre, { create: true })).createWritable();
      await w.write(blob);
      await w.close();
    } else {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = nombreSeguro(item ? item.codigo + ' - ' + item.numero + ' - ' + nombre : nombre, 180);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
      await espera(800);
    }
  }
  /* La única petición que no es GET: pide a Procore el Cover Sheet en PDF. Genera el archivo y no cambia el Submittal. */
  async function bajarPortada(item) {
    var ficha = (document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/) || [])[1] || '';
    var r = await fetch('/rest/v1.0/projects/' + item.proyecto + '/submittal_logs/' + item.id + '/advanced_exports.pdf', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': decodeURIComponent(ficha) }, body: JSON.stringify({ locale: 'en-US-x-owner', options: { files: ['cover_sheet'] } }) });
    if (r.status === 401) throw new Error('Your Procore session ended. Log in again.');
    if (!r.ok) throw new Error('Cover Sheet: Procore returned ' + r.status);
    var j = await r.json();
    if (!j.url) throw new Error('Procore did not return the Cover Sheet');
    var f = await fetch(j.url), b = f.ok ? new Uint8Array(await f.arrayBuffer()) : new Uint8Array(0);
    if (tipoArchivo('', b) !== 'pdf') throw new Error('The Cover Sheet is not a valid PDF');
    return b;
  }
  /* Endereza fotos giradas y pasa a JPG los formatos que el PDF no acepta. */
  async function aJPG(bytes) {
    var m = await createImageBitmap(new Blob([bytes]), { imageOrientation: 'from-image' }), c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = m.width; c.height = m.height;
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(m, 0, 0);
    return new Uint8Array(await (await new Promise(function (r) { c.toBlob(r, 'image/jpeg', 0.92); })).arrayBuffer());
  }
  var libreria = null;
  function cargarPDF() {
    if (window.gpPDF) return Promise.resolve(window.gpPDF.PDFLib);
    libreria = libreria || new Promise(function (ok, mal) {
      var s = document.createElement('script');
      s.referrerPolicy = 'no-referrer';
      s.src = '{{SITIO}}pdf-lib-1.17.1.js';
      s.onload = function () { ok(window.gpPDF.PDFLib); };
      s.onerror = function () { libreria = null; s.remove(); mal(new Error('Could not load the PDF library. Check your connection and try again.')); };
      document.head.appendChild(s);
    });
    return libreria;
  }
  /* null: no existe. '': existe, pero no lo hizo esta herramienta o alguien lo editó. */
  async function firmaGuardada(dir, nombre) {
    try { var f = await (await dir.getFileHandle(nombre)).getFile(); return f.size ? leerFirma(await f.slice(-200).text()) : null; } catch (e) { if (e.name === 'NotFoundError') return null; throw e; }
  }
  /* op.unir: un solo PDF por Submittal. op.imagenes: con las imágenes adentro. Sin unir, cada archivo se guarda como viene. */
  async function procesar(item, op, avisar) {
    var L = op.unir ? await cargarPDF() : null, q = await leerJSON('/rest/v1.1/projects/' + item.proyecto + '/submittals/' + item.id + '/submittal_approvers_and_attachments_data');
    var adj = q.attachments || [], de = deQuien(adj, q.approvers), res = { nuevos: 0, saltados: 0, sueltos: 0, errores: [], total: adj.length, nota: '' }, nombre = nombreSubmittal(item), firma = await firmaAdjuntos(adj, !op.imagenes), dir = null, archivos = [];
    if (!modoDescargas) {
      dir = await (await carpeta.getDirectoryHandle(nombreSeguro(item.codigo), { create: true })).getDirectoryHandle(nombre, { create: true });
      if (!op.unir) return separados(item, adj, dir, nombre, res, avisar);
      var previa = await firmaGuardada(dir, nombre + '.pdf');
      if (previa === firma) { res.saltados = 1; return res; }
      if (previa === '') { res.saltados = 1; res.nota = 'The PDF in the folder was edited or made by someone else, so it was not replaced. Rename it to download a new one.'; return res; }
    }
    if (!op.unir) return separados(item, adj, null, nombre, res, avisar);
    avisar('Getting Cover Sheet');
    var portada = await bajarPortada(item);
    for (var i = 0; i < adj.length; i++) {
      avisar('Downloading ' + (i + 1) + ' of ' + adj.length);
      try { archivos.push({ nombre: adj[i].name, de: de[i], bytes: new Uint8Array(await (await bajar(adj[i])).arrayBuffer()) }); } catch (e) { res.errores.push(adj[i].name + ': ' + e.message); }
    }
    /* Un PDF incompleto parecería completo: si falta algo, no se guarda. */
    if (res.errores.length) return res;
    avisar('Merging PDF');
    var u = await unirPDF(L, nombre, portada, archivos, aJPG, !op.imagenes), nombres = nombresUnicos([nombre + '.pdf'].concat(u.sueltos.map(function (a) { return nombreSeguro(a.nombre); })));
    /* El PDF va al final: si existe, lo demás ya está guardado. */
    for (var k = 0; k < u.sueltos.length; k++) {
      if (dir && await existe(dir, nombres[k + 1])) { res.saltados++; continue; }
      await guardar(item, dir, nombres[k + 1], new Blob([u.sueltos[k].bytes]));
      res.nuevos++;
    }
    await guardar(item, dir, nombres[0], new Blob([u.bytes, '\n%gp-submittals:' + firma + '\n'], { type: 'application/pdf' }));
    res.nuevos++;
    res.sueltos = u.sueltos.length;
    return res;
  }
  /* Cada archivo se ve por separado, así que lo que falle se informa y lo demás sí se guarda. */
  async function separados(item, adj, dir, nombre, res, avisar) {
    var partes = [{ name: 'Cover Sheet', leer: async function () { return new Blob([await bajarPortada(item)], { type: 'application/pdf' }); } }].concat(adj.map(function (a) { return { name: a.name, leer: function () { return bajar(a); } }; }));
    var nombres = nombresUnicos([nombreSeguro(nombre + ' - Cover Sheet.pdf')].concat(adj.map(function (a) { return nombreSeguro(a.name); })));
    res.separados = true;
    for (var i = 0; i < partes.length; i++) {
      if (dir && await existe(dir, nombres[i])) { res.saltados++; continue; }
      avisar('Downloading ' + (i + 1) + ' of ' + partes.length);
      try { await guardar(item, dir, nombres[i], await partes[i].leer()); res.nuevos++; } catch (e) { res.errores.push(partes[i].name + ': ' + e.message); }
    }
    if (adj.length || res.errores.length) res.total = partes.length;
    return res;
  }

  /* ---------- Panel ---------- */
  var host = document.createElement('div');
  host.id = 'gp-submittals';
  document.body.appendChild(host);
  var sh = host.attachShadow({ mode: 'open' });
  var MARCA = '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path stroke="currentColor" d="M3.5 17.7V7.5a2 2 0 0 1 2-2h3.9l2.1 2.2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path stroke="#f47230" d="M12 10.6v5.6m-2.5-2.4 2.5 2.4 2.5-2.4"/></svg>';
  sh.innerHTML = `<style>
    :host{all:initial;color-scheme:light dark;
      --canvas:light-dark(#eceeed,#0d0f0e);--panel:light-dark(#fff,#1b1c1d);--hundido:light-dark(#f6f7f6,#141616);
      --tinta:light-dark(#141716,#f2f3f2);--tinta2:light-dark(#565c5a,#b0b4b3);--sobre:light-dark(#fff,#101211);
      --linea:light-dark(rgba(16,20,18,.1),rgba(255,255,255,.09));--borde:light-dark(rgba(16,20,18,.5),rgba(255,255,255,.42));--pasar:light-dark(rgba(16,20,18,.05),rgba(255,255,255,.06));
      --bien:light-dark(#1e7b34,#62ce6e);--bien2:light-dark(#e6f3e9,rgba(98,206,110,.14));--mal:light-dark(#b3261e,#ff7a73);--mal2:light-dark(#fbe9e7,rgba(216,39,31,.18));--ojo:light-dark(#a04a08,#f39a4a);--hueso:light-dark(#e6e9e7,#292b2c);--brillo:light-dark(#f7f8f7,#414445)}
    *{box-sizing:border-box}[hidden]{display:none!important}
    .p{position:fixed;inset:0 0 0 auto;width:min(940px,100vw);z-index:2147483000;background:var(--canvas);color:var(--tinta);font:400 14px/1.45 Outfit,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;display:flex;flex-direction:column;gap:10px;padding:14px;box-shadow:-18px 0 50px rgba(0,0,0,.22)}
    header{display:flex;align-items:center;gap:10px;padding:0 4px}.marca{width:34px;height:34px;border-radius:11px;background:var(--panel);display:grid;place-items:center;box-shadow:0 0 0 1px var(--linea)}.marca svg{width:22px;height:22px}
    h1{font-size:16px;font-weight:500;margin:0;flex:1}h1 small{font-size:13px;font-weight:400;color:var(--tinta2);margin-left:4px}
    button,select,input[type=search]{font:inherit;color:inherit;min-height:40px;border:1px solid var(--borde);border-radius:22px;background:var(--panel);padding:0 16px}
    button{cursor:pointer;white-space:nowrap}button:hover:not(:disabled){background:linear-gradient(var(--pasar),var(--pasar)),var(--panel)}button:active:not(:disabled){transform:scale(.97)}button:disabled{opacity:.42;cursor:default}
    :focus-visible{outline:2px solid var(--tinta);outline-offset:2px}
    button.m{background:var(--tinta);color:var(--sobre);border-color:var(--tinta);font-weight:500;padding:0 22px}button.m:hover:not(:disabled){background:var(--tinta);opacity:.86}
    .x{width:40px;padding:0;display:grid;place-items:center;border-color:transparent;background:none}.x svg{width:16px;height:16px}
    .luz{position:relative;border-radius:22px;padding:18px 20px;display:flex;align-items:flex-end;justify-content:space-between;gap:16px 24px;flex-wrap:wrap;overflow:hidden;
      background:radial-gradient(90% 150% at 100% 0%,light-dark(#ffcfa8,rgba(244,114,48,.42)),light-dark(#ffe6d3,rgba(244,114,48,.13)) 42%,transparent 78%),var(--panel)}
    .cifra{display:flex;align-items:baseline;gap:10px;font-weight:300;font-size:60px;line-height:.95;letter-spacing:-.035em;font-family:"Inter Tight","Segoe UI Variable Display","Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
    .cifra small{font:400 15px/1.2 Outfit,"Segoe UI",sans-serif;letter-spacing:0}
    .datos{margin:8px 0 0;color:var(--tinta2)}.datos b{font-weight:600;color:var(--tinta)}
    .destino{display:grid;gap:6px;justify-items:end;text-align:right;max-width:320px}.destino span{overflow-wrap:anywhere}
    .barra{position:absolute;left:0;right:0;bottom:0;height:3px;background:var(--linea)}.barra i{display:block;height:100%;background:#f47230;transform:scaleX(0);transform-origin:left;transition:transform .4s cubic-bezier(.2,.7,.2,1)}
    ::placeholder{color:var(--tinta2);opacity:1}.filtros{display:flex;gap:8px;flex-wrap:wrap}.filtros input[type=search]{flex:1;min-width:160px}
    .l{flex:1;min-height:120px;overflow:auto;background:var(--panel);border-radius:22px;box-shadow:0 0 0 1px var(--linea)}
    table{width:100%;border-collapse:collapse}th{position:sticky;top:0;z-index:1;background:var(--panel);text-align:left;font-weight:400;font-size:13px;color:var(--tinta2);padding:12px 8px;box-shadow:0 1px 0 var(--linea)}
    td{padding:11px 8px;vertical-align:top}tr+tr td{border-top:1px solid var(--linea)}tbody tr:hover{background:var(--pasar)}
    th:first-child,td:first-child{padding-left:20px;width:46px}th:last-child,td:last-child{padding-right:20px;width:178px}
    .n{white-space:nowrap;font-variant-numeric:tabular-nums}td.g{color:var(--tinta2)}small.fuera{display:block;font-size:12px;color:var(--tinta2)}td.tarde{color:var(--ojo)}td.tarde small{display:block;font-size:12px}
    input[type=checkbox]{width:17px;height:17px;margin:1px 0 0;accent-color:var(--tinta)}
    .e.ok span,.e.mal span{margin:-2px 0}.e span{display:inline-flex;align-items:center;gap:7px;border-radius:14px;padding:2px 10px;font-size:13px;color:var(--tinta2)}.e span::before{content:"";flex:none;width:7px;height:7px;border-radius:50%;background:currentColor}
    .e.t span,.e.va span{padding:0}.e.t span::before{background:none;box-shadow:inset 0 0 0 1.5px currentColor}.e.va span{color:var(--tinta)}.e.va span::before{background:#f47230}.e.ok span{color:var(--bien);background:var(--bien2)}.e.mal span{color:var(--mal);background:var(--mal2)}
    .vacio{padding:28px 20px;color:var(--tinta2)}
    details{color:var(--tinta2);padding:0 6px}summary{cursor:pointer;width:max-content;color:var(--tinta)}details p{margin:6px 0 0;max-width:72ch}
    footer{display:flex;gap:8px;align-items:center;padding:0 0 0 6px}footer:has([open]){align-items:flex-end}footer details{padding:0}.izq{flex:1;min-width:0}.s{display:block}.s.mal{color:var(--mal)}
    .gensler{width:78px;height:18px;margin-right:4px;background:var(--tinta);mask:url({{recurso:gensler-negro.png}}) center/contain no-repeat}
    .quien{position:relative}#quien{max-width:230px;display:flex;align-items:center;gap:8px}#quien span{overflow:hidden;text-overflow:ellipsis}#quien::after,.sel::after{content:"";flex:none;width:7px;height:7px;margin-top:-4px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
    .sel{position:relative;display:flex;align-items:center}.sel select{appearance:none;padding-right:36px;cursor:pointer}.sel::after{position:absolute;right:17px;pointer-events:none}
    .menu{position:absolute;z-index:5;top:46px;left:0;width:300px;padding:10px;display:grid;gap:8px;background:var(--panel);border-radius:22px;box-shadow:0 0 0 1px var(--linea),0 18px 44px rgba(0,0,0,.3)}.menu input[type=search]{width:100%}
    .gente{max-height:min(320px,45vh);overflow:auto}.gente label{display:flex;gap:10px;align-items:center;padding:8px 10px;border-radius:12px;cursor:pointer}.gente label:hover{background:var(--pasar)}.gente label.corte{border-bottom:1px solid var(--linea);border-radius:12px 12px 0 0;margin-bottom:4px}.gente p{margin:0;padding:8px 10px;color:var(--tinta2)}.gente input{margin:0;flex:none}
    .pie{display:flex;justify-content:space-between;gap:8px}
    .partido{position:relative;display:flex;gap:2px}.partido #bajar{border-radius:22px 6px 6px 22px;padding-right:18px}#opc{width:42px;padding:0 4px 0 0;border-radius:6px 22px 22px 6px;display:grid;place-items:center}#opc::before{content:"";width:7px;height:7px;margin-top:-4px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}#bajar:disabled+#opc:not(:hover,[aria-expanded=true]){opacity:.6}#opc[aria-expanded=true]::before{margin-top:4px;transform:rotate(225deg)}
    #opciones{top:auto;bottom:48px;left:auto;right:0;width:290px;gap:2px}#opciones label{display:flex;gap:10px;padding:9px 10px;border-radius:12px;cursor:pointer}#opciones label:hover{background:var(--pasar)}#opciones input{flex:none;margin-top:2px}#opciones small{display:block;font-size:12px;color:var(--tinta2)}#opciones .sub{margin-left:27px}#opciones .sub:has(:disabled){opacity:.42;cursor:default;background:none}
    .hueso{display:block;height:12px;border-radius:6px;background:linear-gradient(100deg,var(--hueso) 35%,var(--brillo) 50%,var(--hueso) 65%) 100% 0/300% 100%;animation:brillo 1.5s linear infinite}.cifra .hueso{width:72px;height:50px;margin:3px 0 4px;border-radius:14px}.datos .hueso{width:170px;margin:4px 0}tr.carga:hover{background:none}tr.carga td{padding-top:17px;padding-bottom:17px}
    @keyframes brillo{to{background-position:0 0}}@keyframes pulso{50%{opacity:.35}}
    @media(max-width:620px){.filtros{flex-wrap:wrap}.destino{justify-items:start;text-align:left}footer{flex-wrap:wrap}.izq{flex-basis:100%}}
    @media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}.hueso{background:light-dark(#d3d8d5,#3b3e40);animation:pulso 2s ease-in-out infinite!important;animation-delay:calc(var(--n,0)*.14s - 2s)!important}}
  </style>
  <div class="p" role="dialog" aria-label="Submittal downloads">
    <header><span class="marca">${MARCA}</span><h1>Submittals <small>{{VERSION}}</small></h1><span class="gensler" role="img" aria-label="Gensler"></span><button class="x" id="cerrar" aria-label="Close"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m3 3 10 10M13 3 3 13"/></svg></button></header>
    <section class="luz"><div><div class="cifra"><span id="cifra">&ndash;</span><small id="unidad">pending</small></div><p class="datos" id="datos">Reading Procore</p></div>
      <div class="destino"><span id="ruta">Choose where to save the files.</span><button id="carpeta">Choose folder</button></div><div class="barra" id="barra" hidden><i></i></div></section>
    <div class="filtros"><div class="quien"><button id="quien" aria-haspopup="dialog" aria-expanded="false" disabled><span id="quientxt">Waiting on: Me</span></button><div class="menu" id="menu" role="dialog" aria-label="Choose who it is waiting on" hidden><input type="search" id="buscaquien" placeholder="Search people" aria-label="Search people"><div class="gente" id="gente"></div><div class="pie"><button id="soloyo">Only me</button><button class="m" id="ver">Show pending</button></div></div></div><span class="sel"><select id="proy" aria-label="Project"></select></span><input type="search" id="buscar" placeholder="Search project, number or title" aria-label="Search"></div>
    <div class="l"><table><thead><tr><th><input type="checkbox" id="todos" aria-label="Select all"></th><th>Project</th><th>Number</th><th>Title</th><th>Due</th><th>Download</th></tr></thead><tbody id="filas"></tbody></table><div class="vacio" id="vacio" hidden>No submittals match your search.</div></div>
    <footer><div class="izq"><span class="s" id="estado" role="status">Loading the list...</span><details><summary>What this tool reads</summary><p>To filter by person, it reads the names of the people in your company and their pending submittals in the projects you can see.</p><p>On your computer, only the folder you choose, to see which files are already there. It does not read your email or other folders.</p><p>In Procore, it reads your open submittals and asks for the Cover Sheet as a PDF. It never responds to or edits a submittal. Everything goes from Procore to your folder. Only this tool's code comes from GitHub.</p></details></div><button id="reporte" disabled>Save report</button><button id="parar" hidden>Stop</button><div class="partido" id="partido"><button class="m" id="bajar" disabled>Download</button><button class="m" id="opc" aria-label="Download options" aria-haspopup="dialog" aria-expanded="false"></button><div class="menu" id="opciones" role="dialog" aria-label="Download options" hidden><label><input type="checkbox" id="unir" checked><span>Combine into one PDF<small>One PDF per submittal, Cover Sheet first</small></span></label><label class="sub"><input type="checkbox" id="imagenes" checked><span>Add images to the PDF<small>At the end, one per page</small></span></label></div></div></footer>
  </div>`;
  function $(id) { return sh.getElementById(id); }
  var items = [], sel = {}, avance = {}, reporte = [], corriendo = false, parar = false;
  var cargando = true, yo = null, empresa = '', gente = [], elegidas = [], borrador = [], mios = [], avisoGente = '';

  function visibles() {
    var p = $('proy').value, t = $('buscar').value.trim();
    return items.filter(function (i) { return (!p || i.codigo === p) && coincide(i, t); });
  }
  function mio(i) { return !i.abierto; }
  function soloYo() { return !elegidas.length || elegidas.length === 1 && elegidas[0] === yo; }
  function hueso(donde, ancho) { var h = document.createElement('i'); h.className = 'hueso'; if (ancho) h.style.width = ancho; donde.textContent = ''; donde.appendChild(h); }
  function esqueleto() {
    var tb = $('filas'), anchos = ['17px', '52px', '74px', '', '58px', '76px'];
    tb.textContent = '';
    for (var n = 0; n < 9; n++) {
      var tr = tb.insertRow(); tr.className = 'carga'; tr.style.setProperty('--n', n + 1); tr.setAttribute('aria-hidden', 'true');
      anchos.forEach(function (w) { hueso(tr.insertCell(), w || [230, 170, 250, 200][n % 4] + 'px'); });
    }
    $('vacio').hidden = true; hueso($('cifra')); $('unidad').textContent = ''; hueso($('datos'));
  }
  async function paginas(url) {
    for (var p = 1, todo = [], l; p < 40; p++) { l = await leerJSON(url + '&page=' + p); todo = todo.concat(l); if (l.length < 100) break; }
    return todo;
  }
  async function leerGente() {
    try {
      yo = (await leerJSON('/rest/v1.0/me')).id;
      var u = await leerJSON('/rest/v1.0/companies/' + EMPRESA + '/users/' + yo);
      if (!u.vendor) throw new Error('your account has no company in Procore');
      empresa = u.vendor.name;
      gente = (await paginas('/rest/v1.0/companies/' + EMPRESA + '/users?per_page=100&filters[vendor_id]=' + u.vendor.id)).filter(function (g) { return g.is_active; })
        .map(function (g) { return { id: g.id, name: g.name.replace(/\s+/g, ' ').trim() }; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    } catch (e) { avisoGente = 'Could not read the list of people: ' + e.message; }
    if (!$('menu').hidden) pintarGente();
  }
  function pintarGente() {
    var q = $('buscaquien').value.trim(), c = $('gente'), todos = borrador.indexOf('*') >= 0;
    c.textContent = '';
    function fila(id, texto, corte) {
      if (!coincide({ titulo: texto }, q)) return;
      var la = document.createElement('label'), ch = document.createElement('input'), t = document.createElement('span');
      ch.type = 'checkbox'; ch.checked = borrador.indexOf(id) >= 0 || todos; ch.disabled = todos && id !== '*'; t.textContent = texto;
      ch.onchange = function () { borrador = borrador.filter(function (x) { return x !== id; }); if (ch.checked) borrador.push(id); if (id === '*') { pintarGente(); c.querySelector('input').focus(); } else contar(); };
      if (corte) la.className = 'corte';
      la.append(ch, t); c.appendChild(la);
    }
    if (gente.length) {
      fila('*', 'Everyone at ' + empresa + ' (' + gente.length + ')');
      fila(yo, 'Me', true);
      gente.forEach(function (g) { if (g.id !== yo) fila(g.id, g.name); });
    }
    if (!c.children.length) c.appendChild(document.createElement('p')).textContent = gente.length ? 'No one matches the search.' : avisoGente || 'Reading the list of people...';
    $('soloyo').disabled = !gente.length; contar();
  }
  function contar() {
    $('ver').disabled = !borrador.length;
    $('ver').textContent = 'Show pending' + (borrador.length > 1 && borrador.indexOf('*') < 0 ? ' (' + borrador.length + ')' : '');
  }
  function menu(on) {
    $('menu').hidden = !on; $('quien').setAttribute('aria-expanded', on);
    if (on) { borrador = soloYo() ? [] : elegidas.slice(); $('buscaquien').value = ''; pintarGente(); $('buscaquien').focus(); }
  }
  function poner(l, texto) {
    items = l; sel = {}; cargando = false; vista = null;
    $('proy').value = ''; $('buscar').value = '';
    proyectos(); pintar(); cabecera();
    $('estado').className = 's'; $('estado').textContent = texto;
    leerAbierto();
  }
  /* Busca en todos los proyectos de la cuenta lo que espera a las personas elegidas, de 6 en 6 */
  async function buscarDe(ids) {
    elegidas = ids.indexOf('*') >= 0 ? ['*'] : ids;
    menu(false); $('quien').focus();
    var etiqueta = nombreSeleccion(elegidas, yo, gente, empresa);
    $('quientxt').textContent = 'Waiting on: ' + etiqueta;
    if (soloYo()) { poner(mios.slice(), ''); return; }
    cargando = true; items = []; sel = {}; pintar();
    $('estado').className = 's'; $('estado').textContent = 'Searching your projects...';
    try {
      var pr = await paginas('/rest/v1.0/projects?company_id=' + EMPRESA + '&per_page=100'), cola = pr.slice(), hechos = 0, fallas = [], l = [];
      var filtro = (elegidas[0] === '*' ? gente.map(function (g) { return g.id; }) : elegidas).map(function (id) { return '&filters[ball_in_court_id][]=' + id; }).join('');
      await Promise.all([1, 2, 3, 4, 5, 6].map(async function () {
        while (cola.length) {
          var p = cola.shift();
          try { (await paginas('/rest/v1.1/projects/' + p.id + '/submittals?per_page=100' + filtro)).forEach(function (s) { l.push(pendienteDe(s, p, elegidas, gente)); }); } catch (e) { fallas.push(e.message); }
          $('estado').textContent = 'Searching your projects: ' + (++hechos) + ' of ' + pr.length;
        }
      }));
      if (pr.length && fallas.length === pr.length) throw new Error(fallas[0]);
      poner(juntar(l), 'Searched the ' + pr.length + ' projects your account can see.' + (fallas.length ? ' ' + fallas.length + ' could not be read.' : ''));
      if (fallas.length) $('estado').className = 's mal';
    } catch (e) { poner([], 'Could not search: ' + e.message); $('estado').className = 's mal'; }
  }
  function proyectos() {
    var c = {}, antes = $('proy').value;
    items.forEach(function (i) { c[i.codigo] = (c[i.codigo] || 0) + 1; });
    $('proy').textContent = '';
    $('proy').add(new Option('All projects', ''));
    Object.keys(c).sort().forEach(function (k) { $('proy').add(new Option(k + ' (' + c[k] + ')', k)); });
    $('proy').value = c[antes] ? antes : '';
  }
  /* Procore cambia de página sin recargar: se revisa la dirección cada segundo */
  var vista = null;
  async function leerAbierto() {
    if (corriendo || cargando || vista === location.pathname) return;
    var ruta = vista = location.pathname, ids = idsDeRuta(ruta), nuevo = null, error = '';
    if (ids && !items.some(function (i) { return i.id === ids.id; })) {
      try {
        var d = await Promise.all([leerJSON('/rest/v1.1/projects/' + ids.proyecto + '/submittals/' + ids.id), leerJSON('/rest/v1.0/projects/' + ids.proyecto + '?company_id=' + EMPRESA)]);
        nuevo = submittalAbierto(ids, d[0], d[1].name);
      } catch (e) { error = e.message; }
      if (corriendo || cargando) { vista = null; return; }
      if (ruta !== location.pathname) return;
    }
    items = items.filter(function (i) { return mio(i) || sel[i.id] || avance[i.id] || ids && i.id === ids.id; });
    if (nuevo) items.unshift(nuevo);
    proyectos(); pintar();
    if (error) $('estado').textContent = 'Could not read the open submittal: ' + error;
  }
  function celda(tr, texto, clase) { var td = tr.insertCell(); td.textContent = texto; if (clase) td.className = clase; return td; }
  function pintar() {
    if (cargando) { esqueleto(); botones(); return; }
    var v = visibles(), tb = $('filas');
    tb.textContent = '';
    $('vacio').hidden = v.length > 0 || !items.length && soloYo();
    $('vacio').textContent = items.length ? 'No submittals match your search.' : 'Nothing pending in the projects your account can see. There may be some in projects you cannot access.';
    v.forEach(function (i) {
      var tr = tb.insertRow(), ch = document.createElement('input');
      ch.type = 'checkbox'; ch.checked = !!sel[i.id]; ch.disabled = corriendo;
      ch.setAttribute('aria-label', i.codigo + ' ' + i.numero);
      ch.onchange = function () { sel[i.id] = ch.checked; botones(); };
      tr.insertCell().appendChild(ch);
      celda(tr, i.codigo, 'n'); celda(tr, i.numero, 'n'); var ti = celda(tr, i.titulo);
      if (i.abierto || !soloYo()) { var q = ti.appendChild(document.createElement('small')); q.className = 'fuera'; q.textContent = i.abierto ? textoTurno(i.turno) : 'Waiting on: ' + nombres2(i.turno); q.title = i.turno.join(', '); }
      var fv = celda(tr, i.vence, 'n g');
      if (diasPara(i.vence, new Date()) < 0) { fv.className = 'n tarde'; fv.appendChild(document.createElement('small')).textContent = 'Overdue'; }
      var a = avance[i.id] || { t: 'Pending', c: 't' };
      i.celda = celda(tr, '', 'e');
      estadoFila(i, a);
    });
    botones();
  }
  function botones() {
    var n = items.filter(function (i) { return sel[i.id]; }).length, v = visibles().filter(mio);
    $('bajar').textContent = n ? 'Download ' + n : 'Download';
    $('bajar').disabled = corriendo || !n;
    $('partido').hidden = corriendo; $('parar').hidden = !corriendo;
    $('carpeta').disabled = $('todos').disabled = corriendo || !items.length; $('quien').disabled = corriendo || cargando;
    $('reporte').disabled = corriendo || !reporte.length;
    $('todos').checked = v.length > 0 && v.every(function (i) { return sel[i.id]; });
  }
  function marcar(i, t, c, d) { avance[i.id] = { t: t, c: c, d: d }; if (i.celda) estadoFila(i, avance[i.id]); }
  function estadoFila(i, a) { var sp = document.createElement('span'); sp.textContent = a.t; i.celda.textContent = ''; i.celda.appendChild(sp); i.celda.className = 'e ' + a.c; i.celda.title = a.d || ''; }
  function cabecera(k, n) {
    $('barra').hidden = !n;
    if (n) { $('cifra').textContent = k; $('unidad').textContent = 'of ' + n + ' processed'; $('datos').textContent = 'Keep this tab open while it downloads.'; $('barra').firstChild.style.transform = 'scaleX(' + k / n + ')'; return; }
    var r = contarFechas(items.filter(mio), new Date()), total = items.filter(mio).length;
    $('cifra').textContent = total; $('unidad').textContent = 'pending' + (soloYo() ? '' : ' for ' + (elegidas[0] === '*' ? empresa : nombreSeleccion(elegidas, yo, gente, empresa)));
    $('datos').innerHTML = '<b>' + r.vencidos + '</b> ' + 'overdue' + ' &middot; <b>' + r.semana + '</b> ' + 'due within 7 days';
  }
  async function elegir() {
    if (!window.showDirectoryPicker) { modoDescargas = true; $('ruta').textContent = 'This browser cannot choose a folder. Files will go to Downloads.'; return true; }
    try {
      carpeta = await window.showDirectoryPicker({ id: 'procore-submittals', mode: 'readwrite' });
      modoDescargas = false;
      $('ruta').textContent = 'Saving to ' + carpeta.name + '\\project\\#number title';
      $('carpeta').textContent = 'Change folder';
      return true;
    } catch (e) {
      if (e.name === 'AbortError') return false;
      modoDescargas = true;
      $('ruta').textContent = 'Folder access was not allowed. Files will go to Downloads.';
      return true;
    }
  }
  async function descargar() {
    if (!carpeta && !modoDescargas && !(await elegir())) return;
    var cola = items.filter(function (i) { return sel[i.id]; }), bien = 0, mal = 0, hechos = 0, op = { unir: $('unir').checked, imagenes: $('imagenes').checked };
    opciones(false); corriendo = true; parar = false; pintar();
    for (var k = 0; k < cola.length && !parar; k++) {
      var it = cola[k], r = null, err = '';
      $('estado').textContent = 'Downloading ' + (k + 1) + ' of ' + cola.length;
      marcar(it, 'Reading', 'va');
      cabecera(hechos, cola.length);
      try { r = await procesar(it, op, function (t) { marcar(it, t, 'va'); }); err = r.errores.join(' | '); } catch (e) { err = e.message; }
      hechos++;
      if (err) { mal++; marcar(it, r ? r.errores.length + ' of ' + r.total + ' failed' : err, 'mal', err); }
      else { bien++; sel[it.id] = false; marcar(it, r.nota ? 'Kept existing PDF' : !r.total ? SOLO : r.nuevos ? r.separados ? 'Done: ' + r.nuevos + (r.nuevos === 1 ? ' file' : ' files') : 'Done: 1 PDF' + (r.sueltos ? ' + ' + r.sueltos + (r.sueltos === 1 ? ' file' : ' files') : '') : 'Already complete', 'ok', r.nota || (r.sueltos ? 'These are not in the PDF, so they are next to it.' : '')); }
      reporte.push([new Date().toLocaleString('en-US'), it.codigo, it.numero, it.titulo, it.vence, err ? 'Failed' : 'Done', r ? r.nuevos : 0, r ? r.saltados : 0, err || r.nota]);
    }
    cabecera(hechos, cola.length); $('datos').textContent = 'You can close this tab now.';
    corriendo = false; pintar();
    $('estado').textContent = (parar ? 'Stopped. ' : 'Finished. ') + bien + ' done' + (mal ? ', ' + mal + ' failed' : '') + (hechos < cola.length ? ', ' + (cola.length - hechos) + ' not processed' : '') + '.';
  }
  function opciones(on) { $('opciones').hidden = !on; $('opc').setAttribute('aria-expanded', on); if (on) $('unir').focus(); }
  async function guardarReporte() {
    var f = new Date(), z = function (n) { return ('0' + n).slice(-2); };
    var nombre = 'report ' + f.getFullYear() + '-' + z(f.getMonth() + 1) + '-' + z(f.getDate()) + ' ' + z(f.getHours()) + z(f.getMinutes()) + z(f.getSeconds()) + '.csv';
    try {
      await guardar(null, modoDescargas ? null : carpeta, nombre, new Blob([aCSV([['Time', 'Project', 'Number', 'Title', 'Due', 'Result', 'New files', 'Already there', 'Detail']].concat(reporte))], { type: 'text/csv' }));
      $('estado').textContent = 'Report saved: ' + nombre;
    } catch (e) { $('estado').textContent = 'Could not save the report: ' + e.message; }
  }
  $('quien').onclick = function () { menu($('menu').hidden); };
  $('buscaquien').oninput = pintarGente;
  $('soloyo').onclick = function () { buscarDe([yo]); };
  $('ver').onclick = function () { buscarDe(borrador.slice()); };
  $('menu').onkeydown = function (e) { if (e.key === 'Escape') { e.stopPropagation(); menu(false); $('quien').focus(); } };
  $('opc').onclick = function () { opciones($('opciones').hidden); };
  /* Sin un solo PDF no hay dónde poner las imágenes */
  $('unir').onchange = function () { $('imagenes').disabled = !$('unir').checked; $('imagenes').checked = $('unir').checked; };
  $('opciones').onkeydown = function (e) { if (e.key === 'Escape') { e.stopPropagation(); opciones(false); $('opc').focus(); } };
  sh.addEventListener('click', function (e) {
    function dentro(c) { return e.composedPath().some(function (n) { return n.className === c; }); }
    if (!$('menu').hidden && !dentro('quien')) menu(false);
    if (!$('opciones').hidden && !dentro('partido')) opciones(false);
  });
  $('cerrar').onclick = function () { host.style.display = 'none'; };
  $('carpeta').onclick = elegir;
  $('bajar').onclick = descargar;
  $('parar').onclick = function () { parar = true; $('estado').textContent = 'Finishing the current submittal...'; };
  $('reporte').onclick = guardarReporte;
  $('proy').onchange = $('buscar').oninput = pintar;
  $('todos').onchange = function () { var on = $('todos').checked; visibles().filter(mio).forEach(function (i) { sel[i.id] = on; }); pintar(); };
  window.addEventListener('beforeunload', function (e) { if (corriendo) { e.preventDefault(); e.returnValue = ''; } });

  proyectos(); pintar(); leerGente();
  listar().then(function (l) {
    mios = l;
    poner(l.slice(), l.length ? '' : 'You have no pending submittals.');
    setInterval(leerAbierto, 1000);
  }).catch(function (e) { cargando = false; pintar(); $('cifra').textContent = '\u2013'; $('estado').textContent = e.message; $('estado').className = 's mal'; $('datos').textContent = 'Could not read the list.'; });
})(this);
