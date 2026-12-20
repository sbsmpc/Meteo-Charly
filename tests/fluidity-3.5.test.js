'use strict';
// 3.5 : repères Découvrir / Services réutilisés, aperçu non reconstruit, heure « sur place ».
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path');
const root = path.resolve(__dirname, '../app/src/main/assets'),
  fx = f => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', f)));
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
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  });
  let failed = false;
  try {
    const page = await browser.newPage({
        viewport: { width: 390, height: 800 },
        locale: 'fr-FR',
        timezoneId: 'Europe/Paris'
      }),
      errors = [];
    // 4.2 (#51) : l'écran de localisation du premier lancement est réputé déjà vu.
    await page.addInitScript(() => localStorage.setItem('charly-loc-intro-done', 'true'));
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', r => {
      const u = new URL(r.request().url());
      if (u.hostname === '127.0.0.1') return r.continue();
      if (u.hostname.endsWith('.wikipedia.org'))
        return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: fx('figueras-wikipedia.json') });
      if (u.hostname === 'postpass.geofabrik.de')
        return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: fx('figueras-water.json') });
      // Fond de carte minimal servi tout de suite (comme mockNetwork) : bloqué, l'app passait en carte simplifiée
      // puis rechargeait le fond à un moment imprévisible, ce qui effaçait parfois les repères sur la CI.
      if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/'))
        return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: require('./mock-network').STYLE });
      if (u.hostname !== 'api.open-meteo.com') return r.abort();
      // Lieu à UTC+0 (Portugal en hiver) : créneaux à l'heure UTC, sur 8 jours à partir d'hier.
      const start = new Date();
      start.setUTCHours(0, 0, 0, 0);
      start.setUTCDate(start.getUTCDate() - 1);
      const time = Array.from({ length: 192 }, (_, i) =>
        new Date(start.getTime() + i * 3600e3).toISOString().slice(0, 16)
      );
      const hh = { time };
      for (const k of u.searchParams.get('hourly').split(','))
        hh[k] = time.map(t => (k === 'temperature_2m' ? +t.slice(11, 13) : k === 'weather_code' ? 0 : 20));
      const days = [...new Set(time.map(t => t.slice(0, 10)))],
        dd = { time: days };
      for (const k of (u.searchParams.get('daily') || '').split(',').filter(Boolean))
        dd[k] = days.map(x => (k === 'sunrise' ? x + 'T07:00' : k === 'sunset' ? x + 'T19:00' : 20000));
      const one = { utc_offset_seconds: 0, hourly: hh, daily: dd },
        n = u.searchParams.get('latitude').split(',').length;
      return r.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: n === 1 ? one : Array.from({ length: n }, () => one)
      });
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => map && map.getStyle());

    // Heure « sur place » : 14:00 à Paris = 13:00 au lieu, et la température lue est celle de 13:00.
    await page.evaluate(() => {
      day = 0;
      hour = 14;
      followNow = false;
      syncControls();
      selectPlace({ name: 'Lisboa', lat: 38.72, lon: -9.14, kind: 'search' }, { fly: false });
    });
    await page.waitForFunction(() => document.querySelector('#place .now-when')?.textContent.includes('sur place'));
    assert.match(await page.locator('#place .now-when').innerText(), /14:00 · 13:00 sur place/);
    assert.equal(await page.locator('#place .now-temp').innerText(), '13°');
    await page.evaluate(() => closePlace());

    // Services : les repères survivent aux rendus du curseur horaire.
    await page.evaluate(() => map.jumpTo({ center: [2.956, 42.263], zoom: 13 }));
    await page.evaluate(() => $('waterMode').click());
    // Le panneau Services doit être actif (et la carte au bon zoom) avant « Rechercher » : sinon, sur une CI lente,
    // le clic arrive trop tôt et est ignoré.
    await page.waitForFunction(() => Charly.layerMode === 'waterpoints' && !$('waterSearch').closest('[hidden]'));
    await page.waitForFunction(() => map.getZoom() >= 12 && !map.isMoving());
    await page.locator('#waterSearch').click();
    await page.waitForFunction(() =>
      document.querySelector('#waterSummary').textContent.includes('Recherche détaillée terminée')
    );
    await page.waitForFunction(() => document.querySelectorAll('.water-pin').length > 0);
    const water = await page.evaluate(() => {
      window.__pins = [...document.querySelectorAll('.water-pin')];
      for (let i = 0; i < 24; i++) {
        hour = i;
        draw();
      }
      return {
        n: __pins.length,
        kept: __pins.every(e => e.isConnected),
        now: document.querySelectorAll('.water-pin').length
      };
    });
    assert(water.n > 0);
    assert(water.kept, 'repères Services recréés à chaque rendu');
    assert.equal(water.now, water.n);
    // Le clic d'un repère conservé fonctionne toujours.
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('.water-pin:not(.group-pin)')][0];
      b ? b.click() : document.querySelector('.water-pin').click();
    });
    await page.waitForFunction(() => $('waterDialog').open || map.isMoving() || map.getZoom() > 13);
    if (await page.evaluate(() => $('waterDialog').open))
      assert.match(await page.locator('#waterContent').innerText(), /Potabilité/);
    await page.evaluate(() => {
      if ($('waterDialog').open) $('waterDialog').close();
    });

    // Découvrir : idem.
    await page.evaluate(() => map.jumpTo({ center: [2.96, 42.267], zoom: 13 }));
    await page.evaluate(() => $('activityMode').click());
    await page.waitForFunction(() => document.querySelectorAll('.discovery-pin').length > 0, {}, { timeout: 20000 });
    await page.waitForTimeout(500);
    const disc = await page.evaluate(() => {
      window.__pins = [...document.querySelectorAll('.discovery-pin')];
      for (let i = 0; i < 24; i++) {
        hour = i;
        draw();
      }
      return { n: __pins.length, kept: __pins.every(e => e.isConnected) };
    });
    assert(disc.n > 0);
    assert(disc.kept, 'repères Découvrir recréés à chaque rendu');

    // Aperçu « près du centre » : pas reconstruit quand son contenu ne change pas.
    await page.evaluate(() => $('weatherMode').click());
    await page.evaluate(() => {
      visible = [{ name: 'Lisboa', lat: 38.72, lon: -9.14, kind: 'city', rank: 0 }];
      map.jumpTo({ center: [-9.14, 38.72], zoom: 9 });
      day = 0;
      hour = 14;
      draw();
    });
    const overview = await page.evaluate(() => {
      const panel = $('localOverview'),
        first = panel.firstChild;
      draw();
      draw();
      return { shown: !panel.hidden, same: panel.firstChild === first };
    });
    assert(overview.shown);
    assert(overview.same, 'aperçu reconstruit sans changement');
    assert.deepEqual(errors, []);
    console.log('fluidity-3.5: ok', JSON.stringify({ water, disc }));
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
