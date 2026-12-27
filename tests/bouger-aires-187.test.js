'use strict';
// #187 : Bouger compare aussi les aires intégrées : au plus les 50 aires et parkings les plus proches du départ
// (règle du propriétaire, pour le quota Open-Meteo), en plus de tes spots. Utile dès le premier lancement
// (aucun spot), vidanges exclues, à gain égal ton spot passe devant, « ＋ Adopter », « 🚐 + aires » désactivable.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

const km = k => +(3 + k / 81.3).toFixed(5); // longitude à k km à l'est de 43 N, 3 E
// Une aire ensoleillée à 30 km, un parking sous la pluie à 20 km, une vidange au soleil à 15 km (exclue),
// et 55 aires pluvieuses de 50 à 104 km : seules les 50 plus proches au total sont interrogées.
const ROWS = [
  ['A1', 43, km(30), 0, 'Aire du Lac', 0],
  ['P1', 43, km(20), 1, 'Parking du port', 0],
  ['V1', 43, km(15), 2, 'Vidange du bourg', 0],
  ...Array.from({ length: 55 }, (_, i) => ['F' + i, 43.3, km(50 + i), 0, 'Aire lointaine ' + i, 0])
];
const SUNNY = ['A1', 'V1'];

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
    await page.route('**/public-spots.json', r =>
      r.fulfill({ json: { version: 1, generated: '2026-12-18', rows: ROWS } })
    );
    let calls = 0;
    // Les prévisions des lieux ; la requête multi-modèles de l'indice de confiance (#192) est comptée à part.
    page.on('request', r => r.url().includes('api.open-meteo.com') && !r.url().includes('models=') && calls++);
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-move-intro-seen', 'true');
      localStorage.setItem('charly-wx-intro-seen', 'true');
      localStorage.setItem('charly-spots-v1', '[]');
      localStorage.setItem('charly-welcome-done', 'true');
      window.CharlyBridge = { configureAlerts() {}, appearance() {}, navigate() {} };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.evaluate(async sunny => {
      map.jumpTo({ center: [3, 43], zoom: 8 });
      await Charly.aires.load();
      window.weather = (place, kind) => {
        const time = [],
          start = new Date(2026, 6, 14);
        for (let i = 0; i < 48; i++) {
          const d = new Date(start.getTime() + i * 3600e3);
          time.push(isoDay(Math.floor(i / 24)) + 'T' + pad(d.getHours()) + ':00');
        }
        const arr = f => time.map((_, i) => f(i % 24)),
          rain = kind === 'rain';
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
      for (const p of Charly.aires.places) weather(p, sunny.includes(p.id) ? 'sun' : 'rain');
    }, SUNNY);
    const openMove = async () => {
      await page.evaluate(() => $('compareOpen').click());
      await page.waitForFunction(() => !$('moveVerdict').hidden && !$('compareDialog').classList.contains('move-busy'));
    };

    // 1. Aucun spot : l'accueil annonce les aires, et Bouger propose une aire réelle, avec son gain.
    await page.evaluate(() => store.set('charly-move-intro-seen', false));
    await page.evaluate(() => $('compareOpen').click());
    assert.equal(
      await page.locator('#moveIntroSpots').innerText(),
      '◆\nTes spots et les 50 aires les plus proches, jusqu’à 3 h 30 de route, aujourd’hui ou demain.'
    );
    await page.locator('#moveIntroGo').click();
    await page.waitForFunction(() => !$('moveVerdict').hidden && !$('compareDialog').classList.contains('move-busy'));
    assert.equal(await page.locator('#moveAires').getAttribute('aria-pressed'), 'true', 'activé par défaut');
    assert.equal(await page.locator('.move-word').innerText(), 'Bouge !');
    assert.match(await page.locator('.move-sentence').innerText(), /^Aire du Lac, à 35 min : \+\d+ h de soleil/);
    assert.equal(await page.locator('#moveVerdict .move-found').innerText(), '🚐 Aire découverte par Charly');
    assert.match(await page.locator('#moveStatus').innerText(), /50 spots comparés \(dont 50 aires intégrées\)/);
    assert.equal(calls, 0, 'prévisions en cache : aucun appel');
    // La vidange ensoleillée, plus proche, aurait gagné : elle n'est pas candidate (aires et parkings seulement).

    // 2. « ＋ Adopter » : l'aire devient un de tes spots (formulaire prérempli).
    await page.evaluate(() => {
      window.added = [];
      Charly.addSpotAt = (...a) => window.added.push(a);
    });
    await page.locator('#moveVerdict .move-adopt').click();
    assert.equal(await page.evaluate(() => $('compareDialog').open), false);
    const added = await page.evaluate(() => window.added[0]);
    assert.deepEqual(added.slice(0, 4), [43, ROWS[0][2], 'Aire du Lac', 'Aire de camping-car']);

    // 3. « Voir la météo » d'une aire : la fiche du lieu s'ouvre.
    await openMove();
    await page.locator('#moveVerdict .move-hero-card button', { hasText: 'Voir la météo' }).click();
    await page.waitForFunction(() => !$('place').hidden);
    assert.match(await page.locator('#place').innerText(), /Aire du Lac/);

    // 4. À gain égal, ton spot passe devant l'aire (à 100 m d'elle, même météo).
    // (« Voir la météo » a cadré la carte ailleurs : on revient au même point de départ.)
    await page.evaluate(lon => {
      closePlace();
      map.jumpTo({ center: [3, 43], zoom: 8 });
      SPOTS.push({ id: 's1', name: 'Mon coin', country: 'France', lat: 43.0009, lon });
      weather(SPOTS[0], 'sun');
    }, ROWS[0][2]);
    await openMove();
    assert.match(await page.locator('.move-sentence').innerText(), /^Mon coin, à /);
    assert.equal(await page.locator('#moveVerdict .move-found').count(), 0);
    assert.match(await page.locator('#moveStatus').innerText(), /51 spots comparés \(dont 50 aires intégrées\)/);

    // 5. « 🚐 + aires » éteint : tes spots seulement, choix gardé.
    await page.evaluate(() => SPOTS.splice(0, SPOTS.length));
    await page.locator('#moveAires').click();
    await page.waitForFunction(() => $('moveAires').getAttribute('aria-pressed') === 'false');
    await page.waitForFunction(() => $('moveVerdict').dataset.verdict === 'stay');
    assert.match(await page.locator('.move-sentence').innerText(), /pas encore de spot/);
    assert.equal(await page.evaluate(() => store.get('charly-move-aires')), false);
    await page.locator('#moveAires').click();
    await page.waitForFunction(() => $('moveVerdict').dataset.verdict === 'move');

    // 6. Quota : sans prévision en cache, une ouverture = ici + 50 aires, par paquets de 20 → 3 requêtes.
    await page.locator('#compareClose').click();
    await page.evaluate(() => cached.clear());
    calls = 0;
    await openMove();
    assert.equal(calls, 3, 'ici + 50 aires en 3 requêtes groupées');
    assert.deepEqual(errors, []);
    console.log('Bouger et les aires intégrées (#187) : 50 plus proches, aucun spot, Adopter, priorité, réglage OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
