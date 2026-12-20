'use strict';
// 2.4 : une application lancée sans réseau retrouve son fond de carte et ses spots quand la connexion revient.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path');
const root = path.resolve(__dirname, '../app/src/main/assets');
const server = http.createServer((req, res) => {
  const p = require('./mock-network').asset(root, req.url) || '';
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
          : 'text/html'
  );
  fs.createReadStream(p).pipe(res);
});
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || undefined,
    headless: true,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 }, locale: 'fr-FR' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let styleRequests = 0,
      weatherVars = null;
    await page.route('**/*', r => {
      const u = new URL(r.request().url());
      if (u.hostname === '127.0.0.1') return r.continue();
      if (u.hostname === 'tiles.openfreemap.org') {
        styleRequests++;
        return r.fulfill({
          json: {
            version: 8,
            sources: {},
            layers: [{ id: 'land', type: 'background', paint: { 'background-color': '#f2efe9' } }]
          }
        });
      }
      if (u.hostname === 'api.open-meteo.com') {
        weatherVars = (u.searchParams.get('hourly') + ',' + u.searchParams.get('daily')).split(',');
        const time = Array.from({ length: 168 }, (_, i) => {
          const d = new Date();
          d.setHours(0, 0, 0, 0);
          d.setHours(i);
          return (
            [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join(
              '-'
            ) +
            'T' +
            String(d.getHours()).padStart(2, '0') +
            ':00'
          );
        });
        const hourly = { time };
        for (const k of u.searchParams.get('hourly').split(',')) hourly[k] = time.map(() => 10);
        const days = [...new Set(time.map(t => t.slice(0, 10)))],
          daily = {
            time: days,
            sunrise: days.map(d => d + 'T08:00'),
            sunset: days.map(d => d + 'T18:00'),
            sunshine_duration: days.map(() => 20000),
            shortwave_radiation_sum: days.map(() => 8)
          };
        const n = u.searchParams.get('latitude').split(',').length,
          one = { hourly, daily };
        return r.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: n === 1 ? one : Array.from({ length: n }, () => one)
        });
      }
      return r.abort();
    });
    await page.addInitScript(() => {
      window.__online = false;
      Object.defineProperty(navigator, 'onLine', { get: () => window.__online });
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => map && map.getSource('charly-spots'), {}, { timeout: 20000 });
    assert.equal(await page.evaluate(() => offlineMap), true, 'démarrage hors ligne : carte simplifiée');
    assert.equal(styleRequests, 0);

    await page.evaluate(() => {
      window.__online = true;
      window.dispatchEvent(new Event('online'));
    });
    await page.waitForFunction(() => !offlineMap, {}, { timeout: 20000 });
    assert.equal(styleRequests, 1, 'le fond OpenFreeMap est redemandé');
    assert(
      await page.evaluate(
        () => !!map.getSource('charly-spots') && !!map.getLayer('charly-dots') && map.getLayer('land')
      ),
      'spots ré-ajoutés sur le vrai fond'
    );
    assert.equal(await page.evaluate(() => map.getLayer('offline-background')), undefined);

    // La météo se remet à jour (en 2.3, aucun appel n'était plus fait jusqu'au redémarrage).
    await page.evaluate(() => selectSpot(0));
    await page.waitForFunction(
      () => document.querySelector('#place').textContent.includes('HEURE PAR HEURE'),
      {},
      { timeout: 20000 }
    );
    assert.equal(weatherVars.length, 13);
    assert(!weatherVars.includes('is_day') && !weatherVars.includes('temperature_2m_max'));
    await page.evaluate(() => setSheetMode('detail')); // 3.7.4 : la fiche s'ouvre en panneau moyen
    assert.match(await page.locator('#place').innerText(), /7 JOURS/);
    assert((await page.locator('.week button').count()) >= 6, 'semaine reconstruite à partir des données horaires');
    assert.deepEqual(errors, []);
    console.log('OK — retour du réseau : fond de carte, spots et prévisions rétablis sans redémarrer');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
