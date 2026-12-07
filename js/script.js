document.addEventListener('DOMContentLoaded', () => {
  const lenis = initSmoothScroll();
  initMobileNav();
  initPriceDetails();
  const portfolioColumns = initPortfolioColumns();
  initPortfolioScrollCards();
  initCookieBanner();
  initRevealAnimations();
  initParallax(lenis);
  initShowcaseVideo();
  const shortsCarousel = initShortsCarousel();
  // Sin await: la web ya está pintada con el HTML; si el panel guardó tarjetas o videos propios, se reemplazan al llegar.
  renderPortfolioFromPanel(portfolioColumns);
  renderShortsFromPanel(shortsCarousel);
});

/**
 * Scroll suave con inercia (mismo patrón que "02 electrotest", ahí vía Lenis
 * + npm/Vite; acá vía Lenis cargado por CDN como script clásico, porque este
 * sitio no tiene build step). Se omite si el usuario pide movimiento
 * reducido, dejando el scroll nativo del navegador.
 * @returns {object|null} instancia de Lenis, o null si no se activó
 */
function initSmoothScroll() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  if (typeof window.Lenis !== 'function') return null;

  const lenis = new window.Lenis({
    duration: 1.1,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    autoRaf: true,
    // En táctil se mantiene el scroll nativo: es más fluido y no rompe gestos.
    syncTouch: false,
    touchMultiplier: 1.6,
  });

  return lenis;
}

/**
 * Animaciones de entrada al hacer scroll (fade + slide), mismo gesto que
 * "02 electrotest" pero con IntersectionObserver nativo en vez de GSAP +
 * ScrollTrigger, ya que acá no hay esas dependencias instaladas.
 *
 * Marcado en el HTML:
 *   data-reveal="up|left|right|fade"  → dirección de la entrada (default: up)
 *   data-reveal-delay="0.15"          → retardo en segundos
 *   data-reveal-group="up"            → anima a los [data-reveal] hijos en cascada
 */
function initRevealAnimations() {
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let singles = Array.from(document.querySelectorAll('[data-reveal]:not([data-reveal-group] [data-reveal])'));
  let groups = Array.from(document.querySelectorAll('[data-reveal-group]'));

  const showAsIs = (el) => {
    el.classList.add('is-revealed');
    el.querySelectorAll('[data-reveal]').forEach((child) => child.classList.add('is-revealed'));
  };

  if (prefersReducedMotion) {
    [...singles, ...groups].forEach(showAsIs);
    return;
  }

  // Lo que ya está a la vista cuando llega este script ya se mostró: ocultarlo para
  // hacerlo entrar de nuevo se ve como un parpadeo (por ejemplo al recargar estando en los precios).
  const onScreen = (el) => {
    const r = el.getBoundingClientRect();
    return r.top < window.innerHeight && r.bottom > 0;
  };
  const visibleNow = new Set([...singles, ...groups].filter(onScreen));
  visibleNow.forEach(showAsIs);
  singles = singles.filter((el) => !visibleNow.has(el));
  groups = groups.filter((el) => !visibleNow.has(el));

  singles.forEach((el) => {
    el.classList.add('reveal', `reveal-${el.dataset.reveal || 'up'}`);
    const delay = parseFloat(el.dataset.revealDelay || '0');
    if (delay) el.style.transitionDelay = `${delay}s`;
  });

  groups.forEach((group) => {
    const direction = group.dataset.revealGroup || 'up';
    const children = Array.from(group.querySelectorAll('[data-reveal]'));
    children.forEach((child, i) => {
      child.classList.add('reveal', `reveal-${direction}`);
      child.style.transitionDelay = `${i * 0.12}s`;
    });
  });

  const reveal = (el) => {
    // will-change recién se agrega acá (justo antes de animar) y se saca al
    // terminar la transición: así el navegador sólo promueve a capa GPU los
    // elementos que están animando en ese momento, no todos los [data-reveal]
    // de la página desde que carga.
    el.style.willChange = 'opacity, transform';
    el.classList.add('is-revealed');
    const clearWillChange = () => { el.style.willChange = ''; };
    el.addEventListener('transitionend', clearWillChange, { once: true });
    // Respaldo: si el elemento ya estaba fuera de layout/con la transición
    // cortada por un salto grande de scroll, "transitionend" puede no llegar
    // a disparar nunca. 1s cubre de sobra la transición de 0.9s declarada.
    window.setTimeout(clearWillChange, 1000);
  };

  const observer = new IntersectionObserver(
    (entries, obs) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;

        if (entry.target.hasAttribute('data-reveal-group')) {
          entry.target.querySelectorAll('[data-reveal]').forEach(reveal);
        } else {
          reveal(entry.target);
        }

        obs.unobserve(entry.target);
      });
    },
    { rootMargin: '0px 0px -10% 0px', threshold: 0.01 },
  );

  singles.forEach((el) => observer.observe(el));
  groups.forEach((group) => observer.observe(group));

  // Salvaguarda: si por lo que sea el observer no disparó a tiempo (layout
  // inestable, navegador lento), se revela igual pasado un margen. Preferimos
  // perder la animación a que quede contenido invisible.
  window.setTimeout(() => {
    document.querySelectorAll('[data-reveal]:not(.is-revealed)').forEach(reveal);
  }, 2500);
}

/**
 * Parallax en elementos marcados con data-parallax="0.2" (intensidad; negativo
 * invierte la dirección). Usado por el showcase de portfolio (4 columnas a
 * distinta velocidad, igual que tiendanube.com) y queda disponible para
 * cualquier otro elemento. Se desactiva con movimiento reducido. Si Lenis
 * está activo se engancha a su evento de scroll; si no, usa el scroll nativo.
 * @param {object|null} lenis
 */
function initParallax(lenis) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const elements = Array.from(document.querySelectorAll('[data-parallax]')).map((el) => ({
    el,
    intensity: parseFloat(el.dataset.parallax || '0.15'),
  }));
  if (!elements.length) return;

  let ticking = false;

  function update() {
    ticking = false;
    const viewportHeight = window.innerHeight;

    elements.forEach(({ el, intensity }) => {
      const rect = el.getBoundingClientRect();
      // Progreso 0→1 de cuánto atravesó el elemento la pantalla, para que el
      // desplazamiento sea proporcional a su posición y no salte al entrar.
      const progress = (viewportHeight - rect.top) / (viewportHeight + rect.height);
      const offset = (progress - 0.5) * intensity * rect.height;
      el.style.transform = `translateY(${offset}px)`;
    });
  }

  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  }

  if (lenis) lenis.on('scroll', onScroll);
  else window.addEventListener('scroll', onScroll, { passive: true });

  window.addEventListener('resize', onScroll);
  update();
}

/**
 * Portfolio en tablet y mobile (≤900px): de 4 columnas a 2, con las cards
 * repartidas en partes iguales (7 + 6 con las 13 webs actuales). Las cards de
 * la 3ª y la 4ª columna se pasan de a una a la 1ª y a la 2ª, y esas columnas se
 * ocultan. Al ensanchar la pantalla cada card vuelve a su columna original.
 * Agregar una card nueva en el HTML sigue bastando: no hace falta tocar este JS.
 * Devuelve { refresh() } para volver a leer las cards cuando renderPortfolioFromPanel las reemplaza.
 * @returns {{refresh: function}|null}
 */
function initPortfolioColumns() {
  const cols = Array.from(document.querySelectorAll('.portfolio-col'));
  if (cols.length < 3) return null;

  // Columna original de cada card, para poder deshacer el reparto.
  const collect = () => cols.flatMap((col, colIndex) =>
    Array.from(col.children).map((card) => ({ card, colIndex })),
  );
  let entries = collect();
  const mobileQuery = window.matchMedia('(max-width: 900px)');

  const layout = () => {
    const isMobile = mobileQuery.matches;
    let extra = 0;
    entries.forEach(({ card, colIndex }) => {
      let target = colIndex;
      if (isMobile && colIndex >= 2) {
        target = extra % 2;
        extra += 1;
      }
      cols[target].appendChild(card);
    });
    cols.slice(2).forEach((col) => { col.hidden = isMobile; });
  };

  layout();
  mobileQuery.addEventListener('change', layout);

  return {
    refresh() {
      entries = collect();
      layout();
    },
  };
}

/**
 * Tarjetas del portfolio editables desde el panel (/admin.html, solapa "Tarjetas"). El HTML de la web trae las
 * cards de siempre; si el panel guardó una lista propia (GET /api/cards -> custom:true) se reemplazan por esa,
 * repartidas de a una por columna en el orden del panel (la 1ª a la columna 1, la 2ª a la 2ª, ... la 5ª otra vez a
 * la 1ª). Si no hay lista guardada, el backend no responde o la web se abre sin servidor, queda el HTML tal cual.
 * Todo se arma con textContent/atributos (nada de innerHTML) y solo se aceptan links http(s).
 * @param {{refresh: function}|null} columns resultado de initPortfolioColumns()
 */
async function renderPortfolioFromPanel(columns) {
  const cols = Array.from(document.querySelectorAll('.portfolio-col'));
  if (!columns || !cols.length || location.protocol === 'file:') return;

  let data;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('/api/cards', { signal: controller.signal, headers: { Accept: 'application/json' } });
    clearTimeout(timer);
    if (!res.ok) return;
    data = await res.json();
  } catch {
    return;
  }
  if (!data || data.custom !== true || !Array.isArray(data.cards) || !data.cards.length) return;

  const fragments = cols.map(() => document.createDocumentFragment());
  data.cards.forEach((card, i) => {
    if (!card || typeof card.image !== 'string' || typeof card.title !== 'string') return;
    const hasLink = typeof card.link === 'string' && /^https?:\/\//i.test(card.link);
    const el = document.createElement(hasLink ? 'a' : 'div');
    el.className = card.tall ? 'portfolio-card portfolio-card--scroll' : 'portfolio-card';
    if (hasLink) el.href = card.link;

    const img = document.createElement('img');
    img.src = `/${card.image.replace(/^\/+/, '')}`;
    img.alt = card.title;
    img.loading = 'lazy';
    el.appendChild(img);

    if (card.description) {
      const desc = document.createElement('div');
      desc.className = 'portfolio-desc';
      desc.textContent = card.description;
      el.appendChild(desc);
    }
    fragments[i % cols.length].appendChild(el);
  });

  cols.forEach((col, i) => col.replaceChildren(fragments[i]));
  columns.refresh();
  initPortfolioScrollCards();
  window.dispatchEvent(new Event('resize')); // el parallax recalcula con la nueva altura de las columnas
}

/**
 * Video de fondo: espera un momento a las capturas del portfolio que se ven en pantalla, para no pelearles
 * la conexión, y arranca como mucho a los 2 segundos. Las que están más abajo no cuentan: el navegador no
 * las pide hasta que hacen falta (en celular, esperarlas era esperar siempre el máximo). Con movimiento
 * reducido el CSS lo oculta, así que ni se descarga.
 */
function initShowcaseVideo() {
  const video = document.querySelector('.showcase-video');
  if (!video || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const start = Date.now();
  const timer = window.setInterval(() => {
    // Se buscan en cada vuelta porque renderPortfolioFromPanel puede reemplazarlas.
    const pending = Array.from(document.querySelectorAll('.portfolio-card img')).some((img) => {
      if (img.complete) return false;
      const r = img.getBoundingClientRect();
      return r.height > 0 && r.top < window.innerHeight && r.bottom > 0;
    });
    if (pending && Date.now() - start < 2000) return;
    window.clearInterval(timer);
    video.play().catch(() => {}); // si el navegador no deja (ahorro de batería), queda el poster
  }, 250);
}

/**
 * Cards de portfolio con captura full-page larga (".portfolio-card--scroll"):
 * en desktop el recorrido de arriba a abajo ya lo hace ":hover" en CSS. En
 * touch no hay hover sostenido, así que acá se activa con el dedo apoyado
 * (touchstart) y se corta al soltar o cancelar (touchend/touchcancel).
 */
function initPortfolioScrollCards() {
  document.querySelectorAll('.portfolio-card--scroll').forEach((card) => {
    if (card.dataset.touchBound) return; // se vuelve a llamar cuando el panel reemplaza las cards
    card.dataset.touchBound = '1';
    card.addEventListener('touchstart', () => card.classList.add('is-scrolling'), { passive: true });
    card.addEventListener('touchend', () => card.classList.remove('is-scrolling'));
    card.addEventListener('touchcancel', () => card.classList.remove('is-scrolling'));
  });
}

/**
 * Carrusel de Shorts de YouTube (sección #videos): carga el reproductor recién al tocar una tarjeta (así la
 * página no arranca con todos los reproductores) y deja uno solo activo. El orden es el del HTML o el del panel.
 * Devuelve { replace(cards) } para cuando renderShortsFromPanel trae la lista del panel.
 * @returns {{replace: function}|null}
 */
function initShortsCarousel() {
  const track = document.querySelector('.shorts-track');
  const prev = document.querySelector('.shorts-arrow-prev');
  const next = document.querySelector('.shorts-arrow-next');
  if (!track || !prev || !next) return null;

  const stop = () => {
    track.querySelectorAll('iframe').forEach((frame) => {
      frame.parentElement.querySelector('.short-link').hidden = false;
      frame.remove();
    });
  };

  const play = (card) => {
    stop();
    const link = card.querySelector('.short-link');
    const frame = document.createElement('iframe');
    frame.src = `https://www.youtube-nocookie.com/embed/${card.dataset.video}?autoplay=1&playsinline=1&rel=0`;
    frame.title = link.getAttribute('aria-label').replace('Reproducir: ', '');
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    link.hidden = true;
    card.appendChild(frame);
    frame.focus();
  };

  // Abriendo el archivo con doble clic (file://) el reproductor de YouTube da error: queda el link.
  if (location.protocol !== 'file:') {
    track.addEventListener('click', (e) => {
      const link = e.target.closest('.short-link');
      // Con Ctrl, Cmd o Shift la persona pide abrirlo aparte: se deja pasar.
      if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      play(link.parentElement);
    });
  }

  const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  const move = (direction) => track.scrollBy({ left: direction * track.clientWidth * 0.8, behavior });
  const updateArrows = () => {
    prev.disabled = track.scrollLeft <= 1;
    next.disabled = track.scrollLeft >= track.scrollWidth - track.clientWidth - 1;
  };

  prev.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  track.addEventListener('scroll', updateArrows, { passive: true });
  window.addEventListener('resize', updateArrows);
  prev.hidden = false; // vienen ocultas en el HTML: sin JavaScript no harían nada
  next.hidden = false;
  updateArrows();

  return {
    replace(cards) {
      if (track.querySelector('iframe')) return; // ya está viendo un video: no se le corta
      track.replaceChildren(...cards);
      track.scrollLeft = 0; // la lista nueva se muestra desde el primero
      track.closest('.shorts').hidden = cards.length === 0;
      updateArrows();
    },
  };
}

/**
 * Videos del carrusel editables desde el panel (/admin.html, solapa "Videos"). Igual que las tarjetas del
 * portfolio: si el panel guardó una lista (GET /api/videos -> custom:true) reemplaza a la del HTML; si no hay
 * lista, el backend no responde o la web se abre sin servidor, quedan los videos del HTML.
 * Todo se arma con textContent/atributos (nada de innerHTML) y solo se aceptan ids y miniaturas válidos.
 * @param {{replace: function}|null} carousel resultado de initShortsCarousel()
 */
async function renderShortsFromPanel(carousel) {
  if (!carousel || location.protocol === 'file:') return;

  let data;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('/api/videos', { signal: controller.signal, headers: { Accept: 'application/json' } });
    clearTimeout(timer);
    if (!res.ok) return;
    data = await res.json();
  } catch {
    return;
  }
  if (!data || data.custom !== true || !Array.isArray(data.videos)) return;

  const thumbs = ['oardefault', 'maxresdefault', 'hqdefault'];
  const valid = data.videos.filter((v) => v && /^[\w-]{11}$/.test(v.youtubeId) && thumbs.includes(v.thumb) && typeof v.title === 'string');
  carousel.replace(valid.map(buildShortCard));
}

/** La misma tarjeta que trae el HTML (.short-card), armada con los datos del panel. */
function buildShortCard({ youtubeId, title, thumb }) {
  const card = document.createElement('div');
  card.className = 'short-card';
  card.dataset.video = youtubeId;

  const link = document.createElement('a');
  link.className = 'short-link';
  link.href = `https://www.youtube.com/shorts/${youtubeId}`;
  link.target = '_blank';
  link.rel = 'noopener';
  link.setAttribute('aria-label', `Reproducir: ${title}`);

  const img = document.createElement('img');
  img.src = `https://i.ytimg.com/vi/${youtubeId}/${thumb}.jpg`;
  img.alt = '';
  img.loading = 'lazy';

  const play = document.createElement('span');
  play.className = 'short-play';
  play.setAttribute('aria-hidden', 'true');
  const icon = document.createElement('i');
  icon.className = 'bi bi-play-fill';
  play.appendChild(icon);

  link.append(img, play);
  card.appendChild(link);
  return card;
}

/**
 * Botones "Qué es y cuánto cuesta" de las tarjetas de precio: cada uno abre y cierra,
 * debajo de todas las tarjetas, el bloque que nombra en aria-controls.
 */
function initPriceDetails() {
  document.querySelectorAll('.price-toggle').forEach((button) => {
    const detail = document.getElementById(button.getAttribute('aria-controls'));
    if (!detail) return;

    const setOpen = (open) => {
      detail.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
      // En celular queda varias tarjetas más abajo: sin esto parece que no pasó nada.
      if (open) detail.scrollIntoView({ block: 'nearest' });
    };

    button.addEventListener('click', () => {
      const open = detail.hidden;
      // Un detalle a la vez: si no, se apilan uno debajo del otro.
      if (open) document.querySelectorAll('.price-toggle[aria-expanded="true"]').forEach((other) => other.click());
      setOpen(open);
    });
    detail.querySelector('.price-detail-close')?.addEventListener('click', () => {
      setOpen(false);
      button.focus(); // vuelve a la tarjeta
    });
  });
}

function initMobileNav() {
  const header = document.querySelector('.site-header');
  const toggle = document.getElementById('nav-toggle');
  const nav = document.getElementById('main-nav');
  if (!header || !toggle || !nav) return;

  toggle.addEventListener('click', () => {
    const isOpen = header.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', String(isOpen));
    toggle.setAttribute('aria-label', isOpen ? 'Cerrar menú' : 'Abrir menú');
    toggle.innerHTML = isOpen
      ? '<i class="bi bi-x-lg" aria-hidden="true"></i>'
      : '<i class="bi bi-list" aria-hidden="true"></i>';
  });

  const closeMenu = () => {
    header.classList.remove('is-open');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Abrir menú');
    toggle.innerHTML = '<i class="bi bi-list" aria-hidden="true"></i>';
  };

  nav.querySelectorAll('a').forEach((link) => link.addEventListener('click', closeMenu));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && header.classList.contains('is-open')) {
      closeMenu();
      toggle.focus();
    }
  });
}

/**
 * Banner de cookies: guarda la elección en localStorage para no volver a
 * mostrarlo. "Preferencias" despliega un panel simple con un toggle de
 * cookies analíticas; el footer tiene un link para reabrirlo más adelante.
 */
function initCookieBanner() {
  const banner = document.getElementById('cookie-banner');
  const panel = document.getElementById('cookie-settings-panel');
  const analyticsToggle = document.getElementById('cookie-analytics-toggle');
  if (!banner) return;

  const STORAGE_KEY = 'plexiweb-cookie-consent';

  const hide = () => {
    banner.classList.remove('is-visible');
    banner.setAttribute('aria-hidden', 'true');
  };

  const show = () => {
    banner.classList.add('is-visible');
    banner.setAttribute('aria-hidden', 'false');
  };

  const saveConsent = (analytics) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ necessary: true, analytics }));
    hide();
  };

  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) {
    setTimeout(show, 600);
  } else {
    try {
      const parsed = JSON.parse(saved);
      if (analyticsToggle) analyticsToggle.checked = !!parsed.analytics;
    } catch {
      /* consentimiento en formato viejo, se ignora */
    }
  }

  document.getElementById('cookie-accept')?.addEventListener('click', () => saveConsent(true));
  document.getElementById('cookie-reject')?.addEventListener('click', () => saveConsent(false));

  document.getElementById('cookie-settings')?.addEventListener('click', (e) => {
    e.preventDefault();
    if (panel) panel.hidden = !panel.hidden;
  });

  document.getElementById('cookie-save')?.addEventListener('click', () => {
    saveConsent(!!analyticsToggle?.checked);
  });

  document.getElementById('footer-cookie-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    if (panel) panel.hidden = true;
    show();
  });
}
