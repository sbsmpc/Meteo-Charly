'use strict';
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
          : p.endsWith('.html')
            ? 'text/html'
            : 'application/octet-stream'
  );
  fs.createReadStream(p).pipe(res);
});
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    headless: true,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 }, locale: 'fr-FR' }),
      errors = [];
    // 4.2 (#51) : l'écran de localisation du premier lancement est réputé déjà vu.
    await page.addInitScript(() => localStorage.setItem('charly-loc-intro-done', 'true'));
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', async r => {
      const u = new URL(r.request().url());
      if (u.hostname === '127.0.0.1') return r.continue();
      if (u.hostname.endsWith('.wikipedia.org'))
        return r.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/figueras-wikipedia.json')))
        });
      // Fond de carte minimal servi tout de suite (comme mockNetwork) : bloqué, l'app passait en carte simplifiée
      // puis rechargeait le fond à un moment imprévisible, ce qui effaçait parfois les repères sur la CI.
      if (u.hostname === 'tiles.openfreemap.org' && u.pathname.startsWith('/styles/'))
        return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: require('./mock-network').STYLE });
      if (u.hostname !== 'api.open-meteo.com') return r.abort();
      const alert = u.searchParams.get('timeformat') === 'unixtime',
        now = Math.floor(Date.now() / 3600000) * 3600;
      const time = Array.from({ length: 168 }, (_, i) => {
        const d = new Date();
        d.setHours(0, 0, 0, 0);
        d.setHours(i);
        return (
          [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-') +
          'T' +
          String(d.getHours()).padStart(2, '0') +
          ':00'
        );
      });
      const h = { time: alert ? Array.from({ length: 48 }, (_, i) => now + i * 3600) : time };
      for (const k of u.searchParams.get('hourly').split(','))
        h[k] = h.time.map(() =>
          k === 'wind_gusts_10m' ? 90 : k === 'weather_code' ? 0 : k === 'temperature_2m' ? 12 : 20
        );
      const d = { time: time.filter((_, i) => i % 24 === 0).map(x => x.slice(0, 10)) };
      for (const k of (u.searchParams.get('daily') || '').split(',').filter(Boolean))
        d[k] = d.time.map(x =>
          k === 'sunrise' ? x + 'T07:00' : k === 'sunset' ? x + 'T19:00' : k === 'temperature_2m_min' ? 5 : 15
        );
      const data = { hourly: h, daily: d },
        n = u.searchParams.get('latitude').split(',').length;
      return r.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: n === 1 ? data : Array.from({ length: n }, () => data)
      });
    });
    await page.addInitScript(() => {
      localStorage.setItem('charly-alerts-preview', 'true'); // #165 : écran Alertes en pause dans l'app
      window.CharlyBridge = {
        configureAlerts: (cfg, ask) => {
          window.lastAlertConfig = JSON.parse(cfg);
          window.lastAlertAsk = ask;
        }
      };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    assert.equal(await page.locator('.tools button').count(), 3); // 4.0.1 : calques, mes spots, ma position
    assert.equal(await page.locator('.bottom-nav button').count(), 5); // 4.6 : + « Plus »
    await page.evaluate(() => $('sheetImmersive').click());
    assert.equal(await page.locator('body').getAttribute('data-sheet'), 'immersive');
    await page.locator('#toggleSheet').click();
    assert.equal(await page.locator('body').getAttribute('data-sheet'), 'compact');
    await page.evaluate(() => $('sheetDetail').click());
    assert.equal(await page.locator('body').getAttribute('data-sheet'), 'detail');
    // Journal des changements du panneau et des clics : s'affiche si le geste ne donne pas le résultat attendu.
    await page.evaluate(() => {
      window.sheetLog = [];
      const t0 = performance.now(),
        log = m => window.sheetLog.push(Math.round(performance.now() - t0) + 'ms ' + m);
      new MutationObserver(() => log('panneau → ' + document.body.dataset.sheet)).observe(document.body, {
        attributes: true,
        attributeFilter: ['data-sheet']
      });
      for (const type of ['pointerdown', 'pointerup', 'click'])
        document.addEventListener(type, e => log(type + ' sur ' + (e.target.id || e.target.className)), true);
    });
    await drag(page.locator('#handle'), 70, { steps: 5 });
    await page.waitForTimeout(400);
    assert.equal(
      await page.locator('body').getAttribute('data-sheet'),
      'compact',
      'glisser la poignée vers le bas : ' + (await page.evaluate(() => window.sheetLog.join(' | ')))
    );
    await page.evaluate(() => $('energyMode').click());
    assert.equal(await page.locator('body').getAttribute('data-universe'), 'energy');
    await page.evaluate(() => document.querySelector('[data-context-mode=sun]').click());
    assert.equal(await page.evaluate(() => window.charlyLayerMode), 'sun');
    await page.evaluate(() => $('weatherMode').click());
    await page.evaluate(() => document.querySelector('[data-context-mode=wind]').click());
    assert.match(await page.locator('#layerLegend').innerText(), /Vent/i);
    await page.evaluate(() => document.querySelector('[data-context-mode=rain]').click());
    await page.evaluate(() => $('energyMode').click());
    assert.equal(await page.evaluate(() => window.charlyLayerMode), 'sun', 'Énergie rouvre son dernier calque');
    await page.evaluate(() => $('menuOpen').click());
    // 4.4 : plus de réglage « Mes raccourcis » : chaque univers rouvre son dernier calque.
    assert.equal(await page.locator('#weatherDefault, #energyDefault').count(), 0);
    await page.locator('#settingsOpen').click();
    await page.locator('[data-theme-choice=dark]').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await page.locator('#reduceMotion').check();
    assert(await page.locator('body').evaluate(e => e.classList.contains('reduce-motion')));
    assert.equal(await page.evaluate(() => charlyBack() && !$('settingsDialog').open), true, 'retour Android');
    assert.equal(await page.evaluate(() => charlyBack() && !$('menuDialog').open), true, '#160 : puis Plus');
    await page.evaluate(() => $('weatherMode').click());
    assert.equal(await page.evaluate(() => window.charlyLayerMode), 'rain');
    await page.locator('#query').fill('42.267, 2.96');
    await page.locator('#results button', { hasText: '42.26700, 2.96000' }).click();
    await page.evaluate(() => closePlace());
    await page.evaluate(() => {
      map.jumpTo({ center: [2.96, 42.267], zoom: 8 });
    });
    await page.evaluate(() => $('activityMode').click());
    await page.waitForFunction(
      () => document.querySelector('#discoverySummary').textContent.includes('activités à proximité'),
      {},
      { timeout: 20000 }
    );
    await page.locator('#discoveryListOpen').click();
    // La liste se remplit en différé (tri météo) : on l'attend, la CI est plus lente.
    await page.waitForFunction(() => document.querySelectorAll('.discovery-row').length >= 3, null, { timeout: 10000 });
    assert(await page.locator('.discovery-row', { hasText: 'Théâtre-musée Dalí' }).count());
    await page.locator('#discoveryClose').click();
    await page.locator('.discovery-category', { hasText: 'Culture' }).click();
    await page.locator('#discoveryListOpen').click();
    await page.locator('.discovery-row', { hasText: 'Musée du jouet de Catalogne' }).click();
    assert.match(await page.locator('#activityDetails').innerText(), /Wikipédia/);
    await page.locator('#activityActions button', { hasText: 'Ajouter' }).click();
    assert.equal(await page.locator('#spotName').inputValue(), 'Musée du jouet de Catalogne');
    await page.locator('#spotCancel').click();
    await page.route('https://*.wikipedia.org/**', r => r.abort());
    await page.evaluate(() => {
      map.jumpTo({ center: [3.003, 43.184], zoom: 12 });
      const original = map.getStyle.bind(map);
      map.getStyle = () => {
        const style = original();
        if (style) style.sources = { ...style.sources, testpoi: { type: 'vector' } };
        return style;
      };
      const sourceQuery = map.querySourceFeatures.bind(map);
      map.querySourceFeatures = (id, opt) =>
        id === 'testpoi' && opt.sourceLayer === 'poi'
          ? [
              {
                geometry: { type: 'Point', coordinates: [3.003, 43.184] },
                properties: { subclass: 'museum', name: 'Musée de secours' }
              }
            ]
          : id === 'testpoi'
            ? []
            : sourceQuery(id, opt);
    });
    await page.waitForFunction(
      () => document.querySelector('#discoveryPreview').textContent.includes('Musée de secours'),
      {},
      { timeout: 20000 }
    );
    await page.locator('#discoveryListOpen').click();
    assert.match(await page.locator('#discoveryList').innerText(), /Musée de secours/);
    await page.locator('#discoveryClose').click();
    await page.route('https://postpass.geofabrik.de/**', r =>
      r.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/figueras-water.json')))
      })
    );
    await page.evaluate(() => map.jumpTo({ center: [2.956, 42.263], zoom: 13 }));
    await page.evaluate(() => $('waterMode').click());
    assert.equal(await page.locator('body').getAttribute('data-universe'), 'water');
    await page.locator('#waterSearch').click();
    await page.waitForFunction(() =>
      document.querySelector('#waterSummary').textContent.includes('Recherche détaillée terminée')
    );
    await page.locator('#waterListOpen').click();
    assert((await page.locator('#waterContent .discovery-row').count()) > 0);
    await page.locator('#waterContent .discovery-row').first().click();
    assert.match(await page.locator('#waterContent').innerText(), /Potabilité/);
    await page.locator('#waterContent button', { hasText: 'Mes spots' }).click();
    assert.equal(await page.locator('#spotCategory').inputValue(), 'Point d’eau');
    await page.locator('#spotCancel').click();
    await page.locator('#waterFilters [data-filter=no]').click();
    assert.equal(await page.locator('#waterPreview .discovery-row').count(), 0);
    await page.evaluate(() => $('weatherMode').click());
    await page.evaluate(() => $('layerLegend').click());
    await page.locator('[data-mode=wind]').click();
    await page.locator('#layerDone').click();
    await page.evaluate(() => $('manageSpots').click());
    assert.match(await page.locator('#spotCount').innerText(), /24/);
    await page.locator('#spotMore').click(); // #161 : actions rangées dans le menu ⋯
    await page.locator('#spotAddAvoid').click();
    assert(await page.locator('#spotAvoid').isChecked());
    await page.locator('#spotName').fill('Test lieu à éviter');
    await page.evaluate(() => ($('spotCoordsBox').open = true)); // #142 : coordonnées repliées
    await page.locator('#spotLat').fill('45.12345');
    await page.locator('#spotLon').fill('4.12345');
    await page.locator('#spotDescription').fill('Bruit nocturne');
    await page.locator('#spotForm button[type=submit]').click();
    await page.locator('#spotAvoidChip').click(); // #161 : pastille « À éviter »
    assert.match(await page.locator('#spotCount').innerText(), /^1 \/ 25/);
    assert.match(await page.locator('#spotList').innerText(), /Bruit nocturne/);
    assert(
      await page.evaluate(() => {
        const d = SPOTS.find(x => x.name === 'Test lieu à éviter');
        return (
          d.avoid &&
          spotFeatures().some(f => f.properties.name === d.name && f.properties.avoid) &&
          SpotData.parseGPX(SpotData.exportGPX([d])).points[0].avoid &&
          JSON.parse(localStorage.getItem('charly-spots-v1')).some(x => x.id === d.id && x.avoid)
        );
      })
    );
    await page.locator('.spot-main').click();
    await page.waitForFunction(() => document.querySelector('#place').textContent.includes('Lieu à éviter'));
    assert.equal(await page.locator('#place button', { hasText: 'Y aller' }).count(), 0);
    await page.reload();
    await page.evaluate(() => $('manageSpots').click());
    assert.match(await page.locator('#spotCount').innerText(), /^1 \/ 25/);
    await page.locator('.spot-dots').first().click(); // #161 : actions derrière ⋮
    await page.locator('.spot-row-actions button').nth(2).click();
    assert(await page.locator('#spotAvoid').isChecked());
    await page.locator('#spotAvoid').uncheck();
    await page.locator('#spotForm button[type=submit]').click();
    assert.match(await page.locator('#spotCount').innerText(), /^0 \/ 25/);
    await page.locator('#spotAvoidChip').click();
    await page.locator('#spotFilterBox summary').click(); // #161 : recherche et filtres repliés
    await page.locator('#spotSearch').fill('Test lieu à éviter');
    await page.locator('.spot-dots').first().click(); // #161 : actions derrière ⋮
    await page.locator('.spot-row-actions button').nth(3).click();
    assert.match(await page.locator('#spotCount').innerText(), /^0 \/ 24/);
    await page.locator('.undo-toast button', { hasText: 'Annuler' }).click();
    assert.match(await page.locator('#spotCount').innerText(), /^1 \/ 25/);
    await page.locator('.spot-dots').first().click(); // #161 : actions derrière ⋮
    await page.locator('.spot-row-actions button').nth(3).click();
    assert.equal(await page.locator('.undo-toast').count(), 1);
    await page.locator('#spotSearch').fill('');
    assert.match(await page.locator('#spotCount').innerText(), /^24 \/ 24/);

    await page.locator('.spot-dots').first().click(); // #161 : actions derrière ⋮
    await page.locator('.spot-row-actions button').nth(2).click();
    await page.locator('#spotCategory').fill('Nature');
    await page.evaluate(() => ($('spotMoreBox').open = true)); // #142 : pays, listes, description repliés
    await page.locator('#spotLists').fill('Hiver, Week-end');
    await page.locator('#spotFavorite').check();
    await page.locator('#spotForm button[type=submit]').click();
    await page.locator('#spotFavChip').click();
    assert(await page.locator('#spotFavoriteFilter').isChecked());
    assert.match(await page.locator('#spotCount').innerText(), /^1 \/ 24/);
    await page.locator('#spotMore').click();
    await page.locator('#spotMapFilter').check();
    await page.locator('#spotClose').click();
    await page.evaluate(() => $('menuOpen').click());
    await page.locator('#travelOpen').click();
    await page.locator('#alertEnabled').check(); // #159 : enregistré tout de suite
    assert.equal(await page.evaluate(() => window.lastAlertConfig.places.length), 1);
    assert.equal(await page.evaluate(() => window.lastAlertAsk), true);
    await page.locator('#alertCheck').click();
    await page.waitForFunction(() => document.querySelector('#alertResults').textContent.includes('Rafales'));
    await page.locator('#alertsTabOffline').click();
    await page.locator('#offlineGet').click();
    await page.waitForFunction(() => document.querySelector('#offlineStatus').textContent.includes('1 téléchargés'));
    await page.locator('#travelClose').click();
    await page.reload();
    await page.evaluate(() => $('menuOpen').click());
    await page.locator('#travelOpen').click();
    // #231 : Mes spots, ouvert plus haut, a chargé la météo de maintenant de tous les spots : elle est gardée aussi.
    await page.waitForFunction(() => document.querySelector('#offlineStatus').textContent.startsWith('24 / 24'));
    await page.locator('#alertsTabOffline').click();
    await page.locator('#offlineBox summary').click();
    await page.locator('#offlineList button').first().click();
    await page.waitForFunction(() => document.querySelector('#place').textContent.includes('Prévision enregistrée'));
    await page.evaluate(() => $('menuOpen').click());
    await page.locator('#travelOpen').click();
    await page.locator('#alertsTabOffline').click();
    await page.locator('#offlineScopeAll').click();
    await page.locator('#offlineGet').click();
    await page.waitForFunction(() => document.querySelector('#offlineStatus').textContent.includes('24 téléchargés'));
    await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
    await page.reload();
    await page.evaluate(() => $('menuOpen').click());
    await page.locator('#travelOpen').click();
    await page.waitForFunction(() => document.querySelector('#offlineStatus').textContent.startsWith('24 / 24'));
    await page.locator('#alertsTabOffline').click();
    await page.locator('#offlineBox summary').click();
    await page.locator('#offlineList button').last().click();
    await page.waitForFunction(() => document.querySelector('#place').textContent.includes('Prévision enregistrée'));
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    // 3.7.4 : la fiche s'ouvre en panneau moyen ; les actions sont dans le panneau détaillé.
    await page.evaluate(() => $('sheetDetail').click());
    await page.locator('button', { hasText: 'Actions du spot' }).click();
    assert.equal(await page.locator('#contextActions button').count(), 7); // #35 : + Partager ce spot
    await page.locator('#contextActions button').last().click();
    await page.locator('#spotCancel').click();
    await page.evaluate(() => $('menuOpen').click());
    await page.locator('#settingsOpen').click();
    await page.locator('[data-theme-choice=light]').click();
    await page.locator('#settingsClose').click();
    await page.locator('#menuClose').click(); // #160 : fermer Réglages ramène à Plus
    await page.screenshot({ path: '/tmp/charly-2-preview.png' });
    await page.evaluate(() => $('sheetImmersive').click());
    await page.evaluate(() => {
      closePlace();
      const d = SPOTS.find(x => x.favorite);
      map.jumpTo({ center: [d.lon, d.lat], zoom: 11 });
    });
    await page.waitForTimeout(700);
    const pt = await page.evaluate(() => {
      const d = SPOTS.find(x => x.favorite),
        q = map.project([d.lon, d.lat]);
      return { x: q.x, y: q.y };
    });
    await page.mouse.move(pt.x, pt.y);
    await page.mouse.down();
    await page.waitForTimeout(1100);
    await page.mouse.up();
    await page.locator('#contextDialog').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('#contextActions button').filter({ hasText: 'Surveiller' }).click();
    await page.locator('#travelDialog').waitFor({ state: 'visible' });
    await page.locator('#travelClose').click();
    assert.deepEqual(errors, []);
    console.log(
      'OK — interface mobile, édition, filtres, configuration alertes, seuils et persistance IndexedDB (API simulée)'
    );
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => {
  console.error(e);
  server.close();
  process.exitCode = 1;
});
