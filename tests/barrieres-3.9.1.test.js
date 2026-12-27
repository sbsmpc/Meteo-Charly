'use strict';
// #16 : barrières de hauteur voisines. Jamais d'exclusion sur la foi d'un portique voisin : un avertissement
// « vérifie l'entrée » seulement quand le véhicule dépasse, pour les parkings et vidanges (pas les aires dédiées).
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');
const L = require(root + '/limits.js'),
  D = require(root + '/aires-data.js');

/* ---------- Lecture des barrières voisines ---------- */
const near = [
  { t: { barrier: 'height_restrictor', maxheight: '2.15' }, d: 3 },
  { t: { highway: 'service', maxheight: '3.3' }, d: 43 },
  { t: { highway: 'residential', maxweight: '3.5' }, d: 58.6 },
  { t: { barrier: 'height_restrictor', maxheight: '1.9' }, d: 80 } // trop loin : ignorée
];
assert.deepEqual(L.nearFrom(near), { nearHeight: 2.15, nearHeightAt: 3, nearWeight: 3.5, nearWeightAt: 59 });
assert.deepEqual(L.nearFrom(JSON.stringify(near)), L.nearFrom(near), 'Postpass peut renvoyer du JSON en texte');
for (const bad of [null, undefined, '', 'pas du json', {}, [{ t: { maxheight: 'none' }, d: 2 }]])
  assert.deepEqual(L.nearFrom(bad), { nearHeight: null, nearHeightAt: null, nearWeight: null, nearWeightAt: null });

const parking = D.place({ amenity: 'parking', motorhome: 'yes' }, 3, 43, 'W1', near),
  aire = D.place({ tourism: 'caravan_site' }, 3, 43, 'W2', near),
  borne = D.place({ amenity: 'sanitary_dump_station' }, 3, 43, 'N3', near);
assert.equal(parking.nearHeight, 2.15);
assert.equal(borne.nearHeight, 2.15);
assert.equal(aire.nearHeight, null, 'aire dédiée : le portique ferme le parking des voitures, on l’ignore');

/* ---------- Jamais bloquant, et silencieux quand ça passe ---------- */
const van = { height: 2.9, weight: 3.5 };
assert.deepEqual(L.problems(parking, van), [], 'une barrière voisine n’écarte jamais le lieu');
assert.deepEqual(L.warnings(parking, van), ['portique de 2,15 m à 3 m : vérifie l’entrée']);
assert.deepEqual(L.warnings(parking, { height: 2.1, weight: null }), [], 'le véhicule passe : rien à dire');
assert.deepEqual(L.warnings(parking, { height: null, weight: null }), [], 'véhicule non renseigné');
assert.deepEqual(L.warnings(parking, { height: null, weight: 7.5 }), ['limite de 3,5 t à 59 m : vérifie l’accès']);
assert.ok(D.facts(parking).includes('portique 2,15 m à 3 m'));

/* ---------- Requête : sous-requête sautée pour les aires dédiées ---------- */
const sql = D.sql([3, 43, 3.1, 43.1]);
assert.match(sql, /CASE WHEN s\.tags->>'tourism'='caravan_site' THEN NULL/);
assert.match(sql, /ST_DWithin\(s\.geom::geography,b\.geom::geography,60\)/);
assert.match(sql, /postpass_pointline b WHERE b\.geom && ST_Expand\(s\.geom,0\.0015\)/);

/* ---------- Format embarqué : colonnes 9 à 12, vides omises en fin de ligne ---------- */
const plain = D.place({ amenity: 'parking', motorhome: 'yes' }, 3, 43, 'W4'),
  tall = D.place({ amenity: 'parking', motorhome: 'yes', maxheight: '2.5' }, 3, 43, 'W5'),
  rows = D.pack([parking, plain, tall, aire]);
assert.deepEqual(rows[0].slice(7), ['', '', 2.15, 3, 3.5, 59]);
assert.equal(rows[1].length, 7);
assert.equal(rows[2].length, 8, 'hauteur propre seule : une colonne de plus');
assert.equal(rows[3].length, 7);
const back = D.unpack(rows);
assert.equal(back[0].nearHeight, 2.15);
assert.equal(back[0].nearWeightAt, 59);
assert.equal(back[0].maxheight, null);
assert.equal(back[2].maxheight, 2.5);
assert.equal(back[2].nearHeight, null);
// Ancien fichier (3.9, 9 colonnes) toujours lisible.
assert.equal(D.unpack([['N9', 43, 3, 0, 'Vieille aire', 0, '', 2.2, '']])[0].nearHeight, null);

/* ---------- Dans l'application ---------- */
const BUNDLE = {
  version: 1,
  generated: '2026-12-18',
  rows: [
    ['W10', 43.0, 3.05, 1, 'Parking du port', 16, '', '', '', 2.15, 3],
    ['N11', 43.01, 3.12, 0, 'Aire des Pins', 16, '']
  ]
};
const site = (id, name, lat, lon, tags) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: { osm_type: 'W', osm_id: id, tags: { name, ...tags } }
});
const OSM = {
  type: 'FeatureCollection',
  features: [
    site(10, 'Parking du port', 43.0, 3.05, { amenity: 'parking', motorhome: 'yes', fee: 'no' }),
    site(11, 'Aire des Pins', 43.01, 3.12, { tourism: 'caravan_site', fee: 'no' })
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
    await mockNetwork(page);
    await page.route('**/public-spots.json', r => r.fulfill({ json: BUNDLE }));
    await page.route('https://postpass.geofabrik.de/**', r =>
      r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: OSM })
    );
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3.05, 43], z: 10 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-vehicle', JSON.stringify({ height: 2.9, weight: null }));
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.evaluate(() => {
      map.jumpTo({ center: [3.05, 43], zoom: 10 });
      SPOTS.splice(0, SPOTS.length);
    });
    await page.evaluate(() => Charly.aires.load());
    await page.waitForFunction(() => Charly.aires.places.length === 2, null, { timeout: 10000 });

    // Fiche : mise en garde douce, pas le bandeau « Pas pour ton gabarit ».
    await page.evaluate(() => Charly.aires.detail(Charly.aires.places.find(p => p.name === 'Parking du port')));
    assert.equal(await page.locator('#airesContent .aires-warning').count(), 0);
    assert.equal(
      (await page.textContent('#airesContent .aires-caution')).trim(),
      '⚠️ Portique de 2,15 m à 3 m : vérifie l’entrée.'
    );
    await page.evaluate(() => $('airesDialog').close());

    // Où dort-on : le parking reste proposé, avec l'avertissement ; l'aire dédiée n'en a pas.
    await page.evaluate(() => $('nightOpen').click());
    await page.waitForFunction(() => document.querySelectorAll('.night-card').length >= 2, null, { timeout: 20000 });
    const cards = await page.$$eval('.night-card', els =>
      els.map(e => ({
        name: e.querySelector('.night-title strong').textContent,
        caution: e.querySelector('.night-caution')?.textContent || null
      }))
    );
    const port = cards.find(c => c.name === 'Parking du port'),
      pins = cards.find(c => c.name === 'Aire des Pins');
    assert.ok(port, 'parking toujours proposé : ' + JSON.stringify(cards));
    assert.equal(port.caution, '⚠️ Portique de 2,15 m à 3 m : vérifie l’entrée');
    assert.equal(pins.caution, null);

    // Véhicule bas : plus rien à signaler.
    await page.keyboard.press('Escape');
    await page.evaluate(() => $('vehicleDialog').showModal());
    await page.fill('#vehicleHeight', '2,00');
    await page.locator('#vehicleHeight').dispatchEvent('change');
    await page.evaluate(() => $('vehicleDialog').close());
    await page.evaluate(() => Charly.aires.detail(Charly.aires.places.find(p => p.name === 'Parking du port')));
    assert.equal(await page.locator('#airesContent .aires-caution').count(), 0);
    assert.match(await page.textContent('#airesContent'), /portique 2,15 m à 3 m/, 'l’info reste dans les faits');

    assert.deepEqual(errors, []);
    console.log('Barrières voisines : lecture, format, fiche et cartes de nuit OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
