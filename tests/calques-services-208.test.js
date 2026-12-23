'use strict';
// #208 : depuis la 4.0, le menu Calques n'ouvrait plus les calques de services (barre des univers masquée).
// Une rangée « Services » y remet Points d'eau et Aires & vidange ; on en revient par une pastille météo.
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
      for (const k of ['charly-welcome-done', 'charly-reduce-motion', 'charly-wx-intro-seen', 'charly-move-intro-seen'])
        localStorage.setItem(k, 'true');
      localStorage.setItem('charly-view', JSON.stringify({ c: [3.88, 43.6], z: 10 }));
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.map && map.getStyle() && Charly.openLayers);
    await page.evaluate(() => Charly.openLayers());
    await page.waitForFunction(() => document.getElementById('layerDialog')?.open);

    const services = page.locator('#layerServices .layer-dot');
    assert.deepEqual(await services.allInnerTexts(), ['🚰\nPoints d’eau', '🚐\nAires']);
    assert.equal(await page.locator('#layerDialog .layer-group').innerText(), 'SERVICES');

    // Aires : le calque s'applique, la pastille s'allume, l'aperçu le décrit sans valeur météo.
    await services.nth(1).click();
    assert.equal(await page.evaluate(() => Charly.layerMode), 'aires');
    assert.equal(await services.nth(1).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#layerChoices [aria-pressed="true"]').count(), 0);
    assert.equal(await page.locator('#layerPreviewPills > *').count(), 0);
    assert.match(await page.locator('#layerPreviewCaption').innerText(), /^🚐 Aires & vidange · /);
    await page.locator('#layerDone').click();
    await page.waitForFunction(() => document.body.classList.contains('water-mode'));
    await page.waitForFunction(() => document.querySelectorAll('.aires-pin, .group-pin').length > 0);
    assert.match(await page.locator('#airesSummary').innerText(), /lieux/);

    // Points d'eau, puis retour à la météo par la même fenêtre.
    await page.evaluate(() => Charly.openLayers());
    await services.nth(0).click();
    assert.equal(await page.evaluate(() => Charly.layerMode), 'waterpoints');
    await page.locator('#layerChoices .layer-dot[data-mode="weather"]').click();
    assert.equal(await page.evaluate(() => Charly.layerMode), 'weather');
    assert.equal(await page.evaluate(() => document.body.classList.contains('water-mode')), false);
    assert.ok((await page.locator('#layerPreviewPills > *').count()) > 0, 'aperçu météo revenu');

    assert.deepEqual(errors, []);
    console.log('Calques de services (#208) : Points d’eau, Aires, retour à la météo OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exit(1);
  }
})();
