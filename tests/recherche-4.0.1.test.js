'use strict';
// 4.0.1 : rechercher des coordonnées (tous formats, dont la virgule de Google Maps en français) ou une adresse
// (Photon), et masquer / afficher ses spots d'un geste sur la carte.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');
const G = require(root + '/geo-search.js');

/* ---------- Coordonnées ---------- */
const V = { lat: 39.749412, lon: -0.171288 };
for (const q of [
  '39,7494120, -0,1712880', // Google Maps en français
  '39.7494120, -0.1712880',
  '39.7494120 -0.1712880',
  '39,7494120 -0,1712880',
  '39,7494120;-0,1712880',
  '  39.7494120,-0.1712880  ',
  'https://www.google.com/maps/place/Spot/@39.7494120,-0.1712880,15z/data=x',
  'https://maps.google.com/?q=39.7494120,-0.1712880',
  'geo:39.7494120,-0.1712880?z=15'
])
  assert.deepEqual(G.parse(q), V, q);
const near = (a, b) => Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lon - b.lon) < 1e-4;
for (const q of [
  '39°44\'57.9"N 0°10\'16.6"W',
  "N 39°44.965' W 0°10.277'",
  "39° 44.965' N, 0° 10.277' O",
  'https://www.openstreetmap.org/#map=17/39.74941/-0.17129'
])
  assert.ok(near(G.parse(q), V), q + ' → ' + JSON.stringify(G.parse(q)));
assert.deepEqual(G.parse('S 33°52\'4" E 151°12\'26"'), { lat: -33.8677778, lon: 151.2072222 });
for (const q of ['Valencia', '12 rue de la Paix', '95, 3', '39°N', '', '39,7494120']) assert.equal(G.parse(q), null, q);

/* ---------- Adresses (Photon) ---------- */
const PHOTON = {
  type: 'FeatureCollection',
  features: [
    {
      geometry: { type: 'Point', coordinates: [-0.1712, 39.7494] },
      properties: {
        housenumber: '12',
        street: 'Carrer del Mar',
        postcode: '12580',
        city: 'Benicarló',
        country: 'Espagne'
      }
    },
    {
      geometry: { type: 'Point', coordinates: [3.0, 43.18] },
      properties: { name: 'Narbonne', city: 'Narbonne', country: 'France' }
    },
    {
      geometry: { type: 'Point', coordinates: [-0.17, 39.75] },
      properties: { name: 'Platja del Pinar', street: 'Avinguda de la Mar', city: 'Moncofa', country: 'Espagne' }
    },
    { geometry: { type: 'Point', coordinates: [500, 0] }, properties: { name: 'Hors carte' } }
  ]
};
const list = G.photon(PHOTON);
assert.equal(list.length, 3);
assert.deepEqual(list[0], {
  name: '12 Carrer del Mar',
  sub: '12580 Benicarló, Espagne',
  lat: 39.7494,
  lon: -0.1712,
  street: true
});
assert.equal(list[2].sub, 'Avinguda de la Mar, Moncofa, Espagne');
assert.deepEqual(G.photon(null), []);
const u = new URL(G.photonUrl('rue de la Paix', { lat: 43.123456, lon: 3.98765 }));
assert.equal(u.hostname, 'photon.komoot.io');
assert.equal(u.searchParams.get('lat'), '43.123', 'centre arrondi (~100 m)');
assert.equal(u.searchParams.get('lang'), 'fr');

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    let photonCalls = 0;
    await page.route('https://photon.komoot.io/**', r => {
      photonCalls++;
      return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: PHOTON });
    });
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 9 }));
      localStorage.setItem('charly-reduce-motion', 'true');
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());

    // Coller les coordonnées de Google Maps (français) : proposées telles quelles, et la fiche s'ouvre au bon endroit.
    await page.locator('#query').fill('39,7494120, -0,1712880');
    await page.locator('#results button', { hasText: '39.74941, -0.17129' }).click();
    await page.waitForFunction(() => selected && selected.name === 'Coordonnées GPS');
    assert.deepEqual(await page.evaluate(() => [selected.lat, selected.lon]), [39.749412, -0.171288]);
    await page.evaluate(() => closePlace());

    // Une adresse : villes d'abord, puis « ADRESSES ET LIEUX » ; une ville déjà proposée n'est pas répétée.
    await page.locator('#query').fill('Carrer del Mar');
    await page.waitForFunction(() => /ADRESSES ET LIEUX/.test($('results').textContent), null, { timeout: 10000 });
    const titles = await page.$$eval('#results h3', els => els.map(e => e.textContent));
    assert.deepEqual(titles, ['VILLES', 'ADRESSES ET LIEUX']);
    assert.equal(await page.locator('#results button', { hasText: 'Narbonne' }).count(), 1, 'Narbonne une seule fois');
    assert.ok(photonCalls >= 1);
    await page.locator('#results button', { hasText: '12 Carrer del Mar' }).click();
    await page.waitForFunction(() => selected && selected.name === '12 Carrer del Mar');
    assert.equal(await page.evaluate(() => selected.sub), '12580 Benicarló, Espagne');
    await page.evaluate(() => closePlace());

    // Photon en panne : les villes restent proposées, sans message d'erreur.
    await page.unroute('https://photon.komoot.io/**');
    await page.route('https://photon.komoot.io/**', r => r.abort());
    await page.locator('#query').fill('Narbo');
    await page.waitForFunction(() => /VILLES/.test($('results').textContent), null, { timeout: 10000 });
    assert.doesNotMatch(await page.textContent('#results'), /indisponible/);
    await page.locator('#query').fill('');
    await page.locator('#query').blur(); // comme un toucher sur la carte

    // Mes spots : un bouton sur la carte, synchronisé avec le menu, gardé au redémarrage.
    const fab = page.locator('#spotsFab');
    assert.equal(await fab.getAttribute('aria-pressed'), 'true');
    await fab.click();
    assert.equal(await fab.getAttribute('aria-pressed'), 'false');
    assert.equal(await fab.getAttribute('aria-label'), 'Afficher mes spots');
    assert.equal(await page.locator('#favorites').count(), 0, 'plus de doublon dans le menu (4.4)');
    assert.equal(await page.evaluate(() => map.getLayoutProperty('charly-dots', 'visibility')), 'none');
    await page.reload();
    await page.waitForFunction(() => window.map && map.getStyle());
    assert.equal(await page.getAttribute('#spotsFab', 'aria-pressed'), 'false');
    await page.locator('#spotsFab').click();
    assert.equal(await page.evaluate(() => map.getLayoutProperty('charly-dots', 'visibility')), 'visible');

    // #124 : champ vide touché → favoris (du plus proche au plus loin), vus récemment, « Tous mes spots ».
    await page.evaluate(() => {
      SPOTS.splice(
        0,
        SPOTS.length,
        { id: 'f1', name: 'Plage', country: 'France', lat: 43, lon: 3.5, favorite: true },
        { id: 'f2', name: 'Col', country: 'France', lat: 43, lon: 3.1, favorite: true },
        { id: 'r1', name: 'Aire', country: 'France', lat: 43.1, lon: 3 },
        { id: 'x1', name: 'Bruyant', country: 'France', lat: 43.2, lon: 3, favorite: true, avoid: true }
      );
      localStorage.setItem('charly-recent-spots', JSON.stringify(['f1', 'r1', 'disparu']));
      map.jumpTo({ center: [3, 43] });
    });
    await page.locator('#query').click();
    const quick = () => page.$$eval('#results > *', els => els.map(e => e.innerText.replace(/\s*\n\s*/g, ' | ')));
    assert.deepEqual(await quick(), [
      'Tape une ville, une adresse, un nom de spot ou des coordonnées GPS.',
      'MES FAVORIS',
      '★ | Col | France · 8 km',
      '★ | Plage | France · 41 km',
      'VUS RÉCEMMENT',
      '🕘 | Aire | France · 11 km',
      'Voir mes 4 spots | ›'
    ]);
    await page.locator('#results button', { hasText: 'Col' }).click();
    await page.waitForFunction(() => selected && selected.spotId === 'f2');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('charly-recent-spots'))), [
      'f2',
      'f1',
      'r1',
      'disparu'
    ]);
    await page.evaluate(() => closePlace());
    // « Voir mes spots » et la pastille ★ de la barre ouvrent la liste.
    await page.locator('#query').click();
    await page.locator('#results .r-all').click();
    assert.equal(await page.evaluate(() => $('spotManager').open && $('results').hidden), true);
    await page.evaluate(() => $('spotManager').close());
    assert.equal(await page.getAttribute('#manageSpots', 'aria-label'), 'Mes spots');
    await page.locator('#manageSpots').click();
    assert.equal(await page.evaluate(() => $('spotManager').open), true);
    await page.evaluate(() => $('spotManager').close());
    // Une lettre tapée : la liste rapide s'efface (les villes demandent 2 lettres).
    await page.locator('#query').fill('C');
    assert.equal(await page.evaluate(() => $('results').hidden), true);
    await page.locator('#query').fill('');

    assert.deepEqual(errors, []);
    console.log(
      'Recherche 4.0.1 : coordonnées tous formats, adresses Photon, interrupteur des spots, accès rapide à Mes spots OK'
    );
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
