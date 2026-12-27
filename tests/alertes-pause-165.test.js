'use strict';
// #165 : alertes en pause. Dans Plus, seule la tuile Alertes est masquée (les autres ne changent pas) ; tout ce qui
// mène aux alertes est masqué aussi ; la tâche Android de ceux qui les avaient activées est coupée.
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

    // Plus : tuile Alertes masquée, les autres intactes et actives ; l'Aide prend la largeur libérée.
    await page.evaluate(() => $('menuOpen').click());
    assert.equal(await page.locator('#travelOpen').isVisible(), false);
    for (const id of ['vehicleOpen', 'solarOpen', 'helpOpen', 'settingsOpen'])
      assert.equal(await page.locator('#' + id).isVisible(), true, id);
    assert.equal(await page.locator('#helpOpen').evaluate(e => getComputedStyle(e).gridColumnStart), '1');
    assert.doesNotMatch(await page.locator('#menuDialog').innerText(), /alerte/i);
    assert.doesNotMatch(await page.getAttribute('.nav-more', 'aria-label'), /alerte/i);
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
    console.log('OK — #165 : alertes en pause, tout masqué, tâche Android coupée');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
