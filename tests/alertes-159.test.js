'use strict';
// #159 : écran Alertes « les 24 h d'abord ». Vérification à l'ouverture (au plus toutes les 30 min), une ligne par
// lieu en alerte et « rien à signaler » pour les autres, seuils en pastilles réglées au curseur, lieux surveillés en
// puces, tout enregistré sans bouton ; second onglet Hors connexion avec son bouton.
process.env.TZ = 'Europe/Paris';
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
    const page = await browser.newPage({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const now = new Date('2026-07-14T09:00:00+02:00'),
      t0 = Math.floor(now.getTime() / 1000);
    await page.clock.install({ time: now });
    await mockNetwork(page, { offset: 7200, now });
    // Contrôle : rafales 80 km/h à 15 h au 1er lieu (Plage), orage à 21 h au 2e (Col), rien au 3e (Lac).
    let checks = 0;
    await page.route('**/api.open-meteo.com/**', r => {
      const u = new URL(r.request().url());
      if (u.searchParams.get('timeformat') !== 'unixtime') return r.fallback();
      checks++;
      const lats = u.searchParams.get('latitude').split(','),
        time = Array.from({ length: 48 }, (_, i) => t0 - 3600 + i * 3600),
        one = lat => ({
          hourly: {
            time,
            temperature_2m: time.map(() => 18),
            wind_gusts_10m: time.map(t => (lat === '43.1' && t === t0 + 6 * 3600 ? 80 : 20)),
            precipitation_probability: time.map(() => 10),
            weather_code: time.map(t => (lat === '43.3' && t === t0 + 12 * 3600 ? 95 : 1))
          }
        });
      r.fulfill({ json: lats.length > 1 ? lats.map(one) : one(lats[0]) });
    });
    await page.addInitScript(() => {
      localStorage.setItem('charly-alerts-preview', 'true'); // #165 : écran Alertes en pause dans l'app
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-welcome-done', 'true');
      localStorage.setItem('charly-loc-intro-done', 'true');
      localStorage.setItem('charly-alerts', JSON.stringify({ enabled: true, here: false }));
      localStorage.setItem(
        'charly-spots-v1',
        JSON.stringify([
          { id: 'p', name: 'Plage', country: 'France', favorite: true, lat: 43.1, lon: 3.1 },
          { id: 'c', name: 'Col', country: 'France', favorite: true, lat: 43.3, lon: 3.4 },
          { id: 'l', name: 'Lac', country: 'France', lat: 43.5, lon: 3.5 }
        ])
      );
      localStorage.setItem('charly-watched-spots', JSON.stringify(['l']));
      window.bridgeLog = [];
      window.CharlyBridge = {
        configureAlerts: (c, ask) => window.bridgeLog.push([JSON.parse(c), ask]),
        alertState: () => JSON.stringify({ notifications: true, lastCheck: 0, lastSent: 0 }),
        testAlert: () => true
      };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => typeof map !== 'undefined' && map.getStyle());
    const config = () => page.evaluate(() => window.bridgeLog.at(-1)[0]);
    const open = async () => {
      await page.evaluate(() => $('menuOpen').click());
      await page.locator('#travelOpen').click();
    };

    // 1. Les 24 h d'abord : vérifiées dès l'ouverture, alertes triées par heure, puis « rien à signaler ».
    await open();
    await page.waitForFunction(() => document.querySelectorAll('#alertResults .alerts-row').length === 2);
    assert.equal(checks, 1);
    assert.equal(await page.locator('#alertNextTitle').innerText(), 'PROCHAINES 24\u00a0H · 3 LIEUX');
    const rows = page.locator('#alertResults .alerts-row');
    assert.equal(await rows.nth(0).locator('strong').innerText(), 'Plage');
    assert.equal(await rows.nth(0).locator('small').innerText(), 'Rafales 80 km/h dès 15 h');
    assert.match(await rows.nth(0).getAttribute('class'), /severe/);
    assert.equal(await rows.nth(1).locator('small').innerText(), 'Orages dès 21 h');
    assert.equal(await page.locator('#alertResults .alerts-ok').innerText(), '✅ Rien à signaler sur l’autre lieu');
    assert.match(await page.locator('#alertChecked').innerText(), /^vérifié à l’instant$/);
    // Rouvert dans les 30 min : pas de nouvelle requête ; « Actualiser » en refait une.
    await page.locator('#travelClose').click();
    await page.waitForFunction(() => !$('travelDialog').open);
    await page.locator('#travelOpen').click();
    await page.locator('#alertResults .alerts-row').first().waitFor();
    assert.equal(checks, 1, 'résultat gardé 30 min');
    await page.locator('#alertCheck').click();
    await page.waitForFunction(() => !$('alertCheck').disabled);
    assert.equal(checks, 2);

    // 2. Pastilles : un toucher ouvre le curseur ; la valeur s'enregistre et part vers Android.
    assert.deepEqual(
      (await page.locator('.alerts-pill b').allTextContents()).map(x => x.trim()),
      ['💨 65', '🌧️ 80\u202f%', '🥶 0°', '🥵 35°', '⚡']
    );
    await page.locator('#alertPillWind').click();
    assert.equal(await page.locator('#alertSheet').isVisible(), true);
    assert.equal(await page.locator('#alertSheetTitle').innerText(), 'Rafales');
    await page.locator('#alertSheetRange').fill('90');
    assert.equal(await page.locator('#alertSheetValue').innerText(), '90 km/h');
    // Retour : referme le curseur (et enregistre), pas l'écran.
    await page.evaluate(() => charlyBack());
    assert.equal(await page.locator('#alertSheet').isVisible(), false);
    assert(await page.evaluate(() => $('travelDialog').open));
    assert.equal(await page.locator('#alertPillWind b').innerText(), '💨 90');
    assert.equal((await config()).wind, 90);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('charly-alerts'))).wind, 90);
    // Seuils changés : la vérification est à refaire (rafales de 80 sous le nouveau seuil).
    await page.locator('#alertCheck').click();
    await page.waitForFunction(() => document.querySelectorAll('#alertResults .alerts-row').length === 1);
    assert.equal(
      await page.locator('#alertResults .alerts-ok').innerText(),
      '✅ Rien à signaler sur les 2 autres lieux'
    );
    // Les orages : toujours signalés, pas de curseur.
    await page.locator('#alertPillStorm').click();
    assert.equal(await page.locator('#alertSheet').isVisible(), false);
    assert.equal(await page.locator('#travelStatus').innerText(), '⚡ Les orages sont toujours signalés.');

    // 3. Puces : sans les favoris, seul le spot surveillé reste.
    assert.equal(await page.locator('#alertFav').innerText(), '★ Favoris · 2');
    assert.equal(await page.locator('#alertWatched').innerText(), '👁️ Spots surveillés · 1');
    await page.locator('#alertFav').click();
    assert.equal(await page.locator('#alertFav').getAttribute('aria-pressed'), 'false');
    assert.deepEqual(
      (await config()).places.map(p => p.id),
      ['l']
    );
    assert.equal(await page.locator('#alertNextTitle').innerText(), 'PROCHAINES 24\u00a0H · 1 LIEU');
    await page.locator('#alertFav').click();
    assert.equal((await config()).places.length, 3);

    // 4. Interrupteur : coupé, enregistré tout de suite.
    await page.locator('#alertEnabled').uncheck();
    assert.equal((await config()).enabled, false);
    assert.equal(await page.locator('#travelStatus').innerText(), 'Alertes désactivées.');

    // 5. Onglet Hors connexion : son bouton en bas, choix favoris ou tous retenu.
    assert.equal(await page.locator('#offlineGet').isVisible(), false);
    await page.locator('#alertsTabOffline').click();
    assert.equal(await page.locator('#alertsTabOffline').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#alertResults').isVisible(), false);
    assert.equal(await page.locator('#offlineGet').isVisible(), true);
    assert.equal(await page.locator('#offlineScopeFav').innerText(), '★ Favoris · 2');
    assert.equal(await page.locator('#offlineScopeAll').innerText(), 'Tous · 3');
    await page.locator('#offlineScopeAll').click();
    assert.equal(await page.locator('#offlineScopeAll').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => store.get('charly-offline-scope')), 'all');
    // Rouvert : retour sur l'onglet Alertes.
    await page.locator('#travelClose').click();
    await page.waitForFunction(() => !$('travelDialog').open);
    await page.locator('#travelOpen').click();
    assert.equal(await page.locator('#alertsTabAlerts').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#offlineGet').isVisible(), false);

    // 6. Une ligne d'alerte ouvre le spot (écran et menu refermés).
    await page.locator('#alertResults .alerts-row').first().click();
    await page.waitForFunction(() => !$('travelDialog').open && !$('menuDialog').open && selected?.name === 'Col');

    assert.deepEqual(errors, []);
    console.log('OK — #159 Alertes : 24 h d’abord, pastilles et curseur, puces, onglet Hors connexion');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
