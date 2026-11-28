'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bcrypt = require('bcryptjs');

const { createApp } = require('../server');
const { createVideoStore, youtubeId } = require('../lib/videos');

const silent = { info() {}, warn() {}, error() {} };
const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `plexiweb-${name}-`));
const NEW_ID = 'dQw4w9WgXcQ';
const link = (id) => `https://youtube.com/shorts/${id}`;

// YouTube de mentira: oEmbed (existe / no existe) y miniaturas disponibles por video.
function fakeYouTube({ missing = [], thumbs = {} } = {}) {
  const state = { down: false, calls: 0 };
  state.fetch = async (url) => {
    state.calls += 1;
    if (state.down) throw new TypeError('fetch failed');
    const u = new URL(url);
    if (u.hostname === 'www.youtube.com') {
      const id = new URL(u.searchParams.get('url')).searchParams.get('v');
      if (missing.includes(id)) return new Response('Bad Request', { status: 400 });
      return Response.json({ title: `Título de ${id}` });
    }
    const [, id, name] = u.pathname.match(/^\/vi\/([\w-]{11})\/(\w+)\.jpg$/);
    const available = thumbs[id] ?? ['oardefault', 'maxresdefault', 'hqdefault'];
    return new Response(null, { status: available.includes(name) ? 200 : 404 });
  };
  return state;
}
const makeStore = (options) => {
  const yt = fakeYouTube(options);
  const dataDir = tmp('videos');
  return { yt, dataDir, store: createVideoStore({ dataDir, fetchImpl: yt.fetch }) };
};

// ---------------------------------------------------------------- link de YouTube

test('youtubeId: acepta las formas habituales de link, con o sin parámetros', () => {
  for (const value of [
    'https://youtube.com/shorts/T3S-uIDGdZY?si=1Eq5rSKPHUhh7Fhe',
    'https://www.youtube.com/shorts/T3S-uIDGdZY',
    'https://m.youtube.com/shorts/T3S-uIDGdZY/',
    '  youtube.com/shorts/T3S-uIDGdZY  ',
    'https://youtu.be/T3S-uIDGdZY?si=abc',
    'https://www.youtube.com/watch?v=T3S-uIDGdZY&t=10s',
    'https://www.youtube.com/embed/T3S-uIDGdZY',
    'https://www.youtube.com/live/T3S-uIDGdZY',
  ]) {
    assert.equal(youtubeId(value), 'T3S-uIDGdZY', value);
  }
});

test('youtubeId: rechaza otros sitios, otros protocolos y links sin video', () => {
  for (const value of [
    '', '   ', undefined, 42, 'T3S-uIDGdZY',
    'https://vimeo.com/123456',
    'https://youtube.com.evil.com/shorts/T3S-uIDGdZY',
    'https://evil.com/shorts/T3S-uIDGdZY',
    'javascript:alert(1)',
    'ftp://youtube.com/shorts/T3S-uIDGdZY',
    'https://youtube.com/shorts/corto',
    'https://youtube.com/shorts/T3S-uIDGdZYdemasiado',
    'https://www.youtube.com/@marianosirena',
    'https://www.youtube.com/playlist?list=PL123',
  ]) {
    assert.equal(youtubeId(value), null, String(value));
  }
});

// ---------------------------------------------------------------- store

test('semilla: sin ediciones el panel ve los videos de la web y la landing recibe custom:false', () => {
  const { store } = makeStore();
  const view = store.view();
  assert.equal(view.custom, false);
  assert.deepEqual(store.publicView(), { custom: false });

  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
  const inPage = [...html.matchAll(/data-video="([\w-]{11})"[\s\S]*?i\.ytimg\.com\/vi\/\1\/(\w+)\.jpg/g)].map((m) => [m[1], m[2]]);
  assert.equal(inPage.length, 7);
  assert.deepEqual(view.videos.map((v) => [v.youtubeId, v.thumb]), inPage, 'la semilla tiene que coincidir con index.html');
  assert.ok(view.videos.every((v) => /^v_[a-z0-9]{4,20}$/.test(v.id) && v.title));
});

test('create: con título vacío usa el de YouTube y la landing pasa a recibir la lista', async () => {
  const { store } = makeStore();
  const video = await store.create({ link: `${link(NEW_ID)}?si=abc`, title: '   ' });
  assert.match(video.id, /^v_[a-f0-9]{10}$/);
  assert.deepEqual({ ...video, id: '' }, { id: '', youtubeId: NEW_ID, title: `Título de ${NEW_ID}`, thumb: 'oardefault' });
  const pub = store.publicView();
  assert.equal(pub.custom, true);
  assert.equal(pub.videos.length, 8);
  assert.deepEqual(pub.videos.at(-1), video);
});

test('create: respeta el título escrito y limita su largo', async () => {
  const { store } = makeStore();
  assert.equal((await store.create({ link: link(NEW_ID), title: '  Mi   título ' })).title, 'Mi título');
  await assert.rejects(store.create({ link: link('bbbbbbbbbbb'), title: 'x'.repeat(101) }), (e) => e.status === 400 && e.field === 'Título');
});

test('create: elige la miniatura que el video tenga', async () => {
  const { store } = makeStore({ thumbs: { aaaaaaaaaa1: ['maxresdefault', 'hqdefault'], aaaaaaaaaa2: ['hqdefault'] } });
  assert.equal((await store.create({ link: link('aaaaaaaaaa1') })).thumb, 'maxresdefault');
  assert.equal((await store.create({ link: link('aaaaaaaaaa2') })).thumb, 'hqdefault');
});

test('create rechaza: link inválido, video no disponible, repetido y YouTube caído (sin guardar nada)', async () => {
  const { store, yt } = makeStore({ missing: ['nnnnnnnnnnn'] });
  const bad = (input, status, pattern) => assert.rejects(store.create(input), (e) => e.status === status && e.field === 'link' && pattern.test(e.message));
  await bad({ link: 'https://vimeo.com/1' }, 400, /YouTube/);
  await bad({ link: link('nnnnnnnnnnn') }, 400, /no existe|insertar/);
  await bad({ link: link('T3S-uIDGdZY') }, 400, /ya está/);
  yt.down = true;
  await bad({ link: link(NEW_ID) }, 503, /YouTube/);
  await assert.rejects(store.create(null), (e) => e.status === 400);
  assert.deepEqual(store.publicView(), { custom: false });
});

test('update: cambiar solo el título no depende de YouTube; cambiar el link vuelve a comprobar', async () => {
  const { store, yt } = makeStore({ missing: ['nnnnnnnnnnn'], thumbs: { [NEW_ID]: ['hqdefault'] } });
  const created = await store.create({ link: link('aaaaaaaaaa1') });

  yt.down = true;
  const renamed = await store.update(created.id, { link: link('aaaaaaaaaa1'), title: 'Otro nombre' });
  assert.deepEqual(renamed, { ...created, title: 'Otro nombre' });
  yt.down = false;

  const moved = await store.update(created.id, { link: link(NEW_ID), title: '' });
  assert.deepEqual(moved, { id: created.id, youtubeId: NEW_ID, title: `Título de ${NEW_ID}`, thumb: 'hqdefault' });

  await assert.rejects(store.update(created.id, { link: link('nnnnnnnnnnn') }), (e) => e.status === 400);
  await assert.rejects(store.update(created.id, { link: link('T3S-uIDGdZY') }), (e) => e.status === 400 && /ya está/.test(e.message));
  await assert.rejects(store.update('v_noexiste1', { link: link('bbbbbbbbbbb') }), (e) => e.status === 404);
  assert.equal(store.view().videos.find((v) => v.id === created.id).youtubeId, NEW_ID);
});

test('remove: 404 si ya no existe; sin videos la landing recibe una lista vacía (no vuelve al HTML)', async () => {
  const { store } = makeStore();
  for (const video of store.view().videos) await store.remove(video.id);
  assert.deepEqual(store.publicView(), { custom: true, videos: [] });
  await assert.rejects(store.remove('v_noexiste1'), (e) => e.status === 404);
});

test('reorder: guarda el nuevo orden, la landing lo recibe y rechaza listas incompletas, repetidas o ajenas', async () => {
  const { store } = makeStore();
  const ids = store.view().videos.map((v) => v.id);
  const reversed = [...ids].reverse();
  await store.reorder(reversed);
  assert.deepEqual(store.publicView().videos.map((v) => v.id), reversed);
  await assert.rejects(store.reorder(reversed.slice(1)), (e) => e.status === 409);
  await assert.rejects(store.reorder([...reversed.slice(1), reversed[1]]), (e) => e.status === 409);
  await assert.rejects(store.reorder([...reversed.slice(1), 'v_ajeno0001']), (e) => e.status === 409);
  await assert.rejects(store.reorder('no-es-lista'), (e) => e.status === 400);
  await assert.rejects(store.reorder(['../x']), (e) => e.status === 400);
  assert.deepEqual(store.view().videos.map((v) => v.id), reversed, 'un orden rechazado no cambia nada');
});

test('máximo de 30 videos y las altas simultáneas no se pisan', async () => {
  const { store } = makeStore();
  const ids = Array.from({ length: 23 }, (_, i) => `video${String(i).padStart(6, '0')}`);
  await Promise.all(ids.map((id) => store.create({ link: link(id) })));
  assert.equal(store.view().videos.length, 30);
  await assert.rejects(store.create({ link: link(NEW_ID) }), (e) => e.status === 400 && /máximo/.test(e.message));
});

test('videos.json roto: falla en vez de pisarlo con la semilla', () => {
  const { store, dataDir } = makeStore();
  fs.writeFileSync(path.join(dataDir, 'videos.json'), '{ esto no es json');
  assert.throws(() => store.view());
  assert.throws(() => store.publicView());
});

// ---------------------------------------------------------------- rutas

let server;
let base;
let token;
let dir;
const send = (url, { method = 'GET', json, auth = true } = {}) => {
  const headers = {};
  if (auth && token) headers.Authorization = `Bearer ${token}`;
  if (json !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(base + url, { method, headers, body: json !== undefined ? JSON.stringify(json) : undefined });
};

before(async () => {
  dir = tmp('videos-routes');
  const app = createApp({
    env: { ADMIN_USER: 'uziel', ADMIN_PASSWORD_HASH: bcrypt.hashSync('clave-de-prueba', 4), JWT_SECRET: 'secreto-de-prueba' },
    dataDir: dir,
    logger: silent,
    fetchImpl: fakeYouTube({ missing: ['nnnnnnnnnnn'] }).fetch,
  });
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  const res = await send('/api/login', { method: 'POST', json: { usuario: 'uziel', password: 'clave-de-prueba' }, auth: false });
  token = (await res.json()).token;
});

after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('GET /api/videos es público y dice custom:false hasta la primera edición', async () => {
  const res = await send('/api/videos', { auth: false });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), { custom: false });
});

test('todas las rutas de videos del panel exigen sesión', async () => {
  for (const [method, url] of [['GET', '/api/admin/videos'], ['POST', '/api/admin/videos'], ['PUT', '/api/admin/videos/v_x'], ['DELETE', '/api/admin/videos/v_x'], ['PUT', '/api/admin/videos-order']]) {
    const res = await send(url, { method, json: method === 'POST' || method === 'PUT' ? {} : undefined, auth: false });
    assert.equal(res.status, 401, `${method} ${url}`);
  }
});

test('flujo completo por HTTP: crear, editar, verlo en la landing y borrar', async () => {
  const res = await send('/api/admin/videos', { method: 'POST', json: { link: link(NEW_ID) } });
  assert.equal(res.status, 201);
  const created = await res.json();

  const edited = await send(`/api/admin/videos/${created.id}`, { method: 'PUT', json: { link: link(NEW_ID), title: 'Editado' } });
  assert.equal((await edited.json()).title, 'Editado');

  const pub = await (await send('/api/videos', { auth: false })).json();
  assert.equal(pub.custom, true);
  assert.equal(pub.videos.at(-1).title, 'Editado');

  const ids = pub.videos.map((v) => v.id);
  const moved = [ids.at(-1), ...ids.slice(0, -1)];
  assert.equal((await send('/api/admin/videos-order', { method: 'PUT', json: { ids: moved } })).status, 200);
  assert.equal((await (await send('/api/videos', { auth: false })).json()).videos[0].id, created.id);
  assert.equal((await send('/api/admin/videos-order', { method: 'PUT', json: { ids: moved.slice(1) } })).status, 409);

  assert.equal((await send(`/api/admin/videos/${created.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await send(`/api/admin/videos/${created.id}`, { method: 'DELETE' })).status, 404);
  assert.equal((await (await send('/api/admin/videos')).json()).videos.length, 7);
});

test('los errores llegan como JSON con el campo y un mensaje legible', async () => {
  const res = await send('/api/admin/videos', { method: 'POST', json: { link: link('nnnnnnnnnnn') } });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.code, 'dato_invalido');
  assert.equal(body.field, 'link');
  assert.match(body.error, /video/);
});
