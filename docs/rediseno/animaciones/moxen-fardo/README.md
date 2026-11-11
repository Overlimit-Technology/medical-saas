# Fardo · Moxen

Una tabla de pedidos con búsqueda, filtros, orden y columnas a elección abre un panel de exportación que escribe el archivo de verdad: un CSV con su separador y su BOM explicados, un .xlsx armado a mano (ZIP con CRC-32, cifras como números y fechas como fecha) o JSON, con alcance, columnas arrastrables y una vista previa en vivo. Una comprobación vuelve a leer el archivo y lo compara celda por celda; al exportar, las filas se atan en un fardo con su cuerda que cae en el andén con su peso real, y «Copiar como tabla» deja HTML y texto a la vez.

## Qué trae

- `index.html` — la demostración
- `fardo.css`
- `fardo-nucleo.js`
- `fardo.js`
- `LICENCIA.txt` — lo que puedes y no puedes hacer con él.

Dependencias: Ninguna.

## Cómo usarlo

1. Abre `index.html` en el navegador para verlo funcionando.
2. Copia `fardo.css` y `fardo-nucleo.js` y `fardo.js` a tu proyecto y enlázalos como en `index.html`.
3. Copia el marcado de la demostración (lo que hay dentro de `<main>`) o
   aplícalo a tus propios elementos.

Los colores y medidas están en variables CSS al principio de los estilos, y el
código está comentado en español.

## Quick start (English)

An orders table with search, filters, sorting and a choice of columns opens an export panel that writes the real file: a CSV with its separator and BOM explained, a hand-built .xlsx (a ZIP with CRC-32, figures as numbers and dates as dates) or JSON, with scope, draggable columns and a live preview. A check reads the file back and compares it cell by cell; on export the rows are tied into a bale with its rope that drops onto the dock with its real weight, and «Copiar como tabla» puts HTML and text on the clipboard at once.

Open `index.html` to see it working, then copy the CSS and JS files into your
project and link them the way `index.html` does.

---
Moxen · moxen.cl/recursos · contacto@moxen.cl
