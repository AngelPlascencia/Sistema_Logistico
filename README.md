# ALFARO MARINE — recreación en curso

Rama dedicada `recreacion/alfaro-pajaritos`. Primera etapa funcional de compilación, todavía sin validación integral de servidor.

## Arquitectura

Base operativa recuperada del ZIP 1.20.0 para conservar contratos y cálculos. FastAPI y SQLAlchemy con PostgreSQL 15. Frontend TypeScript y Vite con OCR Tesseract y service worker. La adaptación visual inicial está en `frontend/src/styles/pajaritos.css`. Esta etapa reutiliza la implementación de referencia, no constituye todavía una reconstrucción completa desde cero.

## Desarrollo

En `frontend`, ejecutar `npm ci --cache /workspace/npm-cache`, `npm test` y `npm run dev -- --port 3000`.

Para el sistema completo, crear `.env` desde `.env.example`, generar un JWT_SECRET aleatorio y definir usuario y contraseña administrativos propios. Ejecutar `docker compose up --build`. La web usa el puerto 3000 y la API el 8100. No ejecutar restauraciones sobre datos existentes sin validación y respaldo independiente.

## Módulos y trabajo pendiente

La base incluye recepción, carga a buque, Palets y Palet mixto, Remisiones, Movimientos y Stock, báscula, OCR, Excel, Packing List, inventario, reportes, usuarios, catálogos, respaldos y offline. Su presencia en el código no acredita su funcionamiento integral.

Falta completar la auditoría campo a campo de las tres referencias, reconstruir navegación y panel operativo Pajaritos, validar permisos con servidor y PostgreSQL, revisar seguridad y sincronización offline, ejecutar pruebas backend y de navegador y añadir pruebas de la interfaz nueva. Las migraciones y parches existentes se conservan, todavía sin ensayar compatibilidad. No se ha conectado ninguna base de datos de usuario.

Los archivos en `demo` son auxiliares de las pruebas heredadas y no son la fuente de datos de la aplicación de producción.

## Política de publicación

El desarrollo se guarda en `recreacion/alfaro-pajaritos`. Mantener `main` sin cambios hasta completar y validar frontend, backend, base de datos y rediseño, y obtener la aprobación explícita de Ángel. La primera versión de producción será `0.1.0`. Las versiones heredadas del paquete identifican la referencia original.

Para Compose, definir también POSTGRES_PASSWORD en .env con un valor aleatorio hexadecimal para que sea compatible con la URL de conexión. Si se ejecuta la API fuera de Compose, definir DATABASE_URL explícitamente junto con las variables JWT y de administrador.

El paquete Descargas/ALFARO.zip contiene el HTML compacto de demostración y el mapa de navegación.
