import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
// SITIO y NOMBRE cambian solo en el sitio de pruebas (develop); sin ellos sale el sitio del equipo.
const SITIO = process.env.SITIO || 'https://gnslac-in-house-tools.github.io/procore-submittals/';
const NOMBRE = process.env.NOMBRE || 'Procore Submittals';
const de = (r) => new URL(r, import.meta.url), leer = (r) => readFileSync(de(r), 'utf8');
// GitHub Actions pasa VERSION. En tu computadora sale la última etiqueta con «-local».
const ultima = () => { try { return execSync('git describe --tags --abbrev=0', { cwd: de('.'), stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return 'v0'; } };
const version = process.env.VERSION || ultima() + '-local';
// Solo quita sangría y líneas vacías; no toca el contenido.
const tipos = { woff2: 'font/woff2', png: 'image/png', webp: 'image/webp' };
const recursos = (t) => t.replace(/\{\{recurso:([\w.-]+)\}\}/g, (_, f) => `data:${tipos[f.split('.').pop()]};base64,${readFileSync(de('./src/recursos/' + f)).toString('base64')}`);
const compacto = (r, v) => {
  const js = recursos(leer(r)).replaceAll('{{SITIO}}', SITIO).replaceAll('{{VERSION}}', v).split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
  new Function(js);
  return js;
};
const favorito = (js) => ('javascript:' + encodeURIComponent(js + '\nvoid 0;')).replaceAll('&', '&amp;').replaceAll("'", '&#39;').replaceAll('"', '&quot;');
const url = favorito(compacto('./src/cargador.js', version));
const fija = favorito(compacto('./src/panel.js', version + ' fixed'));
const html = recursos(leer('./src/instalar.html')
  .replaceAll('{{URL}}', () => url).replaceAll('{{FIJA}}', () => fija).replaceAll('{{NOMBRE}}', NOMBRE).replaceAll('{{VERSION}}', version));
if (/\{\{\w+/.test(html)) throw new Error('Quedó un marcador sin reemplazar en la página');
// Archivo de favoritos para importar: es la única forma de que un favorito con código tenga ícono.
const icono = readFileSync(de('./src/recursos/icono.png')).toString('base64');
const importable = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Favorites</H3>
    <DL><p>
        <DT><A HREF="${url}" ICON="data:image/png;base64,${icono}">${NOMBRE}</A>
    </DL><p>
</DL><p>
`;
mkdirSync(de('./dist/'), { recursive: true });
writeFileSync(de('./dist/submittals-favorito.html'), importable);
writeFileSync(de('./dist/index.html'), html);
writeFileSync(de('./dist/panel.js'), compacto('./src/panel.js', version));
// Aislada: no choca con otras librerías de la página de Procore. El panel la carga al descargar.
writeFileSync(de('./dist/pdf-lib-1.17.1.js'), `window.gpPDF={};(function(exports,module,define,self){${leer('./src/recursos/pdf-lib-1.17.1.min.js').replace(/\/\/# sourceMappingURL.*/, '')}\n}).call(window.gpPDF);\n`);
console.log(`${version}: página ${Math.round(html.length / 1024)} KB; favorito ${(url.length / 1024).toFixed(1)} KB`);
