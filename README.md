# Plexiweb

Web de Plexiweb. Sitio estático (HTML/CSS/JS), sin build. Tiene un backend chico (`server/`) para el panel: métricas, tarjetas del portfolio y videos.

## Estructura

```
index.html                inicio (/)
diseño.html               cómo diseñamos una web (/diseño)
tipos-de-web.html         tipos de web con ejemplos (/tipos-de-web)
landing.html              página para el enlace de Instagram: cuestionario que recomienda una web (/landing)
privacidad.html           política de privacidad
terminos.html             términos y condiciones
admin.html                panel (/admin.html): métricas, tarjetas y videos
proceso.html, procesos.html   redirigen enlaces viejos a /diseño
robots.txt, sitemap.xml   para buscadores
css/                      style.css (toda la web), proceso.css, tipos.css, landing.css, legal.css, admin.css (panel)
js/                       script.js (carrusel de videos, menú, cookies), arco.js (carrusel en arco del portfolio), efectos.js (frase que cambia, título gigante, botones magnéticos), landing.js (cuestionario), metricas.js (eventos anónimos), admin.js (panel)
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

Desde el panel: `https://web.plexi.com.ar/admin.html` → solapa **Tarjetas**. Ahí se crean tarjetas nuevas (se sube la imagen, se escribe título, lugar y tipo de web, texto corto, link e historia), se edita cada una y se cambian de lugar arrastrándolas o con las flechas ↑ ↓. Los cambios se ven en la web al recargarla.

- La web muestra las tarjetas en el **carrusel en arco** de “Nuestro Portfolio” (`js/arco.js`), en el orden de la lista, de arriba hacia abajo. La tarjeta elegida es la más grande; gira sola cada pocos segundos (se frena con el mouse o el foco encima, con la historia abierta, con la pestaña oculta y con «reducir movimiento») y se mueve con ▲▼, arrastrando o con el teclado. Con pocas tarjetas (menos de 7 en pantalla ancha, menos de 5 en celular) el arco no da la vuelta: se frena en la primera y en la última.
- Al tocar una tarjeta se abre su **historia** (campo *Historia*: un párrafo por línea, hasta 2500 caracteres), al costado en pantalla ancha (desde 1000 px) y debajo del arco en celular. Debajo del nombre se ve el *Lugar y tipo de web* y, si está vacío, el *Texto corto*. Una tarjeta sin historia muestra solo nombre, lugar y el botón «Visitar la web» (sale del link; sin link no hay botón). En las métricas, `click_portfolio` cuenta ese botón (y ctrl/clic medio sobre una tarjeta), no el toque que abre la historia.
- Mientras nadie guarde un cambio en el panel (`GET /api/cards` responde `custom:false`), o si el backend no responde, la web muestra el HTML de `index.html` (`ol.arco-lista`: sin JavaScript queda como grilla, con la historia en un `<details>`). Ese HTML es también la **semilla** del panel (`server/lib/seed-cards.json`, generada desde él): una vez que el panel guarda algo, editar el HTML ya no cambia lo que se ve. Las tarjetas guardadas antes de que existieran *Lugar* e *Historia* toman esos dos datos de la semilla si tienen el mismo link; una historia vaciada a propósito en el panel no vuelve sola.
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
