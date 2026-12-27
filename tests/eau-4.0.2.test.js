'use strict';
// 4.0.2 : puces de l'onglet Eau — 💧 Eau ou ♻️ Vidange, et « Gratuit ». Gratuit écarte le payant et le prix
// inconnu des aires ; tes spots restent, sauf case « Payant » cochée. Les robinets en ligne ne servent qu'à l'eau.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

const lon = km => 3 + km / 81.3;
// FLAGS : eau 1, vidange 2, gratuit 16, payant 32. Types : 0 aire, 1 parking, 2 vidange.
const BUNDLE = {
  version: 1,
  generated: '2026-12-18',
  rows: [
    ['N1', 43, lon(5), 0, 'Aire sans eau', 16, ''],
    ['N4', 43, lon(8), 2, 'Vidange payante', 2 | 32, '3 €'],
    ['N2', 43, lon(12), 2, 'Borne du port', 1 | 2 | 16, ''],
    ['N3', 43, lon(15), 0, 'Aire des Sources', 1 | 32, '10 €/nuit'],
    ['N5', 43, lon(20), 0, 'Aire au prix inconnu', 1, '']
  ]
};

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
    await page.route('**/public-spots.json', r => r.fulfill({ json: BUNDLE }));
    let postpass = 0;
    await page.route('https://postpass.geofabrik.de/**', r => {
      postpass++;
      return r.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: { type: 'FeatureCollection', features: [] }
      });
    });
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
      localStorage.setItem('charly-reduce-motion', 'true');
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    const seed = () =>
      page.evaluate(() => {
        map.jumpTo({ center: [3, 43], zoom: 8 });
        const at = k => 3 + k / 81.3;
        SPOTS.splice(
          0,
          SPOTS.length,
          { id: 'f', name: 'Fontaine du hameau', country: 'France', description: 'eau potable', lat: 43, lon: at(25) },
          {
            id: 'v',
            name: 'Camping Las Dunas',
            country: 'Espagne',
            description: 'vidange',
            paid: true,
            lat: 43,
            lon: at(30)
          }
        );
      });
    await seed();
    const names = () => page.$$eval('.move-card .move-name', els => els.map(e => e.textContent));
    const settle = async () => {
      await page.waitForFunction(
        () => !$('moveVerdict').hidden && !$('compareDialog').classList.contains('move-busy'),
        null,
        {
          timeout: 15000
        }
      );
      await page.waitForTimeout(300);
    };

    // Par défaut : 💧 Eau, sans filtre de prix ; les trois plus proches avec eau.
    await page.evaluate(() => $('waterTab').click());
    await settle();
    assert.equal(await page.getAttribute('#waterNeed [data-need=water]', 'aria-pressed'), 'true');
    assert.equal(await page.getAttribute('#waterFree', 'aria-pressed'), 'false');
    assert.deepEqual(await names(), ['Borne du port', 'Aire des Sources', 'Aire au prix inconnu']);
    assert.match(await page.locator('.move-word').innerText(), /^💧 De l’eau à/);

    // Gratuit : payant et prix inconnu écartés ; ton spot reste (case « Payant » décochée).
    await page.locator('#waterFree').click();
    await settle();
    assert.deepEqual(await names(), ['Borne du port', 'Fontaine du hameau']);
    assert.match(await page.locator('#moveStatus').innerText(), /^Gratuit · /);

    // ♻️ Vidange (Gratuit toujours actif) : seule la borne gratuite ; ton camping payant est écarté.
    const before = postpass;
    await page.locator('#waterNeed [data-need=dump]').click();
    await settle();
    assert.deepEqual(await names(), ['Borne du port']);
    assert.match(await page.locator('.move-word').innerText(), /^♻️ Vidange à/);
    assert.equal(await page.textContent('#moveTitle'), 'Où faire la vidange\u00a0?');
    assert.equal(await page.locator('.move-card .move-sky').first().innerText(), '♻️ 1'); // #53 : numéro de la carte
    assert.equal(postpass, before, 'pas de recherche de robinets pour une vidange');

    // Vidange, tous prix : la plus proche est payante, puis la borne, puis ton spot « vidange ».
    await page.locator('#waterFree').click();
    await settle();
    assert.deepEqual(await names(), ['Vidange payante', 'Borne du port', 'Camping Las Dunas']);
    assert.match(await page.locator('#moveStatus').innerText(), /avec vidange à portée/);

    // Rien de gratuit à portée : on le dit, et on suggère d'enlever le filtre.
    await page.evaluate(() => {
      Charly.aires.places.splice(0, Charly.aires.places.length);
      SPOTS.splice(0, SPOTS.length);
    });
    await page.locator('#waterFree').click();
    await settle();
    assert.equal(await page.locator('.move-word').innerText(), 'Pas de vidange gratuite connue.');
    assert.match(await page.locator('.move-sentence').innerText(), /Essaie sans « Gratuit »/);

    // Les puces n'existent que dans l'onglet Eau.
    await page.evaluate(() => $('compareOpen').click());
    assert.equal(await page.locator('#waterNeed').isVisible(), false);
    assert.equal(await page.locator('#waterFree').isVisible(), false);

    // Gardées au redémarrage.
    await page.reload();
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.evaluate(() => $('waterTab').click());
    assert.equal(await page.getAttribute('#waterNeed [data-need=dump]', 'aria-pressed'), 'true');
    assert.equal(await page.getAttribute('#waterFree', 'aria-pressed'), 'true');
    assert.equal(await page.locator('#waterNeed').isVisible(), true);

    assert.deepEqual(errors, []);
    console.log('Onglet Eau 4.0.2 : Eau / Vidange, Gratuit, robinets pour l’eau seulement, mémoire OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
