# GallazosTV — Hisense VIDAA OS (1:1)

Versión 1:1 de **GallazosTV** adaptada para pantallas **Hisense VIDAA OS (U4–U8+)**, alojada 100% en la nube en **Cloudflare Workers** con proxy ligero para metadatos (`/__proxy__`) y reproducción directa HTTPS desde el proveedor IPTV.

## URLs en vivo
- **App principal:** `https://gallazostv-vidaa.choriro.workers.dev/`
- **Instalador VIDAA OS (`Hisense_installApp`):** `https://gallazostv-vidaa.choriro.workers.dev/install.html`
- **Estado del servicio:** `https://gallazostv-vidaa.choriro.workers.dev/health`

## Cómo abrir o instalar en Hisense VIDAA OS
1. Abre el **Navegador web** de tu pantalla Hisense VIDAA.
2. Escribe `https://gallazostv-vidaa.choriro.workers.dev/install.html`.
3. Pulsa **INSTALAR ÍCONO EN VIDAA OS** (si el firmware de tu TV expone `Hisense_installApp`, agregará el ícono a Mis Apps) o pulsa **ABRIR GALLAZOSTV AHORA** y guárdalo en **Favoritos / Pantalla de inicio** del navegador VIDAA.
4. En **Ajustes**, ingresa tu servidor Xtream, usuario y contraseña (se guardan únicamente en el almacenamiento local de tu TV).
