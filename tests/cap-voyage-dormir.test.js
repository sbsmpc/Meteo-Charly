'use strict';
// #26 : cap du voyage dans Dormir. Une trace qui descend vers le sud fait passer devant le lieu au sud, même un
// peu plus loin ; la note de la nuit ne change pas ; la puce coupe le cap ; « À propos » efface la trace.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

const site = (name, lat, lon, tags) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: { osm_type: 'N', osm_id: Math.round(lat * 1e5 + lon * 1e3), tags: { name, ...tags } }
});
// Départ 43,30 / 3,20 : une aire 12 km au nord, une autre 20 km au sud, mêmes équipements.
const OSM = {
  type: 'FeatureCollection',
  features: [
    site('Aire du Nord', 43.408, 3.2, { tourism: 'caravan_site', fee: 'no' }),
    site('Aire du Sud', 43.12, 3.2, { tourism: 'caravan_site', fee: 'no' })
  ]
};

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({
        viewport: { width: 390, height: 820 },
        timezoneId: 'Europe/Paris',
        geolocation: { latitude: 43.3, longitude: 3.2 },
        permissions: ['geolocation']
      }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.route('**/public-spots.json', r =>
      r.fulfill({ json: { version: 1, generated: '2026-12-18', rows: [] } })
    );
    await page.route('https://postpass.geofabrik.de/**', r =>
      r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: OSM })
    );
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3.2, 43.3], z: 9 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      if (!sessionStorage.getItem('seeded')) {
        sessionStorage.setItem('seeded', '1');
        const D = 864e5,
          now = Date.now();
        // Lyon → Valence → ici : cap au sud.
        localStorage.setItem(
          'charly-trail',
          JSON.stringify([
            { lat: 45.76, lon: 4.84, t: now - 3 * D, kind: 'gps' },
            { lat: 44.93, lon: 4.89, t: now - 2 * D, kind: 'gps' },
            { lat: 43.3, lon: 3.2, t: now - 3600e3, kind: 'gps' }
          ])
        );
      }
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.evaluate(() => SPOTS.splice(0, SPOTS.length));
    // « Me localiser » : la position sert de départ, rejoint la trace et autorise les relectures discrètes.
    await page.click('#locate');
    await page.waitForFunction(() => selected?.kind === 'me');
    assert.equal(await page.evaluate(() => store.get('charly-geo-ok')), true);
    assert.equal(await page.evaluate(() => CharlyHeading.trail().length), 3, 'même lieu : point remplacé');
    const names = () => page.$$eval('.night-card .night-title strong', els => els.map(e => e.textContent));
    const scores = () => page.$$eval('.night-card .night-score b', els => els.map(e => +e.textContent));
    const ready = () =>
      page.waitForFunction(() => document.querySelectorAll('.night-card').length === 2, null, { timeout: 20000 });

    await page.evaluate(() => $('nightOpen').click());
    await ready();
    assert.equal(await page.isVisible('#nightHeading'), true, 'puce du cap');
    assert.match(await page.innerText('#nightHeading'), /^🧭 Cap sud/);
    assert.equal(await page.getAttribute('#nightHeading', 'aria-pressed'), 'true');
    assert.deepEqual(await names(), ['Aire du Sud', 'Aire du Nord'], 'devant d’abord');
    const withCap = await scores();
    assert.ok(withCap[0] <= withCap[1], 'la note de la nuit ne bouge pas : ' + withCap);
    assert.equal(await page.innerText('.night-card:nth-child(1) .night-side'), 'dans ton sens');
    assert.equal(await page.innerText('.night-card:nth-child(2) .night-side'), 'en arrière');

    // La puce coupe le cap : le plus proche reprend la tête.
    await page.click('#nightHeading');
    await ready();
    assert.equal(await page.getAttribute('#nightHeading', 'aria-pressed'), 'false');
    assert.deepEqual(await names(), ['Aire du Nord', 'Aire du Sud']);
    assert.equal(await page.locator('.night-side').count(), 0);
    assert.deepEqual((await scores()).slice().sort(), withCap.slice().sort(), 'mêmes notes');
    await page.click('#nightHeading');
    await ready();
    assert.deepEqual(await names(), ['Aire du Sud', 'Aire du Nord']);

    // « Y aller » ajoute la destination à la trace.
    await page.evaluate(() => {
      window.CharlyBridge = { navigate() {} };
    });
    await page.locator('.night-card:nth-child(1) button', { hasText: 'Y aller' }).click();
    assert.equal(await page.evaluate(() => CharlyHeading.trail().at(-1).kind), 'goal');

    // À propos : la trace se voit et s'efface ; sans trace, plus de puce.
    await page.evaluate(() => Charly.night.close());
    await page.evaluate(() => openAbout());
    assert.match(await page.innerText('.about-trail'), /Trajet récent : 4 positions.*cap sud/);
    await page.click('.about-clear');
    assert.equal(await page.innerText('.about-trail'), 'Trajet récent effacé');
    assert.deepEqual(await page.evaluate(() => CharlyHeading.trail()), []);
    await page.evaluate(() => $('about').close());
    await page.evaluate(() => $('nightOpen').click());
    await ready();
    assert.equal(await page.isVisible('#nightHeading'), false);
    assert.deepEqual(await names(), ['Aire du Nord', 'Aire du Sud']);

    assert.deepEqual(errors, []);
    console.log('Cap du voyage dans Dormir (#26) : OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
