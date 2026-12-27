'use strict';
// 3.9 (#12, #13) : gabarit du véhicule — lecture des limites OSM, saisie dans Plus (vide = sans limite),
// avertissement dans la fiche d'une aire, lieux trop bas écartés de « Besoin d'eau » et « Où dort-on ».
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');
const L = require(root + '/limits.js'),
  D = require(root + '/aires-data.js');

/* ---------- Lecture des limites ---------- */
assert.equal(L.height('2.1'), 2.1);
assert.equal(L.height('2,10 m'), 2.1);
assert.equal(L.height('210 cm'), 2.1);
assert.equal(L.height('6\'6"'), 1.98);
for (const v of ['none', 'default', '', 'n/a', '12', undefined]) assert.equal(L.height(v), null, String(v));
assert.equal(L.weight('3,5 t'), 3.5);
assert.equal(L.weight('7500 kg'), 7.5);
assert.equal(L.weight('none'), null);
assert.deepEqual(L.fromTags({ maxheight: '2.5', 'maxheight:physical': '2.3', maxweight: '3.5' }), {
  maxheight: 2.3,
  maxweight: 3.5
});
assert.deepEqual(L.vehicle({ height: '', weight: '' }), { height: null, weight: null }, 'vide = sans limite');
assert.deepEqual(L.vehicle({ height: '2,9', weight: '3,5' }), { height: 2.9, weight: 3.5 });
assert.deepEqual(L.vehicle({ height: '29', weight: 'lourd' }), { height: null, weight: null });
const low = { maxheight: 2.2, maxweight: null };
assert.deepEqual(L.problems(low, { height: null, weight: null }), [], 'véhicule non renseigné : tout passe');
assert.deepEqual(L.problems({}, { height: 3.2, weight: 7 }), [], 'limite inconnue : tout passe');
assert.match(L.problems(low, { height: 2.9 })[0], /hauteur limitée à 2,20 m \(ton véhicule : 2,90 m\)/);
assert.deepEqual(L.problems(low, { height: 2.1 }), []);

/* ---------- Format embarqué : colonnes 7 et 8 facultatives ---------- */
const p = D.place({ tourism: 'caravan_site', maxheight: '2.2' }, 3, 43, 'n1');
const rows = D.pack([p, D.place({ tourism: 'caravan_site' }, 3.1, 43, 'n2')]);
assert.equal(rows[0].length, 8, 'hauteur seule : colonnes vides de fin omises (#16)');
assert.equal(rows[1].length, 7, 'sans limite connue : rien en plus');
assert.equal(D.unpack(rows)[0].maxheight, 2.2);
assert.equal(D.unpack(rows)[1].maxheight, null);
assert.ok(D.facts(p).includes('↧ 2,20 m max'));

const km = k => 3 + k / 81.3;
const BUNDLE = {
  version: 1,
  generated: '2026-12-17',
  rows: [
    ['N1', 43, km(5), 0, 'Aire du tunnel', 1 | 16, '', 2.2, ''],
    ['N2', 43, km(20), 2, 'Borne haute', 1 | 2, '']
  ]
};
const site = (name, lat, lon, tags) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: { osm_type: 'N', osm_id: Math.round(lat * 1e5 + lon * 1e3), tags: { name, ...tags } }
});
const OSM = {
  type: 'FeatureCollection',
  features: [
    site('Aire sous le pont', 43.01, km(4), { tourism: 'caravan_site', fee: 'no', maxheight: '2.1' }),
    site('Aire du plateau', 43.02, km(9), { tourism: 'caravan_site', fee: 'no' })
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
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 9 }));
      localStorage.setItem('charly-reduce-motion', 'true');
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.evaluate(() => {
      map.jumpTo({ center: [3, 43], zoom: 9 });
      SPOTS.splice(0, SPOTS.length);
    });

    // Par défaut : aucune limitation, l'aire basse est proposée.
    assert.deepEqual(await page.evaluate(() => Vehicle.get()), { height: null, weight: null });
    await page.evaluate(() => $('compareOpen').click());
    await page.evaluate(() => $('waterTab').click());
    await page.waitForFunction(() => document.querySelector('.move-card .move-name'), null, { timeout: 15000 });
    assert.equal(await page.locator('.move-card .move-name').first().innerText(), 'Aire du tunnel');
    await page.keyboard.press('Escape');

    // Plus › Mon véhicule : 2,90 m. Une saisie absurde est refusée sans rien effacer.
    await page.evaluate(() => $('menuOpen').click());
    await page.locator('#vehicleOpen').click();
    assert.equal(await page.evaluate(() => $('menuDialog').open), true, '#160 : Plus reste dessous');
    await page.fill('#vehicleHeight', '29');
    await page.locator('#vehicleHeight').dispatchEvent('change');
    assert.match(await page.textContent('#vehicleNote'), /À corriger : hauteur entre 1 et 6 m/);
    assert.equal(await page.evaluate(() => Vehicle.get().height), null);
    await page.fill('#vehicleHeight', '2,90');
    await page.locator('#vehicleHeight').dispatchEvent('change');
    assert.match(await page.textContent('#vehicleNote'), /au-delà de 2,90 m/);
    assert.deepEqual(await page.evaluate(() => store.get('charly-vehicle')), { height: 2.9, weight: null });
    await page.evaluate(() => charlyBack()); // retour Android : ferme la fenêtre
    assert.equal(await page.evaluate(() => $('vehicleDialog').open), false);
    // #129 : la carte de Plus résume le réglage (#160 : on revient sur Plus, déjà à jour).
    assert.equal(await page.evaluate(() => $('menuDialog').open), true);
    await page.waitForFunction(() => $('vehicleSummary').textContent === '2,90 m');
    assert.equal(await page.textContent('#vehicleSummary'), '2,90 m');
    await page.evaluate(() => $('menuDialog').close());

    // Besoin d'eau : l'aire à 2,20 m est écartée.
    await page.evaluate(() => $('waterTab').click());
    await page.waitForFunction(
      () => document.querySelector('.move-card .move-name')?.textContent === 'Borne haute',
      null,
      {
        timeout: 15000
      }
    );
    await page.keyboard.press('Escape');

    // Fiche de l'aire : avertissement clair.
    await page.evaluate(() => Charly.aires.detail(Charly.aires.places.find(p => p.name === 'Aire du tunnel')));
    assert.match(
      await page.textContent('#airesContent .aires-warning'),
      /Pas pour ton gabarit : hauteur limitée à 2,20 m \(ton véhicule : 2,90 m\)/
    );
    assert.match(await page.textContent('#airesContent'), /↧ 2,20 m max/);
    await page.evaluate(() => $('airesDialog').close());

    // Où dort-on : l'aire sous le pont (2,10 m) n'est pas proposée, et c'est dit.
    await page.evaluate(() => $('nightOpen').click());
    await page.waitForFunction(() => /écarté pour ton gabarit/.test($('nightStatus').textContent), null, {
      timeout: 20000
    });
    const names = await page.$$eval('.night-card .night-title strong', els => els.map(e => e.textContent));
    assert.ok(names.includes('Aire du plateau'));
    assert.ok(!names.includes('Aire sous le pont'));

    // 4.4 : une saisie gardée même sans « change » (menu fermé clavier ouvert, app quittée juste après).
    await page.evaluate(() => $('vehicleDialog').showModal());
    await page.locator('#vehicleWeight').pressSequentially('3,5');
    assert.deepEqual(await page.evaluate(() => store.get('charly-vehicle')), { height: 2.9, weight: 3.5 });
    // Une saisie en cours (« 2, ») n'affiche pas d'erreur et n'efface rien.
    await page.locator('#vehicleHeight').fill('');
    await page.locator('#vehicleHeight').pressSequentially('3,');
    assert.doesNotMatch(await page.textContent('#vehicleNote'), /À corriger/);
    await page.locator('#vehicleHeight').pressSequentially('1');
    await page.evaluate(() => $('vehicleDialog').close());

    // Persistance : relue au démarrage.
    await page.reload();
    await page.waitForFunction(() => window.map && map.getStyle());
    assert.equal(await page.inputValue('#vehicleHeight'), '3,1');
    assert.equal(await page.inputValue('#vehicleWeight'), '3,5');

    assert.deepEqual(errors, []);
    console.log('Gabarit du véhicule : limites OSM, réglage, fiche, eau et nuit OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
