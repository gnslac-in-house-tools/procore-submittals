# Submittals de Procore

Un favorito de Edge o Chrome que descarga los Submittals pendientes de tu cuenta de Procore y los ordena en `carpeta\proyecto\número`.

**Instalar:** https://gnslac-in-house-tools.github.io/procore-submittals/

## Qué hace

- Lista los Submittals de «My Open Items», con filtro por proyecto y búsqueda.
- Descarga todos los adjuntos y crea un resumen en PDF. No es el Cover Sheet oficial.
- No vuelve a bajar lo que ya está en la carpeta y guarda un reporte en CSV.

## Qué lee

Usa tu propia sesión de Procore y solo hace lecturas: no guarda contraseñas y no responde ni modifica Submittals. De tu computadora solo lee la carpeta que elijas. No manda información a otro sitio; de GitHub solo baja el código del panel.

Usa las mismas peticiones que la página de Procore. Si Procore las cambia, hay que ajustar el código.

## Actualizar

Haz push a `main`. GitHub corre las pruebas y, si pasan, publica la página y el panel, y registra la siguiente versión en [Releases](https://github.com/gnslac-in-house-tools/procore-submittals/releases) (v1.1, v1.2…). Si una prueba falla, no se publica nada.

El favorito baja el panel en cada clic, así que nadie tiene que volver a instalarlo. La «versión fija» del instalador es el respaldo y no se actualiza.

Para pasar a la versión 2, crea la etiqueta `v2.0` en el último commit publicado; el siguiente push será v2.1.

## Desarrollo

```bash
node --test test/*.cjs   # pruebas
node build.mjs           # genera dist/ (página y panel) para revisarlo
```

- `src/panel.js`: el panel.
- `src/cargador.js`: el favorito. Si cambia, cada persona debe volver a arrastrarlo.
- `src/instalar.html`: la página de instalación. También genera `submittals-favorito.html`, que se importa en Edge para que el favorito tenga ícono. En Chrome se importa sin él.
