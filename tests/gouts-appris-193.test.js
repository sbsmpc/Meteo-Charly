'use strict';
// #193 étape 2 : Charly propose un réglage de tes goûts d'après tes visites « J'y suis » et tes « Y aller ».
// Logique pure (seuils, médiane, refus respecté 60 jours, vent), puis dans l'app : la proposition dans Bouger,
// « Oui » qui règle et recalcule, « Non merci » qui ne revient pas, un « Y aller » noté, Réglages et effacement.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const L = require('../app/src/main/assets/learn.js');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

const DAY = 864e5,
  NOW = Date.parse('2026-07-14T12:00:00Z');
const sig = (t, windy, daysAgo = 1) => ({ at: NOW - daysAgo * DAY, t, windy });
const tastes = { temp: 22, wind: 'normal' };

// 1. Logique pure.
assert.equal(L.suggest([sig(26), sig(27), sig(25), sig(26)], tastes, {}, NOW), null, 'quatre signaux : trop tôt');
const five = [sig(26), sig(27), sig(25), sig(26), sig(30)];
assert.deepEqual(L.suggest(five, tastes, {}, NOW), { kind: 'temp', value: 26, n: 5 }, 'la médiane, pas la moyenne');
assert.equal(L.suggest(five, { temp: 24, wind: 'normal' }, {}, NOW), null, 'écart de 2° : rien à proposer');
assert.equal(
  L.suggest(five, tastes, { temp: { at: NOW - 59 * DAY, answer: 'no' } }, NOW),
  null,
  '« Non merci » respecté 60 jours'
);
assert.equal(L.suggest(five, tastes, { temp: { at: NOW - 61 * DAY, answer: 'no' } }, NOW).value, 26);
assert.equal(L.suggest([sig(40), sig(40), sig(40), sig(40), sig(40)], tastes, {}, NOW).value, 32, 'borné à 32°');
assert.equal(
  L.suggest([...five.slice(0, 4), sig(26, undefined, 200)], tastes, {}, NOW),
  null,
  'au-delà de six mois, oublié'
);
// Le vent : six choix venteux sur huit, température déjà juste.
const windy = [...Array(6)].map(() => sig(22, true)).concat([sig(22, false), sig(22, false)]);
assert.deepEqual(L.suggest(windy, tastes, {}, NOW), { kind: 'wind', value: 'high', n: 8 });
assert.equal(L.suggest(windy, { temp: 22, wind: 'high' }, {}, NOW), null, 'déjà « J’adore »');
assert.equal(L.suggest(windy.slice(2), tastes, {}, NOW).kind, 'wind');
assert.equal(
  L.suggest(windy.slice(0, 3).concat([sig(22, false), sig(22, false), sig(22, false)]), tastes, {}, NOW),
  null,
  'moitié venteux : non'
);
// Les signaux : visites (météo gardée) et « Y aller » (bilan de l'option).
assert.deepEqual(L.visitSignals([{ visits: [{ d: '2026-07-10', wx: { t: 27.4, wind: 31 } }, { d: '2026-07-01' }] }]), [
  { at: Date.parse('2026-07-10T12:00:00'), t: 27.4, windy: true }
]);
assert.deepEqual(L.goSignal({ tMax: 24.6, gustMax: 22 }, NOW), { at: NOW, t: 25, windy: false });
assert.equal(L.goSignal({ tMax: null }, NOW), null);

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(new Date('2026-07-14T10:00:00+02:00'));
    await mockNetwork(page, { offset: 7200, now: new Date('2026-07-14T10:00:00+02:00') });
    await page.addInitScript(() => {
      for (const k of ['charly-welcome-done', 'charly-reduce-motion', 'charly-wx-intro-seen', 'charly-move-intro-seen'])
        localStorage.setItem(k, 'true');
      localStorage.setItem('charly-move-aires', 'false');
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
      window.navigated = [];
      window.CharlyBridge = {
        configureAlerts() {},
        appearance() {},
        navigate: (lat, lon, name) => window.navigated.push(name)
      };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle() && typeof CharlyLearn === 'object');

    // Réglages : rien de noté au départ.
    await page.evaluate(() => $('settingsDialog').showModal());
    await page.waitForFunction(() => $('tasteLearned').textContent.length > 0);
    assert.match(await page.locator('#tasteLearned').innerText(), /n’a encore rien noté/);
    await page.evaluate(() => $('settingsDialog').close());

    // Cinq visites passées autour de 27° (« J'y suis » garde la météo du moment), un spot ensoleillé à 30 km.
    await page.evaluate(() => {
      const days = ['2026-07-01', '2026-07-03', '2026-07-05', '2026-07-08', '2026-07-11'],
        temps = [27, 28, 26, 27, 29];
      SPOTS.splice(
        0,
        SPOTS.length,
        SpotData.normalize(
          {
            id: 'a',
            name: 'Plage proche',
            country: 'France',
            lat: 43,
            lon: 3 + 30 / 81.3,
            visits: days.map((d, i) => ({ d, wx: { t: temps[i], code: 0, wind: 8, rainP: 0 } }))
          },
          'a'
        )
      );
      const forecast = rain => {
        const time = [],
          start = new Date(2026, 6, 14);
        for (let i = 0; i < 48; i++) {
          const d = new Date(start.getTime() + i * 3600e3);
          time.push(isoDay(Math.floor(i / 24)) + 'T' + pad(d.getHours()) + ':00');
        }
        const arr = f => time.map(() => f);
        return completeForecast({
          offset: 7200,
          hourly: {
            time,
            temperature_2m: arr(rain ? 17 : 26),
            apparent_temperature: arr(20),
            wind_gusts_10m: arr(18),
            wind_speed_10m: arr(8),
            wind_direction_10m: arr(0),
            precipitation_probability: arr(rain ? 90 : 5),
            precipitation: arr(rain ? 2 : 0),
            weather_code: arr(rain ? 63 : 0),
            cloud_cover: arr(rain ? 100 : 5)
          },
          daily: {
            time: [isoDay(0), isoDay(1)],
            sunrise: [isoDay(0) + 'T06:30', isoDay(1) + 'T06:31'],
            sunset: [isoDay(0) + 'T21:30', isoDay(1) + 'T21:29'],
            sunshine_duration: [0, 0],
            shortwave_radiation_sum: [5, 5]
          }
        });
      };
      cached.set(key({ lat: 43, lon: 3 }), { at: Date.now(), data: forecast(true) });
      cached.set(key(SPOTS[0]), { at: Date.now(), data: forecast(false) });
      map.jumpTo({ center: [3, 43], zoom: 8 });
    });

    // 2. Bouger : la proposition, sous le verdict.
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => !$('moveVerdict').hidden);
    await page.waitForFunction(() => !$('moveTaste').hidden);
    assert.equal(await page.evaluate(() => $('moveVerdict').nextElementSibling.id), 'moveTaste');
    assert.match(
      await page.locator('#moveTaste').innerText(),
      /Charly a remarqué\s+Tu choisis souvent des endroits autour de 27° \(5 choix\)\. Ta température idéale est à 22° : je la règle sur 27° \?/
    );
    if (process.env.CHARLY_SHOTS) {
      await page.locator('#moveTaste').scrollIntoViewIfNeeded();
      await page.screenshot({ path: process.env.CHARLY_SHOTS + '/gouts-appris.png' });
    }
    await page.locator('#moveTaste button.primary').click();
    assert.equal(await page.evaluate(() => CharlyTastes.get().temp), 27, 'réglé sur 27°');
    assert.match(await page.locator('#moveTaste').innerText(), /C’est réglé/);
    assert.equal(await page.evaluate(() => store.get('charly-taste-asked').temp.answer), 'yes');

    // Rouverte : plus de proposition (accepté il y a moins de 30 jours, et l'écart a disparu).
    await page.evaluate(() => $('compareDialog').close());
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => !$('moveVerdict').hidden);
    assert.equal(await page.locator('#moveTaste').isHidden(), true);

    // 3. « 🧭 Y aller » note un choix, avec la météo prévue à l'arrivée.
    await page.locator('#moveVerdict .move-card.best button.primary').click();
    assert.deepEqual(await page.evaluate(() => window.navigated), ['Plage proche']);
    const saved = await page.evaluate(() => store.get('charly-taste-signals'));
    assert.equal(saved.length, 1);
    assert.equal(saved[0].t, 26);
    assert.equal(saved[0].windy, false);

    // 4. Le vent, refusé : « Non merci » ne revient pas.
    await page.evaluate(() => {
      const d = SPOTS[0];
      d.visits = d.visits.map(v => ({ ...v, wx: { ...v.wx, t: 27, wind: 35 } }));
      $('compareDialog').close();
    });
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => $('moveTaste').dataset.kind === 'wind' && !$('moveTaste').hidden);
    assert.match(await page.locator('#moveTaste').innerText(), /spots venteux \(6 choix\)/);
    await page.locator('#moveTaste button:not(.primary)').click();
    assert.equal(await page.locator('#moveTaste').isHidden(), true);
    assert.equal(await page.evaluate(() => CharlyTastes.get().wind), 'normal', 'rien changé en silence');
    await page.evaluate(() => $('compareDialog').close());
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => !$('moveVerdict').hidden);
    assert.equal(await page.locator('#moveTaste').isHidden(), true, 'refusé : pas reproposé');
    await page.evaluate(() => $('compareDialog').close());

    // 5. Réglages : ce que Charly a noté, et l'oubli des « Y aller ».
    await page.evaluate(() => $('settingsDialog').showModal());
    await page.waitForFunction(() => /a noté/.test($('tasteLearned').textContent)); // résumé mis à jour à l'ouverture
    assert.match(
      await page.locator('#tasteLearned').innerText(),
      /Charly a noté 6 choix \(visites et « Y aller »\) · autour de 27°/
    );
    await page.locator('#tasteLearned .learn-clear').click();
    assert.deepEqual(await page.evaluate(() => [store.get('charly-taste-signals'), store.get('charly-taste-asked')]), [
      [],
      {}
    ]);
    assert.match(await page.locator('#tasteLearned').innerText(), /Charly a noté 5 choix/, 'les visites restent');
    assert.equal(await page.locator('#tasteLearned .learn-clear').count(), 0);

    assert.deepEqual(errors, []);
    console.log('Goûts appris (#193) : seuils, proposition, Oui, Non merci, Y aller noté, Réglages OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exit(1);
  }
})();
