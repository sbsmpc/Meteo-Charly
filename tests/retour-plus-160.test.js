'use strict';
// #160 : Réglages, Mon véhicule, Mon solaire et Alertes s'ouvrent par-dessus Plus, comme l'Aide :
// les fermer (✕ ou retour Android) ramène à Plus, dont les résumés se mettent à jour.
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
    await page.addInitScript(() => localStorage.setItem('charly-alerts-preview', 'true')); // #165 : en pause dans l'app
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.map && map.getStyle());
    const isOpen = id => page.evaluate(id => $(id).open, id);

    for (const [tile, dlg, close] of [
      ['settingsOpen', 'settingsDialog', 'settingsClose'],
      ['vehicleOpen', 'vehicleDialog', 'vehicleClose'],
      ['solarOpen', 'solarDialog', 'solarClose'],
      ['travelOpen', 'travelDialog', 'travelClose']
    ]) {
      await page.evaluate(() => $('menuOpen').click());
      await page.locator('#' + tile).click();
      assert.equal(await isOpen(dlg), true, dlg + ' ouvert');
      // ✕ : retour à Plus.
      await page.locator('#' + close).click();
      assert.equal(await isOpen(dlg), false);
      assert.equal(await isOpen('menuDialog'), true, dlg + ' ✕ → Plus');
      // Retour Android : d'abord l'écran, puis Plus.
      await page.locator('#' + tile).click();
      assert.equal(await page.evaluate(() => window.charlyBack()), true);
      assert.equal(await isOpen(dlg), false);
      assert.equal(await isOpen('menuDialog'), true, dlg + ' retour → Plus');
      assert.equal(await page.evaluate(() => window.charlyBack()), true);
      assert.equal(await isOpen('menuDialog'), false, 'second retour : Plus se ferme');
    }

    // Le résumé de la carte Mon véhicule suit le réglage, sans rouvrir Plus.
    await page.evaluate(() => $('menuOpen').click());
    await page.locator('#vehicleOpen').click();
    await page.locator('#vehicleHeight').fill('2.9');
    await page.locator('#vehicleClose').click();
    // L'événement « close » d'une fenêtre arrive juste après : on l'attend.
    await page.waitForFunction(() => /2,9/.test($('vehicleSummary').textContent));

    // Mon solaire ouvert hors de Plus (⚙ de la carte solaire) : le fermer ne fait pas apparaître Plus.
    await page.locator('#menuClose').click();
    await page.evaluate(() => $('solarOpen').click());
    await page.locator('#solarClose').click();
    assert.equal(await isOpen('menuDialog'), false);
    assert.deepEqual(errors, []);
    console.log('#160 : retour à Plus OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
