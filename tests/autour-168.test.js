'use strict';
// #168 : chercher autour d'un lieu précis (piste 3). Partie pure (AroundData), puis l'interface : bouton
// « 🔎 Autour » sur un résultat, pastille d'ancrage, rayon, trois types seulement (eau, vidange, aire),
// « vidange près de Narbonne », « Changer », « Voir sur la carte ». Charly n'est pas un annuaire.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');
require(path.join(root, 'i18n.js'));
global.CharlyI18n = require(path.join(root, 'i18n.js'));
require(path.join(root, 'locales/fr.js'));
const A = require(path.join(root, 'around-data.js'));

/* ---------- Partie pure ---------- */
assert.deepEqual(
  A.CATS.map(c => c.id),
  ['water', 'dump', 'aire'],
  'trois types, pas un annuaire'
);
assert.deepEqual(
  A.CATS.map(c => c.label),
  ['Eau', 'Vidange', 'Aire']
);
const P = (t, w) => {
  const x = A.parse(t);
  return x && [x.what, x.where, x.cat.id];
};
assert.deepEqual(P('eau près de Gap'), ['eau', 'Gap', 'water']);
assert.deepEqual(P('Vidange autour d’Annecy'), ['Vidange', 'Annecy', 'dump']);
assert.deepEqual(P('aire pres de Saint-Malo'), ['aire', 'Saint-Malo', 'aire']);
assert.deepEqual(P('water near Lyon'), ['water', 'Lyon', 'water']);
assert.deepEqual(P('aires à côté de Sète'), ['aires', 'Sète', 'aire']);
assert.equal(A.parse('boulangerie près de Gap'), null, 'pas un annuaire');
assert.equal(A.parse('eau à Gap'), null, '« à » seul ne pose pas de lieu');
assert.equal(A.parse('près de Gap'), null);
assert.equal(A.category('Points d’eau').id, 'water');
assert.equal(A.category('eaux grises').id, 'dump');
assert.equal(A.category('camping-car').id, 'aire');
assert.equal(A.category('laverie'), null);
const b = A.bbox({ lat: 43, lon: 3 }, 5);
assert.ok(Math.abs(b[3] - b[1] - 10 / 111) < 1e-9 && b[2] - b[0] > b[3] - b[1], 'carré autour du cercle');
const east = km => 3 + km / 81.3;
const aires = [
  { id: 'a', name: 'Aire du port', kind: 'aire', flags: 1, lat: 43, lon: east(1) },
  { id: 'v', name: 'Borne', kind: 'vidange', flags: 2, lat: 43, lon: east(3) },
  { id: 'p', name: 'Parking', kind: 'parking', flags: 0, lat: 43, lon: east(4) },
  { id: 'f', name: 'Aire lointaine', kind: 'aire', flags: 3, lat: 43, lon: east(9) }
];
const water = [
  { id: 'node/1', name: 'Robinet', cat: 'potable', lat: 43, lon: east(2) },
  { id: 'node/2', name: 'Robinet de l’aire', cat: 'potable', lat: 43, lon: east(1.02) }, // déjà connu par l'aire
  { id: 'node/3', name: 'Non potable', cat: 'no', lat: 43, lon: east(0.5) }
];
const names = (cat, km) => A.pick(cat, { lat: 43, lon: 3 }, km, aires, water).map(x => x.name);
assert.deepEqual(names('water', 5), ['Aire du port', 'Robinet']);
assert.deepEqual(names('water', 10), ['Aire du port', 'Robinet', 'Aire lointaine']);
assert.deepEqual(names('dump', 10), ['Borne', 'Aire lointaine']);
assert.deepEqual(names('aire', 5), ['Aire du port', 'Parking']);
assert.deepEqual(names('nope', 5), []);

/* ---------- Interface ---------- */
const NARBONNE = { lat: 43.18, lon: 3.0 };
const at = km => +(NARBONNE.lon + km / 81.1).toFixed(6);
// Fichier des aires : [id, lat, lon, type (0 aire, 1 parking, 2 vidange), nom, services, prix]. Eau 1, vidange 2, gratuit 16.
const BUNDLE = {
  version: 1,
  generated: '2026-12-18',
  rows: [
    ['A1', NARBONNE.lat, at(1.2), 0, 'Aire des Berges', 1 | 16, ''],
    ['A2', NARBONNE.lat, at(3), 2, 'Borne de Cuxac', 2, ''],
    ['A3', NARBONNE.lat, at(4), 1, 'Parking du Stade', 16, ''],
    ['A4', NARBONNE.lat, at(8), 0, 'Aire de Coursan', 1 | 2, '12 €/nuit']
  ]
};
const tap = (km, id) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [at(km), NARBONNE.lat] },
  properties: { osm_type: 'N', osm_id: id, tags: { amenity: 'drinking_water', name: 'Fontaine ' + id } }
});
(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.route('**/public-spots.json', r => r.fulfill({ json: BUNDLE }));
    const postpass = [];
    let down = false;
    await page.route('https://postpass.geofabrik.de/**', r => {
      postpass.push(new URL(r.request().url()).searchParams.get('data'));
      if (down) return r.abort();
      return r.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: { type: 'FeatureCollection', features: [tap(2.5, 7), tap(1.21, 8)] }
      });
    });
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 9 }));
      localStorage.setItem('charly-reduce-motion', 'true');
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    const q = page.locator('#query'),
      results = page.locator('#results');
    const rows = () =>
      page.$$eval('#results > button:not(.r-all):not(.around-plain)', els => els.map(e => e.textContent));
    const listed = n =>
      page.waitForFunction(n => $('results').querySelectorAll('.around-n').length === n, n, { timeout: 10000 });

    // Un bouton « 🔎 Autour » à côté de chaque résultat ; la ligne garde son rôle (météo du lieu).
    await q.fill('Narbo');
    await page.waitForFunction(() => /VILLES/.test($('results').textContent), null, { timeout: 10000 });
    const go = results.getByRole('button', { name: 'Chercher autour de Narbonne' });
    assert.equal(await go.count(), 1);
    await go.click();

    // Ancrage posé : pastille, Changer, rayon 5 km par défaut, trois puces et rien d'autre.
    assert.equal(await q.inputValue(), '');
    assert.equal(await q.getAttribute('placeholder'), 'Que cherches-tu autour ?');
    assert.match(await results.textContent(), /Autour de : Narbonne/);
    assert.equal(await results.locator('.around-radius [aria-pressed=true]').textContent(), '5\u00a0km');
    assert.deepEqual(await results.locator('.around-cat').allTextContents(), ['💧 Eau', '♻️ Vidange', '🚐 Aire']);

    // 💧 Eau : aires avec eau (fichier intégré) et robinets OSM du carré ; le robinet de l'aire n'est pas répété.
    await results.locator('.around-cat', { hasText: 'Eau' }).click();
    await listed(2);
    assert.equal(await q.inputValue(), 'Eau');
    assert.equal(await results.locator('.around-cat[aria-pressed=true]').textContent(), '💧 Eau');
    assert.match(postpass.at(-1), /drinking_water/);
    assert.match(await results.locator('h3').textContent(), /Points d’eau · par distance à Narbonne/i);
    let r = await rows();
    assert.match(r[0], /^1Aire des Berges.* · 1,2\u00a0km$/);
    assert.match(r[1], /^2Fontaine 7.* · 2,5\u00a0km$/);
    assert.equal(await results.locator('.around-map').textContent(), 'Voir les 2 sur la carte›');

    // ♻️ Vidange, sans réseau : le fichier intégré suffit ; puis 10 km.
    const before = postpass.length;
    await results.locator('.around-cat', { hasText: 'Vidange' }).click();
    await listed(1);
    assert.match((await rows())[0], /^1Borne de Cuxac/);
    await results.locator('.around-radius button', { hasText: '10' }).click();
    await listed(2);
    assert.match((await rows())[1], /^2Aire de Coursan/);
    assert.equal(postpass.length, before, 'vidange et aires : aucune requête');
    assert.equal(await page.evaluate(() => localStorage.getItem('charly-around-radius')), '10');

    // 🚐 Aire : aires et parkings autorisés, pas la borne de vidange.
    await results.locator('.around-cat', { hasText: 'Aire' }).click();
    await listed(3);
    assert.deepEqual(
      (await rows()).map(t => t.match(/^\d(.+?)(Aire|Parking) /)?.[1] || t),
      ['Aire des Berges', 'Parking du Stade', 'Aire de Coursan']
    );

    // Voir sur la carte : trois repères numérotés, la liste se range ; un repère ouvre la fiche de l'aire.
    await results.locator('.around-map').click();
    assert.equal(await page.locator('.around-pin').count(), 3);
    assert.equal(await results.isVisible(), false);
    await page.locator('.around-pin', { hasText: '1' }).first().click();
    await page.waitForFunction(() => $('airesDialog').open);
    assert.match(await page.locator('#airesDialog').textContent(), /Aire des Berges/);
    await page.evaluate(() => $('airesDialog').close());

    // Autre chose qu'eau, vidange ou aire : Charly le dit, sans rien chercher.
    await q.click();
    const n = postpass.length;
    await q.fill('boulangerie');
    await page.waitForFunction(() => /rien d’autre/.test($('results').textContent), null, { timeout: 10000 });
    assert.match(await results.textContent(), /Pour « boulangerie », un vrai annuaire fera mieux/);
    assert.equal(await results.locator('.around-cat').count(), 3);
    assert.equal(postpass.length, n);

    // Robinets OSM injoignables : les aires avec eau restent listées, et c'est dit.
    down = true;
    await q.fill('eau');
    await page.waitForFunction(() => /injoignables/.test($('results').textContent), null, { timeout: 10000 });
    assert.match((await rows())[0], /^1Aire des Berges/);
    down = false;

    // Changer : retour à la recherche de lieux, puis un nouvel ancrage reprend ce qu'on cherchait.
    await results.getByRole('button', { name: 'Choisir un autre lieu autour duquel chercher' }).click();
    assert.equal(await q.inputValue(), 'Narbonne');
    assert.equal(await q.getAttribute('placeholder'), 'Ville, adresse, spot ou GPS…');
    await page.waitForFunction(() => /VILLES/.test($('results').textContent), null, { timeout: 10000 });
    await results.getByRole('button', { name: 'Chercher autour de Narbonne' }).click();
    assert.equal(await q.inputValue(), 'eau');

    // ✕ sur la pastille : fin de la recherche autour, repères retirés.
    await results.getByRole('button', { name: 'Ne plus chercher autour de Narbonne' }).click();
    assert.equal(await q.inputValue(), '');
    assert.equal(await page.locator('.around-pin').count(), 0);
    assert.equal(await page.evaluate(() => Charly.around.active), false);

    // Saisie naturelle : « vidange près de Narbonne » pose l'ancrage.
    await q.fill('vidange près de Narbonne');
    await page.waitForFunction(() => Charly.around.active && /Borne de Cuxac/.test($('results').textContent), null, {
      timeout: 10000
    });
    assert.equal(await q.inputValue(), 'Vidange');
    assert.deepEqual(
      await page.evaluate(() => [Charly.around.anchor.name, Charly.around.anchor.lat, Charly.around.anchor.lon]),
      ['Narbonne', NARBONNE.lat, NARBONNE.lon]
    );
    await results.getByRole('button', { name: 'Ne plus chercher autour de Narbonne' }).click();

    // « boulangerie près de Narbonne » : pas pour nous, la recherche normale s'en charge.
    await q.fill('boulangerie près de Narbonne');
    await page.waitForTimeout(800);
    assert.equal(await page.evaluate(() => Charly.around.active), false);
    assert.doesNotMatch(await results.textContent(), /Autour de/);

    // Lieu introuvable : on le dit, et on propose de chercher le texte tel quel.
    await page.route('https://geocoding-api.open-meteo.com/**', r =>
      r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: {} })
    );
    await page.route('https://photon.komoot.io/**', r =>
      r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { type: 'FeatureCollection', features: [] } })
    );
    await q.fill('eau près de Nullepart');
    await page.waitForFunction(() => /Lieu introuvable : « Nullepart »/.test($('results').textContent), null, {
      timeout: 10000
    });
    assert.equal(await results.getByRole('button', { name: 'Chercher « eau près de Nullepart » tel quel' }).count(), 1);
    assert.equal(await page.evaluate(() => Charly.around.active), false);

    assert.deepEqual(errors, []);
    console.log('autour-168 : OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
