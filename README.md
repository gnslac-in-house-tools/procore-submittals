# Submittals de Procore

Un favorito de Edge o Chrome que descarga los Submittals pendientes de tu cuenta de Procore y los ordena en `carpeta\proyecto\número`.

**Instalar:** https://gnslac-in-house-tools.github.io/procore-submittals/

## Instalar

1. Muestra la barra de favoritos con `Ctrl + Shift + B`.
2. Arrastra el botón «Submittals Procore» de la página a la barra.
3. Abre Procore, inicia sesión y haz clic en el favorito.

### Con el logo, en Edge

Al arrastrarlo sale un mundito gris: el navegador toma el ícono de un sitio y este favorito es código. Para que salga el logo:

1. Descarga [submittals-favorito.html](https://gnslac-in-house-tools.github.io/procore-submittals/submittals-favorito.html) desde la página.
2. En Edge, presiona `Ctrl + Shift + O`, abre el menú «…» y elige «Importar favoritos».
3. Elige archivo HTML y selecciona el que descargaste.
4. Si ya habías arrastrado el botón, borra el del mundito.

Los dos funcionan igual y se actualizan solos. En Chrome el archivo se importa, pero sin logo.

## Qué hace

- Lista los Submittals de «My Open Items», con filtro por proyecto y búsqueda por proyecto, número o título.
- «Turno de» cambia de tus pendientes a los de una o varias personas de tu empresa, o a los de toda la empresa. Solo incluye los proyectos que ve la cuenta conectada.
- Si el Submittal abierto en la página no está en tu lista, lo agrega, dice de quién es el turno y permite descargarlo.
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
