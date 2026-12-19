'use strict';
// #50 : carte allégée. Une seule pastille météo, sur le lieu choisi (ville, spot ou point touché) ;
// « Météo sur toutes les villes » reste une option du menu.
process.env.TZ = 'Europe/Paris';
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
    const page = await (await browser.newContext({ viewport: { width: 390, height: 820 } })).newPage(),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.addInitScript(() => {
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem(
        'charly-spots-v1',
        JSON.stringify([{ id: 's1', name: 'Lac', country: 'France', lat: 43.36, lon: 3.6, category: 'Nature' }])
      );
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle && map.getStyle() && map.loaded());
    const pills = () => page.locator('.wx').count();

    // Rien de choisi : aucune pastille, une invitation à toucher la carte.
    await page.evaluate(() => draw());
    assert.equal(await pills(), 0);
    assert.equal(await page.locator('#count').innerText(), 'Touche une ville, un spot ou un point pour sa météo');
    assert.equal(await page.locator('#allPills').isChecked(), false);

    // Toucher un endroit vide de la carte : météo de ce point, une seule pastille.
    await page.evaluate(() => map.jumpTo({ center: [2, 46.5], zoom: 9 }));
    await page.waitForFunction(() => map.loaded());
    const box = await page.locator('#map').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + 200);
    await page.waitForFunction(() => selected && selected.kind === 'point');
    assert.equal(await page.evaluate(() => selected.name), 'Point sur la carte');
    await page.waitForFunction(() => document.querySelectorAll('.wx').length === 1);
    assert.equal(await page.locator('.wx .wx-name').innerText(), 'Point sur la carte');
    assert.equal(await page.locator('#count').innerText(), 'Touche la carte pour un autre lieu');

    // Un spot choisi : sa pastille seulement (avec l'emoji de son type, #36).
    await page.evaluate(() => selectSpot(0));
    await page.waitForFunction(
      () =>
        document.querySelectorAll('.wx').length === 1 && document.querySelector('.wx .wx-name').textContent === '🌲 Lac'
    );

    // Fiche fermée : plus de pastille.
    await page.evaluate(() => closePlace());
    await page.evaluate(() => draw());
    assert.equal(await pills(), 0);

    // Sur les autres onglets (ici Dormir), toucher la carte ne choisit pas de lieu.
    await page.evaluate(() => (document.body.dataset.tab = 'night'));
    await page.mouse.click(box.x + box.width / 2, box.y + 260);
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => selected), null);
    await page.evaluate(() => (document.body.dataset.tab = 'weather'));

    // Option : toutes les villes, mémorisée.
    await page.evaluate(() => {
      $('allPills').checked = true;
      $('allPills').dispatchEvent(new Event('change'));
    });
    assert.equal(await page.evaluate(() => localStorage.getItem('charly-all-pills')), 'true');
    assert.notEqual(await page.locator('#count').innerText(), 'Touche une ville, un spot ou un point pour sa météo');

    assert.deepEqual(errors, []);
    console.log('Carte allégée (#50) : OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
