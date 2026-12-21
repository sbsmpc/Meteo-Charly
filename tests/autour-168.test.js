'use strict';
// #168 : chercher autour d'un lieu précis (piste 3). Partie pure (AroundData), puis l'interface : bouton
// « 🔎 Autour » sur un résultat, pastille d'ancrage, rayon, types de lieux, « laverie près de Narbonne »,
// texte libre limité au rayon, « Changer », « Voir sur la carte ».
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
assert.deepEqual(A.parse('laverie près de Gap'), { what: 'laverie', where: 'Gap' });
assert.deepEqual(A.parse('Boulangerie autour d’Annecy'), { what: 'Boulangerie', where: 'Annecy' });
assert.deepEqual(A.parse('gasoil pres de Saint-Malo'), { what: 'gasoil', where: 'Saint-Malo' });
assert.deepEqual(A.parse('fuel near Lyon'), { what: 'fuel', where: 'Lyon' });
assert.deepEqual(A.parse('douche à côté de Sète'), { what: 'douche', where: 'Sète' });
assert.equal(A.parse('pain à l’ancienne'), null, '« à » seul ne pose pas de lieu');
assert.equal(A.parse('Gap'), null);
assert.equal(A.parse('près de Gap'), null, 'il faut quelque chose à chercher');
assert.equal(A.category('Laverie').id, 'laundry');
assert.equal(A.category('laveries').id, 'laundry');
assert.equal(A.category('Boulangeries').id, 'bakery');
assert.equal(A.category('gazole').id, 'fuel');
assert.equal(A.category('Distributeur').id, 'atm');
assert.equal(A.category('fromagerie'), null, 'texte libre');
assert.equal(A.CATS.length, 9);
const b = A.bbox({ lat: 43, lon: 3 }, 5);
assert.ok(Math.abs(b[3] - b[1] - 10 / 111) < 1e-9 && b[2] - b[0] > b[3] - b[1], 'carré autour du cercle');
assert.match(
  A.sql(b, 'bakery'),
  /ST_MakeEnvelope\(2\.93\d+,42\.95\d+,3\.06\d+,43\.04\d+,4326\) AND \(tags->>'shop' IN \('bakery','pastry'\)\)/
);
assert.throws(() => A.sql(b, 'nope'));
const at = (km, extra = {}) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [3 + km / 81.3, 43] },
  properties: { osm_type: 'N', osm_id: Math.round(km * 10), tags: { shop: 'bakery', ...extra } }
});
const doc = {
  features: [
    at(3.2, { name: 'Au Pain d’Angon', 'addr:city': 'Angon' }),
    at(0.4, { name: 'Boulangerie du Port', 'addr:street': 'Quai du Port', 'addr:housenumber': '2' }),
    at(0.41, { name: 'Boulangerie du Port' }), // même lieu (point et bâtiment)
    at(8),
    { type: 'Feature', geometry: { type: 'Polygon', coordinates: [] }, properties: {} }
  ]
};
const got = A.places(doc, { lat: 43, lon: 3 }, 5, 'bakery');
assert.deepEqual(
  got.map(x => [x.name, x.sub, x.km.toFixed(1)]),
  [
    ['Boulangerie du Port', '2 Quai du Port', '0.4'],
    ['Au Pain d’Angon', 'Angon', '3.2']
  ]
);
assert.equal(A.places(doc, { lat: 43, lon: 3 }, 10, 'bakery')[2].name, 'Boulangerie', 'sans nom : le type');
assert.throws(() => A.places({}, { lat: 43, lon: 3 }, 5));

/* ---------- Interface ---------- */
const NARBONNE = { lat: 43.18, lon: 3.0 };
const near = (km, name, tags) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [NARBONNE.lon + km / 81.1, NARBONNE.lat] },
  properties: { osm_type: 'N', osm_id: Math.round(km * 100), tags: { name, ...tags } }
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
    const postpass = [],
      photon = [];
    await page.route('https://postpass.geofabrik.de/**', r => {
      const sql = new URL(r.request().url()).searchParams.get('data');
      postpass.push(sql);
      const laundry = /laundry/.test(sql);
      return r.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: {
          type: 'FeatureCollection',
          features: laundry
            ? [near(2.5, 'Laverie des Halles', { shop: 'laundry' })]
            : [
                near(4.1, 'Fournil de Cuxac', { shop: 'bakery', 'addr:city': 'Cuxac' }),
                near(1.2, 'Boulangerie Gambetta', { shop: 'bakery', 'addr:street': 'Cours Gambetta' }),
                near(8.5, 'Pains de Coursan', { shop: 'bakery' })
              ]
        }
      });
    });
    await page.route('https://photon.komoot.io/**', r => {
      const u = new URL(r.request().url());
      photon.push(u);
      return r.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: {
          type: 'FeatureCollection',
          features: [
            {
              geometry: { type: 'Point', coordinates: [NARBONNE.lon + 3 / 81.1, NARBONNE.lat] },
              properties: { name: 'Fromagerie Ô Lait', city: 'Narbonne', country: 'France' }
            },
            {
              geometry: { type: 'Point', coordinates: [NARBONNE.lon + 30 / 81.1, NARBONNE.lat] },
              properties: { name: 'Fromagerie lointaine', city: 'Béziers', country: 'France' }
            }
          ]
        }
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

    // Un bouton « 🔎 Autour » à côté de chaque résultat ; la ligne garde son rôle (météo du lieu).
    await q.fill('Narbo');
    await page.waitForFunction(() => /VILLES/.test($('results').textContent), null, { timeout: 10000 });
    const go = results.getByRole('button', { name: 'Chercher autour de Narbonne' });
    assert.equal(await go.count(), 1);
    await go.click();

    // Ancrage posé : pastille, Changer, rayon 5 km par défaut, neuf types de lieux.
    assert.equal(await q.inputValue(), '');
    assert.equal(await q.getAttribute('placeholder'), 'Que cherches-tu autour ?');
    assert.match(await results.textContent(), /Autour de : Narbonne/);
    assert.equal(await results.locator('.around-radius [aria-pressed=true]').textContent(), '5\u00a0km');
    assert.equal(await results.locator('.around-cat').count(), 9);
    assert.equal(await results.isVisible(), true);

    // Une puce : Postpass dans le carré du rayon, résultats dans le cercle, du plus proche au plus loin.
    await results.locator('.around-cat', { hasText: 'Boulangerie' }).click();
    await page.waitForFunction(() => $('results').querySelector('.around-map'), null, { timeout: 10000 });
    assert.equal(await q.inputValue(), 'Boulangerie');
    assert.match(postpass.at(-1), /tags->>'shop' IN \('bakery','pastry'\)/);
    assert.match(await results.locator('h3').textContent(), /Boulangeries · par distance à Narbonne/i);
    let r = await rows();
    assert.equal(r.length, 2, r.join(' | '));
    assert.match(r[0], /^1Boulangerie GambettaCours Gambetta · 1,2\u00a0km$/);
    assert.match(r[1], /^2Fournil de CuxacCuxac · 4,1\u00a0km$/);
    assert.equal(await results.locator('.around-map').textContent(), 'Voir les 2 sur la carte›');

    // Rayon 10 km : la troisième arrive ; le choix est gardé.
    await results.locator('.around-radius button', { hasText: '10' }).click();
    await page.waitForFunction(() => $('results').querySelectorAll('.around-n').length === 3, null, {
      timeout: 10000
    });
    assert.equal(await page.evaluate(() => localStorage.getItem('charly-around-radius')), '10');

    // Voir sur la carte : trois repères numérotés, la liste se range.
    await results.locator('.around-map').click();
    assert.equal(await page.locator('.around-pin').count(), 3);
    assert.equal(await results.isVisible(), false);
    await page.locator('.around-pin', { hasText: '1' }).first().click();
    await page.waitForFunction(() => selected && selected.name === 'Boulangerie Gambetta');
    await page.evaluate(() => closePlace());

    // Le champ retrouvé : l'ancrage est toujours là.
    await q.click();
    assert.match(await results.textContent(), /Autour de : Narbonne/);

    // Texte libre : Photon, limité au carré du rayon ; ce qui est hors du cercle est écarté.
    await q.fill('fromagerie');
    await page.waitForFunction(() => /Fromagerie Ô Lait/.test($('results').textContent), null, { timeout: 10000 });
    const u = photon.at(-1);
    assert.equal(u.searchParams.get('q'), 'fromagerie');
    assert.equal(u.searchParams.get('bbox').split(',').length, 4);
    assert.doesNotMatch(await results.textContent(), /lointaine/);
    assert.match(await results.locator('h3').textContent(), /« fromagerie » · par distance à Narbonne/i);

    // Changer : retour à la recherche de lieux, puis un nouvel ancrage reprend « fromagerie ».
    await results.getByRole('button', { name: 'Choisir un autre lieu autour duquel chercher' }).click();
    assert.equal(await q.inputValue(), 'Narbonne');
    assert.equal(await q.getAttribute('placeholder'), 'Ville, adresse, spot ou GPS…');
    await page.waitForFunction(() => /VILLES/.test($('results').textContent), null, { timeout: 10000 });
    await results.getByRole('button', { name: 'Chercher autour de Narbonne' }).click();
    assert.equal(await q.inputValue(), 'fromagerie');

    // ✕ sur la pastille : fin de la recherche autour, repères retirés.
    await results.getByRole('button', { name: 'Ne plus chercher autour de Narbonne' }).click();
    assert.equal(await q.inputValue(), '');
    assert.equal(await q.getAttribute('placeholder'), 'Ville, adresse, spot ou GPS…');
    assert.equal(await page.locator('.around-pin').count(), 0);
    assert.equal(await page.evaluate(() => Charly.around.active), false);

    // Saisie naturelle : « laverie près de Narbonne » pose l'ancrage et cherche les laveries.
    await q.fill('laverie près de Narbonne');
    await page.waitForFunction(
      () => Charly.around.active && /Laverie des Halles/.test($('results').textContent),
      null,
      {
        timeout: 10000
      }
    );
    assert.equal(await q.inputValue(), 'laverie');
    assert.match(postpass.at(-1), /laundry/);
    assert.deepEqual(
      await page.evaluate(() => [Charly.around.anchor.name, Charly.around.anchor.lat, Charly.around.anchor.lon]),
      ['Narbonne', NARBONNE.lat, NARBONNE.lon]
    );
    await results.getByRole('button', { name: 'Ne plus chercher autour de Narbonne' }).click();

    // Lieu introuvable : on le dit, et on propose de chercher le texte tel quel.
    await page.route('https://geocoding-api.open-meteo.com/**', r =>
      r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: {} })
    );
    await page.unroute('https://photon.komoot.io/**');
    await page.route('https://photon.komoot.io/**', r =>
      r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { type: 'FeatureCollection', features: [] } })
    );
    await q.fill('douche près de Nullepart');
    await page.waitForFunction(() => /Lieu introuvable : « Nullepart »/.test($('results').textContent), null, {
      timeout: 10000
    });
    assert.equal(
      await results.getByRole('button', { name: 'Chercher « douche près de Nullepart » tel quel' }).count(),
      1
    );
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
