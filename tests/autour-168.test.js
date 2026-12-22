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
const spots = [
  { id: 's1', name: 'Fontaine du hameau', description: 'eau potable', lat: 43, lon: east(2) },
  {
    id: 's2',
    name: 'Chez Paulo',
    category: 'Aire camping-car',
    description: 'eau et vidange',
    lat: 43,
    lon: east(1.02)
  }, // sur l'aire du port
  { id: 's3', name: 'Source interdite', description: 'eau', avoid: true, lat: 43, lon: east(0.5) },
  { id: 's4', name: 'Parking plage', category: 'Parking', lat: 43, lon: east(3.5) }
];
const names = (cat, km) => A.pick(cat, { lat: 43, lon: 3 }, km, aires, spots).map(x => x.name);
assert.deepEqual(
  names('water', 5),
  ['Chez Paulo', 'Fontaine du hameau'],
  'mon spot remplace l’aire sous lui ; « à éviter » écarté'
);
assert.deepEqual(names('water', 10), ['Chez Paulo', 'Fontaine du hameau', 'Aire lointaine']);
assert.deepEqual(names('dump', 10), ['Chez Paulo', 'Borne', 'Aire lointaine']);
assert.deepEqual(names('aire', 5), ['Chez Paulo', 'Parking plage', 'Parking']);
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
let Charly_around_on = false;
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
    // Notre base de lieux et tes spots : aucune requête pendant la recherche autour.
    const requests = [];
    page.on('request', r => {
      const u = new URL(r.url());
      if (Charly_around_on && !/^(127\.0\.0\.1|tiles\.openfreemap\.org)$/.test(u.hostname)) requests.push(u.hostname);
    });
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 9 }));
      localStorage.setItem('charly-reduce-motion', 'true');
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.evaluate(
      ([lat, lon]) =>
        SPOTS.splice(
          0,
          SPOTS.length,
          { id: 'm1', name: 'Fontaine de la Robine', country: 'France', description: 'eau potable', lat, lon },
          { id: 'm2', name: 'Source à éviter', country: 'France', description: 'eau', avoid: true, lat, lon }
        ),
      [NARBONNE.lat, at(2.5)]
    );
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
    Charly_around_on = true;

    // Ancrage posé : pastille, Changer, rayon 5 km par défaut, trois puces et rien d'autre.
    assert.equal(await q.inputValue(), '');
    assert.equal(await q.getAttribute('placeholder'), 'Que cherches-tu autour ?');
    assert.match(await results.textContent(), /Autour de : Narbonne/);
    assert.equal(await results.locator('.around-radius [aria-pressed=true]').textContent(), '5\u00a0km');
    assert.deepEqual(await results.locator('.around-cat').allTextContents(), ['💧 Eau', '♻️ Vidange', '🚐 Aire']);

    // 💧 Eau : aires avec eau (base intégrée) et tes spots qui parlent d'eau (sauf « à éviter »).
    await results.locator('.around-cat', { hasText: 'Eau' }).click();
    await listed(2);
    assert.equal(await q.inputValue(), 'Eau');
    assert.equal(await results.locator('.around-cat[aria-pressed=true]').textContent(), '💧 Eau');
    assert.match(await results.locator('h3').textContent(), /Points d’eau · par distance à Narbonne/i);
    let r = await rows();
    assert.match(r[0], /^1Aire des Berges.* · 1,2\u00a0km$/);
    assert.match(r[1], /^2Fontaine de la Robineton spot · France · 2,5\u00a0km$/);
    assert.equal(await results.locator('.around-map').textContent(), 'Voir les 2 sur la carte›');

    // ♻️ Vidange, puis 10 km.
    await results.locator('.around-cat', { hasText: 'Vidange' }).click();
    await listed(1);
    assert.match((await rows())[0], /^1Borne de Cuxac/);
    await results.locator('.around-radius button', { hasText: '10' }).click();
    await listed(2);
    assert.match((await rows())[1], /^2Aire de Coursan/);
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
    await q.fill('boulangerie');
    await page.waitForFunction(() => /rien d’autre/.test($('results').textContent), null, { timeout: 10000 });
    assert.match(await results.textContent(), /Pour « boulangerie », un vrai annuaire fera mieux/);
    assert.equal(await results.locator('.around-cat').count(), 3);

    // Un de tes spots ouvre sa fiche (rayon 10 km : l'aire de Coursan s'ajoute).
    await q.fill('eau');
    await listed(3);
    // Jusqu'ici, aucune requête : notre base et tes spots suffisent (la fiche ouverte ensuite charge sa météo).
    assert.deepEqual(requests, [], 'aucune requête réseau pendant la recherche autour');
    Charly_around_on = false;
    await results.locator('button', { hasText: 'Fontaine de la Robine' }).click();
    await page.waitForFunction(() => selected && selected.name === 'Fontaine de la Robine');
    await page.evaluate(() => closePlace());
    await q.click();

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
