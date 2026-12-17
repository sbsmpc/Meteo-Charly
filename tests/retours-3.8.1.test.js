'use strict';
// 3.8.1 : retours d'usage — sélecteur Aujourd'hui/Demain de « Bouger ? » respecté en fin de journée,
// barre des univers repliable, « Menu » devient « Plus ».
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
    const now = new Date('2026-12-16T17:20:00+01:00'); // décembre, fin d'après-midi : le cas du bug
    await page.clock.setFixedTime(now);
    await mockNetwork(page, { now });
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [2.96, 42.26], z: 9 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      window.CharlyBridge = { configureAlerts() {}, appearance() {} };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());

    // « Plus » au lieu de « Menu ».
    assert.equal(await page.locator('#menuOpen').innerText(), 'Plus');

    // Bouger ? après 17 h : ouvre sur demain, mais « Aujourd'hui » reste choisi quand on le touche.
    await page.locator('#compareOpen').click();
    await page.waitForFunction(() => !document.querySelector('#moveVerdict').hidden, null, { timeout: 30000 });
    const pressed = () => page.locator('#moveWhen [aria-pressed=true]').innerText();
    assert.equal(await pressed(), 'Demain');
    await page.locator('#moveWhen [data-when="0"]').click();
    await page.waitForFunction(() => document.querySelector('.move-tomorrow'));
    assert.equal(await pressed(), 'Aujourd’hui', 'le choix n’est plus annulé');
    assert.equal(await page.locator('.move-word').innerText(), 'Reste.');
    assert.match(await page.locator('.move-sentence').innerText(), /la route mangerait tout/);
    if (shots) await page.screenshot({ path: shots + '/fin-de-journee.png' });
    await page.locator('.move-tomorrow').click();
    await page.waitForFunction(() => /demain/.test(document.querySelector('.move-here')?.textContent || ''));
    assert.equal(await pressed(), 'Demain');
    await page.locator('#compareClose').click();

    // Barre des univers : repliée en un bouton rond, dépliée le temps de choisir, repliée de nouveau.
    const barWidth = () => page.locator('.map-modes').evaluate(e => e.getBoundingClientRect().width);
    const wide = await barWidth();
    await page.locator('#modesFold').click();
    assert.ok((await barWidth()) < 70, 'repliée : un seul bouton');
    assert.equal(await page.locator('.map-modes button:visible').count(), 1);
    assert.equal(await page.evaluate(() => store.get('charly-modes-folded')), true);
    if (shots) await page.screenshot({ path: shots + '/univers-replies.png' });
    await page.locator('#weatherMode').click(); // le bouton rond déplie sans changer d'univers
    assert.equal(await page.locator('body').getAttribute('data-universe'), 'weather');
    assert.ok((await barWidth()) > wide - 2, 'dépliée le temps de choisir');
    if (shots) await page.screenshot({ path: shots + '/univers-choix.png' });
    await page.locator('#energyMode').click();
    assert.equal(await page.locator('body').getAttribute('data-universe'), 'energy');
    assert.ok((await barWidth()) < 70, 'repliée de nouveau après le choix');
    assert.equal(await page.locator('#energyMode').isVisible(), true, 'le bouton rond montre l’univers actif');
    // Retour Android referme la barre dépliée.
    await page.locator('#energyMode').click();
    assert.equal(await page.evaluate(() => window.charlyBack()), true);
    assert.ok((await barWidth()) < 70);
    // 📌 garde la barre dépliée, y compris au redémarrage.
    await page.locator('#energyMode').click();
    await page.locator('#modesFold').click();
    assert.equal(await page.evaluate(() => store.get('charly-modes-folded')), false);
    await page.reload();
    await page.waitForFunction(() => window.map && map.getStyle());
    assert.ok((await barWidth()) > wide - 2);
    await page.locator('#modesFold').click();
    await page.reload();
    await page.waitForFunction(() => window.map && map.getStyle());
    assert.ok((await barWidth()) < 70, 'état replié conservé');
    assert.deepEqual(errors, []);
    console.log('Retours 3.8.1 : sélecteur de jour respecté, univers repliables, « Plus » OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  if (failed) process.exit(1);
})();
