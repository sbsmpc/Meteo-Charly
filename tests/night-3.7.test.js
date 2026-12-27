'use strict';
// 3.7 : « Où dort-on ce soir ? » de bout en bout — recherche, podium de trois cartes classées, lieux à éviter exclus,
// « Y aller », changement de nuit, bouton retour qui ferme tout et rend le panneau météo, bouton sur tous les calques.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

const site = (name, lat, lon, tags) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: { osm_type: 'N', osm_id: Math.round(lat * 1e5 + lon * 1e3), tags: { name, ...tags } }
});
const OSM = {
  type: 'FeatureCollection',
  features: [
    site('Aire Alpha', 42.27, 2.98, { tourism: 'caravan_site', fee: 'no', drinking_water: 'yes' }),
    site('Camping Beta', 42.3, 3.05, { tourism: 'camp_site' }),
    site('Aire Gamma', 42.2, 2.9, { tourism: 'caravan_site', fee: 'yes', charge: '12 EUR/night' }),
    site('Aire Delta', 42.2741, 2.9668, { tourism: 'caravan_site' }), // sur un lieu marqué « à éviter »
    site('Tentes seulement', 42.25, 2.95, { tourism: 'camp_site', caravans: 'no' }),
    site('', 42.21, 2.93, { amenity: 'drinking_water' })
  ]
};

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({
        viewport: { width: 390, height: 820 },
        timezoneId: 'Europe/Paris',
        geolocation: { latitude: 42.262, longitude: 2.958 },
        permissions: ['geolocation']
      }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.route('https://postpass.geofabrik.de/**', r =>
      r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: OSM })
    );
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [2.96, 42.26], z: 9 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      window.navigated = [];
      window.CharlyBridge = {
        configureAlerts() {},
        appearance() {},
        navigate: (lat, lon, name) => window.navigated.push([lat, lon, name])
      };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());

    // Le lieu « Boutique des Embruns » devient un lieu à éviter : l'aire posée dessus doit disparaître.
    await page.evaluate(() => {
      SPOTS.find(d => d.name === 'Boutique des Embruns').avoid = true;
    });
    assert.equal(await page.isVisible('#jellyFab'), true);
    // 3.7.1 : « Me localiser » ouvre la fiche « Ma position » ; le bouton doit rester visible.
    await page.click('#locate');
    await page.waitForFunction(() => selected?.kind === 'me');
    await page.waitForTimeout(300);
    assert.equal(await page.isVisible('#jellyFab'), true, 'bouton visible après « Me localiser »');
    // 3.7.4 : la fiche « Ma position » s'ouvre en panneau moyen, pas en grand.
    assert.equal(
      await page.locator('body').getAttribute('data-sheet'),
      'compact',
      'panneau moyen après « Me localiser »'
    );
    await page.evaluate(() => $('nightOpen').click());
    assert.equal(await page.isVisible('#nightPanel'), true);
    assert.equal(await page.isVisible('#sheet'), false, 'le panneau météo laisse la place');
    await page.waitForFunction(() => document.querySelectorAll('.night-card').length === 3, null, { timeout: 20000 });

    const cards = await page.$$eval('.night-card', els =>
      els.map(e => ({
        name: e.querySelector('.night-title strong').textContent,
        score: +e.querySelector('.night-score b').textContent,
        sentence: e.querySelector('.night-sentence').textContent
      }))
    );
    // « Parking du Belvédère » est un spot perso classé Parking : il entre en lice (3.7).
    assert.deepEqual(cards.map(c => c.name).sort(), ['Aire Alpha', 'Aire Gamma', 'Parking du Belvédère']);
    assert.match(
      await page.textContent('.night-card:has(.night-title strong:text-is("Parking du Belvédère")) .night-meta'),
      /Ton spot/
    );
    assert.ok(cards[0].score >= cards[1].score && cards[1].score >= cards[2].score, JSON.stringify(cards));
    assert.equal(cards[0].name, 'Aire Alpha', 'eau sur place et la plus proche');
    assert.match(cards[0].sentence, /eau sur place\.$/);
    assert.ok(+(await page.textContent('#nightStatus')).match(/(\d+) lieux comparés/)[1] >= 4);
    // Le calque arrive quand la carte est prête : sur une machine lente, il peut suivre les cartes de peu.
    await page.waitForFunction(() => !!map.getLayer('night-candidates'), null, { timeout: 10000 });
    await page.waitForFunction(() => document.querySelectorAll('.night-pin').length === 3);
    // 3.7.3 : prix visibles — « € 12 €/nuit » pour Gamma, « Gratuit » pour Alpha, rien si on ne sait pas.
    const prices = await page.$$eval('.night-card', els =>
      Object.fromEntries(
        els.map(e => [
          e.querySelector('.night-title strong').textContent,
          e.querySelector('.night-price')?.textContent || null
        ])
      )
    );
    assert.deepEqual(prices, {
      'Aire Alpha': 'Gratuit',
      'Aire Gamma': '€ 12 €/nuit',
      'Parking du Belvédère': 'Gratuit' // #9 : un spot sans case « Payant » est gratuit
    });
    assert.equal(await page.locator('.night-pin-euro').count(), 1, 'un seul repère payant');

    // Y aller : navigation Android vers le n° 1.
    await page.click('.night-card.rank-1 .night-actions .primary');
    assert.deepEqual(await page.evaluate(() => window.navigated), [[42.27, 2.98, 'Aire Alpha']]);

    // Demain soir : nouvelle recherche.
    await page.click('#nightWhen [data-when="1"]');
    assert.equal(await page.textContent('#nightTitle'), 'Où dort-on demain soir ?');
    await page.waitForFunction(() => document.querySelectorAll('.night-card').length === 3, null, { timeout: 20000 });

    // 3.9 (#7) : « Gratuit seulement » — plus aucune aire payante ni au prix inconnu, choix mémorisé.
    await page.click('#nightFree');
    assert.equal(await page.getAttribute('#nightFree', 'aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => store.get('charly-night-free')), true);
    await page.waitForFunction(
      () => /lieux? gratuits? comparés?|gratuit confirmé/.test($('nightStatus').textContent),
      null,
      {
        timeout: 20000
      }
    );
    const freeNames = await page.$$eval('.night-card .night-title strong', els => els.map(e => e.textContent));
    assert.ok(freeNames.includes('Aire Alpha'), 'l’aire gratuite reste');
    for (const n of ['Aire Gamma', 'Camping Beta']) assert.ok(!freeNames.includes(n), n + ' écartée');
    assert.equal(await page.locator('.night-card .night-price.paid').count(), 0);
    await page.click('#nightFree');
    assert.equal(await page.evaluate(() => store.get('charly-night-free')), false);
    await page.waitForFunction(() => document.querySelectorAll('.night-card').length === 3, null, { timeout: 20000 });

    // Retour Android : réduit d'abord le panneau (#27), puis ferme tout et rend le panneau météo.
    assert.equal(await page.evaluate(() => window.charlyBack()), true);
    assert.equal(await page.evaluate(() => !$('nightPanel').hidden && Charly.night.reduced), true);
    assert.equal(await page.evaluate(() => window.charlyBack()), true);
    const after = await page.evaluate(() => ({
      panel: $('nightPanel').hidden,
      layer: !!map.getLayer('night-candidates'),
      pins: document.querySelectorAll('.night-pin').length,
      night: document.body.dataset.night || null
    }));
    assert.deepEqual(after, { panel: true, layer: false, pins: 0, night: null });
    assert.equal(await page.isVisible('#sheet'), true);
    // Le bouton est là quel que soit le calque ; depuis Découvrir, la fermeture ramène Découvrir.
    await page.evaluate(() => $('activityMode').click());
    await page.waitForFunction(() => Charly.layerMode === 'discovery');
    assert.equal(await page.isVisible('#jellyFab'), true, 'bouton visible dans Découvrir');
    await page.evaluate(() => $('nightOpen').click());
    assert.equal(
      await page.evaluate(() => Charly.layerMode),
      'weather',
      'repères de Découvrir effacés pendant la recherche'
    );
    await page.waitForFunction(() => document.querySelectorAll('.night-card').length === 3, null, { timeout: 20000 });
    await page.click('#nightClose');
    assert.equal(await page.evaluate(() => Charly.layerMode), 'discovery');
    await page.evaluate(() => $('energyMode').click());
    assert.equal(await page.isVisible('#jellyFab'), true, 'bouton visible dans Énergie');
    assert.deepEqual(errors, []);
    console.log('Où dort-on ce soir ? : recherche, podium, lieux à éviter, navigation, retour OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
