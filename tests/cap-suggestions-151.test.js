'use strict';
// #151 : Bouger tient compte du cap du voyage (trace des derniers jours) : à gain égal, le spot dans ton sens
// passe devant, il est marqué « dans ton sens », et le statut rappelle le cap. Sans trace, rien ne change.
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
    const now = new Date('2026-07-14T10:00:00+02:00');
    await page.clock.setFixedTime(now);
    await mockNetwork(page, { offset: 7200, now });
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-move-intro-seen', 'true');
      // Trace : 80 km vers l'est en trois jours (de 2° E à ~3° E).
      const t = Date.now();
      localStorage.setItem(
        'charly-trail',
        JSON.stringify([
          { lat: 43, lon: 2, t: t - 3 * 864e5, kind: 'gps' },
          { lat: 43, lon: 2.5, t: t - 2 * 864e5, kind: 'gps' },
          { lat: 43, lon: 3, t: t - 36e5, kind: 'gps' }
        ])
      );
      window.CharlyBridge = { configureAlerts() {}, appearance() {}, navigate() {} };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());

    // Pluie ici ; soleil pareil à 30 km à l'ouest (en arrière) et à l'est (dans ton sens).
    await page.evaluate(() => {
      map.jumpTo({ center: [3, 43], zoom: 8 });
      const km = k => 3 + k / 81.3;
      SPOTS.splice(
        0,
        SPOTS.length,
        { id: 'w', name: 'Plage ouest', country: 'France', lat: 43, lon: km(-30) },
        { id: 'e', name: 'Plage est', country: 'France', lat: 43, lon: km(30) }
      );
      const weather = (place, rain) => {
        const time = [],
          start = new Date(2026, 6, 14);
        for (let i = 0; i < 48; i++) {
          const d = new Date(start.getTime() + i * 3600e3);
          time.push(isoDay(Math.floor(i / 24)) + 'T' + pad(d.getHours()) + ':00');
        }
        const arr = v => time.map(() => v);
        cached.set(key(place), {
          at: Date.now(),
          data: completeForecast({
            offset: 7200,
            hourly: {
              time,
              temperature_2m: arr(rain ? 17 : 24),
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
          })
        });
      };
      weather({ lat: 43, lon: 3 }, true);
      for (const s of SPOTS) weather(s, false);
    });
    const best = () => page.locator('#moveVerdict .move-card.best');

    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => !document.querySelector('#moveVerdict').hidden);
    assert.equal(await best().locator('.move-name').innerText(), 'Plage est');
    assert.equal(await best().locator('.night-side.ahead').innerText(), 'dans ton sens');
    assert.match(await page.locator('#moveStatus').innerText(), / · 🧭 Cap est →\.$/);

    // Puce 🧭 coupée dans Dormir : même réglage, Bouger ne tient plus compte du cap.
    await page.evaluate(() => store.set('charly-heading-use', false));
    await page.locator('#moveWhen [data-when="1"]').click();
    await page.waitForFunction(
      () =>
        !/Cap/.test(document.querySelector('#moveStatus').textContent) &&
        document.querySelector('#moveVerdict .move-card.best')
    );
    assert.equal(await best().locator('.move-name').innerText(), 'Plage ouest');
    assert.equal(await page.locator('.night-side').count(), 0);
    assert.deepEqual(errors, []);
    console.log('cap-suggestions-151: ok');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
