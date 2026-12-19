/* ==========================================================================
   EFECTOS DE LA PORTADA · PLEXIWEB
   - La palabra del título que cambia: "Su página lista para vender → comunicar → convencer → ..."
   - Las letras de «Nuestro Portfolio» (el h2 gigante), que cambian de estilo (la animación es de CSS)
   - Los botones del hero, que se acercan un poco al cursor

   Pensado para no molestar al posicionamiento ni a la carga:
   - El título lleva en el HTML la palabra "vender" (lo que lee Google). Acá se cambia el texto de esa palabra y
     queda en el DOM solo la que se ve (más la que entra, durante la transición).
   - Solo se animan opacity y transform/translate. El título no cambia de alto porque cada mitad va en un renglón
     sin cortes (ver .hero-title en css/style.css).
   - Con "reducir movimiento" no se anima nada: la palabra queda fija y los botones, quietos.
   ========================================================================== */

(() => {
  'use strict';

  const REDUCIDO = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- Palabra que rota ---------- */
  function iniciarRota() {
    const el = document.querySelector('.rota[data-rota]');
    if (!el) return;
    const palabras = el.dataset.rota.split('|').map((p) => p.trim()).filter(Boolean);
    if (palabras.length < 2) return;

    let i = Math.max(0, palabras.indexOf(el.textContent.trim()));
    let visible = true;
    let cambiando = false;

    if ('IntersectionObserver' in window) {
      new IntersectionObserver((entradas) => { visible = entradas[entradas.length - 1].isIntersecting; }).observe(el);
    }

    const cambiar = () => {
      if (REDUCIDO.matches || document.hidden || !visible || cambiando) return;
      cambiando = true;
      el.classList.add('sale');
      window.setTimeout(() => {
        i = (i + 1) % palabras.length;
        el.textContent = palabras[i];
        el.classList.remove('sale');
        el.classList.add('entra');
        // Dos cuadros: el primero dibuja la palabra nueva abajo y recién el segundo la sube (si no, no se anima).
        requestAnimationFrame(() => requestAnimationFrame(() => {
          el.classList.remove('entra');
          cambiando = false;
        }));
      }, 300);
    };
    window.setInterval(cambiar, 2600);
  }

  /* ---------- Letras del título gigante ---------- */
  function iniciarLetras() {
    const titulo = document.querySelector('.portfolio-titulo');
    if (!titulo || titulo.dataset.letras) return;
    // El título conserva su texto para quien lo lee (lector de pantalla, buscador): las letras sueltas son decoración.
    titulo.setAttribute('aria-label', titulo.textContent.replace(/\s+/g, ' ').trim());
    let n = 0;
    titulo.querySelectorAll(':scope > span').forEach((palabra) => {
      const letras = Array.from(palabra.textContent.trim());
      palabra.textContent = '';
      palabra.setAttribute('aria-hidden', 'true');
      letras.forEach((letra) => {
        const s = document.createElement('span');
        s.className = 'l';
        s.style.setProperty('--i', String(n));
        s.textContent = letra;
        palabra.append(s);
        n += 1;
      });
      n += 1; // el espacio entre palabras también ocupa un lugar en la ola de color
    });
    titulo.dataset.letras = '1';
  }

  /* ---------- Botones del hero que se acercan al cursor ---------- */
  function iniciarMagneticos() {
    if (REDUCIDO.matches || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const hero = document.querySelector('.hero');
    const botones = Array.from(document.querySelectorAll('.hero-actions .btn')).map((el) => ({ el, tx: 0, ty: 0 }));
    if (!hero || !botones.length) return;

    const ALCANCE = 110; // px alrededor del botón en los que empieza a seguir al cursor
    const FUERZA = 0.28;
    const MAXIMO = 12;
    const limitar = (v) => Math.max(-MAXIMO, Math.min(MAXIMO, v));
    let mouse = null;
    let cuadro = 0;

    const aplicar = () => {
      cuadro = 0;
      botones.forEach((b) => {
        let tx = 0;
        let ty = 0;
        if (mouse) {
          const r = b.el.getBoundingClientRect();
          // El centro del botón sin el desplazamiento actual, para que no se persiga a sí mismo.
          const cx = r.left + r.width / 2 - b.tx;
          const cy = r.top + r.height / 2 - b.ty;
          const dx = mouse.x - cx;
          const dy = mouse.y - cy;
          if (Math.hypot(dx, dy) < Math.max(r.width, r.height) / 2 + ALCANCE) {
            tx = limitar(dx * FUERZA);
            ty = limitar(dy * FUERZA);
          }
        }
        if (tx === b.tx && ty === b.ty) return;
        b.tx = tx;
        b.ty = ty;
        b.el.style.translate = tx || ty ? tx.toFixed(1) + 'px ' + ty.toFixed(1) + 'px' : '';
      });
    };

    hero.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      mouse = { x: e.clientX, y: e.clientY };
      if (!cuadro) cuadro = requestAnimationFrame(aplicar);
    });
    hero.addEventListener('pointerleave', () => {
      mouse = null;
      if (!cuadro) cuadro = requestAnimationFrame(aplicar);
    });
  }

  iniciarLetras();
  iniciarRota();
  iniciarMagneticos();
})();
