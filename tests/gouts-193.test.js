'use strict';
// #193 (étape 1) : « Mes goûts météo » dans Réglages : température idéale (10 à 32°) et tolérance au vent.
// Bouger s'en sert : la douceur vise ta température, et les rafales comptent plus ou moins. L'ancienne préférence
// 3.4 (charly-compare-prefs.temp), qui n'était plus réglable, sert de valeur de départ.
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
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-move-intro-seen', 'true');
      localStorage.setItem('charly-wx-intro-seen', 'true');
      localStorage.setItem('charly-move-aires', 'false');
      localStorage.setItem('charly-compare-prefs', JSON.stringify({ temp: 26 })); // réglée en 3.4
      window.CharlyBridge = { configureAlerts() {}, appearance() {}, navigate() {} };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());

    // 1. Réglages : la section, l'ancienne préférence reprise, le vent « Ça va » par défaut.
    await page.evaluate(() => $('settingsOpen').click());
    assert.equal(await page.locator('.taste-setting h3').innerText(), 'MES GOÛTS MÉTÉO');
    assert.equal(await page.locator('#tasteTempValue').innerText(), '26°');
    assert.equal(await page.inputValue('#tasteTemp'), '26');
    assert.equal(await page.locator('[data-wind-choice][aria-pressed=true]').innerText(), 'Ça va');
    // Curseur : l'étiquette suit le doigt, le réglage est gardé au lâcher.
    await page.locator('#tasteTemp').fill('22');
    assert.equal(await page.locator('#tasteTempValue').innerText(), '22°');
    assert.deepEqual(await page.evaluate(() => store.get('charly-tastes')), { temp: 22, wind: 'normal' });
    await page.locator('[data-wind-choice=low]').click();
    assert.equal(await page.locator('[data-wind-choice=low]').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await page.evaluate(() => CharlyTastes.get()), { temp: 22, wind: 'low' });
    await page.locator('#settingsClose').click();

    // Ici et à 30 km : grand soleil, sec. Ici 28° et 26 km/h de rafales ; là-bas 21° et 5 km/h.
    const seed = () =>
      page.evaluate(() => {
        map.jumpTo({ center: [3, 43], zoom: 8 });
        SPOTS.splice(0, SPOTS.length, { id: 'a', name: 'Crique', country: 'France', lat: 43, lon: 3 + 30 / 81.3 });
        const weather = (place, t, gust) => {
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
                temperature_2m: arr(t),
                apparent_temperature: arr(t),
                wind_gusts_10m: arr(gust),
                wind_speed_10m: arr(gust / 2),
                wind_direction_10m: arr(0),
                precipitation_probability: arr(0),
                precipitation: arr(0),
                weather_code: arr(0),
                cloud_cover: arr(0)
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
        weather({ lat: 43, lon: 3 }, 28, 26);
        weather(SPOTS[0], 21, 5);
      });
    const verdict = async (layer, tastes) => {
      await page.evaluate(
        ([l, t]) => {
          store.set('charly-layer', l);
          store.set('charly-tastes', t);
        },
        [layer, tastes]
      );
      await page.reload();
      await page.waitForFunction(() => window.map && map.getStyle());
      await seed();
      await page.evaluate(() => $('compareOpen').click());
      await page.waitForFunction(() => !$('moveVerdict').hidden && !$('compareDialog').classList.contains('move-busy'));
      return page.locator('.move-word').innerText();
    };

    // 2. Température (calque Temp.) : à 22°, la fraîcheur de la crique vaut la route ; à 28°, on reste au chaud.
    assert.equal(await verdict('temperature', { temp: 22, wind: 'normal' }), 'Bouge !');
    assert.equal(await page.locator('#moveCrit').innerText(), '🧭 Critère : douceur (22°) · changer ›');
    assert.equal(await verdict('temperature', { temp: 28, wind: 'normal' }), 'Reste.');
    assert.match(await page.locator('#moveCrit').innerText(), /douceur \(28°\)/);

    // 3. Vent (calque Rafales) : 26 km/h ici. « Je l'évite » → on part à l'abri ; « J'adore » → ça ne gêne pas.
    assert.equal(await verdict('gust', { temp: 22, wind: 'low' }), 'Bouge !');
    assert.equal(await verdict('gust', { temp: 22, wind: 'high' }), 'Reste.');
    assert.deepEqual(errors, []);
    console.log('Mes goûts météo (#193) : réglages, reprise 3.4, douceur et vent dans Bouger OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
