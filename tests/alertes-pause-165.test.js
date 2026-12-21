'use strict';
// #165 : alertes en pause. Dans Plus, seule la tuile Alertes est grisée (« Bientôt disponible ») et n'ouvre rien ;
// les raccourcis vers les alertes sont masqués ; la tâche Android de ceux qui les avaient activées est coupée.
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
    await page.addInitScript(() => {
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-welcome-done', 'true');
      localStorage.setItem('charly-loc-intro-done', 'true');
      // Alertes activées en 4.8.5, avec un favori : la pause doit les couper côté Android.
      localStorage.setItem('charly-alerts', JSON.stringify({ enabled: true }));
      localStorage.setItem(
        'charly-spots-v1',
        JSON.stringify([{ id: 'p', name: 'Plage', country: 'France', favorite: true, lat: 43.1, lon: 3.1 }])
      );
      window.bridgeLog = [];
      window.CharlyBridge = { configureAlerts: (c, ask) => window.bridgeLog.push([JSON.parse(c), ask]) };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => typeof map !== 'undefined' && map.getStyle());

    const sent = await page.evaluate(() => window.bridgeLog);
    assert(sent.length > 0, 'configuration envoyée à Android');
    for (const [c, ask] of sent) {
      assert.equal(c.enabled, false, 'tâche Android coupée');
      assert.deepEqual(c.places, []);
      assert.equal(ask, false, 'aucune demande de permission');
    }

    // Plus : tuile Alertes grisée, les autres intactes.
    await page.locator('#menuOpen').click();
    assert.equal(await page.locator('#travelOpen small').innerText(), 'Bientôt disponible');
    assert.match(await page.getAttribute('#travelOpen', 'class'), /tile-soon/);
    for (const id of ['vehicleOpen', 'solarOpen', 'helpOpen', 'settingsOpen'])
      assert.equal(await page.getAttribute('#' + id, 'aria-disabled'), null, id);
    await page.locator('#travelOpen').click({ force: true });
    assert.equal(await page.evaluate(() => $('travelDialog').open), false);
    await page.locator('#settingsOpen').click();
    assert(await page.evaluate(() => $('settingsDialog').open), 'les autres tuiles marchent');
    await page.evaluate(() => $('settingsDialog').close());
    await page.evaluate(() => $('menuDialog').close());

    // Raccourcis masqués : menu ⋯ de Mes spots, « Surveiller la météo » d'un spot.
    await page.evaluate(() => $('manageSpots').click());
    await page.locator('#spotMore').click();
    assert.equal(await page.locator('#spotTravel').isVisible(), false);
    assert.equal(await page.locator('#spotExport').isVisible(), true);
    await page.evaluate(() => $('spotManager').close());
    await page.evaluate(() => Charly.spotContext('p'));
    await page.waitForFunction(() => $('contextDialog').open);
    const actions = await page.locator('#contextDialog').innerText();
    assert.doesNotMatch(actions, /Surveiller la météo/);
    assert.match(actions, /Modifier/);

    assert.deepEqual(errors, []);
    console.log('OK — #165 : alertes en pause, seule la tuile Alertes inactive, tâche Android coupée');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
