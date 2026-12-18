'use strict';
// 3.9 : « Aires & vidange » (univers Services) — règles de lecture OSM, fichier intégré, adoption, mise à jour en ligne.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');
const D = require('../app/src/main/assets/aires-data.js');

/* ---------- Règles de lecture, sans navigateur ---------- */
const f = (lon, lat, tags, id) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: { osm_type: 'N', osm_id: id, tags }
});
const read = D.parse({
  features: [
    f(
      3,
      42,
      { tourism: 'caravan_site', name: 'Aire A', fee: 'no', drinking_water: 'yes', sanitary_dump_station: 'yes' },
      1
    ),
    f(3.1, 42, { tourism: 'caravan_site', charge: '12 EUR/night', power_supply: 'yes' }, 2),
    f(3.2, 42, { tourism: 'caravan_site', access: 'private' }, 3), // privé
    f(3.3, 42, { tourism: 'caravan_site', disused: 'yes' }, 4), // désaffecté
    f(3.4, 42, { tourism: 'caravan_site', motorhome: 'no' }, 5), // interdit aux camping-cars
    f(3.5, 42, { amenity: 'parking', motorhome: 'designated', name: 'P1' }, 6),
    f(3.6, 42, { amenity: 'parking' }, 7), // parking ordinaire
    f(3.7, 42, { amenity: 'sanitary_dump_station', water_point: 'yes', access: 'customers' }, 8),
    f(200, 42, { tourism: 'caravan_site' }, 9) // coordonnées impossibles
  ]
});
assert.deepEqual(
  read.map(p => p.id + ':' + p.kind),
  ['N1:aire', 'N2:aire', 'N6:parking', 'N8:vidange']
);
assert.deepEqual(D.facts(read[0]), ['Gratuit', 'eau', 'vidange']);
assert.deepEqual(D.facts(read[1]), ['12 €/nuit', 'électricité']);
assert.equal(read[1].name, 'Aire camping-car', 'nom générique si OSM n’en donne pas');
assert.equal(read[1].named, false);
assert.deepEqual(D.facts(read[3]), ['eau', 'clients']);
assert.match(D.sql([2.5, 42.8, 3.5, 43.5]), /ST_MakeEnvelope\(2\.5000,42\.8000,3\.5000,43\.5000,4326\)/);
assert.throws(() => D.sql([3, 43, 2, 42]));
// Format compact : aller-retour exact.
assert.deepEqual(D.unpack(D.pack(read)), read);
// Doublons : même objet, ou même type à moins de 30 m ; un autre type au même endroit est gardé.
const a = { id: 'N1', lat: 42, lon: 3, kind: 'aire', name: 'A', named: true, flags: 0, price: null };
assert.equal(D.dedupe([a, { ...a }, { ...a, id: 'W9', lat: 42.0001 }, { ...a, id: 'N2', kind: 'vidange' }]).length, 2);
// Une recherche en ligne remplace le fichier dans sa zone seulement.
const merged = D.merge([a, { ...a, id: 'N5', lat: 45 }], [{ ...a, id: 'N7', lon: 3.01 }], [2.9, 41.9, 3.1, 42.1]);
assert.deepEqual(merged.map(p => p.id).sort(), ['N5', 'N7']);

/* ---------- Dans l'appli ---------- */
const BUNDLE = {
  version: 1,
  generated: '2026-12-17',
  rows: [
    ['N1', 42.27, 2.98, 0, 'Aire des Oliviers', 1 | 2 | 16, ''],
    ['W2', 42.3, 3.0, 0, '', 32, '12 €/nuit'],
    ['N3', 42.2553, 2.9455, 1, 'Parking du port', 0, ''], // sur le spot fictif « Parking du Belvédère »
    ['N4', 42.21, 2.93, 2, '', 1 | 2, ''],
    ['N5', 48.85, 2.35, 0, 'Loin', 0, '']
  ]
};
const FRESH = {
  type: 'FeatureCollection',
  features: [
    f(2.99, 42.28, { tourism: 'caravan_site', name: 'Nouvelle aire', fee: 'no' }, 77),
    f(2.97, 42.25, { tourism: 'caravan_site', name: 'Privée', access: 'private' }, 78)
  ]
};

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 820 } }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.route('**/public-spots.json', r => r.fulfill({ json: BUNDLE }));
    let osmCalls = 0;
    await page.route('https://postpass.geofabrik.de/**', r => {
      osmCalls++;
      return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: FRESH });
    });
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('vu')) {
        sessionStorage.setItem('vu', '1');
        localStorage.setItem('charly-view', JSON.stringify({ c: [2.96, 42.26], z: 11 }));
      }
      localStorage.setItem('charly-reduce-motion', 'true');
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.isStyleLoaded());

    // Services s'ouvre sur les points d'eau ; le sélecteur propose « Aires & vidange ».
    await page.evaluate(() => $('waterMode').click());
    assert.equal(await page.evaluate(() => Charly.layerMode), 'waterpoints');
    await page.evaluate(() => document.querySelector('[data-context-mode=aires]').click());
    assert.equal(await page.isVisible('#airesPanel'), true);
    assert.equal(await page.isVisible('#waterPanel'), false);
    assert.equal(await page.textContent('#universeTitle'), 'Eau, aires et vidange');
    await page.waitForFunction(() => /^4 lieux/.test(document.querySelector('#airesSummary').textContent));
    await page.waitForFunction(() => document.querySelectorAll('.maplibregl-marker.water-pin').length >= 3);
    assert.match(await page.textContent('#airesCredit'), /OpenStreetMap.*décembre 2026/);

    // Filtres.
    await page.click('#airesFilters [data-filter=free]');
    await page.waitForFunction(() => /^1 lieu /.test(document.querySelector('#airesSummary').textContent));
    await page.click('#airesFilters [data-filter=vidange]');
    await page.waitForFunction(() => /^1 lieu /.test(document.querySelector('#airesSummary').textContent));
    await page.click('#airesFilters [data-filter=all]');

    // Fiche, puis adoption : l'éditeur s'ouvre prérempli, le spot rejoint « Mes spots ».
    const before = await page.evaluate(() => SPOTS.length);
    await page.evaluate(() => Charly.aires.detail(Charly.aires.places.find(p => p.id === 'N1')));
    assert.equal(await page.textContent('#airesTitle'), 'Aire des Oliviers');
    assert.match(await page.textContent('#airesContent'), /Gratuit · eau · vidange/);
    assert.equal(await page.getAttribute('#airesContent a', 'href'), 'https://www.openstreetmap.org/node/1');
    await page.click('#airesContent button:has-text("Adopter")');
    await page.waitForSelector('#spotEditor[open]');
    assert.equal(await page.inputValue('#spotName'), 'Aire des Oliviers');
    assert.equal(await page.inputValue('#spotCategory'), 'Aire de camping-car');
    assert.match(await page.inputValue('#spotDescription'), /openstreetmap\.org\/node\/1/);
    await page.click('#spotEditor button[type=submit]');
    await page.waitForFunction(n => SPOTS.length === n + 1, before);
    await page.evaluate(() => Charly.aires.detail(Charly.aires.places.find(p => p.id === 'N1')));
    assert.match(await page.textContent('#airesContent'), /Déjà dans tes spots : « Aire des Oliviers »/);
    assert.equal(await page.locator('#airesContent button:has-text("Adopter")').count(), 0);
    await page.click('#airesClose');
    // Un spot fictif existant au même endroit est reconnu aussi.
    await page.evaluate(() => Charly.aires.detail(Charly.aires.places.find(p => p.id === 'N3')));
    assert.match(await page.textContent('#airesContent'), /Déjà dans tes spots : « Parking du Belvédère »/);
    await page.click('#airesClose');

    // Mise à jour en ligne : dans la zone, OSM remplace le fichier ; le privé reste écarté.
    await page.click('#airesSearch');
    await page.waitForFunction(() =>
      /Zone à jour \(1 lieu\)/.test(document.querySelector('#airesSummary').textContent)
    );
    assert.equal(osmCalls, 1);
    assert.match(await page.textContent('#airesSummary'), /^1 lieu /);
    assert.equal(await page.evaluate(() => Charly.aires.places.some(p => p.name === 'Nouvelle aire')), true);
    assert.equal(await page.evaluate(() => Charly.aires.places.some(p => p.name === 'Privée')), false);
    // Pas de nouvelle requête dans les 30 secondes.
    await page.click('#airesSearch');
    await page.waitForFunction(() => /Patiente 30 secondes/.test(document.querySelector('#airesSummary').textContent));
    assert.equal(osmCalls, 1);

    // Relance : Services rouvre « Aires & vidange » et la zone mise à jour est conservée.
    await page.reload();
    await page.waitForFunction(() => window.map && map.isStyleLoaded());
    await page.evaluate(() => $('weatherMode').click());
    await page.evaluate(() => $('waterMode').click());
    assert.equal(await page.evaluate(() => Charly.layerMode), 'aires');
    await page.waitForFunction(() => /^1 lieu /.test(document.querySelector('#airesSummary').textContent));
    assert.equal(await page.evaluate(() => Charly.aires.places.some(p => p.name === 'Nouvelle aire')), true);

    // Vue trop large : invitation à zoomer, pas de repères.
    await page.evaluate(() => map.jumpTo({ zoom: 5 }));
    await page.waitForFunction(() => /Rapproche-toi/.test(document.querySelector('#airesSummary').textContent));
    await page.waitForFunction(() => !document.querySelector('.maplibregl-marker.water-pin'));
    assert.deepEqual(errors, []);
    console.log('Aires & vidange : lecture OSM, filtres, adoption, mise à jour en ligne et mémoire OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
