'use strict';
// 3.8.2 : carte encore en chargement (réseau lent, tuiles en route). MapLibre répond isStyleLoaded() === false
// tant qu'une source charge : ni le recentrage sur un spot ni les points de « Où dort-on ce soir ? » ne doivent
// en dépendre.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({
        viewport: { width: 390, height: 820 },
        geolocation: { latitude: 42.262, longitude: 2.958 },
        permissions: ['geolocation']
      }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.route('https://lent.test/**', () => {}); // ne répond jamais : la carte reste « en chargement »
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [2.96, 42.26], z: 9 }));
      localStorage.setItem('charly-reduce-motion', 'true');
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.isStyleLoaded());
    // Le fond (bloqué ici) peut être retenté puis abandonné juste après le démarrage : on attend un style stable.
    await page.waitForFunction(() => {
      try {
        map.addSource('lent', { type: 'geojson', data: 'https://lent.test/x.geojson' });
        return true;
      } catch {
        return false;
      }
    });
    await page.waitForFunction(() => !map.isStyleLoaded());
    const before = await page.evaluate(() => map.getCenter().toArray());
    await page.evaluate(() => selectSpot(SPOTS.findIndex(s => Math.abs(s.lat - map.getCenter().lat) > 0.05)));
    await page.waitForFunction(
      b => Math.abs(map.getCenter().lat - b[1]) + Math.abs(map.getCenter().lng - b[0]) > 0.01,
      before,
      { timeout: 5000 }
    );
    await page.evaluate(() => $('nightOpen').click());
    await page.waitForFunction(() => document.querySelectorAll('.night-card').length >= 1, null, { timeout: 20000 });
    assert.equal(await page.evaluate(() => map.isStyleLoaded()), false, 'la carte charge encore');
    assert.equal(await page.evaluate(() => !!map.getLayer('night-candidates')), true, 'points des candidats affichés');
    assert.deepEqual(errors, []);
    console.log('Carte en chargement : recentrage sur un spot et points « Où dort-on ce soir ? » OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
