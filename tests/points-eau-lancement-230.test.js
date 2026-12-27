'use strict';
// #230 : Points d'eau cochés, au lancement : les points viennent des tuiles, qui arrivent après le premier calcul.
// Ils doivent apparaître dès que les tuiles sont là, sans toucher la carte (et la case reste cochée).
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
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.addInitScript(() => {
      for (const k of ['charly-welcome-done', 'charly-loc-intro-done', 'charly-wx-intro-seen', 'charly-reduce-motion'])
        localStorage.setItem(k, 'true');
      localStorage.setItem('charly-second-intro-seen', 'true');
      localStorage.setItem('charly-map-water', 'true');
      localStorage.setItem('charly-map-aires', 'false');
      localStorage.setItem('charly-view', JSON.stringify({ c: [3.88, 43.61], z: 14 }));
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.loaded() && map.getSource('charly-places'));
    const shown = () =>
      page.evaluate(
        () => map.getSource('charly-places')._data.features.filter(f => /^water:/.test(f.properties.id)).length
      );
    // Les tuiles « arrivent » : trois robinets dans la vue, puis la source vectorielle signale la fin du chargement.
    const before = await page.evaluate(() => {
      const c = map.getCenter(),
        poi = (dx, sub) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [c.lng + dx, c.lat] },
          properties: { class: 'drinking_water', subclass: sub, name: 'Robinet ' + dx }
        });
      // Le style de test n'a pas de tuiles : une source vectorielle vide, comme celle d'OpenFreeMap.
      if (!map.getSource('test-vector'))
        map.addSource('test-vector', { type: 'vector', tiles: ['http://127.0.0.1:9/{z}/{x}/{y}.pbf'] });
      const vector = 'test-vector';
      window.__vector = vector;
      const real = map.querySourceFeatures.bind(map);
      map.querySourceFeatures = (id, o) =>
        id === vector && o?.sourceLayer === 'poi' && window.__tiles
          ? [poi(0.001, 'drinking_water'), poi(0.002, 'water_point'), poi(-0.001, 'drinking_water')]
          : real(id, o);
      return map.getSource('charly-places')._data.features.length;
    });
    assert.equal(before, 0, 'rien avant les tuiles');
    assert.ok(await page.evaluate(() => !!window.__vector), 'une source vectorielle');
    await page.evaluate(() => {
      window.__tiles = true;
      map.fire('sourcedata', { sourceId: window.__vector, isSourceLoaded: true, sourceDataType: 'content' });
    });
    await page.waitForFunction(
      () => map.getSource('charly-places')._data.features.filter(f => /^water:/.test(f.properties.id)).length === 3,
      null,
      { timeout: 3000 }
    );
    assert.equal(await shown(), 3, 'les points d’eau, sans toucher la carte');
    // La case reste cochée.
    await page.evaluate(() => Charly.openLayers());
    assert.equal(await page.getAttribute('.layer-switch[data-switch="water"]', 'aria-checked'), 'true');
    assert.deepEqual(errors, []);
    console.log('✓ #230 points d’eau au lancement : affichés dès que les tuiles arrivent');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
