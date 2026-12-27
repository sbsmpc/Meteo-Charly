'use strict';
// 4.5 (#88) : « Je dois partir » de nuit (délogé à 3 h du matin). Un geste depuis Bouger, le lieu de nuit le plus
// proche (tes spots de nuit, puis les aires intégrées), sans attendre le réseau, écran sombre, « Y aller » en gros.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

const lon = km => 3 + km / 81.3; // à 43° de latitude, 1° de longitude ≈ 81,3 km
// Types : 0 aire, 1 parking, 2 vidange.
const BUNDLE = {
  version: 1,
  generated: '2026-12-18',
  rows: [
    ['N1', 43, lon(8), 0, 'Aire du lac', 1, ''],
    ['N2', 43, lon(10), 1, 'Parking du stade', 0, ''],
    ['N3', 43, lon(4), 2, 'Vidange seule', 2, ''],
    ['N4', 43, lon(1), 0, 'Aire trop près', 0, '']
  ]
};

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const night = new Date('2026-07-14T03:00:00+02:00');
    await page.clock.setFixedTime(night);
    await mockNetwork(page, { offset: 7200, now: night });
    await page.route('**/public-spots.json', r => r.fulfill({ json: BUNDLE }));
    let forecasts = 0;
    page.on('request', r => r.url().includes('api.open-meteo.com') && forecasts++);
    await page.addInitScript(() => {
      localStorage.setItem('charly-force-intro-seen', 'true'); // #220 : accueil de « Je dois partir » vu
      localStorage.setItem('charly-night-intro-seen', 'true'); // #225
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 9 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      window.bars = [];
      window.CharlyBridge = { ...window.CharlyBridge, appearance: dark => window.bars.push(dark) };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.evaluate(() => {
      map.jumpTo({ center: [3, 43], zoom: 9 });
      const at = k => 3 + k / 81.3;
      SPOTS.splice(
        0,
        SPOTS.length,
        { id: 'b', name: 'Bivouac du col', country: 'France', category: 'Bivouac', lat: 43, lon: at(15) },
        { id: 'v', name: 'Belvédère', country: 'France', category: 'Point de vue', lat: 43, lon: at(5) },
        { id: 'f', name: 'Plage secrète', country: 'France', favorite: true, lat: 43, lon: at(40) },
        { id: 'x', name: 'Aire à éviter', country: 'France', category: 'Bivouac', avoid: true, lat: 43, lon: at(6) }
      );
    });
    const settle = () =>
      page.waitForFunction(
        () => !$('moveVerdict').hidden && !$('compareDialog').classList.contains('move-busy'),
        null,
        {
          timeout: 15000
        }
      );
    const names = () => page.$$eval('.move-card .move-name', els => els.map(e => e.textContent));

    // 4.6 : de nuit, le bouton central de la barre devient « Partir » (van phares allumés) et va droit au départ.
    assert.equal(await page.locator('#jellyFabMain .nav-night').first().isVisible(), true);
    assert.equal(await page.evaluate(() => $('compareOpen').querySelector(document.body.classList.contains('night-hours') ? 'span.nav-night' : 'span.nav-day').textContent), 'Partir');
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => $('moveVerdict').dataset.verdict === 'night');
    assert.equal(await page.textContent('#moveTitle'), '🌙 Partir de nuit');
    assert.equal(await page.locator('#moveIntro').isVisible(), false);
    // Revenir au verdict météo : le bouton « Délogé ? Partir maintenant » reste à portée.
    await page.waitForFunction(() => /à portée\.$/.test($('moveStatus').textContent), null, { timeout: 15000 });
    await page.locator('.move-verdict .move-force').click();
    await settle();
    assert.equal(await page.locator('#moveNightGo').isVisible(), true);
    // La nuit de l'aire n'est pas encore connue (on oublie sa prévision pour la suite).
    await page.evaluate(() => cached.delete(key({ lat: 43, lon: 3 + 8 / 81.3 })));

    // Un geste : sans attendre le réseau (coupé), le lieu de nuit le plus proche à plus de 3 km.
    await page.evaluate(() => {
      window.testOffline = true;
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => !window.testOffline });
    });
    const before = forecasts;
    await page.locator('#moveNightGo').click();
    await page.waitForFunction(() => $('moveVerdict').dataset.verdict === 'night');
    assert.equal(forecasts, before, 'de nuit, sans réseau : aucune requête');
    assert.equal(await page.evaluate(() => $('compareDialog').classList.contains('move-night')), true);
    assert.equal(await page.locator('#moveNightGo').isVisible(), false);
    // La barre du bas passe au noir de la feuille, et les barres Android en sombre (pont appearance).
    assert.equal(
      await page.evaluate(() => getComputedStyle(document.querySelector('.bottom-nav')).backgroundColor),
      'rgb(7, 11, 22)'
    );
    assert.equal(await page.evaluate(() => window.bars.at(-1)), true);
    assert.equal(await page.locator('.move-word').innerText(), '🌙 Aire du lac');
    assert.match(await page.locator('.move-sentence').innerText(), /^À \d+ min · aire camping-car\.$/);
    // Bivouac et parking ont tous deux une nuit agitée prévue (rafales à 68 km/h) : le bivouac, plus près en coût, passe devant.
    // Ni le point de vue, ni la vidange seule, ni l'aire à 1 km, ni le lieu à éviter ; le favori loin passe après.
    assert.deepEqual(await names(), ['Aire du lac', 'Bivouac du col', 'Parking du stade']);
    assert.match(
      await page.locator('#moveStatus').innerText(),
      /Partir de nuit · 4 lieux de nuit à portée · sans réseau/
    );
    // La nuit du bivouac est connue (prévision enregistrée par le premier calcul) ; pas celle de l'aire.
    const stats = await page.$$eval('.move-card .move-stats', els => els.map(e => e.textContent));
    assert.match(stats[1], /^🌬️ rafales 68 km\/h · .* · 🌡️ \d+°$/);
    assert.equal(stats[0], 'Pas de prévision enregistrée pour cette nuit');
    // « Y aller » en gros, directement dans le verdict ; repères 🌙 numérotés sur la carte.
    const go = await page.locator('.move-verdict .move-night-go').boundingBox();
    assert.ok(go.height >= 60, 'bouton Y aller assez gros : ' + go.height);
    assert.equal(await page.locator('.water-pin').count(), 3);
    assert.match(await page.locator('.water-pin').first().innerText(), /🌙/);
    await page.evaluate(() => {
      window.went = null;
      window.CharlyBridge = { ...window.CharlyBridge, navigate: (lat, lon, name) => (window.went = name) };
    });
    await page.locator('.move-verdict .move-night-go').click();
    assert.equal(await page.evaluate(() => window.went), 'Aire du lac');

    // Retour au verdict : le mode nuit s'efface.
    await page.locator('.move-verdict .move-force').click();
    await settle();
    assert.equal(await page.evaluate(() => $('compareDialog').classList.contains('move-night')), false);
    assert.equal(await page.evaluate(() => window.bars.at(-1)), false);
    assert.notEqual(
      await page.evaluate(() => getComputedStyle(document.querySelector('.bottom-nav')).backgroundColor),
      'rgb(7, 11, 22)'
    );
    assert.equal(await page.locator('#moveNightGo').isVisible(), true);

    // Avec du réseau : la nuit des lieux proposés est mise à jour, puis reclassée.
    await page.evaluate(() => (window.testOffline = false));
    await page.locator('#moveNightGo').click();
    await page.waitForFunction(() => /\d+ lieux de nuit à portée\.$/.test($('moveStatus').textContent), null, {
      timeout: 15000
    });
    assert.ok(forecasts > before, 'prévisions des lieux proposés demandées');
    assert.match((await page.$$eval('.move-card .move-stats', els => els.map(e => e.textContent)))[0], /°$/);

    // Logique pure : nuit agitée pénalisée, favori préféré, rien à moins d'une heure dit.
    const pure = await page.evaluate(() => {
      const o = { lat: 43, lon: 3 },
        at = k => 3 + k / 81.3;
      const a = CharlyMove.nightEscape({
        origin: o,
        candidates: [
          { lat: 43, lon: at(10), name: 'Venteux', kind: 'spot', night: { gust: 70, rain: 0 } },
          { lat: 43, lon: at(14), name: 'Abrité', kind: 'spot', night: { gust: 15, rain: 0 } },
          { lat: 43, lon: at(18), name: 'Favori', kind: 'aire', favorite: true }
        ]
      });
      const far = CharlyMove.nightEscape({
        origin: o,
        candidates: [{ lat: 43, lon: at(120), name: 'Loin', kind: 'spot' }]
      });
      return { a: a.options.map(x => x.d.name), far: far.far, farName: far.best?.d.name };
    });
    assert.deepEqual(pure, { a: ['Abrité', 'Favori', 'Venteux'], far: true, farName: 'Loin' });

    // De jour : pas de bouton de nuit, « Je dois partir » garde le classement météo.
    await page.locator('#compareClose').click();
    await page.clock.setFixedTime(new Date('2026-07-14T15:00:00+02:00'));
    await page.reload();
    await page.waitForFunction(() => window.map && map.getStyle());
    assert.equal(await page.evaluate(() => $('compareOpen').querySelector(document.body.classList.contains('night-hours') ? 'span.nav-night' : 'span.nav-day').textContent), 'Bouger');
    await page.evaluate(() => $('compareOpen').click());
    await settle();
    assert.equal(await page.locator('#moveNightGo').isVisible(), false);

    assert.deepEqual(errors, []);
    console.log('Partir de nuit : un geste, lieu de nuit le plus proche, sans réseau, écran sombre, gros boutons OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
