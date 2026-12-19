/* ==========================================================================
   ARCO DE WEBS · PLEXIWEB
   Portfolio de la home: las webs de los clientes ruedan por una curva vertical pegada al borde izquierdo (la del
   centro es la más grande) y, al tocar una, se abre su historia: al costado en escritorio, debajo del arco en celular.

   Marcado (index.html): ol.arco-lista > li.arco-item > a.arco-card[data-portfolio] (captura, nombre y lugar) y, si la
   web tiene historia, details.arco-historia con sus <p>. Sin JavaScript eso se ve como una grilla simple con la
   historia desplegable. Con JavaScript las mismas tarjetas se ubican sobre el arco y se arma el panel.

   - Gira sola, despacio. Se frena con el mouse encima, el foco por teclado, una historia abierta, la pestaña oculta,
     el arco fuera de pantalla o "reducir movimiento" (en ese caso no gira sola, pero se puede mover igual).
   - Se mueve con las flechas ▲ ▼, arrastrando sobre el arco y con el teclado (↑ ↓, Inicio, Fin).
   - Tocar una web la lleva al centro y abre su historia; tocar de nuevo la del centro la cierra (también Esc).
     Una web sin historia muestra solo nombre, lugar y el botón para visitarla.
   - window.PortfolioArco.setCards(cards) reemplaza las tarjetas por las que guardó el panel (/api/cards): ver
     renderPortfolioFromPanel en js/script.js.

   Métricas: el botón «Visitar la web» y la tarjeta con ctrl/clic central llevan data-portfolio y los cuenta
   js/metricas.js. Un toque simple en una tarjeta solo abre la historia (se le hace preventDefault): no cuenta.
   ========================================================================== */

(() => {
  'use strict';

  const bloque = document.querySelector('.arco-bloque');
  const arco = bloque ? bloque.querySelector('[data-arco]') : null;
  const lista = arco ? arco.querySelector('.arco-lista') : null;
  if (!bloque || !arco || !lista) return;

  const portfolio = bloque.closest('.portfolio') || bloque;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ANCHO = window.matchMedia('(min-width: 1000px)');
  const REDUCIDO = window.matchMedia('(prefers-reduced-motion: reduce)');
  const PASO_MS = 3600;

  // Geometría de referencia, tomada del boceto aprobado. "alto" es el alto del escenario con el que se midió: con
  // otro alto real todo se escala por alto / referencia. El centro de la circunferencia (cx) queda a la izquierda de
  // la pantalla, así que solo se ve el borde derecho del círculo y las tarjetas salen por el costado.
  //   cx, R: centro y radio de la circunferencia (px)   paso: grados entre una tarjeta y la siguiente
  //   w: ancho de la tarjeta del centro                maxAng: más allá de este ángulo la tarjeta ya no se ve
  //   giro: cuánto se inclina cada tarjeta (fracción de su ángulo)
  const GEO = {
    ancho: { alto: 720, cx: -430, R: 710, paso: 18, w: 230, maxAng: 54, giro: 0.8 },
    angosto: { alto: 600, cx: -290, R: 410, paso: 22, w: 132, maxAng: 50, giro: 0.8 },
  };

  let items = [];          // [{ li, card, img, link, nombre, lugar, historia: [párrafos] }]
  let pos = 0;             // posición del arco: entera en reposo, con decimales mientras se arrastra
  let activo = 0;          // índice de la web del centro
  let abierto = false;     // historia abierta
  let geo = null;          // geometría ya escalada al escenario (ver medir)
  let rueda = true;        // con pocas tarjetas no se da la vuelta: quedan con topes
  let encima = false;      // mouse sobre el arco
  let foco = false;        // foco por teclado dentro del arco
  let visible = false;     // el arco está en pantalla
  let arrastrando = false;
  let huboArrastre = false;
  let ultimaAccion = 0;
  let cargaTodas = false;  // ya se pidieron todas las capturas (el arco está cerca de la pantalla)
  let marca = null;        // punto del riel que acompaña a la web del centro
  let versionItems = 0;    // cambia cada vez que se arman las tarjetas (para saber si hay que rehacer el panel)
  let clavePanel = '';

  const el = (tag, clase, texto) => {
    const e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto != null) e.textContent = texto;
    return e;
  };
  const boton = (clase, texto, etiqueta) => {
    const b = el('button', clase, texto);
    b.type = 'button';
    if (etiqueta) b.setAttribute('aria-label', etiqueta);
    return b;
  };
  const dos = (n) => String(n).padStart(2, '0');
  const enlaceValido = (url) => (typeof url === 'string' && /^https?:\/\//i.test(url) ? url : '');

  /* ---------- Panel, flechas y guía: solo existen con JavaScript ---------- */

  const guia = document.createElementNS(SVG_NS, 'svg');
  guia.setAttribute('class', 'arco-guia');
  guia.setAttribute('aria-hidden', 'true');
  guia.setAttribute('focusable', 'false');

  const flechaArriba = boton('arco-flecha arco-arriba', '\u25B2', 'Web anterior');
  const flechaAbajo = boton('arco-flecha arco-abajo', '\u25BC', 'Web siguiente');

  const lado = el('div', 'arco-lado');
  const ladoK = el('p', 'arco-k');
  const ladoKTexto = el('span', 'arco-k-txt', 'Trabajo seleccionado \u00B7 ');
  const ladoKNum = el('b');
  ladoK.append(ladoKTexto, ladoKNum);
  const ladoNombre = el('h3', 'arco-nombre');
  const ladoLugar = el('p', 'arco-lugar');
  const ladoCuerpo = el('div', 'arco-cuerpo');
  const ladoPista = el('p', 'arco-pista');
  const ladoAcc = el('div', 'arco-acc');
  const bLeer = boton('btn btn-primary b-leer', 'Leer su historia');
  const bVisitar = el('a', 'btn btn-primary b-visit', 'Visitar la web \u2197');
  const bCerrar = boton('btn btn-secondary b-cerrar', 'Cerrar');
  ladoAcc.append(bLeer, bVisitar, bCerrar);
  const ladoCont = el('div', 'arco-lado-cont');
  ladoCont.append(ladoK, ladoNombre, ladoLugar, ladoCuerpo, ladoPista);
  // Se desliza por dentro cuando la historia no entra: Lenis (scroll suave de la página) no tiene que quedarse con la
  // rueda del mouse, y con teclado se llega con Tab solo si realmente hay algo que deslizar (ver ajustarFoco).
  ladoCont.setAttribute('data-lenis-prevent', '');
  ladoCont.setAttribute('role', 'region');
  ladoCont.setAttribute('aria-label', 'Web elegida');
  ladoCont.tabIndex = -1;
  lado.append(ladoCont, ladoAcc);

  // En celular la historia se abre debajo del arco, a todo el ancho.
  const lectura = el('div', 'arco-lectura');
  const lecturaT = el('p', 't');
  const lecturaL = el('p', 'l');
  const lecturaCu = el('div', 'cu');
  const lecturaAcc = el('div', 'acc');
  const bVisitar2 = el('a', 'btn btn-primary', 'Visitar la web \u2197');
  const bCerrar2 = boton('btn btn-secondary', 'Cerrar');
  lecturaAcc.append(bVisitar2, bCerrar2);
  lectura.append(lecturaT, lecturaL, lecturaCu, lecturaAcc);

  for (const a of [bVisitar, bVisitar2]) {
    a.target = '_blank';
    a.rel = 'noopener';
    a.setAttribute('data-portfolio', '');
  }

  // Aviso para lector de pantalla: solo cuando la persona cambia de web, no cuando gira sola.
  const aviso = el('p', 'arco-sr');
  aviso.setAttribute('role', 'status');

  const etiIzq = el('span', 'portfolio-eti portfolio-eti-izq', 'Trabajo seleccionado');
  const etiDer = el('span', 'portfolio-eti portfolio-eti-der');
  etiIzq.setAttribute('aria-hidden', 'true');
  etiDer.setAttribute('aria-hidden', 'true');

  arco.insertBefore(guia, lista);
  arco.append(flechaArriba, flechaAbajo, lado, aviso);
  bloque.append(lectura);
  portfolio.append(etiIzq, etiDer);

  /* ---------- Tarjetas ---------- */

  function leerItem(li) {
    const card = li.querySelector('.arco-card');
    if (!card) return null;
    const nombre = card.querySelector('.arco-cap b');
    const lugar = card.querySelector('.arco-cap small');
    return {
      li,
      card,
      img: card.querySelector('img'),
      link: enlaceValido(card.getAttribute('href')),
      nombre: (nombre ? nombre.textContent : card.textContent).trim(),
      lugar: lugar ? lugar.textContent.trim() : '',
      historia: Array.from(li.querySelectorAll('.arco-historia p')).map((p) => p.textContent.trim()).filter(Boolean),
    };
  }

  function construirItems() {
    items = Array.from(lista.querySelectorAll(':scope > .arco-item')).map(leerItem).filter(Boolean);
    versionItems += 1;
    items.forEach((it) => { if (cargaTodas && it.img) it.img.loading = 'eager'; });
    etiDer.textContent = items.length + (items.length === 1 ? ' web' : ' webs');
  }

  /* ---------- Geometría ---------- */

  function medir() {
    const ancho = ANCHO.matches;
    const ref = ancho ? GEO.ancho : GEO.angosto;
    const alto = arco.clientHeight;
    if (!alto) return false;
    const f = alto / ref.alto;
    const w = Math.round(ref.w * f);
    arco.style.setProperty('--arco-w', w + 'px');

    const g = {
      ancho,
      f,
      alto,
      ancha: arco.clientWidth,
      cx: ref.cx * f,
      cy: alto / 2,
      R: ref.R * f,
      paso: ref.paso,
      w,
      maxAng: ref.maxAng,
      giro: ref.giro,
    };
    const primera = items[0];
    g.h = (primera && primera.li.offsetHeight) || Math.round(w / 0.9 + (ancho ? 54 : 0));
    // Con pocas tarjetas el arco no se llena y al darle la vuelta se verían saltar: ahí queda con topes.
    rueda = items.length >= (ancho ? 7 : 5);

    if (ancho) {
      // Riel: un arco más afuera que las tarjetas, con un punto por web y una marca en la del centro.
      g.Rr = (ref.R + ref.w / 2 + 44) * f;
      g.a = Math.asin(Math.min(1, (alto / 2 - 30) / g.Rr));
      g.panelX = Math.round(g.cx + g.Rr + 61);
      g.zona = Math.round(g.cx + g.Rr + 24);
    } else {
      g.panelX = Math.round(g.cx + g.R + w / 2 + 22);
      g.zona = Math.round(g.cx + g.R + w / 2 + 10);
    }
    arco.style.setProperty('--panel-x', g.panelX + 'px');
    arco.style.setProperty('--arco-zona', g.zona + 'px');
    if (ancho) flechaArriba.style.left = flechaAbajo.style.left = Math.round(g.cx + g.Rr * Math.cos(g.a) - 23) + 'px';
    else flechaArriba.style.left = flechaAbajo.style.left = '';
    geo = g;
    return true;
  }

  function dibujarGuia() {
    guia.replaceChildren();
    marca = null;
    if (!geo) return;
    const g = geo;
    guia.setAttribute('viewBox', '0 0 ' + g.ancha + ' ' + g.alto);

    const circulo = document.createElementNS(SVG_NS, 'circle');
    circulo.setAttribute('cx', g.cx);
    circulo.setAttribute('cy', g.cy);
    circulo.setAttribute('r', g.R);
    circulo.setAttribute('fill', 'none');
    circulo.setAttribute('stroke', 'rgba(255,255,255,.34)');
    circulo.setAttribute('stroke-width', '2');
    guia.append(circulo);
    if (!g.ancho) return;

    const px = (t) => g.cx + g.Rr * Math.cos(t);
    const py = (t) => g.cy + g.Rr * Math.sin(t);
    const riel = document.createElementNS(SVG_NS, 'path');
    riel.setAttribute('d', 'M' + px(-g.a).toFixed(1) + ' ' + py(-g.a).toFixed(1) + ' A' + g.Rr.toFixed(1) + ' ' + g.Rr.toFixed(1) + ' 0 0 1 ' + px(g.a).toFixed(1) + ' ' + py(g.a).toFixed(1));
    riel.setAttribute('fill', 'none');
    riel.setAttribute('stroke', 'rgba(255,255,255,.5)');
    riel.setAttribute('stroke-width', '2.5');
    riel.setAttribute('stroke-linecap', 'round');
    guia.append(riel);

    const n = items.length;
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? -g.a + (2 * g.a * i) / (n - 1) : 0;
      const punto = document.createElementNS(SVG_NS, 'circle');
      punto.setAttribute('cx', px(t).toFixed(1));
      punto.setAttribute('cy', py(t).toFixed(1));
      punto.setAttribute('r', '2.6');
      punto.setAttribute('fill', 'rgba(255,255,255,.75)');
      guia.append(punto);
    }
    marca = document.createElementNS(SVG_NS, 'circle');
    marca.setAttribute('class', 'arco-marca');
    marca.setAttribute('cx', '0');
    marca.setAttribute('cy', '0');
    marca.setAttribute('r', '9');
    marca.setAttribute('fill', '#17b4f0');
    marca.setAttribute('stroke', '#fff');
    marca.setAttribute('stroke-width', '3');
    guia.append(marca);
  }

  // Distancia (en tarjetas) de la tarjeta i a la del centro; con rueda, por el camino más corto.
  function distancia(i) {
    const n = items.length;
    const d = i - pos;
    return rueda ? ((((d + n / 2) % n) + n) % n) - n / 2 : d;
  }

  function colocar() {
    const n = items.length;
    if (!n || !geo) return;
    const g = geo;
    const lim = g.maxAng * 0.72;
    const saltos = [];

    items.forEach((it, i) => {
      const d = distancia(i);
      // Una tarjeta que da la vuelta de un extremo al otro cruzaría todo el arco: se coloca sin transición.
      const salto = it.d !== undefined && Math.abs(d - it.d) > n / 2;
      if (salto) { it.li.classList.add('sin-transicion'); saltos.push(it.li); }
      it.d = d;

      const ang = d * g.paso;
      const rad = (ang * Math.PI) / 180;
      const x = g.cx + g.R * Math.cos(rad);
      const y = g.cy + g.R * Math.sin(rad);
      const a = Math.abs(ang);
      const escala = Math.max(0.5, 1 - (a / g.maxAng) * 0.36);
      it.li.style.transform = 'translate(' + (x - g.w / 2).toFixed(1) + 'px,' + (y - g.h / 2).toFixed(1) + 'px) rotate(' + (ang * g.giro).toFixed(2) + 'deg) scale(' + escala.toFixed(3) + ')';
      it.li.style.opacity = a > g.maxAng + 0.5 ? '0' : a > lim ? (1 - ((a - lim) / (g.maxAng - lim)) * 0.8).toFixed(2) : '1';
      it.li.style.zIndex = String(100 - Math.round(a));
      it.li.style.pointerEvents = a > g.maxAng ? 'none' : 'auto';
      it.li.classList.toggle('on', i === activo);
      it.card.tabIndex = i === activo ? 0 : -1;
      if (i === activo) it.card.setAttribute('aria-current', 'true');
      else it.card.removeAttribute('aria-current');
    });

    if (saltos.length) {
      void arco.offsetWidth; // fija el estado nuevo sin transición antes de devolvérsela
      saltos.forEach((li) => li.classList.remove('sin-transicion'));
    }

    if (marca && g.ancho) {
      const t = n > 1 ? -g.a + (2 * g.a * activo) / (n - 1) : 0;
      marca.style.transform = 'translate(' + (g.cx + g.Rr * Math.cos(t)).toFixed(1) + 'px,' + (g.cy + g.Rr * Math.sin(t)).toFixed(1) + 'px)';
    }
    flechaArriba.disabled = !rueda && activo <= 0;
    flechaAbajo.disabled = !rueda && activo >= n - 1;
  }

  // Ejecuta un cambio sin que las tarjetas lo animen (primer dibujo, cambio de tamaño, tarjetas nuevas).
  function sinAnimar(fn) {
    arco.classList.add('arrastrando');
    fn();
    void arco.offsetWidth;
    if (!arrastrando) arco.classList.remove('arrastrando');
  }

  /* ---------- Panel de la web elegida ---------- */

  function pintarPanel() {
    const it = items[activo];
    if (!it) return;
    const tiene = it.historia.length > 0;
    if (!tiene) abierto = false;
    // Mientras se arrastra esto corre en cada movimiento: solo se vuelve a armar si cambió algo.
    const clave = [versionItems, activo, abierto ? 1 : 0, ANCHO.matches ? 1 : 0].join('|');
    if (clave === clavePanel) return;
    clavePanel = clave;
    bloque.dataset.historia = tiene ? '1' : '0';
    bloque.dataset.abierto = abierto ? '1' : '0';

    ladoKNum.textContent = dos(activo + 1) + ' / ' + dos(items.length);
    ladoNombre.textContent = it.nombre;
    ladoLugar.textContent = it.lugar;
    ladoLugar.hidden = !it.lugar;
    ladoPista.textContent = ANCHO.matches
      ? 'Toque una web del arco para conocer su historia: por qué nos contactó, qué analizamos y qué creamos.'
      : 'Toque una web para conocer su historia.';
    bVisitar.hidden = bVisitar2.hidden = !it.link;
    if (it.link) bVisitar.href = bVisitar2.href = it.link;

    const parrafos = () => it.historia.map((t) => el('p', '', t));
    ladoCuerpo.replaceChildren(...parrafos());
    lecturaT.textContent = it.nombre;
    lecturaL.textContent = it.lugar;
    lecturaL.hidden = !it.lugar;
    lecturaCu.replaceChildren(...parrafos());
    if (lado.dataset.web !== String(activo)) { ladoCont.scrollTop = 0; lado.dataset.web = String(activo); }
    requestAnimationFrame(ajustarFoco);
  }

  function ajustarFoco() {
    ladoCont.tabIndex = ladoCont.scrollHeight > ladoCont.clientHeight + 1 ? 0 : -1;
  }

  function anunciar() {
    const it = items[activo];
    if (!it) return;
    aviso.textContent = it.nombre + (it.lugar ? '. ' + it.lugar : '') + (abierto ? '. Historia abierta.' : '.');
  }

  // Celular: baja la página lo justo para ver el arco completo y al menos ~200 px de la historia que se abrió debajo.
  function llevarAlPanel() {
    if (ANCHO.matches || !abierto) return;
    const y0 = window.scrollY;
    const arriba = arco.getBoundingClientRect().top + y0 - 88;
    const abajo = lectura.getBoundingClientRect().top + y0 - (window.innerHeight - 200);
    const destino = Math.max(0, arriba, abajo);
    if (destino > y0 + 8) window.scrollTo({ top: destino, behavior: REDUCIDO.matches ? 'auto' : 'smooth' });
  }

  function abrir(valor, usuario) {
    const it = items[activo];
    abierto = Boolean(valor) && Boolean(it) && it.historia.length > 0;
    pintarPanel();
    if (usuario) anunciar();
    if (abierto && !ANCHO.matches) requestAnimationFrame(llevarAlPanel);
  }

  /* ---------- Movimiento ---------- */

  function actualizar(usuario) {
    const n = items.length;
    const redondo = Math.round(pos);
    activo = n ? (rueda ? ((redondo % n) + n) % n : Math.max(0, Math.min(n - 1, redondo))) : 0;
    colocar();
    pintarPanel();
    if (usuario) { ultimaAccion = Date.now(); anunciar(); }
  }

  function fijar(nueva, usuario) {
    const n = items.length;
    pos = rueda ? nueva : Math.max(0, Math.min(n - 1, nueva));
    actualizar(usuario);
  }
  const mover = (delta, usuario) => fijar(Math.round(pos) + delta, usuario);

  function irA(indice, usuario) {
    const n = items.length;
    if (!rueda) { fijar(indice, usuario); return; }
    const base = Math.round(pos);
    let delta = ((((indice - base) % n) + n) % n);
    if (delta > n / 2) delta -= n;
    fijar(base + delta, usuario);
  }

  /* ---------- Eventos ---------- */

  flechaArriba.addEventListener('click', () => mover(-1, true));
  flechaAbajo.addEventListener('click', () => mover(1, true));
  bLeer.addEventListener('click', () => abrir(true, true));
  bCerrar.addEventListener('click', () => abrir(false, true));
  bCerrar2.addEventListener('click', () => abrir(false, true));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && abierto) abrir(false, true);
  });

  lista.addEventListener('click', (e) => {
    if (huboArrastre) { e.preventDefault(); e.stopPropagation(); return; }
    const tarjeta = e.target instanceof Element ? e.target.closest('.arco-card') : null;
    const i = tarjeta ? items.findIndex((it) => it.card === tarjeta) : -1;
    if (i < 0) return;
    // Ctrl, Cmd, Shift o clic central: se deja el comportamiento del navegador (abrir la web en otra pestaña).
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const it = items[i];
    if (i === activo) {
      if (!it.historia.length) return; // sin historia, el enlace lleva a la web como siempre
      e.preventDefault();
      abrir(!abierto, true);
      return;
    }
    e.preventDefault();
    irA(i, true);
    if (it.historia.length) abrir(true, true);
  }, true);

  lista.addEventListener('keydown', (e) => {
    let delta = 0;
    let destino = null;
    switch (e.key) {
      case 'ArrowDown': case 'ArrowRight': delta = 1; break;
      case 'ArrowUp': case 'ArrowLeft': delta = -1; break;
      case 'Home': destino = 0; break;
      case 'End': destino = items.length - 1; break;
      default: return;
    }
    e.preventDefault();
    if (destino !== null) irA(destino, true);
    else mover(delta, true);
    if (items[activo]) items[activo].card.focus({ preventScroll: true });
  });

  // El foco por teclado sobre una tarjeta la lleva al centro. Con el mouse no: la tarjeta se movería entre el
  // botón apretado y el soltado y el clic no llegaría a ella.
  arco.addEventListener('focusin', (e) => {
    foco = true;
    const tarjeta = e.target instanceof Element ? e.target.closest('.arco-card') : null;
    const i = tarjeta ? items.findIndex((it) => it.card === tarjeta) : -1;
    if (i >= 0 && i !== activo && tarjeta.matches(':focus-visible')) irA(i, true);
  });
  arco.addEventListener('focusout', (e) => { foco = e.relatedTarget instanceof Node && arco.contains(e.relatedTarget); });
  arco.addEventListener('mouseenter', () => { encima = true; });
  arco.addEventListener('mouseleave', () => { encima = false; });

  // Los enlaces se pueden arrastrar solos: eso pisaría el arrastre del arco.
  lista.addEventListener('dragstart', (e) => e.preventDefault());

  // Arrastre vertical sobre el arco: la tarjeta sigue al dedo o al mouse y al soltar se acomoda en la más cercana.
  let toque = null;
  lista.addEventListener('pointerdown', (e) => {
    if (items.length < 2 || !geo) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    toque = { id: e.pointerId, y0: e.clientY, pos0: pos, mov: false, y: e.clientY, t: performance.now(), v: 0 };
  });
  lista.addEventListener('pointermove', (e) => {
    if (!toque || e.pointerId !== toque.id || !geo) return;
    const dy = e.clientY - toque.y0;
    if (!toque.mov) {
      if (Math.abs(dy) < 6) return;
      toque.mov = true;
      arrastrando = true;
      arco.classList.add('arrastrando');
      try { lista.setPointerCapture(e.pointerId); } catch (_) { /* el puntero ya no existe */ }
    }
    const ahora = performance.now();
    if (ahora > toque.t) toque.v = (e.clientY - toque.y) / (ahora - toque.t);
    toque.y = e.clientY;
    toque.t = ahora;
    const pasoPx = geo.R * Math.sin((geo.paso * Math.PI) / 180);
    const n = items.length;
    pos = toque.pos0 - dy / pasoPx;
    if (!rueda) pos = Math.max(0, Math.min(n - 1, pos));
    actualizar(false);
  });
  const soltar = (e) => {
    if (!toque || e.pointerId !== toque.id) return;
    const t = toque;
    toque = null;
    if (!t.mov) return;
    arrastrando = false;
    huboArrastre = true;
    setTimeout(() => { huboArrastre = false; }, 120);
    const pasoPx = geo ? geo.R * Math.sin((geo.paso * Math.PI) / 180) : 200;
    // Un envión (flick) suma hasta dos tarjetas más en esa dirección.
    const impulso = Math.max(-2, Math.min(2, (-t.v * 140) / pasoPx));
    arco.classList.remove('arrastrando');
    fijar(Math.round(pos + impulso), true);
  };
  lista.addEventListener('pointerup', soltar);
  lista.addEventListener('pointercancel', soltar);

  /* ---------- Giro automático ---------- */

  setInterval(() => {
    if (REDUCIDO.matches || abierto || encima || foco || arrastrando || document.hidden || !visible || items.length < 2) return;
    if (Date.now() - ultimaAccion < PASO_MS) return;
    mover(1, false);
  }, PASO_MS);

  function pedirTodasLasCapturas() {
    cargaTodas = true;
    items.forEach((it) => { if (it.img) it.img.loading = 'eager'; });
  }

  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entradas) => { visible = entradas[entradas.length - 1].isIntersecting; }, { threshold: 0.15 }).observe(arco);
    // Las capturas fuera de la curva no están a la vista, así que el navegador no las pediría hasta verlas aparecer:
    // se piden todas cuando el arco se acerca a la pantalla.
    const cerca = new IntersectionObserver((entradas, obs) => {
      if (entradas.some((x) => x.isIntersecting)) { pedirTodasLasCapturas(); obs.disconnect(); }
    }, { rootMargin: '900px 0px' });
    cerca.observe(arco);
  } else {
    visible = true;
    pedirTodasLasCapturas();
  }

  /* ---------- Tamaño ---------- */

  function reacomodar() {
    sinAnimar(() => {
      if (!medir()) return;
      dibujarGuia();
      actualizar(false);
    });
    requestAnimationFrame(ajustarFoco);
  }
  if ('ResizeObserver' in window) {
    let anchoPrevio = 0;
    let altoPrevio = 0;
    new ResizeObserver(() => {
      if (arco.clientWidth === anchoPrevio && arco.clientHeight === altoPrevio) return;
      anchoPrevio = arco.clientWidth;
      altoPrevio = arco.clientHeight;
      reacomodar();
    }).observe(arco);
  } else {
    window.addEventListener('resize', reacomodar);
  }
  ANCHO.addEventListener('change', reacomodar);

  /* ---------- Tarjetas que llegan del panel (/api/cards) ---------- */

  const sinBarra = (ruta) => String(ruta || '').replace(/^\/+/, '');
  const firma = (lista_) => JSON.stringify(lista_.map((x) => [x.nombre, x.link, x.imagen, x.lugar, x.historia.join('\n')]));

  function normalizar(c) {
    return {
      nombre: c.title.trim(),
      link: enlaceValido(c.link),
      imagen: sinBarra(c.image),
      lugar: String(c.place || c.description || '').trim(),
      historia: String(c.story || '').split(/\n+/).map((t) => t.trim()).filter(Boolean),
    };
  }

  function crearLi(n) {
    const li = el('li', 'arco-item');
    const card = document.createElement('a');
    card.className = 'arco-card';
    if (n.link) { card.href = n.link; card.setAttribute('data-portfolio', ''); }
    const img = document.createElement('img');
    img.src = '/' + n.imagen;
    img.alt = 'Captura de la web de ' + n.nombre;
    img.loading = cargaTodas ? 'eager' : 'lazy';
    const cap = el('span', 'arco-cap');
    cap.append(el('b', '', n.nombre));
    if (n.lugar) cap.append(el('small', '', n.lugar));
    card.append(img, cap);
    li.append(card);
    if (n.historia.length) {
      const detalle = el('details', 'arco-historia');
      detalle.append(el('summary', '', 'Leer su historia'));
      n.historia.forEach((t) => detalle.append(el('p', '', t)));
      li.append(detalle);
    }
    return li;
  }

  /**
   * Reemplaza las tarjetas del arco por las que guardó el panel. Si son las mismas que ya se ven no toca nada.
   * @param {Array<{title: string, link?: string, image: string, description?: string, place?: string, story?: string}>} cards
   */
  function setCards(cards) {
    if (!Array.isArray(cards)) return;
    const nuevas = cards
      .filter((c) => c && typeof c.title === 'string' && c.title.trim() && typeof c.image === 'string' && c.image)
      .map(normalizar);
    if (!nuevas.length) return;
    const actuales = items.map((it) => ({
      nombre: it.nombre,
      link: it.link,
      imagen: it.img ? sinBarra(it.img.getAttribute('src')) : '',
      lugar: it.lugar,
      historia: it.historia,
    }));
    if (firma(nuevas) === firma(actuales)) return;

    const enlaceActivo = items[activo] ? items[activo].link : '';
    sinAnimar(() => {
      lista.replaceChildren(...nuevas.map(crearLi));
      construirItems();
      const i = enlaceActivo ? items.findIndex((it) => it.link === enlaceActivo) : -1;
      pos = i >= 0 ? i : 0;
      abierto = false;
      if (medir()) { dibujarGuia(); actualizar(false); }
    });
  }

  window.PortfolioArco = { setCards };

  /* ---------- Arranque ---------- */

  construirItems();
  reacomodar();
  document.documentElement.classList.add('js');
  document.documentElement.setAttribute('data-arco-listo', '');
})();
