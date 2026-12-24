'use strict';
// #217 : Bouge demain ! compare aussi les aires intégrées, comme Bouger. Sans spot : 19 aires ; avec des spots :
// les plus proches d'abord, mais au moins 7 aires ; la puce « 🚐 + aires » de Bouger les retire.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  const open = async aires => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Paris' });
    page.errors = [];
    page.on('pageerror', e => page.errors.push(e.message));
    await mockNetwork(page);
    await page.addInitScript(aires => {
      for (const k of ['charly-welcome-done', 'charly-reduce-motion', 'charly-wx-intro-seen', 'charly-move-intro-seen'])
        localStorage.setItem(k, 'true');
      localStorage.setItem('charly-spots-v1', '[]');
      localStorage.setItem('charly-move-hint', JSON.stringify({ enabled: true, hour: 19 }));
      if (!aires) localStorage.setItem('charly-move-aires', 'false');
      window.sent = [];
      window.CharlyBridge = {
        configureAlerts() {},
        appearance() {},
        configureMoveHint: json => window.sent.push(JSON.parse(json)),
        takeMoveHint: () => '',
        notificationsAllowed: () => true
      };
    }, aires);
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && typeof CharlyMoveHint === 'object');
    return page;
  };
  // Béziers : beaucoup d'aires intégrées à moins de 3 h 30.
  const last = page => page.evaluate(() => window.sent.at(-1));
  try {
    // 1. Aucun spot : 19 aires, les plus proches d'abord, marquées « aire », aucune à moins de 3 km.
    let page = await open(true);
    assert.equal(await page.evaluate(() => SPOTS.length), 0);
    await page.evaluate(() => CharlyHeading.record(43.344, 3.216));
    await page.waitForFunction(() => window.sent.at(-1)?.spots?.length === 19, null, { timeout: 20000 });
    let c = await last(page);
    assert.ok(c.spots.every(s => s.aire === true && /^aire:/.test(s.id) && s.name));
    const km = await page.evaluate(
      spots => spots.map(s => CharlyMove.distance({ lat: 43.344, lon: 3.216 }, s)),
      c.spots
    );
    assert.ok(
      km.every((k, i) => k >= 3 && (i === 0 || k >= km[i - 1] - 1e-9)),
      'les plus proches d’abord'
    );
    // Le réglage ne dit plus « aucun spot à portée ».
    await page.evaluate(() => $('settingsDialog').showModal());
    await page.waitForFunction(() => $('moveHintState').hidden);

    // 2. Avec 25 spots à portée : 12 spots (les plus proches) puis 7 aires.
    await page.evaluate(() => {
      $('settingsDialog').close();
      const list = Array.from({ length: 25 }, (_, i) => ({
        id: 'r' + i,
        name: 'Spot ' + i,
        lat: 43.6,
        lon: 3.5 + i * 0.05
      }));
      SPOTS.splice(0, SPOTS.length, ...list.map(d => SpotData.normalize(d, d.id)));
      CharlyMoveHint.sync();
    });
    await page.waitForFunction(() => window.sent.at(-1).spots.some(s => !s.aire));
    c = await last(page);
    assert.equal(c.spots.length, 19);
    assert.equal(c.spots.filter(s => !s.aire).length, 12);
    assert.equal(c.spots.filter(s => s.aire).length, 7);
    assert.deepEqual(
      c.spots.filter(s => !s.aire).map(s => s.id),
      Array.from({ length: 12 }, (_, i) => 'r' + i)
    );
    // 3 spots seulement : tous gardés, 16 aires.
    await page.evaluate(() => {
      SPOTS.splice(3);
      CharlyMoveHint.sync();
    });
    await page.waitForFunction(() => window.sent.at(-1).spots.filter(s => !s.aire).length === 3);
    assert.equal((await last(page)).spots.length, 19);
    assert.deepEqual(page.errors, []);
    await page.close();

    // 3. Puce « 🚐 + aires » retirée dans Bouger : tes spots seuls, et sans spot le réglage le dit.
    page = await open(false);
    await page.evaluate(() => CharlyHeading.record(43.344, 3.216));
    c = await last(page);
    assert.deepEqual(c.spots, []);
    await page.evaluate(() => $('settingsDialog').showModal());
    await page.waitForFunction(() => /Aucun de tes spots/.test($('moveHintState').textContent));
    assert.deepEqual(page.errors, []);
    await page.close();

    // 4. Pure : sans position, rien ; moins de 7 aires disponibles, les spots prennent le reste.
    page = await open(false);
    const pure = await page.evaluate(() => {
      const p = { enabled: true, hour: 19 },
        t = { temp: 22, wind: 'normal' },
        from = { lat: 43, lon: 3 },
        mk = (n, pre, lon0) =>
          Array.from({ length: n }, (_, i) => ({ id: pre + i, name: pre + i, lat: 43, lon: lon0 + i * 0.02 }));
      return [
        CharlyMoveHint.config(p, null, mk(5, 's', 3.1), t, mk(5, 'a', 3.2)).spots.length,
        CharlyMoveHint.config(p, from, mk(30, 's', 3.1), t, mk(3, 'a', 3.2)).spots.map(s => !!s.aire)
      ];
    });
    assert.equal(pure[0], 0);
    assert.equal(pure[1].length, 19);
    assert.equal(pure[1].filter(Boolean).length, 3, '3 aires seulement : 16 spots');
    await page.close();
    console.log('Bouge demain (#217) : aires intégrées comme Bouger, sans spot, mélange, puce « + aires » OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exit(failed ? 1 : 0);
  }
})();
