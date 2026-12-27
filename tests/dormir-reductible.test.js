'use strict';
// #27 : le panneau « Dormir » se réduit pour laisser voir la carte — poignée, glisser, toucher de nouveau l'onglet,
// toucher un repère, retour Android (réduit puis ferme) ; la hauteur choisie est gardée.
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
    await page.route('**/public-spots.json', r =>
      r.fulfill({ json: { version: 1, generated: '2026-12-18', rows: [] } })
    );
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

    const state = () =>
      page.evaluate(() => ({
        open: !$('nightPanel').hidden,
        reduced: $('nightPanel').classList.contains('reduced'),
        expanded: $('nightGrip').getAttribute('aria-expanded'),
        height: Math.round($('nightPanel').getBoundingClientRect().height)
      }));
    const visible = sel => page.locator(sel).first().isVisible();

    await page.evaluate(() => $('nightOpen').click());
    await page.waitForFunction(() => document.querySelectorAll('.night-card').length === 3, null, { timeout: 20000 });
    const big = await state();
    assert.equal(big.reduced, false, 'ouvert en grand la première fois');
    assert.equal(big.expanded, 'true');
    assert.equal(await visible('.night-actions'), true);

    // Poignée : réduit. Le panneau rapetisse, les cartes restent (compactes), les options disparaissent.
    await page.click('#nightGrip');
    const small = await state();
    assert.equal(small.reduced, true);
    assert.equal(small.expanded, 'false');
    assert.ok(small.height < big.height - 100, 'nettement plus bas : ' + small.height + ' < ' + big.height);
    assert.ok(small.height <= 260, 'bande basse : ' + small.height + ' px');
    assert.equal(await visible('.night-card'), true, 'cartes toujours là');
    assert.equal(await visible('#nightOptions, .night-options'), false);
    assert.equal(await visible('.night-actions'), false);
    assert.equal(await page.getAttribute('#nightGrip', 'aria-label'), 'Agrandir le panneau');

    // Toucher de nouveau l'onglet Dormir : agrandit, puis réduit.
    await page.evaluate(() => $('nightOpen').click());
    assert.equal((await state()).reduced, false, 'onglet : agrandit');
    await page.evaluate(() => $('nightOpen').click());
    assert.equal((await state()).reduced, true, 'onglet : réduit');
    assert.equal(await page.evaluate(() => Charly.night.isOpen), true, 'sans fermer');

    // Glisser vers le haut sur la poignée : agrandit ; vers le bas : réduit.
    const drag = async dy => {
      const b = await page.locator('#nightGrip').boundingBox(),
        x = b.x + b.width / 2,
        y = b.y + b.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + dy, { steps: 5 });
      await page.mouse.up();
    };
    await drag(-120);
    assert.equal((await state()).reduced, false, 'glisser vers le haut : agrandit');
    await drag(120);
    assert.equal((await state()).reduced, true, 'glisser vers le bas : réduit');

    // Toucher un repère sur la carte, panneau grand : il se réduit et la carte correspondante est mise en avant.
    await page.waitForTimeout(450); // juste après un glissement, un clic de poignée est ignoré
    await page.click('#nightGrip');
    await page.waitForFunction(() => document.querySelectorAll('.night-pin').length === 3);
    await page.evaluate(() => document.querySelectorAll('.night-pin-wrap')[1].click());
    assert.equal((await state()).reduced, true, 'repère : réduit');
    assert.equal(
      await page.evaluate(() => document.querySelectorAll('.night-card')[1].classList.contains('focused')),
      true
    );

    // La hauteur est gardée : réouvert, le panneau revient réduit.
    await page.evaluate(() => Charly.night.close());
    await page.evaluate(() => $('nightOpen').click());
    await page.waitForFunction(() => document.querySelectorAll('.night-card').length === 3, null, { timeout: 20000 });
    assert.equal((await state()).reduced, true, 'réouvert réduit');

    // Retour Android : réduit → ferme ; grand → réduit, puis ferme.
    assert.equal(await page.evaluate(() => window.charlyBack()), true);
    assert.equal((await state()).open, false, 'retour depuis réduit : ferme');
    await page.evaluate(() => $('nightOpen').click());
    await page.click('#nightGrip');
    assert.equal((await state()).reduced, false);
    assert.equal(await page.evaluate(() => window.charlyBack()), true);
    assert.deepEqual([(await state()).open, (await state()).reduced], [true, true], 'retour depuis grand : réduit');
    assert.equal(await page.evaluate(() => window.charlyBack()), true);
    assert.equal((await state()).open, false);

    assert.deepEqual(errors, []);
    console.log('Dormir réductible (#27) : OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
