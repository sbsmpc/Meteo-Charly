'use strict';
// 3.3 : repères réutilisés, recherche de villes automatique, fraîcheur lisible, panneau glissable par toute sa barre.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path');
const { drag } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');
const server = http.createServer((req, res) => {
  const p = require('./mock-network').asset(root, req.url) || '';
  if (!p || !fs.existsSync(p)) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.setHeader(
    'Content-Type',
    p.endsWith('.js')
      ? 'application/javascript'
      : p.endsWith('.css')
        ? 'text/css'
        : p.endsWith('.svg')
          ? 'image/svg+xml'
          : 'text/html'
  );
  fs.createReadStream(p).pipe(res);
});
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || undefined,
    headless: true,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 }, locale: 'fr-FR' }),
      errors = [];
    // 4.2 (#51) : l'écran de localisation du premier lancement est réputé déjà vu.
    await page.addInitScript(() => localStorage.setItem('charly-loc-intro-done', 'true'));
    page.on('pageerror', e => errors.push(e.message));
    // #50 : ce test vérifie la réutilisation des pastilles de toutes les villes (option du menu).
    await page.addInitScript(() => localStorage.setItem('charly-all-pills', 'true'));
    let geoRequests = 0;
    await page.route('**/*', r => {
      const u = new URL(r.request().url());
      if (u.hostname === '127.0.0.1') return r.continue();
      if (u.hostname === 'tiles.openfreemap.org')
        return r.fulfill({
          json: {
            version: 8,
            sources: {},
            layers: [{ id: 'land', type: 'background', paint: { 'background-color': '#f2efe9' } }]
          }
        });
      if (u.hostname === 'geocoding-api.open-meteo.com') {
        geoRequests++;
        return r.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: {
            results: [{ name: 'Narbonne', admin1: 'Occitanie', country: 'France', latitude: 43.18, longitude: 3.0 }]
          }
        });
      }
      if (u.hostname === 'api.open-meteo.com') {
        const time = Array.from({ length: 168 }, (_, i) => {
          const d = new Date();
          d.setHours(0, 0, 0, 0);
          d.setHours(i);
          return (
            [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join(
              '-'
            ) +
            'T' +
            String(d.getHours()).padStart(2, '0') +
            ':00'
          );
        });
        const hourly = { time };
        for (const k of u.searchParams.get('hourly').split(','))
          hourly[k] = time.map((_, i) => (k === 'temperature_2m' ? i % 24 : 10));
        const days = [...new Set(time.map(t => t.slice(0, 10)))],
          daily = {
            time: days,
            sunrise: days.map(d => d + 'T08:00'),
            sunset: days.map(d => d + 'T18:00'),
            sunshine_duration: days.map(() => 20000),
            shortwave_radiation_sum: days.map(() => 8)
          };
        const n = u.searchParams.get('latitude').split(',').length,
          one = { hourly, daily };
        return r.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: n === 1 ? one : Array.from({ length: n }, () => one)
        });
      }
      return r.abort();
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => map && map.getSource('charly-spots'), {}, { timeout: 20000 });

    // Repères : même élément DOM d'une heure à l'autre, seul le contenu change.
    const reuse = await page.evaluate(async () => {
      // Liste posée après l'attente : un rafraîchissement de la carte pendant fetchMany ne la remplace plus.
      const town = { name: 'Testville', lat: 42.9, lon: 2.85, kind: 'city', rank: 0 };
      await fetchMany([town]);
      visible = [town];
      hour = 3;
      draw();
      const a = document.querySelector('.wx'),
        t1 = a.querySelector('.wx-temp').textContent;
      hour = 15;
      draw();
      const b = document.querySelector('.wx'),
        t2 = b.querySelector('.wx-temp').textContent;
      visible = [];
      draw();
      return { same: a === b, t1, t2, count: document.querySelectorAll('.wx').length, cls: b.className };
    });
    assert.equal(reuse.same, true, 'le repère est réutilisé');
    assert.deepEqual([reuse.t1, reuse.t2], ['3°', '15°']);
    assert.equal(reuse.count, 0, 'repère retiré quand le lieu sort de la carte');
    assert.match(reuse.cls, /maplibregl-marker/, 'classes MapLibre conservées');

    // Recherche : les villes arrivent sans appuyer sur Entrée, une seule requête pour une frappe continue.
    await page.locator('#query').pressSequentially('Narbo', { delay: 40 });
    await page.waitForFunction(
      () => document.querySelector('#results').textContent.includes('VILLES'),
      {},
      { timeout: 5000 }
    );
    assert.equal(geoRequests, 1);
    await page.locator('#results button', { hasText: 'Occitanie' }).click();
    await page.waitForFunction(
      () => document.querySelector('#place').textContent.includes('HEURE PAR HEURE'),
      {},
      { timeout: 20000 }
    );
    await page.evaluate(() => $('sheetDetail').click());
    assert.match(await page.locator('#place .freshness').innerText(), /^✓ Prévision enregistrée à l’instant$/);
    assert.equal(await page.locator('.context-bar').isVisible(), false, 'en-tête de contexte masqué sur une fiche');
    const card = await page.evaluate(() => {
      const a = document.querySelector('#place .hours');
      hour = (hour + 5) % 24;
      draw();
      const b = document.querySelector('#place .hours');
      return {
        same: a === b,
        active: b.querySelector('.active')?.dataset.h === String(hour),
        now: document.querySelector('#place .now-when span').textContent === String(hour).padStart(2, '0') + ':00',
        one: document.querySelectorAll('#place .hours').length
      };
    });
    assert.deepEqual(
      card,
      { same: true, active: true, now: true, one: 1 },
      'fiche : bande horaire conservée, heure et bloc « maintenant » à jour'
    );
    // Quatre chiffres clés sur deux colonnes. La fiche peut être encore en cours d'affichage sur la CI (grille
    // « none ») : on attend qu'elle soit posée avant de compter ses colonnes.
    await page
      .waitForFunction(
        () => {
          const g = document.querySelector('.stats');
          return g && getComputedStyle(g).gridTemplateColumns.split(' ').length === 2;
        },
        null,
        { timeout: 10000 }
      )
      .catch(() => {}); // en cas d'échec, l'assertion ci-dessous donne le message utile
    assert.equal(
      await page.locator('.stats').evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length),
      2,
      'chiffres clés sur deux colonnes'
    );

    // Panneau : glisser depuis le bord de la barre (hors poignée) change sa taille.
    await drag(page.locator('.sheet-grip'), 250, { x: 20 }); // 3.7.4 : drag() attend la fin de l'agrandissement
    assert.equal(
      await page.locator('body').getAttribute('data-sheet'),
      'immersive',
      'grand geste : détaillé → immersif'
    );

    // Fenêtres : bouton de fermeture compact.
    await page.evaluate(() => $('manageSpots').click());
    assert((await page.locator('#spotClose').boundingBox()).width <= 48);
    assert.deepEqual(errors, []);
    console.log('OK — repères réutilisés, recherche automatique, fraîcheur, panneau glissable, fenêtres compactes');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
