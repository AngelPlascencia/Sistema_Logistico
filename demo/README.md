# ALFARO MARINE · Simulador local

Pulsa **Rol** en la barra superior para comparar ADMIN, SUPERVISOR, OPERADOR y CONSULTA. Para restringir al operador, elige una operación activa y al menos una tarea. Guarda antes de cambiar de rol. La selección dura durante la sesión de la pestaña. Los datos son compartidos y los permisos simulados.

Descarga **ALFARO_ADMIN_DEMO.zip**, extrae su contenido y abre
**ALFARO_ADMIN_DEMO.html** con Chrome o Edge actualizados. Basta ese HTML: no necesita
Docker, Python, Node, API, servidor, conexión a Internet ni otros archivos.
Se abre directamente como ADMIN. La contraseña de confirmación de la demo es **DEMO**;
no uses tus contraseñas reales.

En el primer inicio aparece **Configura tu espacio de trabajo**. Escribe el nombre del
almacén y de la operación y pulsa **Guardar y comenzar**. También puedes elegir
**Usar valores predeterminados**: crea **Almacén principal** y **Operación inicial**,
sin productos ni existencias. Funciona sin Internet en la demo. Una vez guardados,
no se vuelve a pedir al recargar. Puedes cambiar los nombres en Sistema → Catálogos.

## Qué puedes probar

- Barra lateral permanente, con nombres en escritorio y etiquetas breves en móvil.
- Resumen de actividad con recepciones, cargas, existencias y unidades pendientes de báscula.
- Vista clara/oscura con el icono de luna/sol, sin cambiar la paleta compartida.
- Los cuatro módulos y las diez vistas existentes de la interfaz real: Operación, Inventario y
  reportes y Sistema. Calendarios, diálogos, drawers, tablas y temas.
- Empezar con catálogos e inventarios vacíos: crea tus productos, ubicaciones y
  operaciones, o importa tus Excel. Las identidades simuladas se eligen desde el botón Rol.
- Escanear fotos reales de tickets o tablas de báscula sin API ni Internet: selección
  de imagen, giro, recorte, contraste y autollenado con el mismo lector de la PWA.
- Recibir una unidad: completar el wizard, agregar líneas y confirmar mercancía con
  peso teórico. Guardar ticket por sí solo no agrega stock.
- Registrar carga a buque y consultar stock; eliminar/reactivar movimientos,
  confirmando eliminaciones con la contraseña **DEMO**.
- Crear productos desde cada línea de recepción; operaciones y ubicaciones desde
  sus selectores, sin abandonar la captura. En carga también hay accesos de alta.
- Crear/editar catálogos y usuarios de prueba.
- Generar reportes de ejemplo, consultar Excel/PDF embebidos, descargar archivos
  válidos y guardar versiones locales inmutables durante la sesión.
- Exportar/restaurar respaldos **exclusivos de la demo**, cambiar temas y consultar
  herramientas de borradores. El respaldo demo no es compatible con la PWA real.

El trabajo se guarda automáticamente en IndexedDB del navegador, incluyendo capturas
pendientes. Al recargar se recupera la sesión. El guardado depende de que el navegador
permita almacenamiento local; si falla se muestra el aviso. No uses el navegador como
única copia: exporta el archivo antes de cambiar de PC, navegador o ubicación del HTML.

En **Sin conexión y borradores**, **Guardar archivo de trabajo** descarga un archivo
`.alfaro-offline`. En otra PC abre el mismo HTML, entra a esa sección y selecciona
**Abrir archivo de trabajo**. Se descarga primero una copia de lo que había en esa PC.
Compara los datos guardados con los del archivo, filtra por tipo, búsqueda, nuevos, conflictos o por elegir y guarda los cambios. Los botones **Conservar actuales** y **Usar archivo** eligen para
todos los registros que coinciden con los filtros. Confirma con **Aplicar selección**. Los registros locales ausentes del archivo se conservan; no hay borrado
implícito. Reimportar los mismos IDs no duplica movimientos. Si hay un conflicto de
folio o referencias, la importación se bloquea y explica qué revisar.

**Reiniciar demo** pide confirmación y elimina la sesión demo y sus borradores locales:
queda vacía, sin recuperar ejemplos, y vuelve a pedir la primera configuración. Al actualizar, se limpian automáticamente solo las
sesiones que contienen exactamente los ejemplos originales sin modificar. Si ya
capturaste, importaste o editaste algo, se conserva la sesión completa; para vaciarla,
exporta lo que quieras guardar y pulsa **Reiniciar demo**. El respaldo anterior de **Sistema → Respaldos** sigue disponible
como reemplazo completo para esta demo, con **DEMO / RESTAURAR**; no es el archivo de
mezcla ni un respaldo compatible con PostgreSQL.

## Simulaciones y límites

**El OCR es real y funciona sin Internet desde la primera apertura.** El HTML contiene
Tesseract, WebAssembly y el idioma español. En Operación → Nueva entrada pulsa
**Tomar o seleccionar foto**, elige la imagen, gira si es necesario, marca la región
y pulsa **Leer selección**. Revisa los campos contra la foto antes de guardar; los
datos dudosos quedan pendientes y los campos editados manualmente se conservan.
La precisión depende de la foto, igual que en la PWA. No se envían imágenes a servidores.

**Las importaciones de báscula e inventario son reales y funcionan sin Internet.**
En Sistema → Importaciones selecciona el tipo y pulsa Seleccionar Excel sin conexión.
Báscula utiliza la hoja INVENTARIO BASCULA y sus 21 columnas. Admite Nº UNIDAD
y los nombres UNIDAD2/UNIDAD3/UNIDAD4 de las tablas de Excel. Si una fecha u hora
es inválida, puedes corregirla en **Revisar fila** y pulsar **Volver a analizar**,
sin modificar el archivo original. Inventario utiliza el
libro con PRODUCTOS, BODEGAS, OPERACIONES, MOVIMIENTOS y DETALLE_MIXTOS opcional.
Se admiten .xlsx/.xlsm, sin ejecutar macros ni fórmulas. Los folios ya guardados
se comparan y puedes conservar lo anterior o usar el archivo, incluso por campo.
Se descarga una copia previa. Los cambios de movimientos generan ajustes sin borrar
el ledger original; reimportar el mismo resultado no duplica cantidades.
[Formatos, límites y reconexión](../docs/IMPORTAR_EXCEL_OFFLINE.md).

Los documentos descargados ilustran los datos locales; no reproducen las plantillas
oficiales de producción. La autenticación, auditoría, permisos y validaciones de la
API no se certifican con esta demo. Usa la PWA con API para operación real. La cámara
puede requerir permiso y depender del navegador; siempre está disponible la galería.

## Cómo se genera

Desde la raíz del repositorio, con Node 22+ y las dependencias existentes:

```bash
npm --prefix frontend ci
node demo/build.mjs
```

El generador compila los mismos componentes, HTML, sprite, estilos y fuentes locales
que la PWA. Solo en este bundle sustituye la navegación por fragmentos y las respuestas
HTTP por un adaptador local de demostración. La PWA de producción no importa ese
adaptador. La fábrica OCR compartida está en `frontend/src/js/ocr/engine.ts`;
`resources.ts` carga los assets locales de la PWA y el build de demo sustituye solo
ese proveedor por `demo/ocr-resources.ts`. Este último crea un worker Blob con núcleo
portable e idioma embebidos, sin CDN, fetch real ni modificaciones a Tesseract.
Se liberan sus URLs al terminar. La política del HTML permite WebAssembly y workers
Blob, pero sigue bloqueando conexiones externas. El HTML ocupa aproximadamente 7.2 MB.

Las funciones offline/online comparten el contrato portable, la revisión de conflictos
y el soporte de fotos en `frontend/src/js/offline/`. La demo utiliza un proveedor de
estado completo y persistencia propia; la PWA usa un proveedor de borradores con ámbito
por cuenta/permisos/API/generación de base. Sus archivos no son intercambiables.
El estado demo se confirma de forma atómica y se valida antes de sustituirlo. Una
segunda pestaña con una sesión desactualizada debe recargar en lugar de sobreescribir.
Consulta [Trabajo portable](../docs/TRABAJO_OFFLINE_PORTABLE.md).

Las pruebas cargan sus propias fixtures; esos datos no se incluyen en la demo.
`tests/empty-demo-browser.cjs` verifica inicio vacío, persistencia, reinicio y migración
segura de ejemplos antiguos.

Para probar automáticamente, sirve únicamente esta carpeta con cualquier servidor
estático y ejecuta `tests/admin-demo-browser.cjs` con Playwright disponible y
`ALFARO_DEMO_URL=http://127.0.0.1:18130/ALFARO_ADMIN_DEMO.html`. La prueba pasa a modo
sin conexión después de abrir el documento y comprueba cero solicitudes API/recursos,
flujos de negocio locales, exportaciones y tamaños de 320, 768 y 1440 px.

Para comprobar el OCR real ejecuta también `tests/demo-ocr-browser.cjs` con las
mismas variables. Lee dos imágenes sintéticas distintas sin conexión, comprueba giro,
autollenado, conservación manual, revisión obligatoria y progreso monotónico, sin API.
`tests/ticket-ocr-browser.cjs` comprueba la fábrica común con recursos de la PWA.


Apariencia y Respaldos son accesos independientes dentro de Sistema. Las herramientas
sin conexión y los borradores se abren solo desde la barra lateral. En Inventario,
abre **Archivos guardados** para consultar el historial. En una entrada, sus movimientos
están dentro de **Opciones de la entrada**.


Puedes recorrer los menús y pestañas con las flechas e Inicio/Fin y activar con Enter
o Espacio. Tab/Mayús+Tab cambia de control y Escape cierra los diálogos. La navegación
con flechas solo cambia el foco; no abandona la captura ni ejecuta acciones al recorrerla.
