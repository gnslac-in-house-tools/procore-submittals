# Submittals de Procore

Un favorito de Edge o Chrome que descarga los Submittals pendientes de tu cuenta de Procore y los ordena en `carpeta\proyecto\número`.

**Instalar:** https://ramon-garcia-ayala-gensler.github.io/procore-submittals/

## Qué hace

- Lista los Submittals de «My Open Items», con filtro por proyecto y búsqueda.
- Descarga todos los adjuntos y crea un resumen en PDF. No es el Cover Sheet oficial.
- No vuelve a bajar lo que ya está en la carpeta y guarda un reporte en CSV.

## Qué lee

Usa tu propia sesión de Procore y solo hace lecturas: no guarda contraseñas y no responde ni modifica Submittals. De tu computadora solo lee la carpeta que elijas. No manda información a otro sitio.

Usa las mismas peticiones que la página de Procore. Si Procore las cambia, hay que ajustar el código.

## Desarrollo

```bash
node --test test/   # pruebas
node build.mjs      # genera docs/index.html (sitio) y dist/instalar.html (copia local)
```

El código está en `src/panel.js` y la página en `src/instalar.html`. Al cambiar el panel, cada persona debe volver a arrastrar el favorito.
