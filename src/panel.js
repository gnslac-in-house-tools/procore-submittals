/* Procore: descarga de Submittals. Solo hace lecturas (GET). Nunca responde, edita ni exporta en Procore. */
(function (root) {
  'use strict';

  /* ---------- Funciones puras (se prueban con node) ---------- */
  function codigoProyecto(nombre) {
    var m = String(nombre || '').trim().match(/^[A-Za-z0-9]+/);
    return m ? m[0].toUpperCase() : 'SIN-PROYECTO';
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
    if (!ids.length || ids.length === 1 && ids[0] === yo) return 'Yo';
    if (ids.indexOf('*') >= 0) return 'Todo ' + empresa;
    if (ids.length > 1) return ids.length + ' personas';
    return gente.filter(function (g) { return g.id === ids[0]; }).map(function (g) { return g.name; })[0] || '';
  }
  function nombres2(turno) { return turno.slice(0, 2).join(', ') + (turno.length > 2 ? ' y ' + (turno.length - 2) + ' más' : ''); }
  function textoTurno(turno) {
    return 'Fuera de esta lista. ' + (turno.length ? 'Turno de: ' + nombres2(turno) : 'Nadie tiene el turno.');
  }
  function nombreSeguro(nombre, max) {
    max = max || 120;
    var s = String(nombre || '').replace(/[<>:"\/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim();
    if (!s) s = 'sin-nombre';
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

  /* PDF minimo: Helvetica, tamano carta. bloques = [{t, tam, negrita, x, sep}] */
  var CP = { 8364: 128, 8218: 130, 8222: 132, 8230: 133, 8216: 145, 8217: 146, 8220: 147, 8221: 148, 8226: 149, 8211: 150, 8212: 151, 8482: 153 };
  function textoPDF(s) {
    var out = '';
    s = String(s).normalize('NFC');
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (CP[c]) c = CP[c];
      if (c === 40 || c === 41 || c === 92) out += '\\' + s[i];
      else if (c >= 32 && c < 127) out += String.fromCharCode(c);
      else if (c >= 128 && c <= 255) out += '\\' + ('000' + c.toString(8)).slice(-3);
      else out += c < 32 ? ' ' : '?';
    }
    return out;
  }
  function partirLineas(texto, ancho, medir) {
    var lineas = [];
    String(texto).split(/\r?\n/).forEach(function (parrafo) {
      var actual = '';
      parrafo.split(/\s+/).forEach(function (p) {
        while (medir(p) > ancho && p.length > 1) {
          var n = p.length;
          while (n > 1 && medir(p.slice(0, n)) > ancho) n--;
          if (actual) { lineas.push(actual); actual = ''; }
          lineas.push(p.slice(0, n));
          p = p.slice(n);
        }
        var prueba = actual ? actual + ' ' + p : p;
        if (medir(prueba) > ancho && actual) { lineas.push(actual); actual = p; } else actual = prueba;
      });
      lineas.push(actual);
    });
    return lineas;
  }
  function crearPDF(bloques, medidor) {
    var W = 612, H = 792, M = 54, y = H - M, paginas = [''];
    bloques.forEach(function (b) {
      var tam = b.tam || 10, x = M + (b.x || 0);
      var lineas = partirLineas(b.t, W - M - x, function (s) { return medidor(s, tam, !!b.negrita); });
      y -= b.sep || 0;
      lineas.forEach(function (l) {
        if (y - tam < M) { paginas.push(''); y = H - M; }
        y -= tam * 1.35;
        paginas[paginas.length - 1] += 'BT /F' + (b.negrita ? 2 : 1) + ' ' + tam + ' Tf ' + x + ' ' + y.toFixed(1) + ' Td (' + textoPDF(l) + ') Tj ET\n';
      });
    });
    var obj = [], n = paginas.length;
    obj.push('<</Type/Catalog/Pages 2 0 R>>');
    obj.push('<</Type/Pages/Count ' + n + '/Kids[' + paginas.map(function (_, i) { return (5 + i * 2) + ' 0 R'; }).join(' ') + ']>>');
    obj.push('<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>');
    obj.push('<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>');
    paginas.forEach(function (p, i) {
      obj.push('<</Type/Page/Parent 2 0 R/MediaBox[0 0 ' + W + ' ' + H + ']/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>/Contents ' + (6 + i * 2) + ' 0 R>>');
      obj.push('<</Length ' + p.length + '>>\nstream\n' + p + 'endstream');
    });
    var s = '%PDF-1.4\n', pos = [];
    obj.forEach(function (o, i) { pos.push(s.length); s += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
    var xref = s.length;
    s += 'xref\n0 ' + (obj.length + 1) + '\n0000000000 65535 f \n' + pos.map(function (p) { return ('0000000000' + p).slice(-10) + ' 00000 n \n'; }).join('');
    return s + 'trailer\n<</Size ' + (obj.length + 1) + '/Root 1 0 R>>\nstartxref\n' + xref + '\n%%EOF';
  }
  function nom(v) { return v == null ? '' : typeof v === 'object' ? (v.translated_name || v.name || v.label || '') : String(v); }
  function dia(v) { var m = String(v || '').match(/^(\d{4})-(\d\d)-(\d\d)/); return m ? m[2] + '/' + m[3] + '/' + m[1] : ''; }
  function bloquesPortada(item, s, q, limpiar) {
    var resp = {}, adj = {}, b = [];
    (q.responses || []).forEach(function (r) { resp[r.id] = r.name; });
    (q.attachments || []).forEach(function (a) { adj[a.id] = a.name; });
    function campo(k, v) { b.push({ t: k, tam: 8, sep: 7 }); b.push({ t: v || '--', tam: 10.5 }); }
    function titulo(t) { b.push({ t: t, tam: 13, negrita: true, sep: 18 }); }
    b.push({ t: 'Submittal ' + item.numero, tam: 20, negrita: true });
    b.push({ t: s.title || item.titulo, tam: 13, sep: 2 });
    b.push({ t: 'Resumen generado con datos de Procore. No es el Cover Sheet oficial.', tam: 8, sep: 4 });
    titulo('Información general');
    campo('Proyecto', item.proyectoNombre);
    var sp = s.specification_section;
    campo('Especificación', sp ? (sp.label || [sp.number, sp.description].filter(Boolean).join(' - ')) : '');
    campo('Revisión', s.revision);
    campo('Tipo', nom(s.type));
    campo('Estado', nom(s.status));
    campo('Fecha límite', dia(s.due_date));
    campo('Submittal Manager', nom(s.submittal_manager));
    campo('Contratista responsable', nom(s.responsible_contractor));
    campo('Ball in Court', (s.ball_in_court || []).map(nom).join(', '));
    campo('Descripción', limpiar(s.rich_text_description || s.description || ''));
    titulo('Flujo de revisión');
    (q.approvers || []).forEach(function (a) {
      b.push({ t: a.name + (a.company_name ? ' (' + a.company_name + ')' : ''), tam: 10.5, negrita: true, sep: 8 });
      b.push({ t: 'Respuesta: ' + (resp[a.response_id] || '--') + '   Enviado: ' + (dia(a.sent_date) || '--') + '   Límite: ' + (dia(a.due_date) || '--') + '   Devuelto: ' + (dia(a.returned_date) || '--'), tam: 9.5 });
      var c = limpiar(a.comment || '');
      if (c) b.push({ t: 'Comentario: ' + c, tam: 9.5 });
      (a.attachment_ids || []).forEach(function (id) { if (adj[id]) b.push({ t: 'Adjunto: ' + adj[id], tam: 9.5 }); });
    });
    titulo('Archivos adjuntos (' + (q.attachments || []).length + ')');
    (q.attachments || []).forEach(function (a) { b.push({ t: '\u2022 ' + a.name, tam: 9.5, sep: 2 }); });
    return b;
  }

  var puras = { codigoProyecto: codigoProyecto, partirDetalle: partirDetalle, idsDeRuta: idsDeRuta, coincide: coincide, submittalAbierto: submittalAbierto, textoTurno: textoTurno, pendienteDe: pendienteDe, juntar: juntar, nombreSeleccion: nombreSeleccion, nombreSeguro: nombreSeguro, nombresUnicos: nombresUnicos, aCSV: aCSV, contarFechas: contarFechas, partirLineas: partirLineas, crearPDF: crearPDF, bloquesPortada: bloquesPortada };
  if (typeof module !== 'undefined' && module.exports) { module.exports = puras; return; }

  /* ---------- Procore (solo GET) ---------- */
  var EMPRESA = '562949953433542';
  var PORTADA = 'Resumen del Submittal.pdf';
  if (!/(^|\.)procore\.com$/.test(location.hostname)) { alert('Abre Procore en esta pestaña y vuelve a hacer clic en el botón.'); return; }
  var previo = document.getElementById('gp-submittals');
  if (previo) { previo.style.display = previo.style.display === 'none' ? '' : 'none'; return; }

  function espera(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function leer(url) {
    var r = await fetch(url, { method: 'GET', credentials: 'same-origin' });
    if (r.status === 401 || /\/login|\/sign_in/.test(r.url)) throw new Error('La sesión de Procore se cerró. Vuelve a iniciar sesión.');
    if (!r.ok) throw new Error('Procore respondió ' + r.status);
    return r;
  }
  async function leerJSON(url) { return (await leer(url)).json(); }
  async function listar() {
    var url = '/' + EMPRESA + '/company/home/my_open_items', items = [], vistos = {};
    for (var p = 0; url && p < 40; p++) {
      var doc = new DOMParser().parseFromString(await (await leer(url)).text(), 'text/html');
      if (!p && !/my open items/i.test(doc.body.textContent)) throw new Error('No encontré «My Open Items». Revisa que tu sesión siga abierta.');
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
    if (adj.file_unavailable) throw new Error('Procore marca el archivo como no disponible');
    for (var i = 0; i < 8; i++) {
      var r = await leer(adj.download_url);
      if (!/json/.test(r.headers.get('content-type') || '')) return r.blob();
      var j = await r.json();
      if (j.completedDownloadUrl) {
        var f = await fetch(j.completedDownloadUrl);
        if (f.ok && !/json/.test(f.headers.get('content-type') || '')) {
          var b = await f.blob();
          if (/\.pdf$/i.test(adj.name) && (await b.slice(0, 1024).text()).indexOf('%PDF-') < 0) throw new Error('El archivo recibido no es un PDF válido');
          if (b.size) return b;
        }
      }
      await espera(1500);
    }
    throw new Error('Procore no terminó de preparar el archivo');
  }
  var lienzo = document.createElement('canvas').getContext('2d');
  function medir(s, tam, neg) { lienzo.font = (neg ? 'bold ' : '') + tam + 'px Helvetica, Arial'; return lienzo.measureText(s).width; }
  function limpiar(html) { return new DOMParser().parseFromString(String(html).replace(/<(br|\/p|\/div|\/li)[^>]*>/gi, '\n'), 'text/html').body.textContent.trim(); }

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
  async function procesar(item, avisar) {
    var base = '/rest/v1.1/projects/' + item.proyecto + '/submittals/' + item.id;
    var res = { nuevos: 0, saltados: 0, errores: [] };
    var datos = await Promise.all([leerJSON(base + '?as_datetimes=true&display_company_with_name=true&serializer_view=minimal_show'), leerJSON(base + '/submittal_approvers_and_attachments_data')]);
    var adj = datos[1].attachments || [], dir = null;
    if (!modoDescargas) dir = await (await carpeta.getDirectoryHandle(nombreSeguro(item.codigo), { create: true })).getDirectoryHandle(nombreSeguro(item.numero), { create: true });
    var nombres = nombresUnicos([PORTADA].concat(adj.map(function (a) { return nombreSeguro(a.name); }))).slice(1);
    for (var i = 0; i < adj.length; i++) {
      avisar('Bajando ' + (i + 1) + ' de ' + adj.length);
      try {
        if (dir && await existe(dir, nombres[i])) { res.saltados++; continue; }
        await guardar(item, dir, nombres[i], await bajar(adj[i]));
        res.nuevos++;
      } catch (e) { res.errores.push(adj[i].name + ': ' + e.message); }
    }
    avisar('Creando resumen');
    await guardar(item, dir, PORTADA, new Blob([crearPDF(bloquesPortada(item, datos[0], datos[1], limpiar), medir)], { type: 'application/pdf' }));
    res.total = adj.length;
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
      --bien:light-dark(#1e7b34,#62ce6e);--bien2:light-dark(#e6f3e9,rgba(98,206,110,.14));--mal:light-dark(#b3261e,#ff7a73);--mal2:light-dark(#fbe9e7,rgba(216,39,31,.18));--ojo:light-dark(#a04a08,#f39a4a);--hueso:light-dark(#dfe3e1,#27292a);--brillo:light-dark(#f8faf9,#5a5e60)}
    *{box-sizing:border-box}[hidden]{display:none!important}
    .p{position:fixed;inset:0 0 0 auto;width:min(800px,100vw);z-index:2147483000;background:var(--canvas);color:var(--tinta);font:400 14px/1.45 Outfit,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;display:flex;flex-direction:column;gap:10px;padding:14px;box-shadow:-18px 0 50px rgba(0,0,0,.22)}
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
    ::placeholder{color:var(--tinta2);opacity:1}.filtros{display:flex;gap:8px}.filtros input{flex:1;min-width:0}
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
    footer{display:flex;gap:8px;align-items:center;padding:0 0 0 6px}.s{flex:1;min-width:0}.s.mal{color:var(--mal)}
    .gensler{width:78px;height:18px;margin-right:4px;background:var(--tinta);mask:url({{recurso:gensler-negro.png}}) center/contain no-repeat}
    .quien{position:relative}#quien{max-width:230px;display:flex;align-items:center;gap:8px}#quien span{overflow:hidden;text-overflow:ellipsis}#quien::after{content:"";flex:none;width:7px;height:7px;margin-top:-4px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
    .menu{position:absolute;z-index:5;top:46px;left:0;width:300px;padding:10px;display:grid;gap:8px;background:var(--panel);border-radius:22px;box-shadow:0 0 0 1px var(--linea),0 18px 44px rgba(0,0,0,.3)}.menu input[type=search]{width:100%}
    .gente{max-height:min(320px,45vh);overflow:auto}.gente label{display:flex;gap:10px;align-items:center;padding:8px 10px;border-radius:12px;cursor:pointer}.gente label:hover{background:var(--pasar)}.gente label.corte{border-bottom:1px solid var(--linea);border-radius:12px 12px 0 0;margin-bottom:4px}.gente p{margin:0;padding:8px 10px;color:var(--tinta2)}.gente input{margin:0;flex:none}
    .pie{display:flex;justify-content:space-between;gap:8px}
    .hueso{display:block;height:12px;border-radius:6px;background:linear-gradient(100deg,var(--hueso) 30%,var(--brillo) 50%,var(--hueso) 70%) 100% 0/300% 100%;animation:brillo 1.8s ease-in-out infinite;animation-delay:calc(var(--n,0)*.11s - 1.8s)}.cifra .hueso{width:72px;height:50px;margin:3px 0 4px;border-radius:14px}.datos .hueso{width:170px;margin:4px 0}tr.carga:hover{background:none}tr.carga td{padding-top:17px;padding-bottom:17px}
    @keyframes brillo{to{background-position:0 0}}@keyframes pulso{50%{opacity:.35}}
    @media(max-width:620px){.filtros{flex-wrap:wrap}.destino{justify-items:start;text-align:left}footer{flex-wrap:wrap}.s{flex-basis:100%}}
    @media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}.hueso{background:light-dark(#d3d8d5,#3b3e40);animation:pulso 2s ease-in-out infinite!important;animation-delay:calc(var(--n,0)*.14s - 2s)!important}}
  </style>
  <div class="p" role="dialog" aria-label="Descarga de Submittals">
    <header><span class="marca">${MARCA}</span><h1>Submittals <small>{{VERSION}}</small></h1><span class="gensler" role="img" aria-label="Gensler"></span><button class="x" id="cerrar" aria-label="Cerrar"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m3 3 10 10M13 3 3 13"/></svg></button></header>
    <section class="luz"><div><div class="cifra"><span id="cifra">&ndash;</span><small id="unidad">pendientes</small></div><p class="datos" id="datos">Leyendo Procore</p></div>
      <div class="destino"><span id="ruta">Elige dónde guardar los archivos.</span><button id="carpeta">Elegir carpeta</button></div><div class="barra" id="barra" hidden><i></i></div></section>
    <div class="filtros"><div class="quien"><button id="quien" aria-haspopup="dialog" aria-expanded="false" disabled><span id="quientxt">Turno de: Yo</span></button><div class="menu" id="menu" role="dialog" aria-label="Elegir de quién es el turno" hidden><input type="search" id="buscaquien" placeholder="Buscar persona" aria-label="Buscar persona"><div class="gente" id="gente"></div><div class="pie"><button id="soloyo">Solo yo</button><button class="m" id="ver">Ver pendientes</button></div></div></div><select id="proy" aria-label="Proyecto"></select><input type="search" id="buscar" placeholder="Buscar proyecto, número o título" aria-label="Buscar"></div>
    <div class="l"><table><thead><tr><th><input type="checkbox" id="todos" aria-label="Seleccionar todos"></th><th>Proyecto</th><th>Número</th><th>Título</th><th>Vence</th><th>Descarga</th></tr></thead><tbody id="filas"></tbody></table><div class="vacio" id="vacio" hidden>Ningún Submittal coincide con la búsqueda.</div></div>
    <details><summary>Qué lee esta herramienta</summary><p>De Procore, tus pendientes y el Submittal abierto. Para filtrar por persona, también los nombres de la gente de tu empresa y sus pendientes en los proyectos que tú ves. Nunca responde ni modifica nada.</p><p>De tu computadora, solo la carpeta que elijas, para ver qué archivos ya existen. No lee el correo, el Excel ni otras carpetas.</p><p>Tampoco manda información a otro sitio: todo va de Procore a tu carpeta. De GitHub solo baja el código de este panel, para mantenerlo al día.</p></details>
    <footer><span class="s" id="estado" role="status">Cargando la lista...</span><button id="reporte" disabled>Guardar reporte</button><button id="parar" hidden>Detener</button><button class="m" id="bajar" disabled>Descargar</button></footer>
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
      if (!u.vendor) throw new Error('tu cuenta no tiene empresa en Procore');
      empresa = u.vendor.name;
      gente = (await paginas('/rest/v1.0/companies/' + EMPRESA + '/users?per_page=100&filters[vendor_id]=' + u.vendor.id)).filter(function (g) { return g.is_active; })
        .map(function (g) { return { id: g.id, name: g.name.replace(/\s+/g, ' ').trim() }; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    } catch (e) { avisoGente = 'No se pudo leer la lista de personas: ' + e.message; }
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
      fila('*', 'Todo ' + empresa + ' (' + gente.length + ')');
      fila(yo, 'Yo', true);
      gente.forEach(function (g) { if (g.id !== yo) fila(g.id, g.name); });
    }
    if (!c.children.length) c.appendChild(document.createElement('p')).textContent = gente.length ? 'Nadie coincide con la búsqueda.' : avisoGente || 'Leyendo la lista de personas...';
    $('soloyo').disabled = !gente.length; contar();
  }
  function contar() {
    $('ver').disabled = !borrador.length;
    $('ver').textContent = 'Ver pendientes' + (borrador.length > 1 && borrador.indexOf('*') < 0 ? ' (' + borrador.length + ')' : '');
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
    $('quientxt').textContent = 'Turno de: ' + etiqueta;
    if (soloYo()) { poner(mios.slice(), 'Marca los que quieras descargar.'); return; }
    cargando = true; items = []; sel = {}; pintar();
    $('estado').className = 's'; $('estado').textContent = 'Buscando en tus proyectos...';
    try {
      var pr = await paginas('/rest/v1.0/projects?company_id=' + EMPRESA + '&per_page=100'), cola = pr.slice(), hechos = 0, fallas = [], l = [];
      var filtro = (elegidas[0] === '*' ? gente.map(function (g) { return g.id; }) : elegidas).map(function (id) { return '&filters[ball_in_court_id][]=' + id; }).join('');
      await Promise.all([1, 2, 3, 4, 5, 6].map(async function () {
        while (cola.length) {
          var p = cola.shift();
          try { (await paginas('/rest/v1.1/projects/' + p.id + '/submittals?per_page=100' + filtro)).forEach(function (s) { l.push(pendienteDe(s, p, elegidas, gente)); }); } catch (e) { fallas.push(e.message); }
          $('estado').textContent = 'Buscando en tus proyectos: ' + (++hechos) + ' de ' + pr.length;
        }
      }));
      if (pr.length && fallas.length === pr.length) throw new Error(fallas[0]);
      poner(juntar(l), 'Se buscó en los ' + pr.length + ' proyectos que ve tu cuenta.' + (fallas.length ? ' No se pudieron leer ' + fallas.length + '.' : ''));
      if (fallas.length) $('estado').className = 's mal';
    } catch (e) { poner([], 'No se pudo buscar: ' + e.message); $('estado').className = 's mal'; }
  }
  function proyectos() {
    var c = {}, antes = $('proy').value;
    items.forEach(function (i) { c[i.codigo] = (c[i.codigo] || 0) + 1; });
    $('proy').textContent = '';
    $('proy').add(new Option('Todos los proyectos', ''));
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
    if (error) $('estado').textContent = 'No se pudo leer el Submittal abierto: ' + error;
  }
  function celda(tr, texto, clase) { var td = tr.insertCell(); td.textContent = texto; if (clase) td.className = clase; return td; }
  function pintar() {
    if (cargando) { esqueleto(); botones(); return; }
    var v = visibles(), tb = $('filas');
    tb.textContent = '';
    $('vacio').hidden = v.length > 0 || !items.length && soloYo();
    $('vacio').textContent = items.length ? 'Ningún Submittal coincide con la búsqueda.' : 'No hay pendientes en los proyectos que ve tu cuenta. Puede haber en proyectos a los que no tienes acceso.';
    v.forEach(function (i) {
      var tr = tb.insertRow(), ch = document.createElement('input');
      ch.type = 'checkbox'; ch.checked = !!sel[i.id]; ch.disabled = corriendo;
      ch.setAttribute('aria-label', i.codigo + ' ' + i.numero);
      ch.onchange = function () { sel[i.id] = ch.checked; botones(); };
      tr.insertCell().appendChild(ch);
      celda(tr, i.codigo, 'n'); celda(tr, i.numero, 'n'); var ti = celda(tr, i.titulo);
      if (i.abierto || !soloYo()) { var q = ti.appendChild(document.createElement('small')); q.className = 'fuera'; q.textContent = i.abierto ? textoTurno(i.turno) : 'Turno de: ' + nombres2(i.turno); q.title = i.turno.join(', '); }
      var fv = celda(tr, i.vence, 'n g');
      if (diasPara(i.vence, new Date()) < 0) { fv.className = 'n tarde'; fv.appendChild(document.createElement('small')).textContent = 'Vencido'; }
      var a = avance[i.id] || { t: 'Pendiente', c: 't' };
      i.celda = celda(tr, '', 'e');
      estadoFila(i, a);
    });
    botones();
  }
  function botones() {
    var n = items.filter(function (i) { return sel[i.id]; }).length, v = visibles().filter(mio);
    $('bajar').textContent = n ? 'Descargar ' + n : 'Descargar';
    $('bajar').disabled = corriendo || !n;
    $('bajar').hidden = corriendo; $('parar').hidden = !corriendo;
    $('carpeta').disabled = corriendo; $('todos').disabled = $('quien').disabled = corriendo || cargando;
    $('reporte').disabled = corriendo || !reporte.length;
    $('todos').checked = v.length > 0 && v.every(function (i) { return sel[i.id]; });
  }
  function marcar(i, t, c, d) { avance[i.id] = { t: t, c: c, d: d }; if (i.celda) estadoFila(i, avance[i.id]); }
  function estadoFila(i, a) { var sp = document.createElement('span'); sp.textContent = a.t; i.celda.textContent = ''; i.celda.appendChild(sp); i.celda.className = 'e ' + a.c; i.celda.title = a.d || ''; }
  function cabecera(k, n) {
    $('barra').hidden = !n;
    if (n) { $('cifra').textContent = k; $('unidad').textContent = 'de ' + n + (n === 1 ? ' listo' : ' listos'); $('datos').textContent = 'No cierres esta pestaña mientras descarga.'; $('barra').firstChild.style.transform = 'scaleX(' + k / n + ')'; return; }
    var r = contarFechas(items.filter(mio), new Date()), total = items.filter(mio).length;
    $('cifra').textContent = total; $('unidad').textContent = (total === 1 ? 'pendiente' : 'pendientes') + (soloYo() ? '' : ' de ' + (elegidas[0] === '*' ? empresa : nombreSeleccion(elegidas, yo, gente, empresa)));
    $('datos').innerHTML = '<b>' + r.vencidos + '</b> ' + (r.vencidos === 1 ? 'vencido' : 'vencidos') + ' &middot; <b>' + r.semana + '</b> ' + (r.semana === 1 ? 'vence' : 'vencen') + ' en 7 días';
  }
  async function elegir() {
    if (!window.showDirectoryPicker) { modoDescargas = true; $('ruta').textContent = 'Este navegador no deja elegir carpeta. Se guardará en Descargas.'; return true; }
    try {
      carpeta = await window.showDirectoryPicker({ id: 'procore-submittals', mode: 'readwrite' });
      modoDescargas = false;
      $('ruta').textContent = 'Se guarda en ' + carpeta.name + '\\proyecto\\número';
      $('carpeta').textContent = 'Cambiar carpeta';
      return true;
    } catch (e) {
      if (e.name === 'AbortError') return false;
      modoDescargas = true;
      $('ruta').textContent = 'No se permitió usar carpetas. Se guardará en Descargas.';
      return true;
    }
  }
  async function descargar() {
    if (!carpeta && !modoDescargas && !(await elegir())) return;
    var cola = items.filter(function (i) { return sel[i.id]; }), bien = 0, mal = 0, hechos = 0;
    corriendo = true; parar = false; pintar();
    for (var k = 0; k < cola.length && !parar; k++) {
      var it = cola[k], r = null, err = '';
      $('estado').textContent = 'Descargando ' + (k + 1) + ' de ' + cola.length;
      marcar(it, 'Leyendo', 'va');
      cabecera(hechos, cola.length);
      try { r = await procesar(it, function (t) { marcar(it, t, 'va'); }); err = r.errores.join(' | '); } catch (e) { err = e.message; }
      hechos++;
      if (err) { mal++; marcar(it, r ? r.errores.length + ' de ' + r.total + ' con error' : err, 'mal', err); }
      else { bien++; sel[it.id] = false; marcar(it, r.total ? (r.nuevos ? 'Listo: ' + r.nuevos + (r.nuevos === 1 ? ' archivo' : ' archivos') : 'Ya estaba completo') : 'Sin adjuntos', 'ok'); }
      reporte.push([new Date().toLocaleString(), it.codigo, it.numero, it.titulo, it.vence, err ? 'Con error' : 'Listo', r ? r.nuevos : 0, r ? r.saltados : 0, err]);
    }
    cabecera(hechos, cola.length); $('datos').textContent = 'Ya puedes cerrar esta pestaña.';
    corriendo = false; pintar();
    $('estado').textContent = (parar ? 'Detenido. ' : 'Terminado. ') + bien + (bien === 1 ? ' listo' : ' listos') + (mal ? ', ' + mal + ' con error' : '') + (hechos < cola.length ? ', ' + (cola.length - hechos) + ' sin procesar' : '') + '.';
  }
  async function guardarReporte() {
    var f = new Date(), z = function (n) { return ('0' + n).slice(-2); };
    var nombre = 'reporte ' + f.getFullYear() + '-' + z(f.getMonth() + 1) + '-' + z(f.getDate()) + ' ' + z(f.getHours()) + z(f.getMinutes()) + z(f.getSeconds()) + '.csv';
    try {
      await guardar(null, modoDescargas ? null : carpeta, nombre, new Blob([aCSV([['Hora', 'Proyecto', 'Número', 'Título', 'Vence', 'Resultado', 'Archivos nuevos', 'Ya existían', 'Detalle']].concat(reporte))], { type: 'text/csv' }));
      $('estado').textContent = 'Reporte guardado: ' + nombre;
    } catch (e) { $('estado').textContent = 'No se pudo guardar el reporte: ' + e.message; }
  }
  $('quien').onclick = function () { menu($('menu').hidden); };
  $('buscaquien').oninput = pintarGente;
  $('soloyo').onclick = function () { buscarDe([yo]); };
  $('ver').onclick = function () { buscarDe(borrador.slice()); };
  $('menu').onkeydown = function (e) { if (e.key === 'Escape') { e.stopPropagation(); menu(false); $('quien').focus(); } };
  sh.addEventListener('click', function (e) { if (!$('menu').hidden && !e.composedPath().some(function (n) { return n.className === 'quien'; })) menu(false); });
  $('cerrar').onclick = function () { host.style.display = 'none'; };
  $('carpeta').onclick = elegir;
  $('bajar').onclick = descargar;
  $('parar').onclick = function () { parar = true; $('estado').textContent = 'Terminando el Submittal actual...'; };
  $('reporte').onclick = guardarReporte;
  $('proy').onchange = $('buscar').oninput = pintar;
  $('todos').onchange = function () { var on = $('todos').checked; visibles().filter(mio).forEach(function (i) { sel[i.id] = on; }); pintar(); };
  window.addEventListener('beforeunload', function (e) { if (corriendo) { e.preventDefault(); e.returnValue = ''; } });

  proyectos(); pintar(); leerGente();
  listar().then(function (l) {
    mios = l;
    poner(l.slice(), l.length ? 'Marca los que quieras descargar.' : 'No tienes Submittals pendientes.');
    setInterval(leerAbierto, 1000);
  }).catch(function (e) { cargando = false; pintar(); $('cifra').textContent = '\u2013'; $('estado').textContent = e.message; $('estado').className = 's mal'; $('datos').textContent = 'No se pudo leer la lista.'; });
})(this);
