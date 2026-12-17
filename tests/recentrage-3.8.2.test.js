'use strict';
// 3.8.2 : toucher un spot recentre la carte même si elle charge encore (réseau lent, tuiles en route).
// MapLibre répond isStyleLoaded() === false tant qu'une source charge : la caméra ne doit pas en dépendre.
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
    const page = await browser.newPage({ viewport: { width: 390, height: 820 } }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.route('https://lent.test/**', () => {}); // ne répond jamais : la carte reste « en chargement »
    await page.addInitScript(() => localStorage.setItem('charly-reduce-motion', 'true'));
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.isStyleLoaded());
    await page.evaluate(() => map.addSource('lent', { type: 'geojson', data: 'https://lent.test/x.geojson' }));
    await page.waitForFunction(() => !map.isStyleLoaded());
    const before = await page.evaluate(() => map.getCenter().toArray());
    await page.evaluate(() => selectSpot(SPOTS.findIndex(s => Math.abs(s.lat - map.getCenter().lat) > 0.05)));
    await page.waitForFunction(
      b => Math.abs(map.getCenter().lat - b[1]) + Math.abs(map.getCenter().lng - b[0]) > 0.01,
      before,
      { timeout: 5000 }
    );
    assert.deepEqual(errors, []);
    console.log('Recentrage sur un spot pendant le chargement de la carte OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
