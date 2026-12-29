'use strict';
// 4.8.4 : Mon solaire dans sa fenêtre (#146), panneau moyen de Bouger calé sur son contenu (#148),
// panneau principal qui s'agrandit même si Android annule le geste (#135), cible pour placer un spot (#143).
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
    assert.equal(
      await page.evaluate(
        () =>
          $('compareOpen').querySelector(
            document.body.classList.contains('night-hours') ? 'span.nav-night' : 'span.nav-day'
          ).textContent
      ),
      'Bouger'
    );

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
      weather({ lat: 43, lon: 3 }, 'rain');
      for (const s of SPOTS) weather(s, 'sun');
    });

    // Aucun formulaire : le verdict arrive tout seul.
    const box = sel =>
      page.evaluate(s => {
        const d = document.querySelector(s);
        return { h: d.clientHeight, sh: d.scrollHeight };
      }, sel);

    // #148 : Bouge ! en panneau moyen : pas de défilement interne, la réponse et « Y aller » sont visibles.
    await page.setViewportSize({ width: 360, height: 640 });
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => $('moveVerdict').dataset.verdict === 'move');
    await page.evaluate(() => Charly.move.setReduced(true));
    await page.waitForTimeout(400);
    let b = await box('#compareDialog');
    // Ce qui compte : la réponse et « Y aller » visibles sans défiler. Comparer scrollHeight au pixel près
    // échouait sur la CI (5 à 7 px de plus avec ses polices) alors que tout restait visible.
    const inView = sel =>
      page.evaluate(s => {
        const d = $('compareDialog').getBoundingClientRect(),
          e = document.querySelector(s).getBoundingClientRect();
        return e.top >= d.top && e.bottom <= d.bottom + 1;
      }, sel);
    assert.ok(await inView('.move-word'), 'verdict visible sans défiler : ' + JSON.stringify(b));
    assert.ok(await inView('.move-hero-card button'), '« Y aller » visible sans défiler : ' + JSON.stringify(b));
    assert.ok(b.h < 600, 'panneau moyen plus bas que le grand : ' + b.h);
    assert.equal(await page.locator('.move-hero-card button', { hasText: 'Y aller' }).isVisible(), true);
    // Glisser vers le haut n'importe où sur le panneau moyen l'agrandit, sans toucher le bouton dessous.
    const card = await page.locator('.move-hero-card').boundingBox();
    await page.mouse.move(card.x + 40, card.y + card.height - 30);
    await page.mouse.down();
    await page.mouse.move(card.x + 40, card.y + card.height - 110, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(() => !$('compareDialog').classList.contains('reduced'));
    assert.deepEqual(await page.evaluate(() => window.navigated), []);
    // Reste. et « Je dois partir » tiennent aussi sans défilement en panneau moyen.
    await page.evaluate(() => {
      for (const s of SPOTS) weather(s, 'rain');
    });
    await page.locator('#compareDialog .spot-head button', { hasText: '✕' }).click();
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => $('moveVerdict').dataset.verdict === 'stay');
    await page.evaluate(() => Charly.move.setReduced(true));
    await page.waitForTimeout(400);
    b = await box('#compareDialog');
    assert.ok(b.sh <= b.h + 1, 'Reste. sans défilement : ' + JSON.stringify(b));
    await page.locator('.move-force').click();
    await page.waitForFunction(() => $('moveVerdict').dataset.verdict === 'forced');
    await page.waitForTimeout(400);
    b = await box('#compareDialog');
    assert.ok(b.sh <= b.h + 1, 'Je dois partir sans défilement : ' + JSON.stringify(b));
    // #157 : passer de la 1re à la 2e proposition (glissé horizontal qui dérive vers le haut, puis Android
    // annule le geste pour faire défiler les cartes) laisse le panneau moyen.
    const swipe = (dx, dy, cancel) =>
      page.evaluate(
        ([dx, dy, cancel]) => {
          const c = document.querySelector('#moveCards .move-card'),
            r = c.getBoundingClientRect(),
            x = r.left + r.width / 2,
            y = r.top + 30,
            at = (type, px, py) =>
              c.dispatchEvent(
                new PointerEvent(type, {
                  bubbles: true,
                  pointerId: 9,
                  pointerType: 'touch',
                  isPrimary: true,
                  button: 0,
                  buttons: type === 'pointercancel' || type === 'pointerup' ? 0 : 1,
                  clientX: px,
                  clientY: py
                })
              );
          at('pointerdown', x, y);
          at('pointermove', x - dx / 2, y + dy / 2);
          at('pointermove', x - dx, y + dy);
          if (cancel) at('pointercancel', 0, 0);
          else at('pointerup', x - dx, y + dy);
          return $('compareDialog').classList.contains('reduced');
        },
        [dx, dy, cancel]
      );
    assert.equal(await swipe(140, -40, true), true, 'glissé horizontal + annulation : reste moyen');
    assert.equal(await swipe(140, -40, false), true, 'glissé horizontal qui dérive : reste moyen');
    assert.equal(await swipe(0, -70, false), false, 'un vrai glissé vers le haut agrandit toujours');
    await page.evaluate(() => Charly.move.setReduced(true));
    await page.waitForTimeout(400);
    await page.evaluate(() => Charly.move.setReduced(false));
    await page.locator('#compareDialog .spot-head button', { hasText: '✕' }).click();

    // #135 : la barre du panneau s'agrandit dès 24 px glissés, même si Android annule ensuite le geste.
    await page.evaluate(() => selectSpot(0));
    await page.waitForFunction(() => document.body.dataset.sheet === 'compact');
    await page.evaluate(() => {
      const g = document.querySelector('.sheet-grip'),
        r = g.getBoundingClientRect(),
        at = (type, y) =>
          g.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              pointerId: 7,
              pointerType: 'touch',
              isPrimary: true,
              button: 0,
              buttons: type === 'pointercancel' ? 0 : 1,
              clientX: r.left + 20,
              clientY: y
            })
          );
      at('pointerdown', r.top + 12);
      at('pointermove', r.top - 30);
      at('pointercancel', 0);
    });
    assert.equal(await page.locator('body').getAttribute('data-sheet'), 'detail');

    // #146 : l'écran Calques ne contient plus les réglages solaires ; Plus › Mon solaire a sa fenêtre.
    await page.evaluate(() => $('layersFab').click());
    assert.equal(await page.locator('#layerDialog #solarSettings').count(), 0);
    await page.locator('#layerClose').click();
    await page.evaluate(() => $('menuOpen').click());
    await page.locator('#solarOpen').click();
    assert.equal(await page.locator('#solarDialog').isVisible(), true);
    assert.equal(await page.evaluate(() => $('menuDialog').open), true, '#160 : Plus reste dessous');
    await page.locator('#solarWp').fill('400');
    await page.locator('#solarSave').click();
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('charly-solar-settings'))), {
      wp: 400,
      efficiency: 75
    });
    assert.equal(await page.evaluate(() => window.charlyBack()), true);
    assert.equal(await page.locator('#solarDialog').isVisible(), false);
    assert.equal(await page.evaluate(() => window.charlyBack() && !$('menuDialog').open), true, 'puis Plus');

    // #143 : « Sur la carte » montre une cible au centre ; « Placer ici » reprend le centre de la carte.
    await page.evaluate(() => Charly.addSpotAt(43.1, 3.2));
    await page.locator('#spotMap').click();
    assert.equal(await page.locator('.spot-picker-target').isVisible(), true);
    assert.equal(await page.locator('#sheet').isVisible(), false);
    assert.deepEqual(
      await page.evaluate(() => [map.getCenter().lat, map.getCenter().lng].map(v => +v.toFixed(3))),
      [43.1, 3.2]
    );
    await page.evaluate(() => map.jumpTo({ center: [3.5, 42.9] }));
    await page.locator('#spotPickOk').click();
    assert.deepEqual(await page.evaluate(() => [$('spotLat').value, $('spotLon').value]), ['42.9000000', '3.5000000']);
    assert.equal(await page.locator('#spotEditor').isVisible(), true);
    assert.equal(await page.locator('#spotPicker').isVisible(), false);
    // Retour Android pendant le choix : on revient au formulaire, coordonnées inchangées.
    await page.locator('#spotMap').click();
    assert.equal(await page.evaluate(() => window.charlyBack()), true);
    assert.deepEqual(
      await page.evaluate(() => [$('spotLat').value, document.body.classList.contains('spot-picking')]),
      ['42.9000000', false]
    );
    assert.deepEqual(errors, []);
    console.log('4.8.4 : Mon solaire, Bouger moyen, panneau qui s’agrandit, cible de placement OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  if (failed) process.exit(1);
})();
