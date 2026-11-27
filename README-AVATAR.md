# KAVORA — Avatar Customizer (archivos de la versión Creator-Credits-Update)

Este paquete contiene únicamente los archivos que participan directamente en el customizador/avatar 3D y sus recursos.

## Archivos principales
- `home.js`: contiene la lógica del sitio y, dentro de ella, la implementación del customizador `/character`, la vista previa R6, los colores del cuerpo, caras, ropa y accesorios. **Es un archivo compartido/monolítico**: no se puede separar solo el customizador sin refactorizarlo.
- `home.css`: contiene los estilos del sitio y también los del customizador. **También es compartido**.
- `index.html`: contiene el contenedor principal y la navegación que permiten abrir `/character`. Incluye otras partes del shell del sitio.
- `avatar-catalog.js`: datos y utilidades de caras.
- `accessory-attachment-data.js`: posiciones de accesorios sobre la cabeza R6.
- `r6-rig.js`: construcción/renderizado del rig R6.
- `rbxmx-parser.js`: dependencia usada por el rig.
- `brickcolors.json`: colores usados por el avatar.
- `uploads/`: modelos, texturas, miniaturas y caras referenciadas por el customizador.

## Importante
Este ZIP es una extracción de la versión que subiste; no es una integración sobre tu versión actual ni una garantía de que funcione copiando solo estos archivos.
El guardado/carga de avatar también usa endpoints del backend (`/api/avatar/loadout` y rutas de catálogo) definidos en `server.js`, y autenticación. No se incluyeron esos archivos porque mezclan funciones del avatar con el resto del servidor. Para recuperar también el guardado por cuenta habría que integrar únicamente esas rutas en el backend actual, sin reemplazarlo entero.
