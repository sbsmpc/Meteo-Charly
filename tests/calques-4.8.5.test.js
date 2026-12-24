'use strict';
// #144 : écran Calques « aperçu d'abord ». Huit pastilles ; un toucher applique le calque sans fermer ;
// l'aperçu montre le lieu choisi avec la vraie étiquette de la carte, ou un exemple sans lieu.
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
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.map && map.getStyle());
    const caption = () => page.locator('#layerPreviewCaption').innerText(),
      pills = async () =>
        (await page.locator('#layerPreviewPills .wx').allInnerTexts()).map(t => t.replace(/\s+/g, ''));

    // Sans lieu choisi : trois villes d'exemple, signalées comme telles.
    await page.locator('#layersFab').click();
    assert.equal(await page.locator('.layer-dot').count(), 6, '#208 : six critères météo');
    assert.equal(await page.locator('.layer-dot[aria-pressed=true]').getAttribute('data-mode'), 'weather');
    assert.match(await caption(), /exemple$/);
    assert.equal((await pills()).length, 3);
    await page.locator('[data-mode=rain]').click();
    assert.equal(await page.evaluate(() => $('layerDialog').open), true, 'un toucher ne ferme pas');
    assert.equal(await page.evaluate(() => Charly.layerMode), 'rain', 'calque appliqué tout de suite');
    assert.match(await page.locator('#layerLegend').innerText(), /Pluie/);
    assert.deepEqual(
      (await pills()).map(t => t.replace(/\s+/g, ' ')),
      ['💧10%Collioure', '💧40%Banyuls', '💧70%Céret'].map(t => t)
    );
    await page.locator('#layerDone').click();
    assert.equal(await page.evaluate(() => $('layerDialog').open), false);

    // Lieu choisi : sa vraie étiquette, sans « exemple ».
    await page.evaluate(() => selectPlace({ name: 'Lisboa', lat: 38.72, lon: -9.14, kind: 'search' }, { fly: false }));
    await page.waitForFunction(() => cached.size > 0);
    await page.locator('#layersFab').click();
    await page.locator('[data-mode=wind]').click();
    assert.doesNotMatch(await caption(), /exemple/);
    const [wind] = await pills();
    assert.match(wind, /^↑\d+Lisboa$/);
    const label = await page.evaluate(
      () => document.querySelector('.wx:not(#layerPreviewPills .wx) .wx-temp')?.textContent
    );
    assert.equal(wind.replace(/^↑|Lisboa$/g, ''), label, 'même valeur que la pastille de la carte');
    assert.equal(await page.evaluate(() => charlyBack()), true);
    assert.equal(await page.evaluate(() => $('layerDialog').open), false, 'retour Android ferme');
    assert.deepEqual(errors, []);
    console.log('Calques 4.8.5 : pastilles, aperçu réel ou exemple, choix sans fermer OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
