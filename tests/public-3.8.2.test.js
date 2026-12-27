'use strict';
// 3.8.2 : version publique — premier lancement sans spot : accueil, premier spot, explorer d'abord, « Bouger ? » vide.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');
const shots = process.env.CHARLY_SHOTS;

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(new Date('2026-07-14T10:00:00+02:00'));
    await mockNetwork(page, { offset: 7200, now: new Date('2026-07-14T10:00:00+02:00') });
    // Version publique : destinations.js est la liste vide.
    await page.route('**/destinations.js', r =>
      r.fulfill({ contentType: 'application/javascript', body: 'const destinations = [];' })
    );
    await page.addInitScript(() => {
      localStorage.setItem('charly-move-aires', 'false'); // #187 : ce test porte sur tes spots seuls
      localStorage.setItem('charly-reduce-motion', 'true');
      window.CharlyBridge = { configureAlerts() {}, appearance() {} };
    });
    const load = async () => {
      await page.goto('http://127.0.0.1:' + server.address().port);
      await page.waitForFunction(() => window.map && map.getStyle());
    };
    await load();
    assert.equal(await page.evaluate(() => SPOTS.length), 0);
    assert.equal(await page.locator('#welcome').isVisible(), true, 'accueil au premier lancement');
    if (shots) await page.screenshot({ path: shots + '/accueil.png' });

    // « Ajouter mon premier spot » ouvre l'éditeur ; l'accueil ne revient plus.
    await page.locator('#welcomeAdd').click();
    assert.equal(await page.locator('#welcome').isVisible(), false);
    assert.equal(await page.locator('#spotEditor').isVisible(), true);
    await page.locator('#spotName').fill('Mon premier spot');
    await page.evaluate(() => ($('spotCoordsBox').open = true)); // #142 : coordonnées repliées
    await page.locator('#spotLat').fill('43.5');
    await page.locator('#spotLon').fill('3.5');
    await page.locator('#spotForm button[type=submit]').click();
    await page.waitForFunction(() => SPOTS.length === 1);
    await load();
    assert.equal(await page.locator('#welcome').isVisible(), false, 'pas d’accueil avec un spot');

    // Liste vidée, accueil déjà vu : rien ne revient ; « Mes spots » explique quoi faire.
    await page.evaluate(() => {
      localStorage.setItem('charly-spots-v1', '[]');
    });
    await load();
    assert.equal(await page.locator('#welcome').isVisible(), false);
    await page.evaluate(() => $('manageSpots').click());
    assert.match(await page.locator('#spotList').innerText(), /Ta liste est vide/);
    await page.locator('#spotClose').click();

    // Premier lancement neuf : « Explorer d'abord » ferme l'accueil pour de bon ; retour Android aussi.
    await page.evaluate(() => localStorage.clear());
    await load();
    assert.equal(await page.locator('#welcome').isVisible(), true);
    assert.equal(await page.evaluate(() => window.charlyBack()), true);
    assert.equal(await page.locator('#welcome').isVisible(), false);
    await load();
    assert.equal(await page.locator('#welcome').isVisible(), false);

    // « Bouger ? » sans aucun spot : il le dit.
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => !document.querySelector('#moveVerdict').hidden, null, { timeout: 30000 });
    assert.match(await page.locator('.move-sentence').innerText(), /pas encore de spot/);
    assert.deepEqual(errors, []);
    console.log('Version publique : accueil, premier spot, explorer d’abord, liste vide, Bouger ? vide OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  if (failed) process.exit(1);
})();
