'use strict';
// #189 : « Bouge demain ! » côté appli. Réglage absent hors de l'appli Android, désactivé par défaut ; l'allumer
// envoie à Android la config (dernière position, spots à portée les plus proches, goûts) et demande l'autorisation ;
// avertissements (pas de position, notifications bloquées) ; la notification touchée ouvre Bouger sur Demain.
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
    // Navigateur sans appli Android : pas de réglage.
    const web = await browser.newPage();
    await mockNetwork(web);
    await web.goto('http://127.0.0.1:' + server.address().port);
    await web.waitForFunction(() => typeof CharlyMoveHint === 'object');
    assert.equal(await web.locator('#moveHintSetting').isHidden(), true, 'hors de l’appli Android');
    await web.close();

    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(new Date('2026-07-14T20:00:00+02:00'));
    await mockNetwork(page, { offset: 7200, now: new Date('2026-07-14T20:00:00+02:00') });
    await page.addInitScript(() => {
      for (const k of ['charly-welcome-done', 'charly-reduce-motion', 'charly-wx-intro-seen', 'charly-move-intro-seen'])
        localStorage.setItem(k, 'true');
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
      window.sent = [];
      window.hint = '';
      window.allowed = true;
      window.CharlyBridge = {
        configureAlerts() {},
        appearance() {},
        configureMoveHint: (json, request) => window.sent.push({ ...JSON.parse(json), request }),
        takeMoveHint: () => {
          const h = window.hint;
          window.hint = '';
          return h;
        },
        notificationsAllowed: () => window.allowed
      };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle() && typeof CharlyMoveHint === 'object');
    assert.equal(await page.evaluate(() => window.sent.at(-1).enabled), false, 'désactivé par défaut');

    // Spots : un trop près, un à éviter, un trop loin, et 25 à portée (on n'en garde que les 19 plus proches).
    await page.evaluate(() => {
      const km = k => 3 + k / 81.3,
        list = [
          { id: 'near', name: 'Trop près', lat: 43, lon: km(1) },
          { id: 'avoid', name: 'À éviter', lat: 43, lon: km(20), avoid: true },
          { id: 'far', name: 'Bout du monde', lat: 43, lon: km(400) },
          ...Array.from({ length: 25 }, (_, i) => ({ id: 'r' + i, name: 'Spot ' + i, lat: 43, lon: km(10 + i * 5) }))
        ];
      SPOTS.splice(0, SPOTS.length, ...list.map(d => SpotData.normalize(d, d.id)));
      $('settingsDialog').showModal();
    });
    assert.equal(await page.locator('#moveHintSetting').isVisible(), true);
    assert.equal(await page.locator('#moveHintEnabled').isChecked(), false);
    assert.deepEqual(await page.$$eval('#moveHintHour option', o => o.map(x => x.value)), [
      '17',
      '18',
      '19',
      '20',
      '21'
    ]);

    // Allumé sans position récente : on le dit.
    await page.locator('#moveHintEnabled').check();
    let c = await page.evaluate(() => window.sent.at(-1));
    assert.equal(c.enabled, true);
    assert.equal(c.request, true, 'demande l’autorisation des notifications');
    assert.equal(c.origin, null);
    assert.match(await page.locator('#moveHintState').innerText(), /Pas de position récente/);

    // Une position (Ma position) : origine, 19 spots à portée, les plus proches d'abord, goûts.
    await page.evaluate(() => CharlyHeading.record(43, 3));
    // #217 : les aires intégrées complètent la liste après tes spots les plus proches (une fois chargées).
    await page.waitForFunction(() => window.sent.at(-1).spots.some(s => s.aire));
    c = await page.evaluate(() => window.sent.at(-1));
    assert.deepEqual([c.origin.lat, c.origin.lon], [43, 3]);
    const now = await page.evaluate(() => Date.now());
    assert.ok(Math.abs(c.origin.until * 1000 - (now + 48 * 3600e3)) < 5000, 'valable 48 h');
    assert.equal(c.spots.length, 19);
    assert.equal(c.spots[0].id, 'r0');
    assert.deepEqual(
      c.spots.filter(s => !s.aire).map(s => s.id),
      Array.from({ length: 12 }, (_, i) => 'r' + i),
      'tes 12 spots les plus proches, puis 7 aires'
    );
    assert.ok(!c.spots.some(s => ['near', 'avoid', 'far'].includes(s.id)));
    assert.deepEqual([c.hour, c.temp, c.wind], [19, 22, 'normal']);
    await page.locator('#moveHintHour').selectOption('21');
    assert.equal(await page.evaluate(() => window.sent.at(-1).hour), 21);

    // Notifications bloquées dans Android : on le dit.
    await page.evaluate(() => {
      window.allowed = false;
      $('settingsDialog').close();
      $('settingsDialog').showModal();
    });
    await page.waitForFunction(() => /bloquées/.test($('moveHintState').textContent)); // mis à jour à l'ouverture
    assert.match(await page.locator('#moveHintState').innerText(), /bloquées/);
    await page.evaluate(() => $('settingsDialog').close());

    // La notification touchée (pour demain) : Bouger s'ouvre sur Demain, même le matin.
    await page.evaluate(() => {
      window.hint = JSON.stringify({ id: 'r3', date: isoDay(1) });
      CharlyMoveHint.openFromNotification();
    });
    await page.waitForFunction(() => Charly.move.isOpen);
    assert.equal(await page.locator('#moveWhen [aria-pressed="true"]').getAttribute('data-when'), '1');
    await page.evaluate(() => Charly.move.close());
    // Touchée le lendemain : « demain » est devenu aujourd'hui.
    await page.evaluate(() => {
      window.hint = JSON.stringify({ id: 'r3', date: isoDay(0) });
      CharlyMoveHint.openFromNotification();
    });
    await page.waitForFunction(() => Charly.move.isOpen);
    assert.equal(await page.locator('#moveWhen [aria-pressed="true"]').getAttribute('data-when'), '0');
    await page.evaluate(() => Charly.move.close());
    // Trop ancienne : rien.
    assert.equal(
      await page.evaluate(() => {
        window.hint = JSON.stringify({ id: 'r3', date: '2020-01-01' });
        return CharlyMoveHint.openFromNotification();
      }),
      false
    );

    // Éteint : la tâche Android est coupée.
    await page.evaluate(() => $('settingsDialog').showModal());
    await page.locator('#moveHintEnabled').uncheck();
    assert.equal(await page.evaluate(() => window.sent.at(-1).enabled), false);

    assert.deepEqual(errors, []);
    console.log('Bouge demain (#189) : réglage, config envoyée, avertissements, notification → Bouger sur Demain OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exit(1);
  }
})();
