'use strict';
// Retour sur « Charly test » : en anglais, toucher la pastille « Motorhome area » écrivait « Aire de camping-car »
// dans le champ. Le champ, la liste Mes spots et la fiche montrent maintenant le nom traduit ; la valeur
// enregistrée reste le français (reconnue par SpotTypes, Dormir et Eau), et un nom traduit tapé y revient aussi.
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
    const page = await browser.newPage({ viewport: { width: 390, height: 800 }, locale: 'en-GB' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page, { lang: null });
    await page.addInitScript(() => {
      localStorage.setItem('charly-welcome-done', 'true');
      localStorage.setItem('charly-reduce-motion', 'true');
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => typeof SPOTS === 'object' && CharlyI18n.lang === 'en');
    await page.evaluate(() => SPOTS.splice(0, SPOTS.length));

    // 1. La pastille écrit le nom anglais ; l'enregistrement garde le français.
    await page.locator('#manageSpots').click();
    await page.locator('#spotAdd').click();
    await page.locator('#spotCoordsBox summary').click();
    await page.locator('#spotLat').fill('39.79617');
    await page.locator('#spotLon').fill('-0.14072');
    await page.locator('#spotName').fill('Aire Moncofa');
    await page.locator('.add-chip', { hasText: 'Motorhome area' }).click();
    assert.equal(await page.locator('#spotCategory').inputValue(), 'Motorhome area');
    assert.equal(await page.locator('.add-chip', { hasText: 'Motorhome area' }).getAttribute('aria-pressed'), 'true');
    const options = await page.$$eval('#categorySuggestions option', o => o.map(e => e.value));
    assert.ok(options.includes('Motorhome area') && !options.includes('Aire de camping-car'), options.join(', '));
    await page.locator('#spotForm button[type=submit]').click();
    await page.waitForFunction(() => !document.getElementById('spotEditor')?.open);
    assert.equal(await page.evaluate(() => SPOTS[0].category), 'Aire de camping-car');
    assert.equal(await page.evaluate(() => SpotTypes.of(SPOTS[0]).key), 'aire');

    // 2. La liste Mes spots et le filtre montrent le nom anglais.
    await page.waitForFunction(() => document.getElementById('spotManager')?.open);
    assert.match(await page.locator('#spotList').innerText(), /Motorhome area/);
    assert.doesNotMatch(await page.locator('#spotList').innerText(), /Aire de camping-car/);
    assert.match(
      await page.$eval('#spotCategoryFilter', s => [...s.options].map(o => o.textContent).join(' | ')),
      /🚐 Motorhome area/
    );

    // 3. Réouvert : le champ montre l'anglais, la pastille est allumée. Un nom anglais tapé à la main y revient.
    await page
      .locator('#spotList button[aria-label^="Edit"]')
      .first()
      .evaluate(b => b.click());
    assert.equal(await page.locator('#spotCategory').inputValue(), 'Motorhome area');
    await page.locator('#spotCategory').fill('car park');
    assert.equal(await page.locator('.add-chip', { hasText: 'Car park' }).getAttribute('aria-pressed'), 'true');
    await page.locator('#spotForm button[type=submit]').click();
    await page.waitForFunction(() => !document.getElementById('spotEditor')?.open);
    assert.equal(await page.evaluate(() => SPOTS[0].category), 'Parking');

    // 4. Une catégorie libre reste telle quelle.
    await page
      .locator('#spotList button[aria-label^="Edit"]')
      .first()
      .evaluate(b => b.click());
    await page.locator('#spotCategory').fill('Friends');
    await page.locator('#spotForm button[type=submit]').click();
    await page.waitForFunction(() => !document.getElementById('spotEditor')?.open);
    assert.equal(await page.evaluate(() => SPOTS[0].category), 'Friends');

    assert.deepEqual(errors, []);
    console.log('Catégorie de spot dans la langue de l’appli, valeur française enregistrée OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
