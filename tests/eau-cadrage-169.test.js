'use strict';
// #169 : Bouger → Eau cadre les trois propositions une fois le panneau rempli (elles restaient cachées sous le
// panneau grand ouvert), et glisser les cartes recentre la carte sur celle du milieu, comme Dormir.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

const lon = km => 3 + km / 81.3;
// Trois points d'eau éloignés les uns des autres (12, 35 et 60 km), pour que le cadrage doive dézoomer.
const BUNDLE = {
  version: 1,
  generated: '2026-12-18',
  rows: [
    ['N2', 43.05, lon(12), 2, 'Borne du port', 1 | 2 | 16, ''],
    ['N3', 42.9, lon(35), 0, 'Aire des Sources', 1 | 32, '10 €/nuit'],
    ['N5', 43.2, lon(60), 0, 'Aire au prix inconnu', 1, '']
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
    await page.route('https://postpass.geofabrik.de/**', r =>
      r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { type: 'FeatureCollection', features: [] } })
    );
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 13 }));
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.evaluate(() => {
      map.jumpTo({ center: [3, 43], zoom: 13 });
      SPOTS.splice(0, SPOTS.length);
    });
    const settle = async () => {
      await page.waitForFunction(
        () => !$('moveVerdict').hidden && !$('compareDialog').classList.contains('move-busy'),
        null,
        { timeout: 15000 }
      );
      await page.waitForTimeout(2000); // animations réelles : le bug ne se voyait qu'avec elles
    };
    // Repères entièrement visibles entre la barre de recherche et le haut du panneau.
    const visible = () =>
      page.evaluate(() => {
        const top = document.querySelector('.top').getBoundingClientRect().bottom,
          bottom = $('compareDialog').getBoundingClientRect().top;
        return [...document.querySelectorAll('.water-pin')].map(e => {
          const r = e.getBoundingClientRect();
          return r.top >= top - 2 && r.bottom <= bottom + 2 && r.left >= 0 && r.right <= innerWidth;
        });
      });

    // Panneau grand ouvert : la carte dézoome et les trois gouttes sont visibles au-dessus du panneau.
    await page.evaluate(() => $('waterTab').click());
    await settle();
    assert.equal(await page.evaluate(() => Charly.move.reduced), false);
    assert.deepEqual(await visible(), [true, true, true], 'panneau ouvert : les 3 gouttes visibles');
    assert.ok((await page.evaluate(() => map.getZoom())) < 13, 'la carte a dézoomé');

    // Panneau réduit : toujours les trois, puis le glissé des cartes recentre sur la proposition du milieu.
    await page.locator('#moveGrip').click();
    await page.waitForTimeout(1500);
    assert.deepEqual(await visible(), [true, true, true], 'panneau réduit : les 3 gouttes visibles');
    const swipeTo = i =>
      page.evaluate(i => {
        const c = $('moveCards'),
          el = c.children[i];
        c.scrollTo({ left: el.offsetLeft - (c.clientWidth - el.offsetWidth) / 2 });
      }, i);
    const centredOn = i =>
      page.evaluate(i => {
        const pin = document.querySelectorAll('.water-pin')[i],
          r = pin.getBoundingClientRect(),
          top = document.querySelector('.top').getBoundingClientRect().bottom,
          bottom = $('compareDialog').getBoundingClientRect().top;
        return {
          focused: pin.classList.contains('focused') && $('moveCards').children[i].classList.contains('focused'),
          inBand: r.top >= top && r.bottom <= bottom,
          centred: Math.abs(r.left + r.width / 2 - innerWidth / 2) < 30
        };
      }, i);
    for (const i of [1, 2, 0]) {
      await swipeTo(i);
      await page.waitForTimeout(1500);
      assert.deepEqual(await centredOn(i), { focused: true, inBand: true, centred: true }, 'carte ' + (i + 1));
    }

    // Nouvelle recherche (Vidange puis Eau) : retour à la vue d'ensemble, sans zoomer sur la 1re.
    await page.locator('#waterNeed [data-need=dump]').click();
    await settle();
    await page.locator('#waterNeed [data-need=water]').click();
    await settle();
    assert.deepEqual(await visible(), [true, true, true], 'nouvelle recherche : vue d’ensemble');
    assert.equal(await page.locator('.water-pin.focused').count(), 0);

    assert.deepEqual(errors, []);
    console.log('eau-cadrage-169 : OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
