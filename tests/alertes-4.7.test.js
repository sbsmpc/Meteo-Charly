'use strict';
// 4.7 (#99) : alertes fiables et lisibles. L'écran dit l'état réel d'Android (notifications bloquées, dernière
// vérification), propose un test, détaille chaque alerte (quoi, combien, quand) et la notification ouvre le spot.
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
    const now = new Date('2026-07-14T09:00:00+02:00'),
      t0 = Math.floor(now.getTime() / 1000);
    await page.clock.setFixedTime(now);
    await mockNetwork(page, { offset: 7200, now });
    // Contrôle des alertes : rafales 90 km/h à 14 h, pluie 95 % demain à 3 h, rien ailleurs.
    await page.route('**/api.open-meteo.com/**', r => {
      const u = new URL(r.request().url());
      if (u.searchParams.get('timeformat') !== 'unixtime') return r.fallback();
      const n = u.searchParams.get('latitude').split(',').length,
        time = Array.from({ length: 48 }, (_, i) => t0 - 3600 + i * 3600),
        at = (h, v, d) => time.map(t => (t === h ? v : d)),
        one = {
          hourly: {
            time,
            temperature_2m: time.map(() => 18),
            wind_gusts_10m: time.map(t => (t >= t0 + 5 * 3600 && t <= t0 + 7 * 3600 ? 80 + (t - t0) / 3600 : 20)),
            precipitation_probability: at(t0 + 18 * 3600, 95, 10),
            weather_code: time.map(() => 1)
          }
        };
      r.fulfill({ json: n > 1 ? Array.from({ length: n }, () => one) : one });
    });
    await page.addInitScript(() => {
      localStorage.setItem('charly-alerts-preview', 'true'); // #165 : écran Alertes en pause dans l'app
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 9 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-alerts', JSON.stringify({ enabled: true, wind: 65, rain: 80, cold: 0, heat: 35 }));
      const s = Math.floor(Date.now() / 1000);
      window.bridgeLog = [];
      window.bridge = {
        notifications: true,
        lastCheck: s - 2 * 3600,
        lastSent: s - 5 * 3600,
        lastText: 'Plage secrète : rafales 85 km/h dès 14 h',
        place: ''
      };
      window.CharlyBridge = {
        configureAlerts: c => window.bridgeLog.push(['config', JSON.parse(c)]),
        alertState: () => JSON.stringify(window.bridge),
        testAlert: () => (window.bridgeLog.push(['test']), window.bridge.notifications),
        openNotificationSettings: () => window.bridgeLog.push(['settings']),
        takeAlertSpot: () => {
          const p = window.bridge.place;
          window.bridge.place = '';
          return p;
        }
      };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.evaluate(() => {
      SPOTS.splice(
        0,
        SPOTS.length,
        { id: 'f', name: 'Plage secrète', country: 'France', favorite: true, lat: 43.1, lon: 3.1 },
        { id: 'g', name: 'Col venteux', country: 'France', favorite: true, lat: 43.3, lon: 3.4 }
      );
      Charly.syncAlerts();
    });
    const config = await page.evaluate(() => window.bridgeLog.filter(x => x[0] === 'config').at(-1)[1]);
    assert.deepEqual(
      config.places.map(p => p.id),
      ['f', 'g'],
      'les identifiants de spots partent vers Android'
    );

    // 1. État réel : dernière vérification et dernière alerte.
    await page.evaluate(() => $('menuOpen').click());
    await page.locator('#travelOpen').click();
    const state = await page.locator('#alertState').innerText();
    assert.match(state, /Dernière vérification il y a 2 h/);
    assert.match(state, /dernière alerte il y a 5 h \(Plage secrète : rafales 85 km\/h dès 14 h\)/);
    assert.equal(await page.locator('#alertSettings').isVisible(), false);

    // 2. Test de notification.
    await page.locator('#alertTest').click();
    assert.match(await page.locator('#travelStatus').innerText(), /Notification de test envoyée/);

    // 3. Android bloque : alerte visible et bouton vers les réglages.
    await page.evaluate(() => (window.bridge.notifications = false));
    await page.locator('#alertTest').click();
    assert.match(await page.locator('#alertState').innerText(), /Android bloque les notifications/);
    await page.locator('#alertSettings').click();
    assert.ok(await page.evaluate(() => window.bridgeLog.some(x => x[0] === 'settings')));
    await page.evaluate(() => (window.bridge.notifications = true));

    // 4. Détail : quoi, combien, quand.
    // #159 : vérifié dès l'ouverture, une ligne par lieu, du plus urgent au plus lointain.
    await page.locator('#alertCheck').click();
    await page.waitForFunction(() => document.querySelectorAll('#alertResults .alerts-row').length === 2);
    const row = page.locator('#alertResults .alerts-row', { hasText: 'Plage secrète' });
    assert.equal(await row.locator('small').innerText(), 'Rafales 87 km/h dès 14 h · Pluie 95 % dès demain 3 h');
    assert.equal(await row.locator('.alerts-ic').innerText(), '💨');

    // 5. Notification touchée : le spot s'ouvre, dialogues fermés.
    await page.evaluate(() => {
      window.bridge.place = JSON.stringify({ id: 'g', name: 'Col venteux', lat: '43.3', lon: '3.4' });
      Charly.openAlertPlace();
    });
    await page.waitForFunction(() => !$('place').hidden && selected?.name === 'Col venteux');
    assert.equal(await page.evaluate(() => !!document.querySelector('dialog[open]')), false);
    // Lieu sans id (lieu sélectionné) : retrouvé à moins de 100 m, sinon repère « Alerte météo ».
    await page.evaluate(() => {
      window.bridge.place = JSON.stringify({ name: 'Ailleurs', lat: 44, lon: 4 });
      Charly.openAlertPlace();
    });
    await page.waitForFunction(() => selected?.name === 'Ailleurs' && selected.sub === 'Alerte météo');
    assert.equal(await page.evaluate(() => Charly.openAlertPlace()), false, 'rendu une seule fois');

    // 6. Lot B : là où je dors (dernier point gardé, < 36 h), arrondi à ~1 km, sans doublon avec un favori.
    const places = () =>
      page.evaluate(() => {
        Charly.syncAlerts();
        return window.bridgeLog.filter(x => x[0] === 'config').at(-1)[1].places;
      });
    const trail = (lat, lon, hours, kind = 'gps') =>
      page.evaluate(
        ([lat, lon, hours, kind]) => store.set('charly-trail', [{ lat, lon, t: Date.now() - hours * 36e5, kind }]),
        [lat, lon, hours, kind]
      );
    await page.evaluate(() => (selected = null));
    await trail(44.123456, 4.56789, 3);
    let here = (await places())[0];
    assert.equal(here.name, '📍 Ma dernière position');
    assert.deepEqual([here.lat, here.lon], [44.12, 4.57], 'arrondi à ~1 km');
    assert.equal(here.until, Math.round((now.getTime() - 3 * 36e5 + 36 * 36e5) / 1000));
    await trail(44.5, 5, 2, 'goal');
    assert.equal((await places())[0].name, '🧭 Ma destination');
    await trail(43.3005, 3.4005, 1);
    assert.equal((await places()).length, 2, 'déjà surveillé comme favori : pas de doublon');
    await trail(44.1, 4.5, 40);
    assert.equal((await places()).length, 2, 'plus de 36 h : ignoré');
    await trail(44.1, 4.5, 1);
    await page.evaluate(() => $('menuOpen').click());
    await page.locator('#travelOpen').click();
    assert.match(
      await page.locator('#alertWatch').innerText(),
      /Surveillés : 2 lieux \+ 📍 Ma dernière position \(il y a 1 h\)/
    );
    await page.locator('#alertHere').click(); // #159 : puce, enregistrée tout de suite
    assert.equal(await page.locator('#alertHere').getAttribute('aria-pressed'), 'false');
    assert.equal((await places()).length, 2, 'option décochée');
    assert.match(await page.locator('#alertWatch').innerText(), /^Surveillés : 2 lieux\.$/);

    assert.deepEqual(errors, []);
    console.log('OK — alertes 4.7 : état réel, test, détail des seuils, ouverture du spot, là où je dors');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
