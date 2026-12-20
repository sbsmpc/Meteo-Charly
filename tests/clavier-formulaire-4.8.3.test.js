'use strict';
// 4.8.3 : clavier fermé par le bouton retour d'Android (le champ garde le focus) → la barre du bas revient ;
// spot enregistré sans nom ni coordonnées → message visible (la WebView n'affiche pas les bulles « required »).
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');
(async () => {
  const server = await serve(root);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    args: launchArgs
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => typeof SPOTS === 'object' && SPOTS.length > 0);
    const nav = () => page.evaluate(() => getComputedStyle(document.querySelector('.bottom-nav')).visibility);

    /* ---------- Clavier ---------- */
    // Focus rendu au champ sans clavier (fermeture de Mes spots sur Android) : barre et panneaux restent.
    await page.locator('#query').focus();
    assert.equal(await nav(), 'visible');
    await page.setViewportSize({ width: 390, height: 480 }); // clavier ouvert (adjustResize)
    await page.waitForTimeout(250); // un événement resize par étape, comme l'animation du clavier
    assert.equal(await nav(), 'hidden');
    await page.setViewportSize({ width: 390, height: 800 }); // clavier fermé, focus resté sur le champ
    await page.waitForFunction(() => document.activeElement?.id !== 'query');
    assert.equal(await nav(), 'visible');
    assert.equal(await page.locator('#results').isVisible(), false);

    /* ---------- Formulaire vide ---------- */
    await page.locator('#manageSpots').click();
    await page.locator('#spotAdd').click();
    await page.locator('#spotForm button[type=submit]').click();
    assert.match(await page.locator('#spotError').innerText(), /Renseigne un nom et des coordonnées valides/);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'spotName');
    for (const id of ['spotName', 'spotLat', 'spotLon'])
      assert.equal(await page.locator('#' + id).getAttribute('aria-invalid'), 'true', id);
    await page.locator('#spotName').fill('Test');
    await page.locator('#spotForm button[type=submit]').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'spotLat');
    assert.equal(await page.locator('#spotName').getAttribute('aria-invalid'), null);
    await page.locator('#spotLat').fill('42.1');
    await page.locator('#spotLon').fill('2.1');
    await page.locator('#spotForm button[type=submit]').click();
    await page.waitForFunction(() => !document.getElementById('spotEditor')?.open);
    assert.equal(await page.evaluate(() => SPOTS.some(s => s.name === 'Test')), true);
    assert.deepEqual(errors, []);
    console.log('OK clavier et formulaire 4.8.3');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
