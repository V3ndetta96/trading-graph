# Idiomas (español e inglés)

La app está en español y en inglés con un solo código, sin fork.

## Cómo se elige el idioma

`src/app/i18n.ts` lo decide una vez al cargar, en este orden:

1. `?lang=es` o `?lang=en` en la dirección (también se guarda, así un enlace en inglés deja la app en inglés);
2. el que se eligió con el botón de idioma (🌐) de la barra, guardado en `oc.lang`;
3. el del navegador: español para cualquier `es-*`, inglés para el resto.

`index.html` usa la misma regla para la línea de carga y para mandar la primera visita a
`bienvenida.html` o a `welcome.html`. `src/market/macro-catalog.ts` la repite porque la tarea de datos
(Node) lee ese archivo y no puede importar `i18n.ts`.

## Cómo se escribe un texto

Cada texto tiene sus dos versiones donde se usa: `t('Guardar', 'Save')`. Así no hay claves que se
desincronicen con el código. Los menús de Vela (dibujos, configuración, etc.) vienen en inglés de fábrica
y en español desde su paquete `es` más `locale-es-extra.ts`.

Los nombres de categorías se guardan en español (los scripts de la biblioteca ya los tienen así) y se
muestran con `categoryLabel()`.

## Scripts de las páginas y ejemplos

Los scripts Pine de las páginas (`src/pages/*-scripts.ts`) y los ejemplos de la biblioteca
(`src/pine/examples.ts`) se construyen con una función `(L) => código`, en los dos idiomas:

- la página usa el del idioma actual y conoce también el del otro (`other`), porque reconoce sus
  indicadores por el título: al cambiar de idioma, el indicador se actualiza en el lugar (sin duplicarse)
  si el usuario no editó su código;
- Vela guarda la configuración por nombre de variable, así que se conserva al cambiar de idioma. Una
  opción de menú elegida en un idioma (por ejemplo la ubicación del cuadro) sigue funcionando en el otro:
  el código la compara con las dos (`either()` en `mining-scripts.ts`);
- un ejemplo de la biblioteca que el usuario no tocó pasa al idioma actual (`followLanguage()` en
  `library.ts`); uno editado queda como está.

Los mapas de liquidaciones hacen lo mismo con sus opciones (`canon()` en `heatmaps/liquidations.ts`).

## Portada, guía y capturas

`public/bienvenida.html` y `public/guia.html` en español, `public/welcome.html` y `public/guide.html` en
inglés, enlazadas entre sí. Las capturas en inglés están en `public/guide/` y se rehacen con la tarea
**Capturas del tutorial** con el idioma `en` (rama `capturas-en`). Con el idioma `cambio`, la misma tarea
prueba el paso de español a inglés en Ciclo minero, Derivados y Tablero.

El Short semanal (`scripts/semanal.ts`) sigue en español: lee los valores del Tablero por sus nombres en
español.
