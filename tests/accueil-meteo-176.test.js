'use strict';
// #176 : au premier toucher sur le bouton Météo, un accueil explique qu'il suit le calque (une seule fois).
// Pas au lancement ; déjà sur Météo, ce toucher n'agrandit pas la carte ; depuis Dormir, on revient sur Météo.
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
    const now = new Date('2026-07-14T10:00:00+02:00');
    const start = async (init = {}) => {
      const page = await browser.newPage({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' }),
        errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.clock.setFixedTime(now);
      await mockNetwork(page, { offset: 7200, now });
      await page.addInitScript(init => {
        localStorage.setItem('charly-reduce-motion', 'true');
        localStorage.removeItem('charly-wx-intro-seen');
        for (const [k, v] of Object.entries(init)) localStorage.setItem(k, JSON.stringify(v));
        window.CharlyBridge = { configureAlerts() {}, appearance() {}, navigate() {} };
      }, init);
      await page.goto('http://127.0.0.1:' + server.address().port);
      await page.waitForFunction(() => window.map && map.getStyle());
      return { page, errors };
    };
    const intro = page => page.evaluate(() => $('wxIntro').open);

    // Pas au lancement.
    let { page, errors } = await start();
    await page.waitForTimeout(300);
    assert.equal(await intro(page), false, 'pas d’accueil au lancement');
    // Premier toucher sur Météo (déjà actif) : l'accueil, sans agrandir la carte.
    const mode = await page.evaluate(() => sheetMode);
    await page.locator('#exploreNav').click();
    await page.waitForFunction(() => $('wxIntro').open);
    assert.equal(await page.evaluate(() => sheetMode), mode, 'le toucher n’a pas replié le panneau');
    assert.equal(await page.locator('#wxIntroTitle').innerText(), 'Choisis ce qui compte : le bouton Météo suit.');
    assert.deepEqual(await page.$$eval('#wxIntroCards > div', d => d.map(x => x.textContent)), [
      '31 km/hde NO',
      '70 %14:00–17:00',
      '1,5 kWhaujourd’hui'
    ]);
    assert.deepEqual(await page.$$eval('.wx-intro-steps b', b => b.map(x => x.textContent)), [
      'Météo',
      'Vent',
      'Pluie'
    ]);
    await page.locator('#wxIntroGo').click();
    assert.equal(await intro(page), false);
    assert.equal(await page.evaluate(() => store.get('charly-wx-intro-seen')), true);
    // Il ne revient plus : le toucher suivant fait son travail habituel.
    await page.locator('#exploreNav').click();
    await page.waitForTimeout(200);
    assert.equal(await intro(page), false);
    assert.notEqual(await page.evaluate(() => sheetMode), mode, 'toucher normal : la carte s’agrandit');
    assert.deepEqual(errors, []);
    await page.close();

    // Depuis Dormir : on revient sur Météo, et l'accueil s'ouvre ; le retour le ferme.
    ({ page, errors } = await start({ 'charly-move-intro-seen': true }));
    await page.locator('#nightOpen').click();
    await page.waitForFunction(() => document.body.dataset.tab === 'night');
    await page.locator('#exploreNav').click();
    await page.waitForFunction(() => $('wxIntro').open);
    assert.equal(await page.evaluate(() => document.body.dataset.tab), 'weather');
    await page.keyboard.press('Escape');
    assert.equal(await intro(page), false);
    assert.equal(await page.evaluate(() => store.get('charly-wx-intro-seen')), true);
    // Le lien de l'aide ouvre la rubrique des calques.
    await page.evaluate(() => Charly.wxIntro.open());
    await page.locator('#wxIntro [data-help]').click();
    assert.match(await page.getAttribute('#helpFrame', 'src'), /#calques$/);
    assert.deepEqual(errors, []);
    await page.close();

    // En anglais.
    ({ page, errors } = await start({ 'charly-lang': 'en' }));
    await page.locator('#exploreNav').click();
    await page.waitForFunction(() => $('wxIntro').open);
    assert.equal(await page.locator('#wxIntroGo').innerText(), 'Here we go!');
    assert.deepEqual(await page.$$eval('#wxIntroCards > div', d => d.map(x => x.textContent)), [
      '31 km/hfrom NW',
      '70 %2 PM–5 PM',
      '1.5 kWhtoday'
    ]);
    assert.deepEqual(errors, []);
    console.log('✓ #176 accueil du bouton Météo : premier toucher, une seule fois');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
