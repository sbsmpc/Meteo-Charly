'use strict';
// 3.8 : « Je bouge ou je reste ? » de bout en bout — verdict sans formulaire, options par rayon d'action,
// lieux à éviter et spots hors de portée exclus, demain, « Reste. » quand il fait beau ici, Voir / Y aller.
// Repris de la 3.4 : démarrage sur le panneau moyen, même après un passage en immersif.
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
      weather({ lat: 43, lon: 3 }, 'rain');
      for (const s of SPOTS) weather(s, 'sun');
    });

    // Aucun formulaire : le verdict arrive tout seul.
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => !document.querySelector('#moveVerdict').hidden);
    assert.equal(await page.locator('#moveFrom').innerText(), 'Depuis le centre de la carte');
    assert.equal(await page.locator('.move-word').innerText(), 'Bouge !');
    assert.match(
      await page.locator('.move-sentence').innerText(),
      /^Plage proche, à 35 min : \+\d+ h de soleil, pluie 5 % au lieu de 90 %/
    );
    const cards = await page.$$eval('.move-card', els =>
      els.map(e => [e.dataset.band, e.querySelector('.move-name').textContent, e.classList.contains('best')])
    );
    assert.deepEqual(cards, [
      ['near', 'Plage proche', true],
      ['far', 'Causse lointain', false]
    ]);
    assert.match(
      await page.locator('#moveStatus').innerText(),
      /2 spots comparés/,
      'lieu à éviter et spot à 300 km exclus'
    );
    assert.match(await page.locator('.move-card').first().innerText(), /arrivée vers 11 h/);
    // Refonte : le meilleur spot est dans le bloc « Bouge ! », avec ici / là-bas et une boussole qui pointe vers lui.
    assert.equal(await page.locator('#moveVerdict .move-card.best .move-name').innerText(), 'Plage proche');
    // #188 : la frise « Ici / Là-bas » remplace les barres : pluie ici toute la journée, route puis soleil là-bas.
    assert.equal(await page.locator('#moveVerdict .move-frise').getAttribute('data-crit'), 'sun');
    const rows = await page.$$eval('#moveVerdict .move-frise-cell', els =>
      els.map(e => e.className.split(' ')[1] + ':' + e.textContent)
    );
    assert.equal(rows.length, 20, '10 h → 20 h, deux rangées');
    assert.deepEqual([...new Set(rows.slice(0, 10))], ['bad:🌧️']);
    assert.deepEqual(rows.slice(10), ['road:🚐', ...Array(9).fill('good:☀️')]);
    assert.equal(
      await page.locator('#moveVerdict .move-frise-say').innerText(),
      '🚐 Arrivée vers 11 h · soleil jusqu’à 20 h +9 h de soleil'
    );
    assert.equal(await page.getAttribute('.move-compass', 'aria-label'), 'Cap est vers Plage proche');
    assert.equal(await page.locator('#moveCards .move-others').innerText(), 'AUTRES BONS PLANS');

    // Envie et jour changent le verdict sans autre clic.
    await page.evaluate(() => $('waterTab').click());
    assert.equal(await page.evaluate(() => store.get('charly-move-want')), 'water');
    await page.evaluate(() => $('compareOpen').click());
    await page.locator('#moveWhen [data-when="1"]').click();
    await page.waitForFunction(() => /ici demain/i.test(document.querySelector('.move-here').textContent));

    // Il fait beau ici aussi : « Reste. »
    await page.evaluate(() => weather({ lat: 43, lon: 3 }, 'sun'));
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => document.querySelector('.move-word')?.textContent === 'Reste.');
    assert.match(await page.locator('.move-sentence').innerText(), /Nulle part mieux à portée de volant/);
    assert.equal(await page.locator('.move-card').count(), 0);
    assert.equal(
      await page.locator('#compareDialog').evaluate(e => e.scrollWidth <= e.clientWidth + 1),
      true,
      'aucun débordement horizontal'
    );

    // #28 : « Je dois partir » — on part quand même : le meilleur ailleurs, dit franchement face à ici.
    await page.locator('.move-force').click();
    await page.waitForFunction(() => $('moveVerdict').dataset.verdict === 'forced');
    assert.equal(await page.locator('.move-word').innerText(), 'Pars sans regret.');
    assert.match(
      await page.locator('.move-sentence').innerText(),
      /^Plage proche, à 35 min : le temps y sera comparable/
    );
    assert.equal(await page.locator('.move-card').count(), 2);
    assert.equal(await page.locator('.move-card.best .move-name').innerText(), 'Plage proche');
    assert.match(await page.locator('.move-card.best .move-vs').innerText(), /Comme ici/);
    assert.match(await page.locator('#moveStatus').innerText(), /^Je dois partir · 2 spots ailleurs/);
    // #59 : les propositions apparaissent sur la carte, numérotées comme leurs cartes, avec le ciel à l'arrivée.
    await page.waitForFunction(() => document.querySelectorAll('.water-pin').length === 2);
    const pins = await page.evaluate(() =>
      [...document.querySelectorAll('.water-pin')].map(p => p.textContent + '|' + p.getAttribute('aria-label'))
    );
    assert.deepEqual(pins, ['☀️1|N° 1 · Plage proche', pins[1]]);
    assert.match(pins[1], /^.+2\|N° 2 · /);
    assert.equal(await page.locator('.move-card.best .move-rank').innerText(), '☀️ 1');
    if (process.env.CHARLY_SHOTS) await page.screenshot({ path: process.env.CHARLY_SHOTS + '/partir-carte.png' });
    await page.locator('.water-pin').nth(1).click();
    assert.equal(await page.locator('.move-card').nth(1).getAttribute('class'), 'move-card focused');
    assert.equal(await page.evaluate(() => Charly.move.reduced), true, 'toucher un repère réduit le panneau');
    await page.evaluate(() => Charly.move.setReduced(false, false));
    // Pluie partout ailleurs : « Le moins pire », sans faux avantages.
    await page.evaluate(() => {
      for (const s of SPOTS) weather(s, 'rain');
      Charly.move.run();
    });
    await page.waitForFunction(() => document.querySelector('.move-word')?.textContent === 'Le moins pire :');
    assert.match(await page.locator('.move-card.best .move-vs').innerText(), /Moins beau qu’ici/);
    // Retour au verdict normal, et une nouvelle ouverture repart du verdict normal.
    await page.locator('#moveVerdict button', { hasText: 'Revenir au verdict' }).click();
    await page.waitForFunction(() => document.querySelector('.move-word')?.textContent === 'Reste.');
    assert.equal(await page.locator('.water-pin').count(), 0, 'repères retirés hors « Je dois partir »');
    // Retours 4.3 : panneau réduit, « Je dois partir » reste là.
    await page.locator('#moveGrip').click();
    assert.equal(await page.evaluate(() => Charly.move.reduced), true);
    await page.locator('.move-force').click();
    await page.waitForFunction(() => $('moveVerdict').dataset.verdict === 'forced');
    assert.equal(await page.locator('#moveVerdict button', { hasText: 'Revenir au verdict' }).isVisible(), true);
    await page.locator('#moveGrip').click();
    await page.evaluate(() => {
      for (const s of SPOTS) weather(s, 'sun');
    });
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => document.querySelector('.move-word')?.textContent === 'Reste.');

    // De nouveau la pluie : « Y aller » lance la navigation, « Voir la météo » ouvre la fiche du spot.
    await page.evaluate(() => weather({ lat: 43, lon: 3 }, 'rain'));
    await page.locator('#moveWhen [data-when="0"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.move-card').length === 2);
    await page.locator('.move-card.best button', { hasText: 'Y aller' }).click();
    assert.deepEqual(await page.evaluate(() => window.navigated), ['Plage proche']);
    await page.locator('.move-card.best button', { hasText: 'Voir la météo' }).click();
    assert.equal(await page.locator('#compareDialog').isVisible(), false);
    assert.equal(await page.evaluate(() => selected?.name), 'Plage proche');
    assert.equal(await page.locator('body').getAttribute('data-sheet'), 'compact');

    // Retour Android : réduit d'abord le panneau (#55), puis le ferme.
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => !document.querySelector('#moveVerdict').hidden);
    assert.equal(await page.evaluate(() => window.charlyBack()), true);
    assert.deepEqual(await page.evaluate(() => [$('compareDialog').open, Charly.move.reduced]), [true, true]);
    assert.equal(await page.evaluate(() => window.charlyBack()), true);
    assert.equal(await page.locator('#compareDialog').isVisible(), false);
    assert.deepEqual(errors, []);
    console.log('Je bouge ou je reste ? : verdict, rayons, exclusions, envie, demain, Reste, Y aller, Voir, retour OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  if (failed) process.exit(1);
})();
