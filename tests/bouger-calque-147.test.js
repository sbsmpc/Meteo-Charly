'use strict';
// #147 : Bouger suit le calque choisi. Vent → « à l'abri du vent », la ligne Critère ouvre Calques,
// l'écran Calques l'annonce, et revenir sur Météo rend le verdict « meilleur temps ».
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
      localStorage.setItem('charly-move-aires', 'false'); // #187 : ce test porte sur tes spots seuls
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-move-intro-seen', 'true');
      localStorage.setItem('charly-layer', JSON.stringify('wind'));
      window.CharlyBridge = { configureAlerts() {}, appearance() {}, navigate() {} };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    assert.equal(await page.evaluate(() => Charly.layerMode), 'wind');

    // Ici : grand soleil mais 70 km/h de rafales. À 30 km : gris mais calme.
    await page.evaluate(() => {
      map.jumpTo({ center: [3, 43], zoom: 8 });
      SPOTS.splice(0, SPOTS.length, {
        id: 'a',
        name: 'Crique abritée',
        country: 'France',
        lat: 43,
        lon: 3 + 30 / 81.3
      });
      const weather = (place, windy) => {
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
              temperature_2m: arr(22),
              apparent_temperature: arr(20),
              wind_gusts_10m: arr(windy ? 70 : 15),
              wind_speed_10m: arr(windy ? 40 : 5),
              wind_direction_10m: arr(0),
              precipitation_probability: arr(5),
              precipitation: arr(0),
              weather_code: arr(windy ? 0 : 3),
              cloud_cover: arr(windy ? 0 : 95)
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
      weather(SPOTS[0], false);
    });

    // Calque Vent : on cherche l'abri, et les rafales passent en premier.
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => !document.querySelector('#moveVerdict').hidden);
    assert.equal(await page.locator('#moveCrit').innerText(), '🧭 Critère : à l’abri du vent · changer ›');
    assert.equal(await page.locator('.move-word').innerText(), 'Bouge !');
    assert.match(
      await page.locator('.move-sentence').innerText(),
      /^Crique abritée, à 35 min : rafales 15 au lieu de 70 km\/h/
    );
    assert.match(
      await page.locator('#moveStatus').innerText(),
      /^Critère : à l’abri du vent \(calque Vent\) · 1 spot comparé\.$/
    );

    // La ligne Critère ouvre Calques, qui l'annonce ; Météo le cache et rend « meilleur temps ».
    await page.locator('#moveCrit').click();
    assert.equal(await page.evaluate(() => $('layerDialog').open), true);
    assert.equal(
      await page.locator('#layerMoveCrit').innerText(),
      '🧭 Avec ce calque, Bouger cherche : à l’abri du vent'
    );
    await page.locator('#layerChoices [data-mode=rain]').click();
    assert.match(await page.locator('#layerMoveCrit').innerText(), /: au sec$/);
    await page.locator('#layerChoices [data-mode=weather]').click();
    assert.equal(await page.locator('#layerMoveCrit').isVisible(), false, 'rien à dire pour le critère par défaut');
    await page.locator('#layerDone').click();
    assert.equal(await page.evaluate(() => $('compareDialog').open), true, 'Bouger reste ouvert');
    await page.waitForFunction(() => document.querySelector('.move-word')?.textContent === 'Reste.');
    assert.match(await page.locator('#moveCrit').innerText(), /Critère : meilleur temps/);
    assert.match(await page.locator('#moveStatus').innerText(), /^Envie : meilleur temps · 1 spot comparé\.$/);

    // L'eau n'a pas de critère météo.
    await page.evaluate(() => $('waterTab').click());
    assert.equal(await page.locator('#moveCrit').isVisible(), false);
    assert.deepEqual(errors, []);
    console.log('bouger-calque-147: ok');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
