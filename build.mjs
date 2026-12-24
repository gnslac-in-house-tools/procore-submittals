import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const de = (r) => new URL(r, import.meta.url);
const src = readFileSync(de('./src/panel.js'), 'utf8');
// Solo quita sangría y líneas vacías; no toca el contenido.
const js = src.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
new Function(js);
const url = 'javascript:' + encodeURIComponent(js + '\nvoid 0;');
const attr = url.replaceAll('&', '&amp;').replaceAll("'", '&#39;').replaceAll('"', '&quot;');
const tipos = { woff2: 'font/woff2', png: 'image/png', webp: 'image/webp' };
const html = readFileSync(de('./src/instalar.html'), 'utf8')
  .replaceAll('{{URL}}', () => attr)
  .replace(/\{\{recurso:([\w.-]+)\}\}/g, (_, f) => `data:${tipos[f.split('.').pop()]};base64,${readFileSync(de('./src/recursos/' + f)).toString('base64')}`);
mkdirSync(de('./dist/'), { recursive: true });
writeFileSync(de('./dist/instalar.html'), html);
mkdirSync(de('./docs/'), { recursive: true });
writeFileSync(de('./docs/index.html'), html); // sitio web (GitHub Pages)
console.log(`dist/instalar.html ${Math.round(html.length / 1024)} KB; favorito ${Math.round(url.length / 1024)} KB`);
