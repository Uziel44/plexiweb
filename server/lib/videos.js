'use strict';

// Videos del carrusel de Shorts de la landing (sección #videos). Se guardan en data/videos.json (escritura
// atómica, una a la vez). Mientras nadie edite nada, videos.json no existe y se muestran los de
// seed-videos.json (los mismos que trae el HTML de la web). La web los muestra en el orden de la lista, que se
// cambia desde el panel. Antes de guardar se consulta a YouTube: que el video exista y se pueda insertar.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { AdminError, cleanText } = require('./cards');

const MAX_VIDEOS = 30;
const TITLE_MAX = 100; // el máximo de un título en YouTube
const LINK_MAX = 300;
const TIMEOUT_MS = 6000;
const YOUTUBE_ID = /^[\w-]{11}$/;
const VIDEO_ID = /^v_[a-z0-9]{4,20}$/;

const invalid = (message, field) => new AdminError(400, 'dato_invalido', message, field);
const unreachable = () => new AdminError(503, 'youtube_no_responde', 'No pudimos consultar a YouTube. Pruebe de nuevo en un momento.', 'link');
const notFound = () => new AdminError(404, 'no_encontrado', 'Ese video ya no existe. Actualizamos la lista.');
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Id del video a partir del link que se pega en el panel (shorts, youtu.be, watch?v=, embed, live). null si no es uno.
function youtubeId(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || text.length > LINK_MAX) return null;
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  const host = url.hostname.replace(/^(?:www|m)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  let id = null;
  if (host === 'youtu.be') [id] = parts;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (['shorts', 'embed', 'live'].includes(parts[0])) id = parts[1];
    else if (parts[0] === 'watch') id = url.searchParams.get('v');
  }
  return typeof id === 'string' && YOUTUBE_ID.test(id) ? id : null;
}

function createVideoStore({ dataDir, seedPath = path.join(__dirname, 'seed-videos.json'), fetchImpl = fetch }) {
  const file = path.join(dataDir, 'videos.json');

  // Una escritura a la vez: leer-modificar-escribir sin pisarse si llegan dos pedidos juntos.
  let chain = Promise.resolve();
  const locked = (task) => {
    const run = chain.then(task);
    chain = run.catch(() => {});
    return run;
  };

  const readSeed = () => JSON.parse(fs.readFileSync(seedPath, 'utf8')).videos;
  // null = nadie editó todavía. Si videos.json existe pero está roto, falla (no se pisa con la semilla).
  const readStored = () => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')).videos;
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  };
  const write = (videos) => {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify({ videos }, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const mutate = (fn) =>
    locked(() => {
      const after = fn([...(readStored() ?? readSeed())]);
      write(after.videos);
      return after.result;
    });

  // Título según YouTube (oEmbed). Falla si el video no existe, es privado o no permite insertarse.
  async function lookupTitle(id) {
    const watch = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
    let res;
    try {
      res = await fetchImpl(`https://www.youtube.com/oembed?format=json&url=${watch}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.ok) return String((await res.json()).title ?? '');
    } catch {
      throw unreachable();
    }
    if ([400, 401, 403, 404].includes(res.status)) {
      throw invalid('Link: ese video no existe, es privado o su dueño no permite insertarlo en otras webs.', 'link');
    }
    throw unreachable();
  }

  // No todos los videos tienen miniatura vertical (oardefault): se guarda la mejor que exista.
  async function pickThumb(id) {
    for (const name of ['oardefault', 'maxresdefault']) {
      try {
        const res = await fetchImpl(`https://i.ytimg.com/vi/${id}/${name}.jpg`, { method: 'HEAD', signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (res.ok) return name;
      } catch {
        break;
      }
    }
    return 'hqdefault'; // la tienen todos
  }

  // Datos a guardar a partir de lo que manda el panel. `previous` = el video que se está editando.
  async function resolve(input, previous) {
    if (!isObject(input)) throw invalid('Faltan los datos del video.');
    const id = youtubeId(input.link);
    if (!id) throw invalid('Link: pegue el link de un video de YouTube (ej: https://youtube.com/shorts/…).', 'link');
    const title = cleanText(input.title, 'Título', TITLE_MAX);
    // Cambiar solo el título no necesita volver a preguntarle a YouTube.
    if (previous?.youtubeId === id && title) return { youtubeId: id, title, thumb: previous.thumb };
    const original = await lookupTitle(id);
    return {
      youtubeId: id,
      title: title || original.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX) || 'Video de YouTube',
      thumb: await pickThumb(id),
    };
  }

  const checkRepeated = (videos, id, ownId) => {
    if (videos.some((video) => video.youtubeId === id && video.id !== ownId)) throw invalid('Link: ese video ya está en la lista.', 'link');
  };

  // Para el panel: siempre hay lista (semilla si nadie editó). `custom` dice si ya se editó alguna vez.
  const view = () => {
    const stored = readStored();
    return { custom: stored !== null, videos: stored ?? readSeed() };
  };

  return {
    view,

    // Para la landing: solo manda los videos si se editaron; si no, la web deja su HTML tal cual.
    publicView() {
      const stored = readStored();
      return stored === null ? { custom: false } : { custom: true, videos: stored };
    },

    async create(input) {
      const data = await resolve(input); // la consulta a YouTube va fuera de la fila de escrituras
      return mutate((videos) => {
        if (videos.length >= MAX_VIDEOS) throw invalid(`Ya hay ${MAX_VIDEOS} videos, que es el máximo. Elimine alguno para sumar otro.`);
        checkRepeated(videos, data.youtubeId);
        const video = { id: `v_${crypto.randomBytes(5).toString('hex')}`, ...data };
        return { videos: [...videos, video], result: video };
      });
    },

    async update(id, input) {
      const previous = view().videos.find((video) => video.id === id);
      if (!previous) throw notFound();
      const data = await resolve(input, previous);
      return mutate((videos) => {
        const index = videos.findIndex((video) => video.id === id);
        if (index === -1) throw notFound();
        checkRepeated(videos, data.youtubeId, id);
        videos[index] = { id, ...data };
        return { videos, result: videos[index] };
      });
    },

    remove: (id) =>
      mutate((videos) => {
        const index = videos.findIndex((video) => video.id === id);
        if (index === -1) throw notFound();
        videos.splice(index, 1);
        return { videos, result: undefined };
      }),

    // `ids` tiene que ser exactamente los videos actuales, en el nuevo orden.
    reorder: (ids) =>
      mutate((videos) => {
        if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !VIDEO_ID.test(id))) {
          throw invalid('Orden inválido.');
        }
        const byId = new Map(videos.map((video) => [video.id, video]));
        if (ids.length !== videos.length || new Set(ids).size !== ids.length || ids.some((id) => !byId.has(id))) {
          throw new AdminError(409, 'lista_desactualizada', 'La lista cambió mientras la editaba. La actualizamos: pruebe de nuevo.');
        }
        return { videos: ids.map((id) => byId.get(id)), result: undefined };
      }),
  };
}

module.exports = { createVideoStore, youtubeId };
