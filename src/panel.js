/* Procore: descarga de Submittals. Lee y pide el Cover Sheet en PDF. Nunca responde ni edita en Procore. */
(function (root) {
  'use strict';

  /* ---------- Funciones puras (se prueban con node) ---------- */
  function codigoProyecto(nombre) {
    var t = String(nombre || '').replace(/\s+/g, ' ').trim(), m = t.match(/^[A-Za-z]+\d[A-Za-z0-9]*/);
    /* Sin código, el nombre: dos proyectos «Hotel...» no deben quedar juntos. */
    return m ? m[0].toUpperCase() : t.length > 28 ? t.slice(0, 27) + '\u2026' : t || 'NO-PROJECT';
  }
  function partirDetalle(texto) {
    var m = String(texto || '').trim().match(/^#(.+?):\s*([\s\S]*)$/);
    return m ? { numero: m[1].trim(), titulo: m[2].trim() } : { numero: String(texto || '').replace(/^#/, '').trim(), titulo: '' };
  }
  function idsDeRuta(ruta) {
    var m = String(ruta || '').match(/\/(\d+)\/(?:project\/submittal_logs|tools\/submittals)\/(\d+)/);
    return m ? { proyecto: m[1], id: m[2] } : null;
  }
  function empresaDeRuta(ruta) {
    var m = String(ruta || '').match(/\/companies\/(\d+)|^\/(\d+)\/company(?:\/|$)/);
    return m ? m[1] || m[2] : '';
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
  /* ---------- Carpetas de los proyectos ---------- */
  /* Una por línea: «ABC110, XYZ110 -> \\\\servidor\\...». También entiende lo que se copia de los accesos directos: vale la ruta más larga. */
  function leerLista(texto) {
    return String(texto || '').split(/\r?\n/).map(function (l) {
      var c = l.match(/^\s*[A-Za-z]+\d\w*(?:\s*,\s*[A-Za-z]+\d\w*)*/), rutas = (l.match(/\\\\[^|"<>]+/g) || []).map(function (x) { return x.trim().replace(/\\+$/, ''); }).filter(function (x) { return !/\)$/.test(x); });
      return c && rutas.length ? { codigos: c[0].toUpperCase().split(',').map(function (x) { return x.trim(); }), ruta: rutas.sort(function (a, b) { return b.length - a.length; })[0] } : null;
    }).filter(Boolean);
  }
  /* La carpeta de red que un acceso directo (.lnk) lleva escrita en su bloque LinkInfo. Vacío si no apunta a la red. */
  function leerAcceso(u) {
    try {
      var d = new DataView(u.buffer, u.byteOffset, u.byteLength), i = 76, marcas = d.getUint32(20, true);
      if (d.getUint32(0, true) !== 76 || !(marcas & 2)) return '';
      if (marcas & 1) i += 2 + d.getUint16(i, true);
      var dato = function (n) { return d.getUint32(i + n, true); };
      var ansi = function (k) { var f = k; while (d.getUint8(f)) f++; return new TextDecoder('windows-1252').decode(u.subarray(k, f)); };
      var ancho = function (k) { var t = '', x; while ((x = d.getUint16(k, true))) { t += String.fromCharCode(x); k += 2; } return t; };
      if (!(dato(8) & 2)) return '';
      var red = i + dato(20), nombre = d.getUint32(red + 8, true);
      var base = nombre > 20 ? ancho(red + d.getUint32(red + 20, true)) : ansi(red + nombre);
      var resto = dato(4) >= 36 ? ancho(i + dato(32)) : ansi(i + dato(24));
      return /^\\\\[^\\]/.test(base) ? (base + (resto ? '\\' + resto : '')).replace(/\\+$/, '') : '';
    } catch (e) { return ''; }
  }
  /* De [nombre, ruta] a la lista. Quedan «fuera» los que no se pudieron leer y los proyectos con dos carpetas distintas. */
  function listaDeAccesos(accesos) {
    var por = {}, fuera = [];
    accesos.forEach(function (x) {
      var c = x[0].match(/^\s*([A-Za-z]+\d\w*)\b(.*)\.lnk$/i);
      if (!c || !/\bSUB(M|MITTALS?)?\b/i.test(c[2])) return;
      (por[c[1].toUpperCase()] = por[c[1].toUpperCase()] || []).push(x[1]);
    });
    var lista = Object.keys(por).map(function (k) {
      var bien = por[k].every(function (r) { return r && r.toLowerCase() === por[k][0].toLowerCase(); });
      if (!bien) fuera.push(k);
      return bien ? { codigos: [k], ruta: por[k][0] } : null;
    }).filter(Boolean);
    return { lista: lista, fuera: fuera.sort() };
  }
  function recordar(lista, codigo, ruta) {
    return lista.map(function (l) { return l.ruta === ruta && l.codigos.indexOf(codigo) < 0 ? { codigos: l.codigos.concat(codigo), ruta: ruta } : l; });
  }
  /* Al leer los accesos otra vez, pasa a la lista nueva las equivalencias que ya se habían aceptado. */
  function conservar(nueva, antes) {
    var hay = [].concat.apply([], nueva.map(function (l) { return l.codigos; }));
    antes.forEach(function (l) { l.codigos.forEach(function (c) { if (hay.indexOf(c) < 0) nueva = recordar(nueva, c, l.ruta); }); });
    return nueva;
  }
  /* «duda»: cambian las letras del final (ABC079 y ABC079TI) o, si no hay otra, el prefijo (ABC081 y XYZ081). No se usa sin preguntar. */
  function buscarRuta(codigo, lista) {
    var cerca = [], numero = (codigo.match(/^[A-Z]+(\d{3,}[A-Z]*)$/) || [])[1];
    for (var i = 0; i < lista.length; i++) {
      for (var k = 0; k < lista[i].codigos.length; k++) {
        var c = lista[i].codigos[k], corto = c.length < codigo.length ? c : codigo, largo = corto === c ? codigo : c;
        if (c === codigo) return { codigo: c, ruta: lista[i].ruta };
        if (/\d$/.test(corto) && largo.indexOf(corto) === 0 && /^[A-Z]+$/.test(largo.slice(corto.length))) cerca.push({ codigo: c, ruta: lista[i].ruta, duda: true });
      }
    }
    if (!cerca.length && numero) lista.forEach(function (l) {
      var c = l.codigos.filter(function (x) { return x.replace(/^[A-Z]+/, '') === numero; })[0];
      if (c) cerca.push({ codigo: c, ruta: l.ruta, duda: true });
    });
    return cerca.length === 1 ? cerca[0] : null;
  }
  /* Lo que falta recorrer desde la carpeta elegida. null: no lleva a esa ruta, o su nombre se repite en varias y no se sabe cuál es. */
  function pasosDesde(elegida, ruta, lista) {
    var n = String(elegida || '').split(/[\\/]/).filter(Boolean).pop(), antes = {};
    if (!n) return null;
    function lugar(r) { var s = r.toLowerCase().split('\\').filter(Boolean), i = s.lastIndexOf(n.toLowerCase()); return i < 0 ? null : { i: i, antes: s.slice(0, i).join('\\') }; }
    lista.forEach(function (l) { var x = lugar(l.ruta); if (x) antes[x.antes] = 1; });
    var u = lugar(ruta);
    return u && Object.keys(antes).length === 1 ? ruta.split('\\').filter(Boolean).slice(u.i + 1) : null;
  }
  async function abrirPasos(dir, pasos) {
    for (var i = 0; i < pasos.length; i++) {
      try { dir = await dir.getDirectoryHandle(pasos[i]); } catch (e) { if (e.name !== 'NotFoundError') throw e; return { falta: pasos[i], padre: dir, ultimo: i === pasos.length - 1 }; }
    }
    return { dir: dir };
  }
  /* Vacío si están en servidores o recursos distintos: ninguna carpeta llega a todos. */
  function raizComun(lista) {
    var p = lista.map(function (l) { return l.ruta.split('\\'); });
    var r = p[0].filter(function (x, i) { return p.every(function (q) { return q.slice(0, i + 1).join('\\').toLowerCase() === p[0].slice(0, i + 1).join('\\').toLowerCase(); }); }); return r.length > 3 ? r.join('\\') : '';
  }
  /* Procore escribe 054000-1.2; las carpetas hechas a mano, «#054000-1 Revision 2». */
  function deSubmittal(nombres, numero) {
    var fijo = function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }, m = numero.match(/^(.+)\.(\d+)$/);
    var re = new RegExp('^#?\\s*(?:' + fijo(numero) + '(?![\\w-]|\\.\\d)' + (m ? '|' + fijo(m[1]) + '\\s+rev(?:ision|\\.)?\\s*0*' + (+m[2]) + '(?!\\d)' : '') + ')', 'i');
    return nombres.filter(function (n) { return re.test(n); });
  }
  function nombreLibre(nombres, base, ext) {
    var hay = nombres.map(function (n) { return n.toLowerCase(); }), n = base;
    for (var i = 2; hay.indexOf((n + ext).toLowerCase()) >= 0; i++) n = base + ' (' + i + ')';
    return n;
  }
  /* Lo que el equipo agrega al final del nombre, por ejemplo «_GEN» */
  function sufijoSeguro(t) { return String(t || '').replace(/[<>:"\/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trimEnd().replace(/\.pdf$/i, '').slice(0, 20).replace(/[. ]+$/, ''); }
  /* Si no cabe, se corta el título y no el sufijo. Si está ocupado, el número va antes del sufijo. */
  function nombrePDF(nombres, base, sufijo, max) {
    var hay = nombres.map(function (n) { return n.toLowerCase(); });
    for (var i = 1; ; i++) {
      var fin = (i > 1 ? ' (' + i + ')' : '') + sufijo + '.pdf', n = nombreSeguro(base, max - fin.length) + fin;
      if (hay.indexOf(n.toLowerCase()) < 0) return n;
    }
  }
  /* Windows no abre rutas de más de 259 letras, y Edge agrega «.crswap» mientras escribe. */
  function limites(ruta) {
    if (!ruta) return { carpeta: 80, archivo: 120 };
    var queda = 259 - 7 - 2 - ruta.length, c = Math.max(30, Math.min(80, Math.floor(queda * 0.45)));
    return { carpeta: c, archivo: Math.max(30, Math.min(120, queda - c)) };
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

  /* ---------- Excel de seguimiento (solo lectura) ---------- */
  async function abrirZip(buf) {
    var d = new DataView(buf), u = new Uint8Array(buf), p = buf.byteLength - 22, dir = {};
    while (p >= 0 && d.getUint32(p, true) !== 0x06054b50) p--;
    if (p < 0) throw new Error('Could not read that file. Choose the Excel file (.xlsx or .xlsm) with no password.');
    for (var n = d.getUint16(p + 10, true), q = d.getUint32(p + 16, true); n > 0; n--) {
      var ln = d.getUint16(q + 28, true);
      dir[new TextDecoder().decode(u.subarray(q + 46, q + 46 + ln))] = { metodo: d.getUint16(q + 10, true), tam: d.getUint32(q + 20, true), pos: d.getUint32(q + 42, true) };
      q += 46 + ln + d.getUint16(q + 30, true) + d.getUint16(q + 32, true);
    }
    return async function (nombre) {
      var e = dir[nombre];
      if (!e) return '';
      var ini = e.pos + 30 + d.getUint16(e.pos + 26, true) + d.getUint16(e.pos + 28, true), b = new Blob([u.subarray(ini, ini + e.tam)]);
      return new Response(e.metodo === 8 ? b.stream().pipeThrough(new DecompressionStream('deflate-raw')) : b).text();
    };
  }
  function atributo(s, n) { var m = s.match(new RegExp('(?:^|\\s)' + n + '="([^"]*)"')); return m ? m[1] : ''; }
  function textoXML(s) {
    return s.replace(/&(lt|gt|quot|apos|amp|#x[\da-f]+|#\d+);/gi, function (_, e) {
      return { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[e] || String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1));
    });
  }
  function trozosT(s) { return textoXML((s.replace(/<rPh[\s\S]*?<\/rPh>/g, '').match(/<t(?:\s[^>]*)?>[\s\S]*?<\/t>/g) || []).map(function (t) { return t.replace(/<[^>]*>/g, ''); }).join('')); }
  async function leerLog(buf) {
    var parte = await abrirZip(buf), rels = {}, hojas = [];
    ((await parte('xl/_rels/workbook.xml.rels')).match(/<Relationship\s[^>]*>/g) || []).forEach(function (r) { rels[atributo(r, 'Id')] = atributo(r, 'Target').replace(/^\/?(xl\/)?/, 'xl/'); });
    ((await parte('xl/workbook.xml')).match(/<sheet\s[^>]*>/g) || []).forEach(function (h) { hojas.push({ nombre: textoXML(atributo(h, 'name')), ruta: rels[atributo(h, 'r:id')] }); });
    hojas.sort(function (a, b) { return /^(team_)?log$/i.test(b.nombre) - /^(team_)?log$/i.test(a.nombre); });
    var textos = ((await parte('xl/sharedStrings.xml')).match(/<si>[\s\S]*?<\/si>/g) || []).map(trozosT);
    for (var h = 0; h < hojas.length; h++) {
      var xml = await parte(hojas[h].ruta), re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, m, filas = {}, orden = [];
      while ((m = re.exec(xml))) {
        var r = atributo(m[1], 'r').match(/^([A-Z]+)(\d+)$/), t = atributo(m[1], 't'), v = ((m[2] || '').match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        if (!r) continue;
        if (!filas[r[2]]) { filas[r[2]] = {}; orden.push(r[2]); }
        filas[r[2]][r[1]] = (t === 's' ? textos[+v] || '' : t === 'inlineStr' ? trozosT(m[2] || '') : textoXML(v || '')).trim();
      }
      var col = null, log = [];
      orden.forEach(function (n) {
        var f = filas[n];
        if (!col) {
          var c = {};
          Object.keys(f).forEach(function (k) { c[f[k].toLowerCase()] = k; });
          if (c.building && c['#'] && c.comments) col = c;
        } else if (f[col['#']]) log.push({ fila: +n, celda: col.comments + n, edificio: f[col.building] || '', numero: f[col['#']], revision: f[col['rev.']] || '', tipo: f[col.type] || '', titulo: f[col.title] || '', responsable: f[col.responsible] || '', comentario: f[col.comments] || '' });
      });
      if (log.length) return { hoja: hojas[h].nombre, filas: log };
    }
    throw new Error('Could not find the table with the Building, # and Comments columns.');
  }
  function sinCeros(s) { return String(s).toUpperCase().replace(/\s+/g, '').replace(/(^|\D)0+(?=\d)/g, '$1'); }
  /* Procore: 054000-1.2. Excel: # 054000-1 y Rev. 2. A veces el Excel usa otras letras para el mismo edificio: se acepta si coinciden número y título. */
  function cruzar(item, filas) {
    var p = item.numero.lastIndexOf('.'), num = sinCeros(p > 0 ? item.numero.slice(0, p) : item.numero), rev = p > 0 ? sinCeros(item.numero.slice(p + 1)) : '0';
    var plano = function (s) { return s.toLowerCase().replace(/[^a-z0-9]/g, ''); }, tit = plano(item.titulo), digitos = function (s) { return (s.match(/^[A-Z]+(\d+)/i) || [])[1]; }, dig = digitos(item.codigo);
    var edificio = function (f) { return f.edificio.toUpperCase().trim(); };
    var numero = filas.filter(function (f) { return /submittal/i.test(f.tipo) && sinCeros(f.numero) === num; });
    var mismas = numero.filter(function (f) { return edificio(f) === item.codigo.toUpperCase(); });
    if (!mismas.length && dig && tit) {
      mismas = numero.filter(function (f) { return digitos(edificio(f)) === dig && plano(f.titulo) === tit; });
      /* Dos edificios posibles: mejor no proponer una celda. */
      if (mismas.some(function (f) { return edificio(f) !== edificio(mismas[0]); })) mismas = [];
    }
    var iguales = mismas.filter(function (f) { return sinCeros(f.revision || '0') === rev; });
    var f = iguales.filter(function (x) { return plano(x.titulo) === tit; })[0] || iguales[0];
    if (!f) return { estado: 'no', texto: mismas.length ? 'No row for this revision; Excel has ' + (mismas[0].revision || '0') : 'No row' };
    return { estado: !f.comentario ? 'falta' : /attachment downloaded|^tbr\b/i.test(f.comentario) ? 'hecho' : 'otro', texto: f.comentario || 'No comment', responsable: f.responsable, fila: f.fila, celda: f.celda, edificio: f.edificio, numero: f.numero, revision: f.revision || '0' };
  }
  /* Estado de cada Submittal en el Excel. Solo se proponen celdas vacías de lo ya descargado. */
  var ANOTAR = 'Attachment downloaded';
  var ESTADOS = {
    pegar: ['Downloaded, not logged yet', 'Their cell is empty. Paste the text, then connect the Excel file again to confirm.'],
    otro: ['Not logged: the cell says something else', 'This tool does not suggest changing what someone wrote.'],
    bajar: ['Not downloaded yet', 'Their cell is empty and they have not been fully downloaded in this session.'],
    hecho: ['Already logged', 'Excel says "Attachment downloaded" or "TBR".'],
    sinfila: ['No row in Excel', 'They are not in the Excel log. Check with your team whether they need a row.']
  };
  function estadoExcel(i, listo) { return { no: 'sinfila', otro: 'otro', hecho: 'hecho' }[i.log.estado] || (listo ? 'pegar' : 'bajar'); }
  function resumenExcel(items, listos) {
    var g = { sinfila: [], pegar: [], otro: [], bajar: [], hecho: [] }, celdas = [];
    items.forEach(function (i) { g[estadoExcel(i, listos[i.id])].push(i); });
    /* El Cuadro de nombres acepta 255 caracteres, pero Excel los cuenta en su formato largo (L80 es R80C12).
       Si se pasa, corta la lista: «R80» queda como toda la fila 80 y el pegado escribiría encima de ella. */
    var largo = 0;
    g.pegar.sort(function (a, b) { return a.log.fila - b.log.fila; }).forEach(function (i) {
      var u = celdas.length - 1;
      var n = i.log.celda.replace(/^[A-Z]+/, function (c) { return 'R' + c.split('').reduce(function (s, l) { return s * 26 + l.charCodeAt(0) - 64; }, 0) + 'C'; }).length + 1;
      if (u >= 0 && largo + n <= 250) { celdas[u] += ',' + i.log.celda; largo += n; } else { celdas.push(i.log.celda); largo = n; }
    });
    return { grupos: g, celdas: celdas };
  }

  /* ---------- Un solo PDF por Submittal (usa pdf-lib, que llega como L) ---------- */
  /* Como nombra el equipo sus carpetas: 054000-1.2 es «#054000-1 Revision 2 Título». */
  function nombreSubmittal(item) { return nombreSeguro('#' + item.numero.replace(/\.(\d+)$/, ' Revision $1') + ' ' + item.titulo, 80); }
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

  var puras = { leerAcceso: leerAcceso, listaDeAccesos: listaDeAccesos, recordar: recordar, conservar: conservar, leerLista: leerLista, buscarRuta: buscarRuta, pasosDesde: pasosDesde, abrirPasos: abrirPasos, raizComun: raizComun, deSubmittal: deSubmittal, nombreLibre: nombreLibre, sufijoSeguro: sufijoSeguro, nombrePDF: nombrePDF, limites: limites, codigoProyecto: codigoProyecto, partirDetalle: partirDetalle, idsDeRuta: idsDeRuta, empresaDeRuta: empresaDeRuta, coincide: coincide, submittalAbierto: submittalAbierto, textoTurno: textoTurno, pendienteDe: pendienteDe, juntar: juntar, nombreSeleccion: nombreSeleccion, nombreSeguro: nombreSeguro, nombresUnicos: nombresUnicos, aCSV: aCSV, contarFechas: contarFechas, leerLog: leerLog, cruzar: cruzar, resumenExcel: resumenExcel, nombreSubmittal: nombreSubmittal, tipoArchivo: tipoArchivo, giroEXIF: giroEXIF, firmaAdjuntos: firmaAdjuntos, deQuien: deQuien, leerFirma: leerFirma, unirPDF: unirPDF };
  if (typeof module !== 'undefined' && module.exports) { module.exports = puras; return; }

  /* ---------- Procore ---------- */
  var SOLO = 'Done: Cover Sheet only';
  if (!/(^|\.)procore\.com$/.test(location.hostname)) { alert('Open Procore in this tab and click the button again.'); return; }
  /* La empresa que está abierta en Procore. Las páginas de un proyecto no siempre la dicen: se usa la última de este sitio. */
  var EMPRESA = empresaDeRuta(location.pathname), nombreEmpresa = '';
  try { if (EMPRESA) localStorage.setItem('gp-submittals-company', EMPRESA); else EMPRESA = localStorage.getItem('gp-submittals-company') || ''; } catch (e) { /* sin almacenamiento */ }
  if (!EMPRESA && location.hostname === 'us02.procore.com') EMPRESA = '562949953433542';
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
  /* En algunos sitios de Procore «My Open Items» no trae la tabla: ahí se busca proyecto por proyecto lo que espera a esta cuenta. */
  async function listar() {
    if (!EMPRESA) throw new Error('Open your company\'s home page in Procore, then click the favorite again.');
    var url = '/' + EMPRESA + '/company/home/my_open_items', items = [], vistos = {};
    for (var p = 0; url && p < 40; p++) {
      var pagina = await leer(url), doc = new DOMParser().parseFromString(await pagina.text(), 'text/html');
      if (!p && (/\/opentasks/.test(pagina.url) || !/my open items/i.test(doc.body.textContent))) { var yo1 = (await leerJSON('/rest/v1.0/me')).id; return (await enProyectos([yo1], [])).l; }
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
  /* Busca en todos los proyectos de la cuenta lo que espera a esas personas, de 6 en 6 */
  async function enProyectos(ids, personas) {
    var pr = await paginas('/rest/v1.0/projects?company_id=' + EMPRESA + '&per_page=100'), cola = pr.slice(), hechos = 0, fallas = [], l = [];
    var filtro = (ids[0] === '*' ? personas.map(function (g) { return g.id; }) : ids).map(function (id) { return '&filters[ball_in_court_id][]=' + id; }).join('');
    await Promise.all([1, 2, 3, 4, 5, 6].map(async function () {
      while (cola.length) {
        var p = cola.shift();
        try { (await paginas('/rest/v1.1/projects/' + p.id + '/submittals?per_page=100' + filtro)).forEach(function (s) { l.push(pendienteDe(s, p, ids, personas)); }); } catch (e) { fallas.push(e.message); }
        $('estado').textContent = 'Searching your projects: ' + (++hechos) + ' of ' + pr.length;
      }
    }));
    if (pr.length && fallas.length === pr.length) throw new Error(fallas[0]);
    return { l: juntar(l), total: pr.length, fallas: fallas.length };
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
  /* parciales: carpeta de los que se bajaron por separado y quedaron a medias, para completarlos ahí */
  /* propias: carpeta elegida a mano para un proyecto sin acceso directo. aMano: este equipo no usa accesos directos. */
  var destino = { modo: '', una: null, proyectos: null }, lista = [], propias = {}, aMano = false, parciales = {}, modoDescargas = !window.showDirectoryPicker, GUARDADA = 'gp-submittals-folders', MODO = 'gp-submittals-mode', MANO = 'gp-submittals-by-hand';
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
  /* ---------- Destino y revisión previa ---------- */
  async function entradas(dir) { var l = []; for await (var e of dir.entries()) l.push({ n: e[0], carpeta: e[1].kind === 'directory' }); return l; }
  function nombresSeparados(p) { return nombresUnicos([nombreSeguro(p.nombre + ' - Cover Sheet.pdf', p.lim.archivo)].concat(p.adj.map(function (a) { return nombreSeguro(a.name, p.lim.archivo); }))); }
  /* Encuentra la carpeta del proyecto sin crear nada. */
  async function ubicar(p) {
    var h = propias[p.item.proyecto];
    if (h) {
      p.detalle = 'Folder: ' + h.name; p.aMano = true;
      if (h.queryPermission && await h.queryPermission({ mode: 'readwrite' }) !== 'granted') p.tipo = 'permiso'; else p.dir = h;
      return;
    }
    if (!destino.proyectos) { p.tipo = 'lista'; return; }
    var b = buscarRuta(p.item.codigo, lista), pasos = b && pasosDesde(destino.proyectos.name, b.ruta, lista);
    if (!b) { p.tipo = 'lista'; return; }
    p.ruta = b.ruta;
    if (!pasos) { p.tipo = 'fuera'; return; }
    var x = await abrirPasos(destino.proyectos, pasos);
    if (x.falta) { p.tipo = x.ultimo && !b.duda ? 'falta' : 'rota'; p.falta = x.falta; p.padre = x.padre; return; }
    p.dir = x.dir;
    if (b.duda) { p.tipo = 'duda'; p.detalle = 'Closest shortcut: ' + b.codigo; }
  }
  /* Qué hay ya de este Submittal en su carpeta, o en las que el equipo usa para lo terminado */
  async function comparar(p, op) {
    var hay = [], completo = false, lugares = [['', p.dir]];
    for (var l = 0; l < lugares.length; l++) {
      var todo = await entradas(lugares[l][1]), suyos = deSubmittal(todo.map(function (e) { return e.n; }), p.item.numero);
      for (var i = 0; i < todo.length && !completo; i++) {
        var e = todo[i], dir = lugares[l][1];
        if (!l && e.carpeta && /^(completed|tbr)$/i.test(e.n)) lugares.push([e.n + '\\', await dir.getDirectoryHandle(e.n)]);
        if (suyos.indexOf(e.n) < 0) continue;
        hay.push(lugares[l][0] + e.n);
        var dentro = [e.n];
        if (e.carpeta) { dir = await dir.getDirectoryHandle(e.n); dentro = (await entradas(dir)).filter(function (x) { return !x.carpeta; }).map(function (x) { return x.n; }); }
        if (op.unir) { for (var k = 0; k < dentro.length && !completo; k++) completo = /\.pdf$/i.test(dentro[k]) && await firmaGuardada(dir, dentro[k]) === p.firma; }
        else if (e.carpeta) completo = nombresSeparados(p).every(function (n) { return dentro.some(function (x) { return x.toLowerCase() === n.toLowerCase(); }); });
      }
    }
    if (completo) p.tipo = 'completo';
    else if (hay.length && p.tipo === 'listo' && !parciales[p.item.id]) { p.tipo = 'existe'; p.detalle = hay.slice(0, 3).join(', ') + (hay.length > 3 ? ' and ' + (hay.length - 3) + ' more' : ''); }
  }
  async function preparar(item, op, repetido) {
    var p = { item: item, tipo: 'listo', ruta: '', dir: null, detalle: '', si: false };
    try {
      if (!modoDescargas) { if (destino.modo === 'una') p.dir = destino.una; else { p.propia = true; await ubicar(p); } }
      /* El navegador no dice la ruta de una carpeta elegida a mano: se supone larga, para que quepa en Windows. */
      p.lim = limites(p.ruta || (p.aMano ? new Array(146).join('x') : ''));
      p.nombre = nombreSubmittal(item) + (repetido ? ' - ' + nombreSeguro(item.codigo) : '');
      if (/^(lista|fuera|rota|permiso)$/.test(p.tipo)) return p;
      var q = await leerJSON('/rest/v1.1/projects/' + item.proyecto + '/submittals/' + item.id + '/submittal_approvers_and_attachments_data');
      p.adj = q.attachments || []; p.de = deQuien(p.adj, q.approvers); p.firma = await firmaAdjuntos(p.adj, !op.imagenes);
      if (p.dir) await comparar(p, op);
    } catch (e) { p.tipo = p.aMano && e.name === 'NotFoundError' ? 'rota' : 'error'; p.detalle = e.name === 'NotAllowedError' || e.name === 'NoModificationAllowedError' ? 'You do not have access to this folder' : e.message; }
    return p;
  }
  /* Nunca reemplaza: si el nombre está ocupado, usa el siguiente libre. */
  async function ejecutar(p, op, avisar) {
    var item = p.item, adj = p.adj, res = { nuevos: 0, sueltos: 0, errores: [], total: adj.length, nota: '' }, archivos = [];
    if (p.tipo === 'falta') p.dir = await p.padre.getDirectoryHandle(p.falta, { create: true });
    var hay = p.dir ? (await entradas(p.dir)).map(function (e) { return e.n; }) : [];
    async function subcarpeta(nombre) { return p.dir && p.dir.getDirectoryHandle(nombre, { create: true }); }
    function corto() { return nombreSeguro(p.nombre, p.lim.carpeta); }
    if (!op.unir) {
      /* Cada archivo se ve por separado, así que lo que falle se informa y lo demás sí se guarda. */
      var sub = parciales[item.id] || nombreLibre(hay, corto(), ''), dir = await subcarpeta(sub), nombres = nombresSeparados(p);
      var leer = [async function () { return new Blob([await bajarPortada(item)], { type: 'application/pdf' }); }].concat(adj.map(function (a) { return function () { return bajar(a); }; }));
      res.separados = true;
      for (var i = 0; i < leer.length; i++) {
        if (dir && await existe(dir, nombres[i])) continue;
        avisar('Downloading ' + (i + 1) + ' of ' + leer.length);
        try { await guardar(item, dir, nombres[i], await leer[i]()); res.nuevos++; } catch (e) { res.errores.push(nombres[i] + ': ' + e.message); }
      }
      if (adj.length || res.errores.length) res.total = leer.length;
      if (res.errores.length) parciales[item.id] = sub; else delete parciales[item.id];
      return res;
    }
    var L = await cargarPDF();
    avisar('Getting Cover Sheet');
    var portada = await bajarPortada(item);
    for (var k = 0; k < adj.length; k++) {
      avisar('Downloading ' + (k + 1) + ' of ' + adj.length);
      try { archivos.push({ nombre: adj[k].name, de: p.de[k], bytes: new Uint8Array(await (await bajar(adj[k])).arrayBuffer()) }); } catch (e) { res.errores.push(adj[k].name + ': ' + e.message); }
    }
    /* Un PDF incompleto parecería completo: si falta algo, no se guarda. */
    if (res.errores.length) return res;
    avisar('Merging PDF');
    var u = await unirPDF(L, p.nombre, portada, archivos, aJPG, !op.imagenes), extra = nombresUnicos(u.sueltos.map(function (a) { return nombreSeguro(a.nombre, p.lim.archivo); }));
    /* En la carpeta de un proyecto, cada Submittal va en la suya. Si algo falla al guardar, el siguiente intento usa la misma. */
    var suya = p.propia || extra.length ? parciales[item.id] || nombreLibre(hay, corto(), '') : '', aparte = suya ? await subcarpeta(suya) : null;
    if (p.propia) parciales[item.id] = suya;
    for (var n = 0; n < extra.length; n++) { await guardar(item, aparte, extra[n], new Blob([u.sueltos[n].bytes])); res.nuevos++; }
    /* El PDF va al final: si existe, lo demás ya está guardado. */
    await guardar(item, p.propia ? aparte : p.dir, nombrePDF(p.propia ? [] : hay, p.nombre, op.sufijo, p.lim.archivo), new Blob([u.bytes, '\n%gp-submittals:' + p.firma + '\n'], { type: 'application/pdf' }));
    delete parciales[item.id];
    res.nuevos++;
    res.sueltos = extra.length;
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
    .destino{display:grid;gap:6px;justify-items:end;text-align:right;max-width:320px}.destino span{overflow-wrap:anywhere}#ruta.mal{color:var(--mal)}.fila{display:flex;gap:8px}
    .elige{display:inline-flex;flex:none;padding:3px;gap:2px;border-radius:20px;background:var(--hundido);box-shadow:0 0 0 1px var(--linea)}.elige button{min-height:32px;padding:0 13px;border:0;border-radius:17px;background:none;color:var(--tinta2);font-size:13px}.elige button[aria-pressed=true]{background:var(--tinta);color:var(--sobre);font-weight:500}
    .cambio{position:relative;display:grid;gap:8px;justify-items:end}.cambio .menu{left:auto;right:0;top:auto;width:300px;gap:12px;padding:16px;text-align:left;position:fixed;right:34px}.cambio .menu b{font-weight:500}.cambio .menu p{margin:0;font-size:13px;color:var(--tinta2)}.cambio .menu .elige{display:grid;grid-template-columns:1fr 1fr}
    .guia{padding:22px 24px 24px;border-radius:22px;background:var(--panel);box-shadow:0 0 0 1.5px #f47230;display:grid;gap:6px}.guia .paso{color:var(--ojo);font-size:13px;font-weight:500}.guia h2{margin:0;font:300 28px/1.15 "Inter Tight","Segoe UI Variable Display","Segoe UI",sans-serif;letter-spacing:-.02em}.guia p{margin:0;color:var(--tinta2);max-width:66ch;font-size:15px}.guia p.mal{color:var(--mal)}
    .guia .acc{display:flex;align-items:center;gap:8px 18px;flex-wrap:wrap;margin-top:12px}.guia .m{min-height:46px;padding:0 26px;border-radius:24px;font-size:16px}.liga{min-height:40px;padding:0;border:0;background:none;text-decoration:underline;text-underline-offset:3px}.liga:hover:not(:disabled){background:none}
    .guia code{display:inline-flex;align-items:center;gap:10px;margin-top:8px;padding:4px 4px 4px 14px;border-radius:18px;background:var(--hundido);box-shadow:0 0 0 1px var(--linea);font:14px/1.4 Consolas,monospace;color:var(--tinta);overflow-wrap:anywhere;width:fit-content}.guia code button{min-height:32px;padding:0 14px;font:400 13px Outfit,"Segoe UI",sans-serif}
    .dos{display:grid;grid-template-columns:1.25fr 1fr;gap:10px;margin-top:12px}.guia .dos button{display:grid;gap:4px;align-content:start;text-align:left;white-space:normal;padding:16px 20px 18px;border-radius:18px;font-size:16px;font-weight:500}.dos small{font-size:13.5px;font-weight:400;color:var(--tinta2)}.dos .m small{color:inherit;opacity:.78}.dos i{font-style:normal;font-size:12px;font-weight:500;color:#f9a56f}@media(prefers-color-scheme:dark){.dos i{color:#a04a08}}
    .ayuda{color:var(--tinta2);text-underline-offset:3px;font-size:13px;margin-right:6px}
    .revision{padding:18px 20px}.revision h2{font-size:18px;font-weight:500;margin:0}.revision h3{font-size:15px;font-weight:500;margin:0}.revision h3 b{color:var(--ojo);font-weight:500}.revision p{margin:2px 0 0;color:var(--tinta2)}.revision section{margin-top:16px;padding-top:14px;border-top:1px solid var(--linea)}
    .caso,.todos{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:10px 0}.caso+.caso{border-top:1px solid var(--linea)}.caso>div{min-width:0;overflow-wrap:anywhere}.caso small{display:block;font-size:12px;color:var(--tinta2)}.todos{justify-content:flex-end;color:var(--tinta2);font-size:13px;gap:10px}
    .p:has(#continuar:disabled:not([hidden])) .caso button{background:var(--tinta);color:var(--sobre);border-color:var(--tinta);font-weight:500}
    p,small,h2,h3,.s,.caso>div{text-wrap:pretty}.guia h2,.dos small,#ruta{text-wrap:balance}
    .barra{position:absolute;left:0;right:0;bottom:0;height:3px;background:var(--linea)}.barra i{display:block;height:100%;background:#f47230;transform:scaleX(0);transform-origin:left;transition:transform .4s cubic-bezier(.2,.7,.2,1)}
    ::placeholder{color:var(--tinta2);opacity:1}.filtros{display:flex;gap:8px;flex-wrap:wrap}.filtros input[type=search]{flex:1;min-width:160px}td.x2{font-size:13px;color:var(--tinta2);max-width:150px}td.x2.falta{color:var(--ojo);white-space:nowrap}td.x2 small{display:block;font-size:12px;color:var(--tinta2)}
    .l{flex:1;min-height:120px;overflow:auto;background:var(--panel);border-radius:22px;box-shadow:0 0 0 1px var(--linea)}
    table{width:100%;border-collapse:collapse}th{position:sticky;top:0;z-index:1;background:var(--panel);text-align:left;font-weight:400;font-size:13px;color:var(--tinta2);padding:12px 8px;box-shadow:0 1px 0 var(--linea)}
    td{padding:11px 8px;vertical-align:top}tr+tr td{border-top:1px solid var(--linea)}tbody tr:hover{background:var(--pasar)}#filas tr:not(.carga){cursor:pointer}
    th:first-child,td:first-child{padding-left:20px;width:46px}th:last-child,td:last-child{padding-right:20px;width:178px}
    .n{white-space:nowrap;font-variant-numeric:tabular-nums}td.g{color:var(--tinta2)}small.fuera{display:block;font-size:12px;color:var(--tinta2)}td.tarde{color:var(--ojo)}td.tarde small{display:block;font-size:12px}
    input[type=checkbox]{width:17px;height:17px;margin:1px 0 0;accent-color:var(--tinta)}
    .e.ok span,.e.mal span{margin:-2px 0}.e span{display:inline-flex;align-items:center;gap:7px;border-radius:14px;padding:2px 10px;font-size:13px;color:var(--tinta2)}.e span::before{content:"";flex:none;width:7px;height:7px;border-radius:50%;background:currentColor}
    .e.t span,.e.va span{padding:0}.e.t span::before{background:none;box-shadow:inset 0 0 0 1.5px currentColor}.e.va span{color:var(--tinta)}.e.va span::before{background:#f47230}.e.ok span{color:var(--bien);background:var(--bien2)}.e.mal span{color:var(--mal);background:var(--mal2)}
    .vacio{padding:28px 20px;color:var(--tinta2)}
    .aviso{display:flex;align-items:center;gap:12px;padding:8px 8px 8px 18px;border-radius:22px;background:var(--panel);box-shadow:0 0 0 1px var(--ojo);color:var(--ojo)}.aviso span{flex:1}.aviso button{color:var(--tinta);min-height:32px}
    .pegar{padding:18px 20px}.pegar h2{font-size:18px;font-weight:500;margin:0}.pegar p{margin:4px 0 0;color:var(--tinta2);max-width:76ch}
    .pegar details{padding:12px 0;border-top:1px solid var(--linea);color:var(--tinta)}.pegar #grupos{margin-top:14px}.pegar summary{font-weight:500;width:auto}.pegar summary b{font-weight:500;color:var(--ojo)}.pegar .hecho summary b{color:var(--bien)}
    .pegar ol{margin:10px 0;padding-left:20px;display:grid;gap:8px}.pegar li button{margin-left:6px;min-height:32px;padding:0 12px}.pegar table{margin-top:6px}.pegar table td,.pegar table td:first-child,.pegar table td:last-child{padding:7px 12px 7px 0;width:auto}.pegar td.c{font-weight:500;width:56px!important}
    details{color:var(--tinta2);padding:0 6px}summary{cursor:pointer;width:max-content;color:var(--tinta)}details p{margin:6px 0 0;max-width:72ch}
    footer{display:flex;gap:8px;align-items:center;padding:0 0 0 6px}footer:has([open]){align-items:flex-end}footer details{padding:0}.izq{flex:1;min-width:0}.s{display:block}.s.mal{color:var(--mal)}
    .gensler{width:78px;height:18px;margin-right:4px;background:var(--tinta);mask:url({{recurso:gensler-negro.png}}) center/contain no-repeat}
    .quien{position:relative}#quien{max-width:230px;display:flex;align-items:center;gap:8px}#quien span{overflow:hidden;text-overflow:ellipsis}#quien::after,.sel::after{content:"";flex:none;width:7px;height:7px;margin-top:-4px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
    .sel{position:relative;display:flex;align-items:center}.sel select{appearance:none;padding-right:36px;cursor:pointer}.sel::after{position:absolute;right:17px;pointer-events:none}
    .menu{position:absolute;z-index:5;top:46px;left:0;width:300px;padding:10px;display:grid;gap:8px;background:var(--panel);border-radius:22px;box-shadow:0 0 0 1px var(--linea),0 18px 44px rgba(0,0,0,.3)}.menu input[type=search]{width:100%}
    .gente{max-height:min(320px,45vh);overflow:auto}.gente label{display:flex;gap:10px;align-items:center;padding:8px 10px;border-radius:12px;cursor:pointer}.gente label:hover{background:var(--pasar)}.gente label.corte{border-bottom:1px solid var(--linea);border-radius:12px 12px 0 0;margin-bottom:4px}.gente p{margin:0;padding:8px 10px;color:var(--tinta2)}.gente input{margin:0;flex:none}
    .pie{display:flex;justify-content:space-between;gap:8px}
    .partido{position:relative;display:flex;gap:2px}.partido #bajar{border-radius:22px 6px 6px 22px;padding-right:18px}#opc{width:42px;padding:0 4px 0 0;border-radius:6px 22px 22px 6px;display:grid;place-items:center}#opc::before{content:"";width:7px;height:7px;margin-top:-4px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}#bajar:disabled+#opc:not(:hover,[aria-expanded=true]){opacity:.6}#opc[aria-expanded=true]::before{margin-top:4px;transform:rotate(225deg)}
    #opciones{top:auto;bottom:48px;left:auto;right:0;width:290px;gap:2px}#opciones label{display:flex;gap:10px;padding:9px 10px;border-radius:12px;cursor:pointer}#opciones label:hover{background:var(--pasar)}#opciones input{flex:none;margin-top:2px}#opciones small{display:block;font-size:12px;color:var(--tinta2)}#opciones .sub{margin-left:27px}#opciones .fin{align-items:center;justify-content:space-between;cursor:text}#opciones .fin span{min-width:0;flex:1}#opciones .fin small{overflow-wrap:anywhere}#opciones #sufijo{width:92px;margin:0;padding:7px 10px;border:1px solid var(--linea);border-radius:10px;background:none;color:inherit;font:inherit}#opciones .sub:has(:disabled){opacity:.42;cursor:default;background:none}
    .hueso{display:block;height:12px;border-radius:6px;background:linear-gradient(100deg,var(--hueso) 35%,var(--brillo) 50%,var(--hueso) 65%) 100% 0/300% 100%;animation:brillo 1.5s linear infinite}.cifra .hueso{width:72px;height:50px;margin:3px 0 4px;border-radius:14px}.datos .hueso{width:170px;margin:4px 0}tr.carga:hover{background:none}tr.carga td{padding-top:17px;padding-bottom:17px}
    @keyframes brillo{to{background-position:0 0}}@keyframes pulso{50%{opacity:.35}}
    @media(max-width:620px){.dos{grid-template-columns:1fr}.filtros{flex-wrap:wrap}.destino{justify-items:start;text-align:left}footer{flex-wrap:wrap}.izq{flex-basis:100%}}
    @media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}.hueso{background:light-dark(#d3d8d5,#3b3e40);animation:pulso 2s ease-in-out infinite!important;animation-delay:calc(var(--n,0)*.14s - 2s)!important}}
  </style>
  <div class="p" role="dialog" aria-label="Submittal downloads">
    <header><span class="marca">${MARCA}</span><h1>Submittals <small>{{VERSION}}</small></h1><a class="ayuda" href="{{SITIO}}#use" target="_blank" rel="noopener noreferrer">How it works</a><span class="gensler" role="img" aria-label="Gensler"></span><button class="x" id="cerrar" aria-label="Close"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m3 3 10 10M13 3 3 13"/></svg></button></header>
    <section class="luz"><div><div class="cifra"><span id="cifra">&ndash;</span><small id="unidad">pending</small></div><p class="datos" id="datos">Reading Procore</p></div>
      <div class="destino" id="destino" hidden><span id="ruta" role="status"></span><div class="cambio"><button id="cambiar" aria-haspopup="dialog" aria-expanded="false">Change</button><div class="menu" id="opdestino" role="dialog" aria-label="Where to save" hidden><b>Where to save</b><span class="elige" role="group" aria-label="Where to save"><button id="proyectos" aria-pressed="false">Project folders</button><button id="una" aria-pressed="false">One folder</button></span><button id="carpeta">Change folder</button><button id="cambialista">Change shortcuts</button><button id="olvida" hidden></button></div></div></div><input type="file" id="atajos" webkitdirectory aria-label="Folder with the project shortcuts" hidden><div class="barra" id="barra" hidden><i></i></div></section>
    <section class="guia" id="guia" aria-live="polite" hidden></section>
    <div class="filtros" id="filtros"><div class="quien"><button id="quien" aria-haspopup="dialog" aria-expanded="false" disabled><span id="quientxt">Waiting on: Me</span></button><div class="menu" id="menu" role="dialog" aria-label="Choose who it is waiting on" hidden><input type="search" id="buscaquien" placeholder="Search people" aria-label="Search people"><div class="gente" id="gente"></div><div class="pie"><button id="soloyo">Only me</button><button class="m" id="ver">Show pending</button></div></div></div><span class="sel"><select id="proy" aria-label="Project"></select></span><input type="search" id="buscar" placeholder="Search project, number or title" aria-label="Search"><span class="sel" id="selog" hidden><select id="verlog" aria-label="Status in Excel"><option value="falta">No comment in Excel</option><option value="no">No row in Excel</option><option value="hecho">Already logged</option><option value="otro">Other comment</option><option value="">All</option></select></span><button id="excel">Connect Excel</button><input type="file" id="archivo" accept=".xlsx,.xlsm" hidden></div>
    <div class="aviso" id="aviso" role="status" hidden><span id="avisotxt"></span><button id="vercuales">See which</button></div>
    <div class="l revision" id="revision" hidden><h2>Check this before downloading</h2><p id="revinfo"></p><div id="casos"></div></div>
    <div class="l" id="tabla"><table><thead><tr><th><input type="checkbox" id="todos" aria-label="Select all"></th><th>Project</th><th>Number</th><th>Title</th><th>Due</th><th id="thx" hidden>Excel</th><th>Download</th></tr></thead><tbody id="filas"></tbody></table><div class="vacio" id="vacio" hidden>No submittals match your search.</div></div>
    <div class="l pegar" id="pegar" hidden><h2>Status in Excel</h2><p id="pegarinfo"></p><div id="grupos"></div></div>
    <footer><div class="izq"><span class="s" id="estado" role="status">Loading the list...</span><details><summary>What this tool reads</summary><p>On your computer, only the folders you choose and where your project shortcuts point. It never replaces a file. Your choices stay in this browser. It does not read your email or other folders. If you connect the tracking Excel file, it only reads it and never changes it.</p><p>To filter by person, it reads the names of the people in your company and their pending submittals in the projects you can see.</p><p>In Procore, it reads your open submittals and asks for the Cover Sheet as a PDF. It never responds to or edits a submittal. Everything goes from Procore to your folder. Only this tool's code comes from GitHub.</p></details></div><button id="copiatabla" hidden>Copy table</button><button id="lista" hidden>Excel status</button><button id="reporte" hidden>Save report</button><button id="parar" hidden>Stop</button><button id="volver" hidden>Back</button><button class="m" id="continuar" hidden></button><div class="partido" id="partido"><button class="m" id="bajar" disabled>Download</button><button class="m" id="opc" aria-label="Download options" aria-haspopup="dialog" aria-expanded="false"></button><div class="menu" id="opciones" role="dialog" aria-label="Download options" hidden><label><input type="checkbox" id="unir" checked><span>Combine into one PDF<small>One PDF per submittal, Cover Sheet first</small></span></label><label class="sub"><input type="checkbox" id="imagenes" checked><span>Add images to the PDF<small>At the end, one per page</small></span></label><label class="sub fin"><span>Name suffix<small id="ejemplo"></small></span><input type="text" id="sufijo" value="_GEN" maxlength="20" spellcheck="false" autocomplete="off"></label></div></div></footer>
  </div>`;
  function $(id) { return sh.getElementById(id); }
  var items = [], sel = {}, avance = {}, reporte = [], conLog = null, listos = {}, corriendo = false, parar = false, revisando = false;
  var cargando = true, yo = null, empresa = '', gente = [], elegidas = [], borrador = [], mios = [], avisoGente = '';

  function visibles() {
    var p = $('proy').value, e = conLog ? $('verlog').value : '', t = $('buscar').value.trim();
    return items.filter(function (i) { return (!p || i.codigo === p) && (!e || i.log.estado === e) && coincide(i, t); });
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
  async function leerEmpresa() {
    try { nombreEmpresa = (await leerJSON('/rest/v1.0/companies?per_page=100')).filter(function (e) { return String(e.id) === EMPRESA; })[0].name; } catch (e) { return; }
    if (!cargando && !corriendo) cabecera();
  }
  async function leerGente() {
    try {
      yo = (await leerJSON('/rest/v1.0/me')).id;
      var u = await leerJSON('/rest/v1.0/companies/' + EMPRESA + '/users/' + yo);
      if (!u.vendor) throw new Error('your account has no company in Procore');
      empresa = u.vendor.name;
      gente = (await paginas('/rest/v1.0/companies/' + EMPRESA + '/users?per_page=100&filters[vendor_id]=' + u.vendor.id)).filter(function (g) { return g.is_active; })
        .map(function (g) { return { id: g.id, name: g.name.replace(/\s+/g, ' ').trim() }; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    } catch (e) { avisoGente = 'Could not read the list of people: ' + e.message; if (/ 403$/.test(e.message)) $('quien').parentNode.hidden = true; }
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
    if (conLog) items.forEach(function (i) { i.log = cruzar(i, conLog.filas); });
    $('proy').value = ''; $('buscar').value = '';
    proyectos(); pintar(); cabecera();
    $('estado').className = 's'; $('estado').textContent = texto;
    leerAbierto();
  }
  async function buscarDe(ids) {
    elegidas = ids.indexOf('*') >= 0 ? ['*'] : ids;
    menu(false); $('quien').focus();
    var etiqueta = nombreSeleccion(elegidas, yo, gente, empresa);
    $('quientxt').textContent = 'Waiting on: ' + etiqueta;
    if (soloYo()) { poner(mios.slice(), ''); return; }
    cargando = true; items = []; sel = {}; pintar();
    $('estado').className = 's'; $('estado').textContent = 'Searching your projects...';
    try {
      var r = await enProyectos(elegidas, gente);
      poner(r.l, 'Searched the ' + r.total + ' projects your account can see.' + (r.fallas ? ' ' + r.fallas + ' could not be read.' : ''));
      if (r.fallas) $('estado').className = 's mal';
    } catch (e) { poner([], 'Could not search: ' + e.message); $('vacio').hidden = true; $('estado').className = 's mal'; }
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
    if (corriendo || cargando || revisando || vista === location.pathname) return;
    var ruta = vista = location.pathname, ids = idsDeRuta(ruta), nuevo = null, error = '';
    if (ids && !items.some(function (i) { return i.id === ids.id; })) {
      try {
        var d = await Promise.all([leerJSON('/rest/v1.1/projects/' + ids.proyecto + '/submittals/' + ids.id), leerJSON('/rest/v1.0/projects/' + ids.proyecto + '?company_id=' + EMPRESA)]);
        nuevo = submittalAbierto(ids, d[0], d[1].name);
      } catch (e) { error = e.message; }
      if (corriendo || cargando || revisando) { vista = null; return; }
      if (ruta !== location.pathname) return;
    }
    items = items.filter(function (i) { return mio(i) || sel[i.id] || avance[i.id] || ids && i.id === ids.id; });
    if (nuevo) {
      if (conLog) nuevo.log = cruzar(nuevo, conLog.filas);
      items.unshift(nuevo);
    }
    proyectos(); pintar();
    if (error) $('estado').textContent = 'Could not read the open submittal: ' + error;
  }
  function celda(tr, texto, clase) { var td = tr.insertCell(); td.textContent = texto; if (clase) td.className = clase; return td; }
  function pintar() {
    if (cargando) { esqueleto(); botones(); return; }
    var v = visibles(), tb = $('filas');
    tb.textContent = '';
    $('vacio').hidden = v.length > 0;
    $('vacio').textContent = items.length ? 'No submittals match your search.' : soloYo() ? 'You have no pending submittals here.' : 'Nothing pending in the projects your account can see. There may be some in projects you cannot access.';
    v.forEach(function (i) {
      var tr = tb.insertRow(), ch = document.createElement('input');
      ch.type = 'checkbox'; ch.checked = !!sel[i.id]; ch.disabled = corriendo;
      ch.setAttribute('aria-label', i.codigo + ' ' + i.numero);
      ch.onchange = function () { sel[i.id] = ch.checked; botones(); };
      tr.insertCell().appendChild(ch);
      tr.onclick = function (e) { if (e.target !== ch && !corriendo && !String(getSelection())) ch.click(); };
      celda(tr, i.codigo, 'n'); celda(tr, i.numero, 'n'); var ti = celda(tr, i.titulo);
      if (i.abierto || !soloYo()) { var q = ti.appendChild(document.createElement('small')); q.className = 'fuera'; q.textContent = i.abierto ? textoTurno(i.turno) : 'Waiting on: ' + nombres2(i.turno); q.title = i.turno.join(', '); }
      var fv = celda(tr, i.vence, 'n g');
      if (diasPara(i.vence, new Date()) < 0) { fv.className = 'n tarde'; fv.appendChild(document.createElement('small')).textContent = 'Overdue'; }
      if (conLog) { var x = celda(tr, i.log.texto, 'x2 ' + i.log.estado); if (i.log.responsable) x.appendChild(document.createElement('small')).textContent = i.log.responsable; if (i.log.fila) x.title = 'Row ' + i.log.fila; }
      var a = avance[i.id] || { t: 'Pending', c: 't' };
      i.celda = celda(tr, '', 'e');
      estadoFila(i, a);
    });
    botones();
  }
  function botones() {
    /* Sin pendientes no hay nada que configurar todavía, pero sí se puede buscar lo de otra persona. */
    var nada = !cargando && !items.length;
    var n = items.filter(function (i) { return sel[i.id]; }).length, v = visibles().filter(mio), enExcel = !$('pegar').hidden;
    $('bajar').textContent = n ? 'Download ' + n : 'Download';
    $('bajar').disabled = corriendo || !n || !!etapa();
    $('partido').hidden = corriendo || revisando || enExcel; $('parar').hidden = !corriendo;
    $('revision').hidden = $('volver').hidden = $('continuar').hidden = !revisando; $('tabla').hidden = revisando || enExcel; $('filtros').hidden = revisando || enExcel || !!etapa() && !nada; $('reporte').hidden = corriendo || revisando || enExcel || !reporte.length;
    $('cambiar').disabled = corriendo || revisando; $('guia').hidden = !etapa() || corriendo || revisando || nada; $('destino').hidden = !!etapa();
    $('todos').disabled = $('excel').disabled = corriendo || !items.length; $('quien').disabled = corriendo || cargando;
    $('lista').hidden = !conLog || revisando; $('lista').disabled = $('vercuales').disabled = corriendo;
    $('todos').checked = v.length > 0 && v.every(function (i) { return sel[i.id]; });
  }
  function marcar(i, t, c, d) { avance[i.id] = { t: t, c: c, d: d }; if (i.celda) estadoFila(i, avance[i.id]); }
  function estadoFila(i, a) { var sp = document.createElement('span'); sp.textContent = a.t; i.celda.textContent = ''; i.celda.appendChild(sp); i.celda.className = 'e ' + a.c; i.celda.title = a.d || ''; }
  function cabecera(k, n) {
    $('barra').hidden = !n;
    if (n) { $('cifra').textContent = k; $('unidad').textContent = 'of ' + n + ' processed'; $('datos').textContent = 'Keep this tab open while it downloads.'; $('barra').firstChild.style.transform = 'scaleX(' + k / n + ')'; return; }
    var r = contarFechas(items.filter(mio), new Date()), total = items.filter(mio).length;
    $('cifra').textContent = total; $('unidad').textContent = 'pending' + (soloYo() ? '' : ' for ' + (elegidas[0] === '*' ? empresa : nombreSeleccion(elegidas, yo, gente, empresa))) + (nombreEmpresa ? ' in ' + nombreEmpresa : '');
    $('datos').innerHTML = '<b>' + r.vencidos + '</b> ' + 'overdue' + ' &middot; <b>' + r.semana + '</b> ' + 'due within 7 days';
  }
  async function conectar() {
    var f = $('archivo').files[0];
    if (!f) return;
    $('estado').className = 's'; $('estado').textContent = 'Reading ' + f.name;
    try {
      var log = await leerLog(await f.arrayBuffer()), n = { falta: 0, no: 0, hecho: 0, otro: 0 };
      items.forEach(function (i) { i.log = cruzar(i, log.filas); n[i.log.estado]++; });
      conLog = { filas: log.filas, hoja: log.hoja, archivo: f.name, hora: new Date() }; sel = {}; verLista(false);
      $('selog').hidden = $('thx').hidden = false; $('excel').textContent = 'Change Excel';
      var op = $('verlog').options, base = { falta: 'No comment in Excel', no: 'No row in Excel', hecho: 'Already logged', otro: 'Other comment', '': 'All' };
      for (var k = 0; k < op.length; k++) op[k].text = base[op[k].value] + ' (' + (op[k].value ? n[op[k].value] : items.length) + ')';
      $('verlog').value = n.falta ? 'falta' : '';
      var g = resumenExcel(items.filter(function (i) { return listos[i.id]; }), listos).grupos;
      $('estado').textContent = 'Excel file read. ' + (Object.keys(listos).length ? 'Of what you downloaded: ' + g.hecho.length + ' logged, ' + g.pegar.length + ' not logged, ' + g.otro.length + ' with another comment and ' + g.sinfila.length + ' with no row.' : n.hecho + ' already logged, ' + n.falta + ' to download and ' + n.no + ' with no row.');
      pintar();
    } catch (e) { $('estado').className = 's mal'; $('estado').textContent = e.message; }
    $('archivo').value = '';
  }
  function avisar() {
    if (!conLog) return;
    var g = resumenExcel(items, listos).grupos, t = [];
    if (g.sinfila.length) t.push(g.sinfila.length + (g.sinfila.length === 1 ? ' submittal has' : ' submittals have') + ' no row in Excel');
    if (g.pegar.length) t.push(g.pegar.length + ' downloaded but not logged');
    $('avisotxt').textContent = t.join(' · ') + '.';
    $('aviso').hidden = !t.length || !$('pegar').hidden;
  }
  function verLista(on) {
    $('pegar').hidden = $('copiatabla').hidden = !on;
    $('tabla').hidden = $('filtros').hidden = $('partido').hidden = $('reporte').hidden = on;
    $('lista').textContent = on ? 'Back' : 'Excel status';
    avisar();
    if (!on) { botones(); return; }
    var r = resumenExcel(items, listos), caja = $('grupos');
    $('pegarinfo').textContent = 'Sheet ' + conLog.hoja + ' in ' + conLog.archivo + ', read at ' + conLog.hora.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) + '. If the file has changed since then, connect it again.';
    caja.textContent = '';
    Object.keys(ESTADOS).forEach(function (k) {
      var l = r.grupos[k];
      if (!l.length) return;
      var d = document.createElement('details'), t = document.createElement('summary'), n = document.createElement('b');
      d.className = k; d.open = k === 'sinfila' || k === 'pegar' || k === 'otro';
      n.textContent = l.length; t.append(n, ' ' + ESTADOS[k][0]); d.append(t);
      d.appendChild(document.createElement('p')).textContent = ESTADOS[k][1];
      if (k === 'pegar') d.appendChild(pasosPegar(r.celdas));
      var tb = d.appendChild(document.createElement('table')).createTBody();
      l.forEach(function (i) { var tr = tb.insertRow(); celda(tr, i.log.celda || '\u2013', 'c n'); celda(tr, i.log.edificio || i.codigo, 'n'); celda(tr, i.numero, 'n'); celda(tr, i.titulo); celda(tr, detalle(k, i).replace(/ (\S{1,20})$/, '\u00a0$1'), 'g'); });
      caja.appendChild(d);
    });
    $('copiatabla').onclick = function () {
      var f = [['Status', 'Cell', 'Building', 'Submittal', 'Title', 'Detail']];
      Object.keys(ESTADOS).forEach(function (k) { r.grupos[k].forEach(function (i) { f.push([ESTADOS[k][0], i.log.celda || '', i.log.edificio || i.codigo, i.numero, i.titulo, detalle(k, i)]); }); });
      copiar(f.map(function (x) { return x.join('\t'); }).join('\n'), 'Table copied.');
    };
  }
  function detalle(k, i) {
    if (k === 'sinfila') return (i.log.texto === 'No row' ? '' : i.log.texto + '. ') + (listos[i.id] ? 'Already downloaded' : 'Not downloaded');
    if (k === 'bajar') { var a = avance[i.id]; return a && a.c === 'mal' ? 'Failed: ' + (a.d || a.t) : a && a.t === SOLO ? 'No attachments' : i.log.responsable; }
    return k === 'pegar' ? ANOTAR : i.log.texto;
  }
  function pasosPegar(celdas) {
    var ol = document.createElement('ol'), a = document.createElement('li'), b = document.createElement('li');
    function boton(li, t, texto, aviso) { var x = document.createElement('button'); x.textContent = t; x.onclick = function () { copiar(texto, aviso); }; li.append(x); }
    a.append('Copy the cells. In the Excel desktop app, paste them into the Name Box, left of the formula bar, and press Enter.');
    celdas.forEach(function (g, k) { boton(a, celdas.length > 1 ? 'Copy cells, group ' + (k + 1) : 'Copy cells', g, 'Cells copied: ' + g); });
    b.append('Copy the text, press F2 in Excel, paste it and finish with Ctrl + Enter. It fills every cell.');
    boton(b, 'Copy text', ANOTAR, 'Text copied: ' + ANOTAR);
    ol.append(a, b);
    return ol;
  }
  async function copiar(texto, aviso) {
    var ok = true;
    try { await navigator.clipboard.writeText(texto); } catch (e) {
      var t = document.createElement('textarea');
      t.value = texto; document.body.appendChild(t); t.select(); ok = document.execCommand('copy'); t.remove();
    }
    $('estado').className = 's'; $('estado').textContent = ok ? aviso : 'Could not copy.';
  }
  /* Lo que falta para poder descargar. Vacío: todo listo. */
  function etapa() {
    if (modoDescargas) return '';
    if (!destino.modo) return 'donde';
    if (destino.modo === 'una') return destino.una ? '' : 'una';
    return aMano || lista.length && destino.proyectos ? '' : lista.length ? 'raiz' : 'atajos';
  }
  function boton(texto, clase, accion) { var b = document.createElement('button'); b.textContent = texto; b.className = clase; b.onclick = accion; return b; }
  /* La guía muestra un solo paso a la vez, con su botón. */
  function pintarDestino(aviso) {
    var e = etapa(), g = $('guia'), pr = destino.modo === 'proyectos', raiz = lista.length && raizComun(lista), n = Object.keys(propias).length;
    function texto(paso, titulo, p) {
      [['span', 'paso', paso], ['h2', '', titulo], ['p', '', p]].forEach(function (x) { if (!x[2]) return; var t = g.appendChild(document.createElement(x[0])); t.className = x[1]; t.textContent = x[2]; });
    }
    function acciones() { var d = g.appendChild(document.createElement('div')); d.className = 'acc'; d.append.apply(d, arguments); }
    var porMano = function () { aMano = true; guardarAjuste(MANO, '1'); pintarDestino(); sugerir(); };
    var otra = function () { return boton('Back', 'liga', function () { ponerModo(''); }); };
    g.textContent = '';
    if (e === 'donde') {
      texto('Set up once', 'Where should your submittals go?', 'The panel remembers your answer. You can change it later.');
      var d = g.appendChild(document.createElement('div')); d.className = 'dos';
      [['Each project\'s folder', 'Each submittal goes to its own project.', 'm', 'proyectos', 'Recommended'], ['One folder', 'They all go to the same place.', '', 'una', '']].forEach(function (o) {
        var b = boton('', o[2], function () { ponerModo(o[3]); if (o[3] === 'una' && etapa()) elegir(); });
        b.id = 'g' + o[3];
        if (o[4]) b.appendChild(document.createElement('i')).textContent = o[4];
        b.append(o[0]); b.appendChild(document.createElement('small')).textContent = o[1]; d.appendChild(b);
      });
    } else if (e === 'atajos') {
      texto('Step 1 of 2', 'Choose your project shortcuts', 'It is the folder with one shortcut per project, named like "ABC110 - SUBM". The browser may ask if you want to "upload" the files: accept. It only reads where each shortcut points, and nothing leaves your computer.');
      acciones(boton('Choose shortcuts folder', 'm', function () { $('atajos').click(); }), boton('I don\'t have shortcuts', 'liga', porMano), otra());
    } else if (e === 'raiz') {
      texto('Step 2 of 2', 'Choose the main projects folder', lista.length + (lista.length === 1 ? ' project found. ' : ' projects found. ') + (raiz ? 'Open this folder and allow the browser to save there:' : 'Your shortcuts point to different servers. Choose the folder with most of your projects; for the others, the panel asks when you download.'));
      if (raiz) { var r = g.appendChild(document.createElement('code')); r.append(raiz, boton('Copy', '', function () { copiar(raiz, 'Path copied. Paste it in the address bar of the window that opens.'); })); }
      acciones(boton('Choose folder', 'm', elegir), boton('Choose project by project instead', 'liga', porMano), otra());
    } else if (e === 'una') {
      texto('Last step', 'Choose a folder', 'All your submittals will be saved there.');
      acciones(boton('Choose folder', 'm', elegir), otra());
    }
    if (e && aviso) { var a = g.insertBefore(document.createElement('p'), g.children[3] || null); a.className = 'mal'; a.setAttribute('role', 'alert'); a.textContent = aviso; }
    $('una').setAttribute('aria-pressed', destino.modo === 'una'); $('proyectos').setAttribute('aria-pressed', pr);
    $('ruta').className = aviso ? 'mal' : '';
    $('ruta').textContent = aviso || (modoDescargas ? 'This browser cannot use folders. Files will go to Downloads.' : !pr ? 'Saving to ' + (destino.una || {}).name : lista.length && destino.proyectos ? 'Saving to each project\'s folder. ' + lista.length + (lista.length === 1 ? ' project ready.' : ' projects ready.') : 'Saving to each project\'s folder. It asks once per project.');
    $('cambiar').hidden = modoDescargas;
    $('carpeta').textContent = pr ? 'Change main folder' : 'Change folder'; $('carpeta').hidden = pr && !lista.length;
    $('cambialista').hidden = !pr; $('cambialista').textContent = lista.length ? 'Change shortcuts' : 'Choose shortcuts';
    $('olvida').hidden = !pr || !n; $('olvida').textContent = n === 1 ? 'Forget the folder chosen by hand' : 'Forget the ' + n + ' folders chosen by hand';
    botones();
  }
  function guardarAjuste(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento: se elige de nuevo */ } }
  function ponerModo(m) {
    destino.modo = m; if (!m) aMano = false;
    guardarAjuste(MODO, m); if (!m) guardarAjuste(MANO, '');
    cambio(false); if (etapa() && !$('pegar').hidden) verLista(false); pintarDestino();
  }
  /* Las carpetas elegidas se recuerdan en este navegador. Con h la guarda, con null la olvida, sin h las lee todas. */
  function recordadas(clave, h) {
    return new Promise(function (si) {
      var a = indexedDB.open('gp-submittals', 1), todas = {};
      a.onupgradeneeded = function () { a.result.createObjectStore('carpetas'); };
      a.onerror = a.onblocked = function () { si(todas); };
      a.onsuccess = function () {
        var t = a.result.transaction('carpetas', clave ? 'readwrite' : 'readonly'), o = t.objectStore('carpetas');
        if (clave) { if (h) o.put(h, clave); else o.delete(clave); }
        else o.openCursor().onsuccess = function (e) { var c = e.target.result; if (c) { todas[c.key] = c.value; c.continue(); } };
        t.oncomplete = function () { a.result.close(); si(todas); };
        t.onerror = t.onabort = function () { a.result.close(); si(todas); };
      };
    }).catch(function () { return {}; });
  }
  function lleva(h) { return !!h && lista.some(function (l) { return pasosDesde(h.name, l.ruta, lista); }); }
  async function permitida(h) {
    try { return !h.queryPermission || await h.queryPermission({ mode: 'readwrite' }) === 'granted' || await h.requestPermission({ mode: 'readwrite' }) === 'granted'; } catch (e) { return false; }
  }
  function guardarLista(l) {
    lista = l;
    try { localStorage.setItem(GUARDADA, l.map(function (x) { return x.codigos.join(', ') + ' -> ' + x.ruta; }).join('\n')); } catch (e) { /* sin espacio: la lista sirve hasta recargar */ }
  }
  /* Una página no puede abrir accesos directos, pero sí leer a dónde apuntan. */
  async function cargarLista() {
    var f = Array.from($('atajos').files).filter(function (x) { return /\.lnk$/i.test(x.name) && x.size < 65536; });
    var fallo = '', total = $('atajos').files.length;
    cambio(false);
    $('estado').className = 's'; $('estado').textContent = 'Reading ' + f.length + ' shortcuts...';
    var r = listaDeAccesos(await Promise.all(f.map(async function (x) {
      try { return [x.name, leerAcceso(new Uint8Array(await x.arrayBuffer()))]; } catch (e) { fallo = e.name + ', ' + e.message; return [x.name, '']; }
    })));
    $('atajos').value = '';
    $('estado').textContent = r.lista.length ? r.lista.length + ' project shortcuts read.' : '';
    if (!r.lista.length && r.fuera.length) { pintarDestino('Found shortcuts for ' + r.fuera.length + ' projects, but could not read where they point' + (fallo ? ' (' + fallo + ')' : '') + '.'); return; }
    if (!r.lista.length) { pintarDestino((total ? '' : 'The browser did not hand over any files. ') + 'There are no project shortcuts there. Their names need the project code and SUB or SUBM, such as "ABC110 - SUBM".'); return; }
    guardarLista(conservar(r.lista, lista)); aMano = false; guardarAjuste(MANO, '');
    if (!lleva(destino.proyectos)) destino.proyectos = null;
    pintarDestino(r.fuera.length ? lista.length + ' projects found. Left out, because the shortcut could not be read or there are two different ones: ' + r.fuera.join(', ') + '.' : '');
  }
  async function elegir() {
    var m = destino.modo;
    cambio(false);
    try {
      var h = await window.showDirectoryPicker({ id: 'procore-' + m, mode: 'readwrite' });
      if (m === 'proyectos' && !lleva(h)) { pintarDestino('"' + h.name + '" does not contain your projects. ' + (raizComun(lista) ? 'Choose ' + raizComun(lista) + '.' : 'Choose a folder above them.')); return false; }
      destino[m] = h; recordadas(m, h); $('estado').textContent = ''; pintarDestino(); sugerir();
      return true;
    } catch (e) {
      if (e.name !== 'AbortError') pintarDestino('Could not use that folder: ' + e.message);
      return false;
    }
  }
  /* La carpeta recordada pudo borrarse o moverse. Solo eso la olvida; otro error lo explica la revisión. */
  async function sigueAhi(h) {
    try { await h.keys().next(); return true; } catch (e) { return e.name !== 'NotFoundError'; }
  }
  async function descargar() {
    if (etapa()) return;
    /* Mientras el navegador pide permiso, otro clic no debe empezar una segunda descarga. */
    if (corriendo) return;
    corriendo = true; $('estado').textContent = '';
    var cola = items.filter(function (i) { return sel[i.id]; }), base = !modoDescargas && destino[destino.modo], puede = !base || await permitida(base), esta = !base || !puede || await sigueAhi(base);
    /* Al permitir una carpeta, el navegador suele devolver todas. Si alguna falta, la revisión la pide con su propio botón. */
    if (puede && destino.modo === 'proyectos') for (var k = 0, vistas = {}; k < cola.length; k++) { var id = cola[k].proyecto; if (propias[id] && !vistas[id]) { vistas[id] = 1; await permitida(propias[id]); } }
    corriendo = false;
    if (!esta) { destino[destino.modo] = null; recordadas(destino.modo, null); pintarDestino('Could not find "' + base.name + '". It may have been moved, renamed or deleted.'); return; }
    if (!puede) { pintarDestino('The browser needs your permission to save in "' + base.name + '". Click Download again and choose Allow.'); return; }
    var op = { unir: $('unir').checked, imagenes: $('imagenes').checked, sufijo: sufijoSeguro($('sufijo').value) }, planes = [], sig = 0, hechos = 0, veces = {};
    opciones(false); corriendo = true; parar = false; pintar();
    $('estado').className = 's';
    if (destino.modo === 'una') cola.forEach(function (i) { var n = nombreSubmittal(i).toLowerCase(); veces[n] = (veces[n] || 0) + 1; });
    $('estado').textContent = 'Checking folders: 0 of ' + cola.length;
    await Promise.all([1, 2, 3, 4].map(async function () {
      while (sig < cola.length && !parar) {
        var n = sig++;
        planes[n] = await preparar(cola[n], op, veces[nombreSubmittal(cola[n]).toLowerCase()] > 1);
        $('estado').textContent = 'Checking folders: ' + (++hechos) + ' of ' + cola.length;
      }
    }));
    corriendo = false;
    if (parar) { pintar(); $('estado').textContent = 'Stopped. Nothing was downloaded.'; return; }
    if (planes.some(function (p) { return p.tipo !== 'listo' && p.tipo !== 'completo'; })) revisar(planes, op); else await correr(planes, op);
  }
  var CASOS = {
    falta: ['The project folder does not exist yet', 'We recommend creating it by hand, so it follows your team\'s structure.', 'Skip', 'Create it'],
    existe: ['Already in the folder', 'Nothing gets replaced. Skip them, or save another copy.', 'Skip', 'Save a copy'],
    duda: ['The project code is not an exact match', 'Check that it is the right folder. If you use it, the panel remembers it.', 'Skip', 'Use this folder'],
    lista: ['Where does this project go?', 'Choose its folder once and the panel remembers it. If you don\'t, its submittals are skipped.'],
    fuera: ['These projects are outside your main folder', 'Choose the folder of each one. If you don\'t, their submittals are skipped.'],
    rota: ['The project folder no longer exists', 'Choose the right one. If you don\'t, its submittals are skipped.'],
    permiso: ['The browser needs your permission', 'It asks again after you close the browser. If you don\'t allow it, these submittals are skipped.'],
    error: ['Could not be checked', 'Skipped. Try again later.']
  };
  function va(p) { return p.tipo === 'listo' || CASOS[p.tipo] && CASOS[p.tipo].length > 2 && p.si; }
  function revisar(planes, op) {
    var caja = $('casos');
    revisando = true; pintar(); cabecera(); $('estado').textContent = ''; $('revision').scrollTop = 0;
    caja.textContent = '';
    function contarlos() {
      var n = planes.filter(va).length;
      $('continuar').textContent = n ? 'Download ' + n : 'Nothing to download'; $('continuar').disabled = !n;
    }
    /* Dos botones; el primero, el que no toca nada, viene elegido. */
    function eleccion(caso, planesDe, nombre) {
      var g = document.createElement('span'), b = [caso[2], caso[3]].map(function (t, k) {
        var x = document.createElement('button');
        x.textContent = t; x.onclick = function () { planesDe.forEach(function (p) { p.si = !!k; }); caja.querySelectorAll('.elige').forEach(function (e) { e.actualizar(); }); contarlos(); };
        g.appendChild(x); return x;
      });
      g.className = 'elige'; g.setAttribute('role', 'group'); g.setAttribute('aria-label', nombre);
      g.actualizar = function () { b.forEach(function (x, k) { x.setAttribute('aria-pressed', planesDe.every(function (p) { return p.si === !!k; })); }); };
      g.actualizar();
      return g;
    }
    /* Un renglón por proyecto. Al dar la carpeta o el permiso, sus Submittals se revisan otra vez. */
    function porProyecto(s, l, k) {
      var vistos = {};
      l.forEach(function (p) { (vistos[p.item.proyecto] = vistos[p.item.proyecto] || []).push(p); });
      Object.keys(vistos).forEach(function (id) {
        var g = vistos[id], f = s.appendChild(document.createElement('div')), d = f.appendChild(document.createElement('div'));
        f.className = 'caso'; d.textContent = g[0].item.proyectoNombre || g[0].item.codigo;
        [g.length + (g.length === 1 ? ' submittal' : ' submittals'), k === 'permiso' ? g[0].detalle : g[0].ruta].filter(Boolean).forEach(function (x) { d.appendChild(document.createElement('small')).textContent = x; });
        f.appendChild(boton(k === 'permiso' ? 'Allow' : 'Choose folder', '', async function () {
          try {
            if (k === 'permiso') { if (!(await permitida(propias[id]))) return; }
            else { propias[id] = await window.showDirectoryPicker({ id: 'procore-project', mode: 'readwrite' }); recordadas('p' + id, propias[id]); pintarDestino(); }
          } catch (e) { if (e.name !== 'AbortError') d.appendChild(document.createElement('small')).textContent = 'Could not use that folder: ' + e.message; return; }
          caja.querySelectorAll('button').forEach(function (b) { b.disabled = true; }); $('continuar').disabled = $('volver').disabled = true; this.textContent = 'Checking...';
          for (var n = 0; n < planes.length; n++) if (planes[n].item.proyecto === id) planes[n] = await preparar(planes[n].item, op);
          $('volver').disabled = false; revisar(planes, op);
        }));
      });
    }
    Object.keys(CASOS).forEach(function (k) {
      var l = planes.filter(function (p) { return p.tipo === k; }), c = CASOS[k];
      if (!l.length) return;
      var s = document.createElement('section'), h = s.appendChild(document.createElement('h3')), n = document.createElement('b');
      n.textContent = l.length; h.append(n, ' ' + c[0]);
      s.appendChild(document.createElement('p')).textContent = c[1];
      if (/^(lista|fuera|rota|permiso)$/.test(k)) { porProyecto(s, l, k); caja.appendChild(s); return; }
      if (c.length > 2 && l.length > 1) { var t = s.appendChild(document.createElement('div')); t.className = 'todos'; t.append('All ' + l.length, eleccion(c, l, 'All: ' + c[0])); }
      l.forEach(function (p) {
        var f = s.appendChild(document.createElement('div')), d = f.appendChild(document.createElement('div')), nombre = p.item.codigo + '  ' + p.nombre;
        f.className = 'caso'; d.textContent = nombre;
        [p.detalle, p.ruta].filter(Boolean).forEach(function (x) { d.appendChild(document.createElement('small')).textContent = x; });
        if (c.length > 2) f.appendChild(eleccion(c, [p], nombre));
      });
      caja.appendChild(s);
    });
    var listo = planes.filter(function (p) { return p.tipo === 'listo'; }).length, ya = planes.filter(function (p) { return p.tipo === 'completo'; }).length;
    $('revinfo').textContent = (listo ? listo + ' ready to download. ' : '') + (ya ? ya + ' already complete. ' : '') + 'Nothing has been saved yet.';
    $('continuar').onclick = function () {
      planes.forEach(function (p) { if (p.tipo === 'duda' && p.si) guardarLista(recordar(lista, p.item.codigo, p.ruta)); });
      revisando = false; correr(planes, op);
    };
    contarlos(); $('volver').focus();
  }
  async function correr(planes, op) {
    var bien = 0, mal = 0, omitidos = 0, hechos = 0;
    corriendo = true; parar = false; pintar();
    for (var k = 0; k < planes.length && !parar; k++) {
      var p = planes[k], it = p.item, r = null, err = '', caso = CASOS[p.tipo];
      cabecera(hechos, planes.length);
      if (p.tipo === 'completo') { bien++; sel[it.id] = false; if (p.adj.length) listos[it.id] = 1; marcar(it, 'Already complete', 'ok'); }
      else if (!va(p)) { omitidos++; if (p.tipo === 'existe' || p.tipo === 'duda') sel[it.id] = false; marcar(it, 'Skipped', 't', caso[0] + (p.detalle ? ': ' + p.detalle : '')); }
      else {
        $('estado').textContent = 'Downloading ' + (k + 1) + ' of ' + planes.length;
        marcar(it, 'Reading', 'va');
        try { r = await ejecutar(p, op, function (t) { marcar(it, t, 'va'); }); err = r.errores.join(' | '); } catch (e) { err = e.message; }
        if (err) { mal++; marcar(it, r ? r.errores.length + ' of ' + r.total + ' failed' : err, 'mal', err); }
        else { bien++; sel[it.id] = false; if (r.total) listos[it.id] = 1; marcar(it, !r.total ? SOLO : r.separados ? 'Done: ' + r.nuevos + (r.nuevos === 1 ? ' file' : ' files') : 'Done: 1 PDF' + (r.sueltos ? ' + ' + r.sueltos + (r.sueltos === 1 ? ' file' : ' files') : ''), 'ok', r.sueltos ? 'The files that are not in the PDF are in a folder with the same name.' : ''); }
      }
      hechos++;
      reporte.push([new Date().toLocaleString('en-US'), it.codigo, it.numero, it.titulo, it.vence, p.tipo === 'completo' ? 'Already complete' : !va(p) ? 'Skipped' : err ? 'Failed' : 'Done', r ? r.nuevos : 0, err || (va(p) || !caso ? '' : caso[0]), p.ruta, it]);
    }
    corriendo = false; pintar(); cabecera(); avisar();
    $('estado').textContent = (parar ? 'Stopped. ' : 'Finished. ') + bien + ' done' + (omitidos ? ', ' + omitidos + ' skipped' : '') + (mal ? ', ' + mal + ' failed' : '') + (hechos < planes.length ? ', ' + (planes.length - hechos) + ' not processed' : '') + '. ' + (conLog && resumenExcel(items, listos).grupos.pegar.length ? 'Before you close, log what is missing in Excel.' : 'You can close this tab now.');
  }
  function opciones(on) { $('opciones').hidden = !on; $('opc').setAttribute('aria-expanded', on); if (on) $('unir').focus(); }
  async function guardarReporte() {
    var f = new Date(), z = function (n) { return ('0' + n).slice(-2); };
    var nombre = 'report ' + f.getFullYear() + '-' + z(f.getMonth() + 1) + '-' + z(f.getDate()) + ' ' + z(f.getHours()) + z(f.getMinutes()) + z(f.getSeconds()) + '.csv';
    try {
      await guardar(null, modoDescargas || destino.modo !== 'una' ? null : destino.una, nombre, new Blob([aCSV([['Time', 'Project', 'Number', 'Title', 'Due', 'Result', 'New files', 'Detail', 'Folder', 'Excel']].concat(reporte.map(function (f) { var i = f[f.length - 1]; return f.slice(0, -1).concat(conLog ? ESTADOS[estadoExcel(i, listos[i.id])][0] : 'Excel not connected'); })))], { type: 'text/csv' }));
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
  $('unir').onchange = function () { $('sufijo').disabled = $('imagenes').disabled = !$('unir').checked; $('imagenes').checked = $('unir').checked; };
  $('sufijo').oninput = function () { $('ejemplo').textContent = 'Title' + sufijoSeguro($('sufijo').value) + '.pdf'; };
  $('sufijo').oninput();
  $('opciones').onkeydown = function (e) { if (e.key === 'Escape') { e.stopPropagation(); opciones(false); $('opc').focus(); } };
  sh.addEventListener('click', function (e) {
    function dentro(c) { return e.composedPath().some(function (n) { return n.className === c; }); }
    if (!$('menu').hidden && !dentro('quien')) menu(false);
    if (!$('opciones').hidden && !dentro('partido')) opciones(false);
    if (!$('opdestino').hidden && !dentro('cambio')) cambio(false);
  });
  $('cerrar').onclick = function () { host.style.display = 'none'; };
  function cambio(on) { $('opdestino').hidden = !on; $('opdestino').style.top = $('cambiar').getBoundingClientRect().bottom + 8 + 'px'; $('cambiar').setAttribute('aria-expanded', on); }
  $('cambiar').onclick = function () { cambio($('opdestino').hidden); };
  $('opdestino').onkeydown = function (e) { if (e.key === 'Escape') { e.stopPropagation(); cambio(false); $('cambiar').focus(); } };
  $('olvida').onclick = function () { Object.keys(propias).forEach(function (id) { recordadas('p' + id, null); }); propias = {}; cambio(false); pintarDestino(); };
  $('carpeta').onclick = elegir;
  $('una').onclick = function () { ponerModo('una'); if (etapa()) elegir(); };
  $('proyectos').onclick = function () { ponerModo('proyectos'); };
  $('cambialista').onclick = function () { $('atajos').click(); };
  $('atajos').onchange = cargarLista;
  $('volver').onclick = function () { revisando = false; pintar(); };
  $('bajar').onclick = descargar;
  $('parar').onclick = function () { parar = true; $('estado').textContent = 'Finishing the current submittal...'; };
  $('reporte').onclick = guardarReporte;
  $('lista').onclick = function () { verLista($('pegar').hidden); };
  $('vercuales').onclick = function () { verLista(true); };
  $('proy').onchange = $('buscar').oninput = $('verlog').onchange = pintar;
  $('excel').onclick = function () { $('archivo').click(); };
  $('archivo').onchange = conectar;
  $('todos').onchange = function () { var on = $('todos').checked; visibles().filter(mio).forEach(function (i) { sel[i.id] = on; }); pintar(); };
  window.addEventListener('beforeunload', function (e) { if (corriendo) { e.preventDefault(); e.returnValue = ''; } });

  try { lista = leerLista(localStorage.getItem(GUARDADA)); if (/^(una|proyectos)$/.test(localStorage.getItem(MODO))) destino.modo = localStorage.getItem(MODO); aMano = localStorage.getItem(MANO) === '1'; } catch (e) { /* sin almacenamiento: se carga de nuevo */ }
  pintarDestino();
  recordadas().then(function (t) {
    if (!destino.proyectos && lleva(t.proyectos)) destino.proyectos = t.proyectos;
    if (!destino.una && t.una) destino.una = t.una;
    Object.keys(t).forEach(function (k) { if (/^p\d+$/.test(k)) propias[k.slice(1)] = t[k]; });
    pintarDestino(); sugerir();
  });
  /* Dice qué sigue cuando ya se puede descargar y no hay otro aviso */
  function sugerir() { if (!etapa() && !cargando && !corriendo && !revisando && items.length && !$('estado').textContent) $('estado').textContent = 'Select the submittals you want, then click Download.'; }
  proyectos(); pintar(); leerGente(); leerEmpresa();
  listar().then(function (l) {
    mios = l;
    poner(l.slice(), ''); sugerir();
    setInterval(leerAbierto, 1000);
  }).catch(function (e) { cargando = false; pintar(); $('vacio').hidden = true; $('cifra').textContent = '\u2013'; $('estado').textContent = e.message; $('estado').className = 's mal'; $('datos').textContent = 'Could not read the list.'; });
})(this);
