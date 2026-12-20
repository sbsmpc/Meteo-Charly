'use strict';
// Réseau simulé commun aux tests d'interface : Open-Meteo, Wikipédia, Postpass, et un fond OpenFreeMap minimal
// (un aplat, sans tuiles) qui se charge tout de suite ; tout le reste est bloqué. Avec le fond bloqué, l'app
// passait en carte simplifiée puis retentait le fond à un moment imprévisible : tests aléatoires sur la CI.
// Le repli et le retour du fond ont leurs propres tests (offline-restore, ux-3.3).
const STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'test-background', type: 'background', paint: { 'background-color': '#e2edf5' } }]
};
const fs = require('node:fs'),
  path = require('node:path');
const fx = f => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', f)));
function forecast(u, offset, now) {
  const start = new Date(now || Date.now());
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 1);
  const pad = n => String(n).padStart(2, '0');
  const time = Array.from({ length: 192 }, (_, i) => {
    const d = new Date(start.getTime() + i * 3600e3);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':00';
  });
  const lat = +u.searchParams.get('latitude').split(',')[0];
  const value = (k, t, i) =>
    k === 'temperature_2m' || k === 'apparent_temperature'
      ? 8 + (i % 24) / 2 + (lat % 1) * 4
      : k === 'weather_code'
        ? [0, 1, 2, 3, 61, 80][i % 6]
        : k === 'wind_direction_10m'
          ? (i * 37) % 360
          : k === 'wind_gusts_10m'
            ? 20 + (i % 9) * 6
            : k === 'precipitation'
              ? i % 7 === 0
                ? 1.2
                : 0
              : (i * 13) % 100;
  const hourly = { time };
  for (const k of u.searchParams.get('hourly').split(',')) hourly[k] = time.map((t, i) => value(k, t, i));
  const days = [...new Set(time.map(t => t.slice(0, 10)))],
    daily = { time: days };
  for (const k of (u.searchParams.get('daily') || '').split(',').filter(Boolean))
    daily[k] = days.map((x, i) =>
      k === 'sunrise'
        ? x + 'T08:10'
        : k === 'sunset'
          ? x + 'T17:45'
          : k === 'sunshine_duration'
            ? 18000 + i * 1800
            : 9 + i
    );
  const one = { utc_offset_seconds: offset, hourly, daily },
    n = u.searchParams.get('latitude').split(',').length;
  return n === 1 ? one : Array.from({ length: n }, () => one);
}
async function mockNetwork(page, { offset = 3600, now, intro = false, loc = false, lang = 'fr' } = {}) {
  // #81 : les tests vérifient les textes français, quelle que soit la langue du navigateur de test.
  // lang: null laisse l'app choisir (test des traductions).
  if (lang)
    await page.addInitScript(l => {
      if (!localStorage.getItem('charly-lang')) localStorage.setItem('charly-lang', JSON.stringify(l));
    }, lang);
  // 4.0.2 : l'accueil illustré de Bouger est réputé déjà vu, sauf dans le test qui le vérifie.
  if (!intro) await page.addInitScript(() => localStorage.setItem('charly-move-intro-seen', 'true'));
  // 4.2 (#51) : de même pour l'écran de localisation du premier lancement.
  if (!loc) await page.addInitScript(() => localStorage.setItem('charly-loc-intro-done', 'true'));
  await page.route('**/*', r => {
    const u = new URL(r.request().url()),
      cors = { 'access-control-allow-origin': '*' };
    if (u.hostname === '127.0.0.1') return r.continue();
    if (u.hostname.endsWith('.wikipedia.org')) return r.fulfill({ headers: cors, json: fx('figueras-wikipedia.json') });
    if (u.hostname === 'postpass.geofabrik.de') return r.fulfill({ headers: cors, json: fx('figueras-water.json') });
    if (u.hostname === 'geocoding-api.open-meteo.com')
      return r.fulfill({
        headers: cors,
        json: {
          results: [{ name: 'Narbonne', latitude: 43.18, longitude: 3.0, admin1: 'Occitanie', country: 'France' }]
        }
      });
    if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/'))
      return r.fulfill({ headers: cors, json: STYLE });
    if (u.hostname === 'api.open-meteo.com') return r.fulfill({ headers: cors, json: forecast(u, offset, now) });
    return r.abort();
  });
}
// Les tests chargent toujours les spots fictifs (fixtures/demo-spots.js), jamais destinations.js :
// ce fichier contient les spots personnels de la version privée et une liste vide dans la version publique.
const DEMO_SPOTS = path.join(__dirname, 'fixtures', 'demo-spots.js');
function asset(root, url) {
  const u = url === '/' ? '/index.html' : url.split('?')[0];
  if (u === '/destinations.js') return DEMO_SPOTS;
  const p = path.resolve(root, '.' + u);
  return p.startsWith(root + path.sep) ? p : null;
}
function serve(root) {
  const http = require('node:http');
  const server = http.createServer((req, res) => {
    const p = asset(root, req.url);
    if (!p || !fs.existsSync(p)) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.setHeader(
      'Content-Type',
      p.endsWith('.js')
        ? 'application/javascript'
        : p.endsWith('.css')
          ? 'text/css'
          : p.endsWith('.svg')
            ? 'image/svg+xml'
            : p.endsWith('.png')
              ? 'image/png'
              : p.endsWith('.jpg')
                ? 'image/jpeg'
                : 'text/html'
    );
    fs.createReadStream(p).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}
const launchArgs = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
// Glisser verticalement un élément. Une attente fixe suivie d'une mesure échouait au hasard sur la CI, plus lente :
// le panneau bougeait encore (animation, contenu affiché tard) et l'appui tombait à côté. On attend donc que
// l'élément soit immobile sur deux images ET réellement sous le pointeur, juste avant d'appuyer ; sinon on réessaie.
async function drag(locator, dy, { x, steps = 6 } = {}) {
  const page = locator.page();
  let last = '';
  for (let attempt = 0; attempt < 20; attempt++) {
    await locator.waitFor({ state: 'visible' });
    const at = await locator.evaluate(
      (el, x) =>
        new Promise(done => {
          const box = () => el.getBoundingClientRect();
          const a = box();
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              const b = box(),
                px = b.left + (x ?? b.width / 2),
                py = b.top + b.height / 2,
                hit = document.elementFromPoint(px, py);
              done({
                still: a.top === b.top && a.left === b.left && a.height === b.height,
                under: !!hit && (hit === el || el.contains(hit)),
                what: hit ? hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '') + '.' + hit.classList : 'rien',
                px,
                py
              });
            })
          );
        }),
      x
    );
    last = at.still ? 'recouvert par ' + at.what : 'encore en mouvement';
    if (!at.still || !at.under) {
      await page.waitForTimeout(150);
      continue;
    }
    // Le panneau peut encore bouger entre la vérification et l'appui (contenu qui apparaît) : on note ce que
    // l'appui a vraiment touché, et on recommence le geste s'il est tombé à côté.
    await locator.evaluate(el =>
      document.addEventListener('pointerdown', e => (window.dragHit = el === e.target || el.contains(e.target)), {
        capture: true,
        once: true
      })
    );
    await page.mouse.move(at.px, at.py);
    await page.mouse.down();
    await page.mouse.move(at.px, at.py + dy, { steps });
    await page.mouse.up();
    if (await page.evaluate(() => window.dragHit)) return;
    last = "l'appui est tombé à côté";
    await page.waitForTimeout(150);
  }
  throw new Error("drag : impossible de saisir l'élément (" + last + ')');
}
module.exports = { mockNetwork, serve, launchArgs, fx, asset, drag, DEMO_SPOTS, STYLE };
