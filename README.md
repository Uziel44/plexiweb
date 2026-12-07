# Plexiweb

Web de Plexiweb. Sitio estático (HTML/CSS/JS), sin build. Tiene un backend chico (`server/`) para el panel: métricas, tarjetas del portfolio y videos.

## Estructura

```
index.html                inicio (/)
diseño.html               cómo diseñamos una web (/diseño)
tipos-de-web.html         tipos de web con ejemplos (/tipos-de-web)
privacidad.html           política de privacidad
terminos.html             términos y condiciones
admin.html                panel (/admin.html): métricas, tarjetas y videos
proceso.html, procesos.html   redirigen enlaces viejos a /diseño
robots.txt, sitemap.xml   para buscadores
css/                      style.css (toda la web), proceso.css, tipos.css, legal.css, admin.css (panel)
js/                       script.js (carruseles, menú, cookies), metricas.js (eventos anónimos), admin.js (panel)
assets/home/              capturas del portfolio
assets/logo/              logo
assets/bg/                video de fondo y su imagen de espera
assets/og-image.png       imagen al compartir el enlace
server/                   backend Node/Express (/api/*, /uploads/*; tests: `cd server && npm test`)
Dockerfile                imagen del backend (la web estática NO va en la imagen)
```

- Las páginas `.html` quedan en la raíz porque su ubicación es su dirección pública.
- Los documentos `.md` también: el servidor solo oculta los `.md` de la raíz.
- En el repo entra solo lo que la web usa. Originales, versiones viejas y archivos sueltos se guardan fuera, en `03plexiweb/otros/`.

## Previsualizar en local

No requiere instalación. Cualquier servidor estático sirve:

```bash
# con VS Code: extensión Live Server, o
npx serve .
# o
python -m http.server 8000
```

Abrir `index.html` con doble clic también funciona, salvo que se necesite `fetch`/rutas relativas estrictas.

## Deploy

Publicado en `https://web.plexi.com.ar/`, en el droplet de DigitalOcean (`167.99.147.158`), detrás de Caddy:

- La web estática la sirve Caddy directo desde el clon `/home/deploy/plexiweb` (montado en solo lectura).
- Solo `/api/*` va al contenedor `plexiweb` (puerto 3006), definido en el `docker-compose.yml` y el `Caddyfile` del repo plexipedidos.
- Cada cambio: `python deploy_plexiweb_nyc1.py "mensaje"` (carpeta `12 pyth commitero`). Hace commit + push, `git pull` en el droplet y reconstruye el contenedor.
- Panel: `https://web.plexi.com.ar/admin.html`. Usuario y hash de la contraseña viven en `/home/deploy/plexiweb.env` del droplet (nunca en el repo).

## Agregar un proyecto al portfolio

Desde el panel: `https://web.plexi.com.ar/admin.html` → solapa **Tarjetas**. Ahí se crean tarjetas nuevas (se sube la imagen, se escribe título, texto y link), se edita cada una y se cambian de lugar arrastrándolas o con las flechas ↑ ↓. Los cambios se ven en la web al recargarla.

- La web dibuja las tarjetas del panel en las 4 columnas, de a una por columna en el orden de la lista (en tablet y mobile `initPortfolioColumns` las acomoda en 2 columnas, como siempre).
- Mientras nadie guarde un cambio en el panel (`GET /api/cards` responde `custom:false`), o si el backend no responde, la web muestra el HTML de `index.html` (`#portfolio-track`/`.portfolio-col`). Ese HTML es también la **semilla** del panel (`server/lib/seed-cards.json`, generada desde él): una vez que el panel guarda algo, editar el HTML ya no cambia lo que se ve.
- Las imágenes subidas viven en el volumen `plexiweb_data` del droplet (`uploads/`, servidas por `/uploads/*`); las de `assets/home/` son del repo.

## Video de fondo

`assets/bg/blue-total-web.mp4`. Si se cambia, exportarlo **sin fragmentar, con el índice al principio y sin sonido** (nunca se reproduce con sonido); si no, el navegador tarda varios segundos en arrancarlo:

```bash
ffmpeg -i original.mp4 -map 0:v:0 -c:v copy -an -movflags +faststart blue-total-web.mp4
```

Conviene usar un nombre nuevo cada vez, para que no se mezcle con el que los navegadores ya tienen guardado.

## Videos del carrusel

Desde el panel: `https://web.plexi.com.ar/admin.html` → solapa **Videos**. Se pega el link de YouTube (Shorts, `youtu.be` o el normal); el título es opcional (si queda vacío se usa el de YouTube). El servidor comprueba que el video exista y permita insertarse. La web los muestra en el orden de la lista, que se cambia con las flechas ↑ ↓; los nuevos entran al final. Máximo 30.

- Mientras nadie guarde un cambio (`GET /api/videos` responde `custom:false`), o si el backend no responde, la web muestra los videos de `index.html`. Esa lista es también la semilla del panel (`server/lib/seed-videos.json`).
- Si el panel guarda una lista vacía, la sección se oculta.
- La lista se guarda en `videos.json`, en el volumen `plexiweb_data` del droplet.

## Notas

- Ver [ARQUITECTURA.md](./ARQUITECTURA.md) para el checklist de arquitectura del proyecto.
