'use strict';
// Outils communs aux vidéos de démonstration (tests/visual/demo-*.js) :
// - fond de carte de démo (terres Natural Earth en GeoJSON, ex. paquet npm @geo-maps/countries-land-10m) à la place
//   d'OpenFreeMap, inaccessible hors téléphone, et villes de la région (le fond de démo n'a pas d'étiquettes) ;
// - météo simulée réaliste : tramontane, mistral, brise de mer, front pluvieux qui traverse le Sud-Ouest ;
// - horloge de la page pilotée image par image : vidéo à 25 i/s exacts en haute définition, quelle que soit la
//   vitesse de la machine (le rendu logiciel de Chromium ne suivrait pas une capture en temps réel).
// Rien n'est enregistré dans l'application.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  fs = require('node:fs'),
  path = require('node:path');
const { serve, launchArgs } = require('../mock-network');
const root = path.join(__dirname, '../../app/src/main/assets');

/* ---------- Météo simulée ---------- */
const pad = n => String(n).padStart(2, '0');
function wx(lat, lon, hod) {
  const g = (x, y, cx, cy, sx, sy) => Math.exp(-((x - cx) ** 2) / sx - (y - cy) ** 2 / sy);
  const day = Math.max(0, Math.sin((Math.PI * (hod - 7)) / 14)),
    vec = [];
  const add = (from, speed, w) =>
    vec.push([
      Math.sin(((from + 180) * Math.PI) / 180) * speed * w,
      -Math.cos(((from + 180) * Math.PI) / 180) * speed * w,
      w
    ]);
  // Tramontane : couloir Carcassonne → golfe du Lion, qui forcit dans la journée.
  const t = g(lon - (lat - 43.3) * -1.6, lat, 2.6, 43, 0.8, 1.2) + g(lon, lat, 4, 42.3, 1.6, 0.6);
  add(318, 22 + 30 * day, 1.6 * Math.min(1, t));
  // Mistral : vallée du Rhône.
  add(352, 38 + 10 * day, 1.4 * g(lon, lat, 4.8, 44.3, 0.25, 2));
  // Brise de mer l'après-midi sur la côte provençale.
  add(150, 6 + 12 * day, lat < 43.6 && lon > 4.6 ? 0.8 : 0.02);
  // Fond : léger flux d'ouest-sud-ouest.
  add(245, 9, 0.25);
  // Espagne intérieure : faible flux d'est.
  add(100, 8, lat < 42 && lon < 2 ? 0.9 : 0.03);
  // Atlantique : flux d'ouest soutenu avec le front.
  add(262, 30, lon < 0 ? 1 : 0.04);
  let u = 0,
    v = 0,
    sw = 0;
  for (const [a, b, w] of vec) {
    u += a;
    v += b;
    sw += w;
  }
  u /= sw;
  v /= sw;
  const speed = Math.hypot(u, v),
    from = ((Math.atan2(-u, v) * 180) / Math.PI + 360) % 360;
  // Front pluvieux : bande qui avance d'ouest en est sur le Sud-Ouest.
  const front = -3.2 + hod * 0.3,
    inFront = lat > 42.9 && lon > front - 1.1 && lon < front + 0.5,
    ahead = lat > 42.6 && lon >= front + 0.5 && lon < front + 2;
  const rain = inFront ? 1 + 2.5 * g(lon, lat, front - 0.3, 43.9, 0.5, 1.5) : 0,
    cloud = inFront ? 96 : ahead ? 70 : lat < 42.3 ? 10 : 18;
  const temp = 3 + 9 * day + (lon > 2.8 && lat < 43.6 ? 3 : 0) + (lat < 42 ? 4 : 0);
  return { speed, from, rain, cloud, temp };
}
function forecast(u, NOW) {
  const lats = u.searchParams.get('latitude').split(',').map(Number),
    lons = u.searchParams.get('longitude').split(',').map(Number);
  const start = new Date(NOW);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 1);
  const time = Array.from({ length: 192 }, (_, i) => {
    const d = new Date(start.getTime() + i * 3600e3);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':00';
  });
  const days = [...new Set(time.map(t => t.slice(0, 10)))];
  const one = (lat, lon) => {
    const w = time.map((_, i) => wx(lat, lon, i % 24));
    const hourly = {
      time,
      temperature_2m: w.map(x => +x.temp.toFixed(1)),
      apparent_temperature: w.map(x => +(x.temp - x.speed / 12).toFixed(1)),
      weather_code: w.map(x => (x.rain > 0.2 ? 61 : x.cloud > 80 ? 3 : x.cloud > 50 ? 2 : 0)),
      wind_speed_10m: w.map(x => Math.round(x.speed)),
      wind_gusts_10m: w.map(x => Math.round(x.speed * 1.45)),
      precipitation_probability: w.map(x => (x.rain > 0 ? 90 : 5)),
      precipitation: w.map(x => +x.rain.toFixed(1)),
      wind_direction_10m: w.map(x => Math.round(x.from)),
      cloud_cover: w.map(x => x.cloud)
    };
    const daily = {
      time: days,
      sunrise: days.map(d => d + 'T08:10'),
      sunset: days.map(d => d + 'T17:05'),
      sunshine_duration: days.map(() => 21000),
      shortwave_radiation_sum: days.map(() => 7)
    };
    return { utc_offset_seconds: 3600, hourly, daily };
  };
  const list = lats.map((la, i) => one(la, lons[i]));
  return list.length === 1 ? list[0] : list;
}
const CITIES = [
  ['Toulouse', 43.6, 1.44],
  ['Montpellier', 43.61, 3.88],
  ['Marseille', 43.3, 5.37],
  ['Perpignan', 42.7, 2.9],
  ['Barcelone', 41.39, 2.17],
  ['Nîmes', 43.84, 4.36],
  ['Carcassonne', 43.21, 2.35],
  ['Narbonne', 43.18, 3.0],
  ['Gérone', 41.98, 2.82],
  ['Pau', 43.3, -0.37],
  ['Avignon', 43.95, 4.81],
  ['Toulon', 43.12, 5.93],
  ['Andorre', 42.51, 1.52],
  ['Lleida', 41.62, 0.62],
  ['Tarragone', 41.12, 1.25],
  ['Saragosse', 41.65, -0.89],
  ['Bordeaux', 44.84, -0.58],
  ['Agen', 44.2, 0.62],
  ['Albi', 43.93, 2.15],
  ['Rodez', 44.35, 2.57],
  ['Millau', 44.1, 3.08],
  ['Valence', 44.93, 4.89],
  ['Foix', 42.96, 1.61],
  ['Tarbes', 43.23, 0.08],
  ['Huesca', 42.14, -0.41],
  ['Béziers', 43.34, 3.21],
  ['Sète', 43.4, 3.7],
  ['Arles', 43.68, 4.63],
  ['Mende', 44.52, 3.5],
  ['Montauban', 44.02, 1.35],
  ['Figueras', 42.27, 2.96],
  ['Palma', 39.57, 2.65],
  ['Minorque', 39.95, 4.1],
  ['Ajaccio', 41.93, 8.74],
  ['Lyon', 45.76, 4.84],
  ['Clermont', 45.78, 3.08],
  ['Biarritz', 43.48, -1.56],
  ['Valence (Esp.)', 39.47, -0.38],
  ['Nice', 43.7, 7.27],
  ['Gap', 44.56, 6.08]
];
const STYLE = {
  version: 8,
  sources: { land: { type: 'geojson', data: 'https://demo.local/land.geojson', tolerance: 0.6 } },
  layers: [
    { id: 'sea', type: 'background', paint: { 'background-color': '#aad3ea' } },
    { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': '#f2eee4' } },
    { id: 'border', type: 'line', source: 'land', paint: { 'line-color': '#c7b9a3', 'line-width': 0.8 } }
  ]
};

async function startDemo({ land, out, now, view, geolocation, routes = {} }) {
  fs.mkdirSync(out, { recursive: true });
  const server = await serve(root),
    browser = await chromium.launch({ args: launchArgs });
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    timezoneId: 'Europe/Paris',
    ...(geolocation ? { geolocation, permissions: ['geolocation'] } : {})
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('JS :', e.message));
  await page.clock.install({ time: now });
  await page.route('**/*', r => {
    const u = new URL(r.request().url()),
      cors = { 'access-control-allow-origin': '*' };
    if (u.hostname === '127.0.0.1') return r.continue();
    if (routes[u.hostname]) return r.fulfill({ headers: cors, json: routes[u.hostname](u) });
    if (u.hostname === 'demo.local') return r.fulfill({ headers: cors, path: land, contentType: 'application/json' });
    if (u.hostname === 'tiles.openfreemap.org') return r.fulfill({ headers: cors, json: STYLE });
    if (u.hostname === 'api.open-meteo.com') return r.fulfill({ headers: cors, json: forecast(u, now) });
    return r.abort();
  });
  await page.addInitScript(view => {
    localStorage.setItem('charly-show-spots', 'false');
    localStorage.setItem('charly-view', JSON.stringify(view));
    window.CharlyBridge = { configureAlerts() {}, appearance() {}, copy: () => true, navigate() {}, haptic() {} };
  }, view);
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  await page.waitForFunction(() => window.map && map.loaded(), null, { timeout: 60000 });
  await page.evaluate(cities => {
    window.findCities = () => {
      const w = map.getContainer().clientWidth,
        h = map.getContainer().clientHeight,
        pts = [],
        out = [];
      for (const [name, lat, lon] of cities) {
        const p = map.project([lon, lat]);
        if (p.x < 30 || p.x > w - 30 || p.y < 150 || p.y > h - 330) continue;
        if (pts.some(q => Math.abs(q.x - p.x) < 84 && Math.abs(q.y - p.y) < 42)) continue;
        pts.push(p);
        out.push({ name, lat, lon, kind: 'city', rank: out.length });
      }
      return out;
    };
    schedule();
  }, CITIES);
  await page.waitForFunction(() => document.querySelectorAll('.maplibregl-marker').length > 1, null, {
    timeout: 30000
  });
  await page.addStyleTag({ content: '#status{visibility:hidden}' });
  const setHour = h =>
    page.evaluate(h => {
      const el = document.getElementById('hour');
      el.value = h;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, h);
  const frames = path.join(out, 'images');
  let n = 0,
    recording = false;
  const run = async seconds => {
    if (!recording) {
      recording = true;
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
      fs.rmSync(frames, { recursive: true, force: true });
      fs.mkdirSync(frames);
    }
    for (let i = 0; i < Math.round(seconds * 25); i++) {
      await page.clock.runFor(40);
      await page.screenshot({ path: path.join(frames, String(n++).padStart(4, '0') + '.png') });
    }
  };
  const still = name =>
    fs.copyFileSync(path.join(frames, String(n - 1).padStart(4, '0') + '.png'), path.join(out, name + '.png'));
  async function finish(video) {
    await page.close();
    await ctx.close();
    require('node:child_process').execFileSync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-framerate',
      '25',
      '-i',
      path.join(frames, '%04d.png'),
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '20',
      '-movflags',
      '+faststart',
      path.join(out, video)
    ]);
    fs.rmSync(frames, { recursive: true, force: true });
    await browser.close();
    server.close();
  }
  return { page, setHour, run, still, finish };
}
module.exports = { startDemo, wx, CITIES };
