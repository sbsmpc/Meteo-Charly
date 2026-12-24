'use strict';
// #208 (et #207) : le menu Calques sépare le critère météo (six, un seul à la fois) et « Sur la carte » (Mes spots,
// Aires, Points d'eau : des interrupteurs qui s'ajoutent à la météo). Soleil et Solaire quittent le menu ; un ancien
// choix revient à Météo. Les aires intégrées s'affichent en petits points dès le zoom 10, sans réseau, sauf celles
// déjà adoptées ; un toucher ouvre leur fiche (et pas la météo du point). Rien sous un calque de services.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 820 } }),
      errors = [],
      osm = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => /postpass|overpass/.test(r.url()) && osm.push(r.url()));
    await mockNetwork(page);
    await page.addInitScript(() => {
      for (const k of ['charly-welcome-done', 'charly-reduce-motion', 'charly-wx-intro-seen', 'charly-move-intro-seen'])
        localStorage.setItem(k, 'true');
      localStorage.setItem('charly-layer', JSON.stringify('solar')); // ancien choix, retiré du menu
      localStorage.setItem('charly-view', JSON.stringify({ c: [3.88, 43.6], z: 11 }));
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.map && map.getStyle() && map.getSource('charly-places'));
    assert.equal(await page.evaluate(() => Charly.layerMode), 'weather', 'Solaire enregistré : retour à Météo');
    await page.evaluate(() => SPOTS.splice(0, SPOTS.length));

    // 1. Menu : six critères, puis trois interrupteurs (spots et aires allumés, eau éteinte).
    await page.evaluate(() => Charly.openLayers());
    assert.deepEqual(await page.locator('#layerChoices .layer-dot > span').allInnerTexts(), [
      'Météo',
      'Temp.',
      'Pluie',
      'Vent',
      'Rafales',
      'Nuages'
    ]);
    assert.deepEqual(await page.locator('#layerDialog .layer-group').allInnerTexts(), [
      'CRITÈRE MÉTÉO',
      'SUR LA CARTE'
    ]);
    const sw = id => page.locator(`.layer-switch[data-switch="${id}"]`);
    assert.deepEqual(
      await page.$$eval('.layer-switch', r => r.map(e => e.dataset.switch + ':' + e.getAttribute('aria-checked'))),
      ['spots:true', 'aires:true', 'water:false']
    );
    assert.match(await sw('spots').innerText(), /Mes spots\s+Aucun spot pour l’instant/);
    assert.match(await sw('aires').innerText(), /Aires & vidange\s+Petits points/);

    // 2. Petits points d'aires, zone visible, sans requête OpenStreetMap ; rien avant le zoom 10.
    const dots = () =>
      page.evaluate(() => map.getSource('charly-places')._data.features.filter(f => f.properties.id.startsWith('a')));
    await page.waitForFunction(() => map.getSource('charly-places')._data.features.length > 0);
    const first = await dots();
    assert.ok(first.length > 0, 'des aires dans la zone');
    assert.equal(await page.evaluate(() => map.getLayer('charly-places').minzoom), 10);
    await page.evaluate(() => map.jumpTo({ zoom: 8 }));
    await page.waitForFunction(() => map.getSource('charly-places')._data.features.length === 0);
    await page.evaluate(() => map.jumpTo({ zoom: 11 }));
    await page.waitForFunction(() => map.getSource('charly-places')._data.features.length > 0);
    // Sous les spots : le calque passe avant le halo des spots.
    const order = await page.evaluate(() => map.getStyle().layers.map(l => l.id));
    assert.ok(order.indexOf('charly-places') < order.indexOf('charly-halo'), 'sous les spots');

    // 3. Interrupteur Aires : éteint, plus de points (choix gardé) ; rallumé, ils reviennent.
    await sw('aires').click();
    assert.equal(await sw('aires').getAttribute('aria-checked'), 'false');
    assert.equal((await dots()).length, 0);
    assert.equal(await page.evaluate(() => store.get('charly-map-aires')), false);
    await sw('aires').click();
    assert.ok((await dots()).length > 0);
    // Mes spots : le même interrupteur que le bouton de la carte.
    await sw('spots').click();
    assert.equal(await page.evaluate(() => showSpots), false);
    await sw('spots').click();
    assert.equal(await page.evaluate(() => showSpots), true);
    await sw('water').click();
    assert.equal(await page.evaluate(() => store.get('charly-map-water')), true);
    await page.locator('#layerDone').click();

    // 4. Toucher un point : la fiche de l'aire s'ouvre, pas la météo du point.
    const id0 = await page.evaluate(() => {
      const f = map.getSource('charly-places')._data.features[0];
      map.jumpTo({ center: f.geometry.coordinates, offset: [0, -160] });
      return f.properties.id;
    });
    await page.waitForFunction(
      id0 => map.getSource('charly-places')._data.features.some(f => f.properties.id === id0),
      id0
    );
    const target = await page.evaluate(id0 => {
      const f = map.getSource('charly-places')._data.features.find(x => x.properties.id === id0),
        p = map.project(f.geometry.coordinates),
        r = map.getContainer().getBoundingClientRect();
      return { x: r.left + p.x, y: r.top + p.y, id: id0 };
    }, id0);
    await page.mouse.click(target.x, target.y);
    await page.waitForFunction(() => document.getElementById('airesDialog')?.open);
    assert.notEqual(await page.evaluate(() => selected?.kind), 'point', 'pas de météo du point touché');
    const name = await page.locator('#airesTitle').innerText();
    await page.evaluate(() => document.getElementById('airesDialog').close());

    // 5. Une aire adoptée n'a plus de point : ton spot la représente.
    const before = (await dots()).length;
    await page.evaluate(id => {
      const p = Charly.aires.places.find(x => 'aire:' + x.id === id || x.kind + ':' + x.id === id);
      const d = SpotData.normalize({ name: p.name, lat: p.lat, lon: p.lon }, 'adopt');
      SPOTS.push(d);
      updateSpots();
    }, target.id);
    assert.equal((await dots()).length, before - 1, 'aire adoptée sans point (' + name + ')');

    // 6. Calque de services (par la recherche) : ses grosses pastilles, pas de petits points.
    await page.evaluate(() => Charly.chooseLayer('aires'));
    assert.equal(await page.evaluate(() => map.getSource('charly-places')._data.features.length), 0);
    await page.evaluate(() => Charly.chooseLayer('weather'));
    assert.ok((await dots()).length > 0);

    assert.deepEqual(osm, [], 'aucune requête OpenStreetMap');
    assert.deepEqual(errors, []);
    console.log('Calques repensés (#208) : six critères, Sur la carte, points d’aires, toucher, adoptée, services OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exit(1);
  }
})();
