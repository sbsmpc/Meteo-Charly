'use strict';
// 3.9 : retours #7 et #8 — « Gratuit seulement » (règle pure) et « Bouger » réduit à deux envies,
// dont « Besoin d'eau » : les lieux avec eau les plus proches, aires embarquées et spots perso.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');
const load = (file, name) => {
  const ctx = {};
  require('node:vm').runInNewContext(
    ['i18n.js', 'locales/fr.js', file]
      .map(f => require('node:fs').readFileSync(path.join(root, f), 'utf8'))
      .join('\n') +
      ';this.' +
      name +
      ' = ' +
      name +
      ';',
    ctx
  );
  return ctx[name];
};
const N = load('night-score.js', 'CharlyNight'),
  M = load('move-score.js', 'CharlyMove');

/* ---------- #7 : qui reste avec « Gratuit seulement » ---------- */
assert.equal(N.freeOk({ kind: 'aire', free: true }), true);
assert.equal(N.freeOk({ kind: 'aire', free: false }), false);
assert.equal(N.freeOk({ kind: 'aire', free: null }), false, 'prix inconnu : écarté');
assert.equal(N.freeOk({ kind: 'spot', spotKind: 'Camping' }), true, '#9 : case décochée = gratuit');
assert.equal(N.freeOk({ kind: 'spot', spotKind: 'Nature', paid: true }), false, 'case « Payant » cochée');

/* ---------- #8 : les plus proches, distincts, à portée ---------- */
const at = km => ({ lat: 43, lon: 3 + km / 81.3 });
const w = M.water({
  origin: { lat: 43, lon: 3 },
  places: [
    { name: 'Loin', ...at(400) },
    { name: 'B', ...at(20) },
    { name: 'A', ...at(5) },
    { name: 'A bis', ...at(5.1) },
    { name: 'C', ...at(60) },
    { name: 'D', ...at(90) }
  ]
});
assert.deepEqual(
  Array.from(w.options, o => o.d.name),
  ['A', 'B', 'C'],
  'trois lieux, un doublon à 100 m écarté'
);
assert.equal(w.options[0].band.id, 'near');
assert.equal(w.compared, 5, 'au-delà de 3 h 30 : ignoré');

const BUNDLE = {
  version: 1,
  generated: '2026-12-17',
  rows: [
    ['N1', 43, 3 + 5 / 81.3, 0, 'Aire sans eau', 16, ''],
    ['N2', 43, 3 + 12 / 81.3, 2, 'Borne du port', 1 | 2 | 16, ''],
    ['N3', 43, 3 + 40 / 81.3, 0, 'Aire des Sources', 1 | 32, '10 €/nuit']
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
    await page.clock.setFixedTime(new Date('2026-07-14T10:00:00+02:00'));
    await mockNetwork(page, { offset: 7200, now: new Date('2026-07-14T10:00:00+02:00') });
    await page.route('**/public-spots.json', r => r.fulfill({ json: BUNDLE }));
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-move-want', JSON.stringify('calm')); // ancien choix 3.8
      window.navigated = [];
      window.CharlyBridge = {
        configureAlerts() {},
        appearance() {},
        navigate: (lat, lon, name) => window.navigated.push(name)
      };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.evaluate(() => {
      map.jumpTo({ center: [3, 43], zoom: 8 });
      const km = k => 3 + k / 81.3;
      SPOTS.splice(
        0,
        SPOTS.length,
        {
          id: 'f',
          name: 'Fontaine du hameau',
          country: 'France',
          description: 'Robinet d’eau potable',
          lat: 43,
          lon: km(25)
        },
        { id: 'g', name: 'Belvédère sec', country: 'France', category: 'Nature', lat: 43, lon: km(2) },
        { id: 'h', name: 'Source cachée', country: 'France', description: 'eau', lat: 43, lon: km(8), avoid: true }
      );
    });

    // Deux envies seulement ; l'ancien « calme » retombe sur « meilleur temps ».
    await page.evaluate(() => $('compareOpen').click());
    assert.deepEqual(await page.$$eval('#moveWant button', els => els.map(e => e.dataset.want)), ['sun', 'water']);
    assert.equal(await page.getAttribute('#moveWant [data-want=sun]', 'aria-pressed'), 'true');

    // Besoin d'eau : borne à 12 km, ton spot à 25 km, aire payante à 40 km ; l'aire sans eau et le lieu à éviter exclus.
    await page.evaluate(() => $('waterTab').click());
    await page.waitForFunction(() => document.querySelectorAll('.move-card').length === 3, null, { timeout: 15000 });
    const names = await page.$$eval('.move-card .move-name', els => els.map(e => e.textContent));
    assert.deepEqual(names, ['Borne du port', 'Fontaine du hameau', 'Aire des Sources']);
    assert.match(await page.locator('.move-word').innerText(), /De l’eau à \d+ min/);
    assert.match(await page.locator('.move-card').nth(2).innerText(), /10 €\/nuit/);
    assert.match(await page.locator('#moveStatus').innerText(), /3 lieux avec eau à portée/);
    assert.match(await page.locator('.move-card').first().innerText(), /Sur place aujourd’hui/, 'météo en bonus');

    // Y aller, puis la fiche de l'aire.
    await page.locator('.move-card.best button', { hasText: 'Y aller' }).click();
    assert.deepEqual(await page.evaluate(() => window.navigated), ['Borne du port']);
    await page.locator('.move-card.best button', { hasText: 'Voir la fiche' }).click();
    await page.waitForFunction(() => $('airesDialog').open);
    assert.equal(await page.locator('#airesTitle').innerText(), 'Borne du port');
    // #54 : le panneau Eau reste ouvert, réduit, avec ses repères : on y revient en fermant la fiche.
    assert.deepEqual(await page.evaluate(() => [$('compareDialog').open, Charly.move.reduced]), [true, true]);

    // #9 : case « Payant » — décochée par défaut, enregistrée, gardée à l'export / import GPX, cochée en adoptant une aire payante.
    await page.keyboard.press('Escape');
    await page.evaluate(() => Charly.addSpotAt(43.1, 3.1, 'Camping test', 'Camping'));
    assert.equal(await page.isChecked('#spotPaid'), false);
    await page.check('#spotPaid');
    await page.click('#spotForm button[type=submit]');
    const saved = await page.evaluate(() => {
      const d = SPOTS.find(x => x.name === 'Camping test'),
        gpx = SpotData.exportGPX([d]);
      return { paid: d.paid, back: SpotData.parseGPX(gpx).points[0].paid };
    });
    assert.equal(saved.paid, true);
    assert.equal(saved.back, true, 'GPX aller-retour');
    await page.evaluate(() => Charly.aires.detail(Charly.aires.places.find(p => p.name === 'Aire des Sources')));
    await page.click('#airesContent button:has-text("Adopter")');
    assert.equal(await page.isChecked('#spotPaid'), true, 'aire payante adoptée : case cochée');

    assert.deepEqual(errors, []);

    // Sans réponse : fichier des aires absent et Postpass en panne → la cause est dite, pas un « rien » muet.
    const ask = async postpass => {
      const p2 = await browser.newPage({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' });
      p2.on('pageerror', e => errors.push(e.message));
      await mockNetwork(p2, { offset: 7200, now: new Date('2026-07-14T10:00:00+02:00') });
      await p2.route('**/public-spots.json', r => r.fulfill({ status: 404, body: '' }));
      await p2.route('https://postpass.geofabrik.de/**', postpass);
      await p2.addInitScript(() => {
        localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
        localStorage.setItem('charly-reduce-motion', 'true');
        localStorage.setItem('charly-move-want', JSON.stringify('water'));
      });
      await p2.goto('http://127.0.0.1:' + server.address().port);
      await p2.waitForFunction(() => window.map && map.getStyle());
      await p2.evaluate(() => {
        map.jumpTo({ center: [3, 43], zoom: 8 });
        SPOTS.splice(0, SPOTS.length, { id: 'x', name: 'Col venteux', country: 'France', lat: 43.1, lon: 3.1 });
      });
      await p2.evaluate(() => $('waterTab').click()); // 4.0 : l'eau a son onglet
      await p2.waitForFunction(() => !$('moveVerdict').hidden, null, { timeout: 25000 });
      return p2;
    };
    let p2 = await ask(r => r.fulfill({ status: 503, body: '' }));
    assert.equal(await p2.locator('.move-word').innerText(), 'Pas d’eau connue.');
    const why = await p2.locator('.move-sentence').innerText();
    assert.match(why, /aires embarquées sont absentes/);
    assert.match(why, /serveur OpenStreetMap ne répond pas/);
    await p2.close();

    // Le secours en ligne trouve un robinet : carte « eau potable », « Voir sur la carte ».
    p2 = await ask(r =>
      r.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [3.05, 43.02] },
              properties: {
                osm_type: 'N',
                osm_id: 7,
                tags: { amenity: 'drinking_water', name: 'Fontaine de la place' }
              }
            }
          ]
        }
      })
    );
    assert.equal(await p2.locator('.move-card .move-name').first().innerText(), 'Fontaine de la place');
    assert.match(await p2.locator('.move-card').first().innerText(), /eau potable[\s\S]*Voir sur la carte/);
    assert.match(await p2.locator('#moveStatus').innerText(), /aires embarquées sont absentes/);
    await p2.close();

    assert.deepEqual(errors, []);
    console.log('Retours 3.9 : gratuit seulement, Bouger météo / eau (et sans réponse), spot payant OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
