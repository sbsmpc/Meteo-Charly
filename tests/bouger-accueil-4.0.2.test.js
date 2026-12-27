'use strict';
// 4.0.2 : à la première ouverture de Bouger, un accueil illustré explique le principe. Il se quitte par
// « C'est parti ! », Échap ou retour, ne revient plus ensuite, se rouvre par « ? » et n'apparaît jamais dans Eau.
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
    const page = await browser.newPage({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(new Date('2026-07-14T10:00:00+02:00'));
    await mockNetwork(page, { offset: 7200, now: new Date('2026-07-14T10:00:00+02:00'), intro: true });
    await page.addInitScript(() => {
      localStorage.setItem('charly-move-aires', 'false'); // #187 : ce test porte sur tes spots seuls
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
      localStorage.setItem('charly-reduce-motion', 'true');
    });
    const url = 'http://127.0.0.1:' + server.address().port;
    await page.goto(url);
    await page.waitForFunction(() => window.map && map.getStyle());
    const intro = () => page.evaluate(() => !$('moveIntro').hidden);
    const visible = sel => page.locator(sel).isVisible();

    // Première fois : l'accueil, rien d'autre du panneau ; le calcul tourne derrière.
    await page.evaluate(() => $('compareOpen').click());
    assert.equal(await intro(), true, 'accueil à la première ouverture');
    assert.equal(await visible('#moveIntroGo'), true);
    assert.match(await page.locator('#moveIntroTitle').innerText(), /soleil/);
    assert.equal(await visible('#moveTitle'), false, 'le reste du panneau est caché');
    await page.waitForFunction(() => !$('moveVerdict').hidden);
    assert.equal(await intro(), true, 'le verdict ne chasse pas l’accueil');

    // « C'est parti ! » : place au verdict, et c'est retenu.
    await page.locator('#moveIntroGo').click();
    assert.equal(await intro(), false);
    assert.equal(await visible('#moveVerdict'), true, 'verdict visible ensuite');
    assert.equal(await page.evaluate(() => localStorage.getItem('charly-move-intro-seen')), 'true');

    // « ? » le rouvre ; Échap le referme sans fermer Bouger.
    assert.equal(await visible('#moveHelp'), true);
    await page.locator('#moveHelp').click();
    assert.equal(await intro(), true, '« ? » rouvre l’accueil');
    await page.keyboard.press('Escape');
    assert.equal(await intro(), false, 'Échap quitte l’accueil');
    assert.equal(await page.evaluate(() => Charly.move.isOpen), true, '… sans fermer Bouger');

    // Retour Android : même chose.
    await page.locator('#moveHelp').click();
    await page.evaluate(() => charlyBack());
    assert.equal(await intro(), false, 'retour quitte l’accueil');
    assert.equal(await page.evaluate(() => Charly.move.isOpen), true);

    // Jamais dans Eau, et pas de « ? » non plus.
    await page.evaluate(() => $('waterTab').click());
    assert.equal(await intro(), false, 'pas d’accueil dans Eau');
    assert.equal(await visible('#moveHelp'), false);

    // Après rechargement : déjà vu, on va droit au verdict.
    await page.reload();
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.evaluate(() => Charly.move.close());
    await page.evaluate(() => $('compareOpen').click());
    assert.equal(await intro(), false, 'pas d’accueil une seconde fois');

    // Sans aucun spot, l'accueil dit comment en ajouter.
    await page.evaluate(() => {
      SPOTS.splice(0, SPOTS.length);
      $('moveHelp').click();
    });
    assert.match(await page.locator('#moveIntroSpots').innerText(), /appui long/);

    assert.deepEqual(errors, []);
    console.log('Accueil de Bouger 4.0.2 : OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
