'use strict';
// #210 : dans « Je dois partir », le lieu touché finit au milieu de la carte visible (entre la barre de recherche
// et le panneau), même si MapLibre se trompe de décalage (taille de carte faussée sur certains téléphones).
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
    const page = await browser.newPage({ viewport: { width: 412, height: 900 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(new Date('2026-07-14T10:00:00+02:00'));
    await mockNetwork(page, { offset: 7200, now: new Date('2026-07-14T10:00:00+02:00') });
    await page.addInitScript(() => {
      localStorage.setItem('charly-force-intro-seen', 'true'); // #220 : accueil de « Je dois partir » vu
      localStorage.setItem('charly-night-intro-seen', 'true'); // #225
      localStorage.setItem('charly-move-aires', 'false'); // #187 : ce test porte sur tes spots seuls
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      window.navigated = [];
      window.CharlyBridge = {
        configureAlerts() {},
        appearance() {},
        navigate: (lat, lon, name) => window.navigated.push(name)
      };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());

    // 3.4 : démarrage moyen, même si l'on a quitté en immersif.
    assert.equal(await page.locator('body').getAttribute('data-sheet'), 'compact');
    await page.evaluate(() => $('sheetImmersive').click());
    await page.reload();
    await page.waitForFunction(() => window.map && map.getStyle());
    assert.equal(await page.locator('body').getAttribute('data-sheet'), 'compact');
    assert.equal(await page.evaluate(() => $('compareOpen').querySelector(document.body.classList.contains('night-hours') ? 'span.nav-night' : 'span.nav-day').textContent), 'Bouger');

    // Pluie ici (centre de carte 43 N, 3 E) ; soleil à 30 km, à 100 km, à 300 km (trop loin) et sur un lieu à éviter.
    await page.evaluate(() => {
      map.jumpTo({ center: [3, 43], zoom: 8 });
      const km = k => 3 + k / 81.3;
      SPOTS.splice(
        0,
        SPOTS.length,
        { id: 'a', name: 'Plage proche', country: 'France', lat: 43, lon: km(30) },
        { id: 'b', name: 'Causse lointain', country: 'France', lat: 43, lon: km(100) },
        { id: 'c', name: 'Bout du monde', country: 'Espagne', lat: 43, lon: km(300) },
        { id: 'd', name: 'Lieu pénible', country: 'France', lat: 43, lon: km(10), avoid: true }
      );
      window.weather = (place, kind) => {
        const time = [],
          start = new Date(2026, 6, 14);
        for (let i = 0; i < 48; i++) {
          const d = new Date(start.getTime() + i * 3600e3);
          time.push(isoDay(Math.floor(i / 24)) + 'T' + pad(d.getHours()) + ':00');
        }
        const arr = f => time.map((_, i) => f(i % 24));
        const rain = kind === 'rain';
        cached.set(key(place), {
          at: Date.now(),
          data: completeForecast({
            offset: 7200,
            hourly: {
              time,
              temperature_2m: arr(() => (rain ? 17 : 24)),
              apparent_temperature: arr(() => 20),
              wind_gusts_10m: arr(() => 18),
              wind_speed_10m: arr(() => 8),
              wind_direction_10m: arr(() => 0),
              precipitation_probability: arr(() => (rain ? 90 : 5)),
              precipitation: arr(() => (rain ? 2 : 0)),
              weather_code: arr(() => (rain ? 63 : 0)),
              cloud_cover: arr(() => (rain ? 100 : 5))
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
      weather({ lat: 43, lon: 3 }, 'sun');
      for (const s of SPOTS) weather(s, 'sun');
    });

    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => document.querySelector('.move-force'));
    await page.locator('.move-force').click();
    await page.waitForFunction(() => document.querySelectorAll('.water-pin').length === 2);
    // Un téléphone dont la carte se trompe de 170 px vers le haut (le cas signalé : derrière la barre de recherche).
    await page.evaluate(() => {
      const fly = map.flyTo.bind(map);
      map.flyTo = (o, e) => fly({ ...o, offset: o.offset && [o.offset[0], o.offset[1] - 170] }, e);
    });
    const where = i =>
      page.evaluate(i => {
        const top = document.querySelector('.top').getBoundingClientRect().bottom + 10,
          bottom = $('compareDialog').getBoundingClientRect().top - 10,
          pin = document.querySelectorAll('.water-pin-wrap')[i].getBoundingClientRect();
        return { y: pin.bottom, x: (pin.left + pin.right) / 2, goal: (top + bottom) / 2 + 24, top, bottom };
      }, i);
    for (const i of [0, 1]) {
      await page.locator('.move-card').nth(i).click();
      await page.waitForFunction(i => document.querySelectorAll('.water-pin')[i].classList.contains('focused'), i);
      // Le repère se pose au milieu de la carte visible (recalé après le vol si besoin), et y reste : un recadrage
      // tardif (taille du panneau) peut le déplacer, puis le recalage suivant le remet en place.
      const centered = () =>
        page
          .waitForFunction(
            i => {
              const top = document.querySelector('.top').getBoundingClientRect().bottom + 10,
                bottom = $('compareDialog').getBoundingClientRect().top - 10,
                y = document.querySelectorAll('.water-pin-wrap')[i].getBoundingClientRect().bottom;
              return Math.abs(y - ((top + bottom) / 2 + 24)) < 20;
            },
            i,
            { timeout: 5000 }
          )
          .catch(() => {});
      await centered();
      await page.waitForTimeout(700);
      await centered();
      const w = await where(i);
      assert.ok(Math.abs(w.y - w.goal) < 20, 'repère ' + (i + 1) + ' centré : ' + JSON.stringify(w));
      assert.ok(Math.abs(w.x - 412 / 2) < 30, 'centré en largeur : ' + JSON.stringify(w));
      assert.ok(w.y - 40 > w.top, 'pas derrière la barre de recherche');
    }
    assert.deepEqual(errors, []);
    console.log('Je dois partir (#210) : le lieu touché au centre de la carte visible OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exit(1);
  }
})();
