'use strict';
// #182 : « Voir la météo » depuis Bouger ouvre la fiche du spot ET cadre la carte sur le spot et le point de départ.
// #183 : panneau agrandi, contenu défilé : rien ne dépasse au-dessus de la poignée (ni bande, ni coins).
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
      localStorage.setItem('charly-wx-intro-seen', 'true');
      localStorage.setItem('charly-layer', JSON.stringify('wind')); // à l'abri du vent : « Bouge ! » vers la crique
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

    // Bouger : « Bouge ! » vers la crique, puis « Voir la météo ».
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => document.querySelector('.move-word')?.textContent === 'Bouge !');
    await page.getByRole('button', { name: 'Voir la météo de Crique abritée' }).click();
    await page.waitForFunction(() => !$('place').hidden && selected?.name === 'Crique abritée');
    await page.waitForTimeout(800);
    const inside = await page.evaluate(() => {
      const a = freeArea(),
        ok = ([lon, lat]) => {
          const p = map.project([lon, lat]);
          return p.x > a.left && p.x < a.right && p.y > a.top && p.y < a.bottom;
        };
      return { origin: ok([3, 43]), spot: ok([SPOTS[0].lon, SPOTS[0].lat]), zoom: map.getZoom() };
    });
    assert.equal(inside.origin, true, 'le point de départ reste visible au-dessus de la fiche');
    assert.equal(inside.spot, true, 'le spot est visible au-dessus de la fiche');
    assert.ok(inside.zoom <= 13, 'zoom raisonnable');

    // #183 : fiche agrandie et défilée, la poignée couvre tout le haut du panneau.
    await page.evaluate(() => setSheetMode('detail'));
    await page.waitForTimeout(300);
    const grip = await page.evaluate(() => {
      const s = $('sheet');
      s.scrollTop = 80;
      const g = s.querySelector('.sheet-grip').getBoundingClientRect(),
        r = s.getBoundingClientRect(),
        cs = getComputedStyle(s),
        b = k => parseFloat(cs[k]) || 0;
      return {
        gap: g.top - r.top - b('borderTopWidth'),
        left: g.left - r.left - b('borderLeftWidth'),
        width: g.width - (r.width - b('borderLeftWidth') - b('borderRightWidth'))
      };
    });
    assert.ok(Math.abs(grip.gap) < 0.5, 'poignée collée au bord (écart ' + grip.gap + ' px)');
    assert.ok(
      Math.abs(grip.left) < 1.5 && Math.abs(grip.width) < 1.5,
      'poignée sur toute la largeur ' + JSON.stringify(grip)
    );
    assert.deepEqual(errors, []);
    console.log('✓ #182 voir la météo avec le départ, #183 poignée sans filet');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
