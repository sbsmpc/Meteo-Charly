'use strict';
// 4.5 (#91) : l'eau hors connexion. Les robinets trouvés en ligne par le panneau Eau sont gardés (IndexedDB) ;
// une seconde recherche dans les 7 jours ne redemande rien ; sans réseau, ils reviennent avec leur date.
// Menu ☰ › Alertes & hors connexion : enregistrer l'eau autour de soi, état, effacer ; ancien cache migré.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

const lon = km => 3 + km / 81.3;
const BUNDLE = { version: 1, generated: '2026-12-18', rows: [['N1', 43, lon(40), 0, 'Aire lointaine', 1, '']] };
const tap = (id, km, name) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lon(km), 43] },
  properties: { osm_type: 'N', osm_id: id, tags: JSON.stringify({ amenity: 'drinking_water', name }) }
});

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' }),
      page = await context.newPage(),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page, {});
    await page.route('**/public-spots.json', r => r.fulfill({ json: BUNDLE }));
    let postpass = 0;
    await page.route('https://postpass.geofabrik.de/**', r => {
      postpass++;
      return r.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: {
          type: 'FeatureCollection',
          features: [tap(11, 2, 'Fontaine de la place'), tap(12, 6, 'Robinet du stade')]
        }
      });
    });
    await page.addInitScript(() => {
      localStorage.setItem('charly-alerts-preview', 'true'); // #165 : écran Alertes en pause dans l'app
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 9 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-welcome-done', 'true');
      localStorage.setItem('charly-loc-intro-done', 'true');
      localStorage.setItem('charly-move-intro-seen', 'true');
    });
    const url = 'http://127.0.0.1:' + server.address().port;
    const start = async () => {
      await page.goto(url);
      await page.waitForFunction(() => window.map && map.getStyle());
      await page.evaluate(async () => {
        await WaterOffline.ready;
        map.jumpTo({ center: [3, 43], zoom: 9 });
        SPOTS.splice(0, SPOTS.length);
      });
    };
    const names = () => page.$$eval('.move-card .move-name', els => els.map(e => e.textContent));
    const settle = async () => {
      await page.waitForFunction(
        () => !$('moveVerdict').hidden && !$('compareDialog').classList.contains('move-busy'),
        null,
        { timeout: 15000 }
      );
      await page.waitForTimeout(300);
    };

    // Ancien cache du calque Points d'eau (localStorage) : versé dans WaterOffline puis effacé.
    await page.addInitScript(() => {
      if (sessionStorage.getItem('legacy-done')) return;
      sessionStorage.setItem('legacy-done', '1');
      localStorage.setItem(
        'charly-water-cache-v25',
        JSON.stringify([{ box: [10, 50, 10.2, 50.2], at: Date.now() - 2 * 864e5, points: [] }])
      );
    });
    await start();
    await page.waitForFunction(() => localStorage.getItem('charly-water-cache-v25') === null);
    assert.equal(await page.evaluate(() => WaterOffline.summary().zones), 1, 'ancien cache migré');
    await page.evaluate(() => WaterOffline.clear());

    // En ligne : les robinets viennent d'OpenStreetMap, et la zone est gardée.
    await page.evaluate(() => $('waterTab').click());
    await settle();
    assert.deepEqual((await names()).slice(0, 2), ['Fontaine de la place', 'Robinet du stade']);
    assert.equal(postpass, 1);
    assert.equal(await page.evaluate(() => WaterOffline.summary().points), 2);

    // Une seconde recherche dans les 7 jours ne redemande rien.
    await page.evaluate(() => $('compareOpen').click());
    await page.evaluate(() => $('waterTab').click());
    await settle();
    assert.equal(postpass, 1, 'zone enregistrée récente : pas de nouvelle requête');
    assert.deepEqual((await names()).slice(0, 2), ['Fontaine de la place', 'Robinet du stade']);

    // Sans réseau, après redémarrage : les robinets reviennent, avec leur date.
    await context.setOffline(true);
    await page.evaluate(() => {
      // la zone date d'il y a 10 jours : on voudrait la rafraîchir, mais il n'y a pas de réseau
      const z = WaterOffline.around([2.9, 42.9, 3.1, 43.1])[0];
      return WaterOffline.save(z.box, z.points, Date.now() - 10 * 864e5);
    });
    await context.setOffline(false);
    await page.reload();
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.evaluate(async () => {
      await WaterOffline.ready;
      SPOTS.splice(0, SPOTS.length);
      window.testOffline = true;
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => !window.testOffline });
    });
    await page.evaluate(() => $('waterTab').click());
    await settle();
    assert.deepEqual((await names()).slice(0, 2), ['Fontaine de la place', 'Robinet du stade']);
    assert.match(await page.locator('#moveStatus').innerText(), /robinets enregistrés le /);
    assert.equal(postpass, 1, 'hors connexion : aucune requête');

    // Rien d'enregistré et pas de réseau : on dit quoi faire.
    await page.evaluate(() => WaterOffline.clear());
    await page.evaluate(() => $('compareOpen').click());
    await page.evaluate(() => $('waterTab').click());
    await settle();
    assert.match(await page.locator('#compareDialog').innerText(), /Plus › Alertes & hors connexion/);

    // Menu : état, « Enregistrer l'eau autour de moi » (4 cadres), puis Effacer.
    await page.keyboard.press('Escape');
    await page.evaluate(() => (window.testOffline = false));
    await page.evaluate(() => $('travelOpen').click());
    assert.match(await page.textContent('#waterOfflineStatus'), /Aucune eau enregistrée/);
    assert.match(
      await page.textContent('#waterOfflineStatus'),
      /Aires et vidanges d’Europe intégrées \(données du 18\/12\/2026\)/
    );
    await page.click('#alertsTabOffline'); // #159 : onglet Hors connexion
    await page.click('#waterOfflineGet');
    await page.waitForFunction(() => /Eau enregistrée autour de toi/.test($('waterOfflineStatus').textContent), null, {
      timeout: 15000
    });
    assert.equal(postpass, 5, '4 cadres de 50 km');
    assert.match(await page.textContent('#waterOfflineStatus'), /2 points d’eau dans 4 zones/);
    await page.click('#waterOfflineGet');
    await page.waitForFunction(() => /Déjà à jour autour de toi/.test($('waterOfflineStatus').textContent));
    assert.equal(postpass, 5, 'déjà à jour : rien de redemandé');
    await page.click('#waterOfflineClear');
    await page.waitForFunction(() =>
      /Eau enregistrée effacée.*Aucune eau enregistrée/.test($('waterOfflineStatus').textContent)
    );

    // « Télécharger » (prévisions des favoris) prend aussi l'eau autour d'eux : une case pour ce spot.
    await page.evaluate(() =>
      SPOTS.push({ id: 'fav', name: 'Mon favori', country: 'France', favorite: true, lat: 43.25, lon: 3.25 })
    );
    await page.click('#offlineGet');
    await page.waitForFunction(() => /1 zone d’eau enregistrée/.test($('waterOfflineStatus').textContent), null, {
      timeout: 20000
    });
    assert.equal(postpass, 6);

    // Grille du téléchargement : des spots voisins partagent leurs cases, au plus 25 par téléchargement.
    const cells = await page.evaluate(() => [
      WaterOffline.cells([
        { lat: 43.2, lon: 3.2 },
        { lat: 43.25, lon: 3.3 }
      ]).length,
      WaterOffline.cells([{ lat: 43.45, lon: 3.45 }]).length
    ]);
    assert.deepEqual(cells, [1, 4]);

    assert.deepEqual(errors, []);
    console.log(
      'Eau hors connexion : zones gardées, pas de requête en double, relue sans réseau, menu et migration OK'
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
