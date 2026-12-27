'use strict';
// #53, #54, #55 : onglet Eau. Les trois suggestions sur la carte (💧 ou ♻️ numérotés 1, 2, 3), « Voir la fiche »
// zoome sur le repère sans fermer le panneau, et le panneau se réduit comme Dormir.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

const lon = km => 3 + km / 81.3;
// FLAGS : eau 1, vidange 2, gratuit 16, payant 32. Types : 0 aire, 1 parking, 2 vidange.
const BUNDLE = {
  version: 1,
  generated: '2026-12-18',
  rows: [
    ['N1', 43, lon(5), 0, 'Aire sans eau', 16, ''],
    ['N4', 43, lon(8), 2, 'Vidange payante', 2 | 32, '3 €'],
    ['N2', 43, lon(12), 2, 'Borne du port', 1 | 2 | 16, ''],
    ['N3', 43, lon(15), 0, 'Aire des Sources', 1 | 32, '10 €/nuit'],
    ['N5', 43, lon(20), 0, 'Aire au prix inconnu', 1, '']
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
    await page.clock.setFixedTime(new Date('2026-07-14T10:00:00+02:00'));
    await mockNetwork(page, { offset: 7200, now: new Date('2026-07-14T10:00:00+02:00') });
    await page.route('**/public-spots.json', r => r.fulfill({ json: BUNDLE }));
    let postpass = 0;
    await page.route('https://postpass.geofabrik.de/**', r => {
      postpass++;
      return r.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: { type: 'FeatureCollection', features: [] }
      });
    });
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
      localStorage.setItem('charly-reduce-motion', 'true');
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    const seed = () =>
      page.evaluate(() => {
        map.jumpTo({ center: [3, 43], zoom: 8 });
        const at = k => 3 + k / 81.3;
        SPOTS.splice(
          0,
          SPOTS.length,
          { id: 'f', name: 'Fontaine du hameau', country: 'France', description: 'eau potable', lat: 43, lon: at(25) },
          {
            id: 'v',
            name: 'Camping Las Dunas',
            country: 'Espagne',
            description: 'vidange',
            paid: true,
            lat: 43,
            lon: at(30)
          }
        );
      });
    await seed();
    const names = () => page.$$eval('.move-card .move-name', els => els.map(e => e.textContent));
    const settle = async () => {
      await page.waitForFunction(
        () => !$('moveVerdict').hidden && !$('compareDialog').classList.contains('move-busy'),
        null,
        {
          timeout: 15000
        }
      );
      await page.waitForTimeout(300);
    };

    const pins = () =>
      page.$$eval('.water-pin', els =>
        els.map(e => e.querySelector('.water-pin-ico').textContent + e.querySelector('.water-pin-n').textContent)
      );
    const pinAt = i =>
      page.evaluate(i => {
        const r = document.querySelectorAll('.water-pin')[i].getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, i);
    const inBand = (pt, cover) =>
      page.evaluate(
        ([pt, cover]) => {
          const top = document.querySelector('.top').getBoundingClientRect().bottom,
            bottom = $(cover).getBoundingClientRect().top;
          return pt.y > top && pt.y < bottom && pt.x > 0 && pt.x < innerWidth;
        },
        [pt, cover]
      );

    // #53 : trois gouttes numérotées sur la carte, dans l'ordre des cartes, toutes visibles au-dessus du panneau.
    await page.evaluate(() => $('waterTab').click());
    await settle();
    assert.deepEqual(await names(), ['Borne du port', 'Aire des Sources', 'Aire au prix inconnu']);
    assert.deepEqual(await pins(), ['💧1', '💧2', '💧3']);
    assert.deepEqual(await page.$$eval('.move-card .move-rank', els => els.map(e => e.textContent)), [
      '💧 1',
      '💧 2',
      '💧 3'
    ]);
    for (let i = 0; i < 3; i++)
      assert.ok(await inBand(await pinAt(i), 'compareDialog'), 'goutte ' + (i + 1) + ' visible');

    // Vidange : trois ♻️ numérotés.
    await page.locator('#waterNeed [data-need=dump]').click();
    await settle();
    assert.deepEqual(await pins(), ['♻️1', '♻️2', '♻️3']);
    await page.locator('#waterNeed [data-need=water]').click();
    await settle();
    assert.deepEqual(await pins(), ['💧1', '💧2', '💧3']);

    // #55 : poignée, le panneau se réduit (cartes en bande), puis se déplie.
    const full = await page.locator('#compareDialog').evaluate(e => e.getBoundingClientRect().height);
    await page.locator('#moveGrip').click();
    assert.equal(await page.evaluate(() => Charly.move.reduced), true);
    assert.equal(await page.locator('#moveGrip').getAttribute('aria-expanded'), 'false');
    const small = await page.locator('#compareDialog').evaluate(e => e.getBoundingClientRect().height);
    assert.ok(small < full, 'panneau réduit : ' + small + ' < ' + full);
    // Retours 4.3 : même réduit, Eau / Vidange reste à portée de pouce (Aujourd'hui / Demain non).
    assert.equal(await page.locator('#waterNeed').isVisible(), true);
    assert.equal(await page.locator('#moveWhen').isVisible(), false);
    await page.locator('#waterNeed [data-need=dump]').click();
    await settle();
    assert.deepEqual(await pins(), ['♻️1', '♻️2', '♻️3']);
    assert.equal(await page.evaluate(() => Charly.move.reduced), true, 'reste réduit');
    await page.locator('#waterNeed [data-need=water]').click();
    await settle();
    assert.equal(await page.evaluate(() => localStorage.getItem('charly-move-reduced')), 'true');
    await page.locator('#moveGrip').click();
    assert.equal(await page.evaluate(() => Charly.move.reduced), false);
    // Glisser l'en-tête vers le bas réduit aussi.
    const head = await page.locator('#compareDialog .spot-head').boundingBox();
    await page.mouse.move(head.x + 20, head.y + 10);
    await page.mouse.down();
    await page.mouse.move(head.x + 20, head.y + 90, { steps: 4 });
    await page.mouse.up();
    assert.equal(await page.evaluate(() => Charly.move.reduced), true);
    // Retours 4.3 : toucher l'en-tête d'un panneau réduit l'agrandit ; le geste compte même si le téléphone
    // l'annule avant le lâcher (pointercancel).
    await page.locator('#compareDialog .spot-head h2').click();
    assert.equal(await page.evaluate(() => Charly.move.reduced), false, 'toucher l’en-tête : agrandit');
    // Réduit sans passer par la poignée : un toucher moins de 400 ms après un glissé est ignoré (anti-rebond),
    // ce qui rendait ce test dépendant de la vitesse de la machine (#157).
    await page.evaluate(() => Charly.move.setReduced(true));
    assert.equal(await page.evaluate(() => Charly.move.reduced), true);
    await page.evaluate(() => {
      const el = $('moveGrip'),
        r = el.getBoundingClientRect(),
        ev = (type, y) =>
          el.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              pointerId: 7,
              button: 0,
              buttons: type === 'pointercancel' ? 0 : 1, // doigt posé pendant le glissé, comme sur téléphone
              clientX: r.x + 20,
              clientY: y
            })
          );
      ev('pointerdown', r.y + 10);
      ev('pointermove', r.y - 50);
      ev('pointercancel', r.y - 50);
    });
    assert.equal(await page.evaluate(() => Charly.move.reduced), false, 'glissé annulé par le téléphone : agrandit');
    await page.locator('#moveGrip').click();
    // Toucher de nouveau l'onglet Eau déplie le panneau (et relance la recherche).
    await page.evaluate(() => $('waterTab').click());
    await settle();
    assert.equal(await page.evaluate(() => Charly.move.reduced), false);
    assert.deepEqual(await pins(), ['💧1', '💧2', '💧3']);

    // Toucher une goutte : panneau réduit, carte centrée dessus, carte correspondante mise en avant.
    await page.locator('.water-pin').nth(1).click();
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => Charly.move.reduced), true);
    assert.equal(await page.locator('.water-pin').nth(1).getAttribute('class'), 'water-pin rank-2 focused');
    assert.match(await page.locator('.move-card.focused .move-name').innerText(), /Aire des Sources/);
    assert.ok(await page.evaluate(() => map.getZoom() >= 15));

    // #54 : « Voir la fiche » ouvre la fiche, zoome sur la goutte, visible au-dessus de la fiche ;
    // le panneau Eau reste ouvert (réduit) avec ses repères.
    await page.locator('#moveGrip').click(); // déplié
    await page.evaluate(() => map.jumpTo({ center: [3, 43], zoom: 8 }));
    await page.locator('.move-card').first().locator('button', { hasText: 'Voir la fiche' }).click();
    await page.waitForFunction(() => $('airesDialog').open);
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#airesTitle').innerText(), 'Borne du port');
    assert.ok(await page.evaluate(() => map.getZoom() >= 15), 'zoom sur la goutte');
    const c = await page.evaluate(() => map.getCenter());
    assert.ok(Math.abs(c.lat - 43) < 0.01, 'carte centrée sur la goutte : ' + c.lat);
    assert.ok(await inBand(await pinAt(0), 'airesDialog'), 'goutte visible au-dessus de la fiche');
    // Retours 4.3 : la fiche propose Partager, plus Météo.
    assert.equal(await page.locator('#airesDialog button', { hasText: 'Partager' }).count(), 1);
    assert.equal(await page.locator('#airesDialog button', { hasText: 'Météo' }).count(), 0);
    assert.equal(await page.locator('.water-pin').first().getAttribute('class'), 'water-pin rank-1 focused');
    assert.deepEqual(await page.evaluate(() => [$('compareDialog').open, Charly.move.reduced]), [true, true]);
    // Retour : la fiche se ferme, on retrouve les suggestions ; puis le panneau se ferme et les repères partent.
    assert.equal(await page.evaluate(() => charlyBack()), true);
    assert.equal(await page.evaluate(() => [$('airesDialog').open, $('compareDialog').open].join()), 'false,true');
    assert.equal(await page.locator('.water-pin').count(), 3);
    assert.equal(await page.evaluate(() => charlyBack()), true);
    assert.equal(await page.evaluate(() => $('compareDialog').open), false);
    assert.equal(await page.locator('.water-pin').count(), 0);

    // Dans Bouger (meilleur temps), pas de gouttes.
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => !$('moveVerdict').hidden || /spot/.test($('moveStatus').textContent));
    assert.equal(await page.locator('.water-pin').count(), 0);

    assert.deepEqual(errors, []);
    console.log('Eau sur la carte (#53, #54, #55) : OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
