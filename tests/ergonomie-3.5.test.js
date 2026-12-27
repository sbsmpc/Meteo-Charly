'use strict';
// 3.5 : bouton retour, questions dans l'application, rappel de sauvegarde, calques par univers,
// état des alertes dans le menu, taille du texte, bouton solaire en thème sombre.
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
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => {
      errors.push('boîte système inattendue : ' + d.message());
      d.dismiss();
    });
    await mockNetwork(page);
    await page.addInitScript(() => {
      localStorage.setItem('charly-alerts-preview', 'true'); // #165 : écran Alertes en pause dans l'app
      window.exported = [];
      window.zoomed = [];
      window.CharlyBridge = {
        configureAlerts() {},
        appearance() {},
        exportGPX: xml => window.exported.push(xml),
        textZoom: p => window.zoomed.push(p)
      };
      if (!localStorage.getItem('charly-test-init')) {
        localStorage.setItem('charly-test-init', '1');
        localStorage.setItem('charly-unsaved-since', JSON.stringify(Date.now() - 8 * 864e5));
      }
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());

    // Retour : détaillé → compact, puis compact → quitter (plus d'étape « immersif »).
    await page.evaluate(() => $('sheetDetail').click());
    assert.equal(await page.evaluate(() => charlyBack()), true);
    assert.equal(await page.locator('body').getAttribute('data-sheet'), 'compact');
    assert.equal(await page.evaluate(() => charlyBack()), false, 'compact : retour quitte');
    await page.evaluate(() => $('sheetImmersive').click());
    assert.equal(await page.evaluate(() => charlyBack()), false, 'immersif : retour quitte');
    await page.evaluate(() => selectSpot(0));
    assert.equal(await page.evaluate(() => charlyBack()), true, 'une fiche ouverte se ferme d’abord');
    assert.equal(await page.evaluate(() => selected), null);

    // Calques : pastille explicite, fenêtre rangée par univers.
    assert.match(await page.locator('#layerLegend').innerText(), /Météo/);
    await page.evaluate(() => $('layerLegend').click());
    assert.equal(
      await page.locator('.layer-dot').count(),
      6,
      '#208 : six critères météo (Soleil et Solaire hors du menu)'
    );
    await page.locator('[data-mode=gust]').click();
    assert.match(await page.locator('#layerLegend').innerText(), /Rafales/);
    await page.locator('#layerDone').click(); // #144 : la fenêtre reste ouverte, « Voir la carte » la ferme
    await page.evaluate(() => $('weatherMode').click());

    // Rappel de sauvegarde : modifications non exportées depuis 8 jours.
    await page.evaluate(() => $('manageSpots').click());
    assert(await page.locator('#backupReminder').isVisible());
    assert.match(await page.locator('#backupReminderText').innerText(), /8 jours/);
    await page.locator('#backupNow').click();
    assert.equal(await page.evaluate(() => window.exported.length), 1);
    await page.evaluate(() => window.charlyGPXExported());
    assert(!(await page.locator('#backupReminder').isVisible()), 'export réussi : rappel masqué');

    // Doublon : question dans l'application au lieu de confirm().
    const d = await page.evaluate(() => ({ lat: SPOTS[0].lat, lon: SPOTS[0].lon }));
    const addDuplicate = async () => {
      await page.locator('#spotAdd').click();
      await page.locator('#spotName').fill('Doublon');
      await page.evaluate(() => ($('spotCoordsBox').open = true)); // #142 : coordonnées repliées
      await page.locator('#spotLat').fill(String(d.lat));
      await page.locator('#spotLon').fill(String(d.lon));
      await page.locator('#spotForm button[type=submit]').click();
      await page.waitForFunction(() => $('askDialog').open);
    };
    const count = () => page.evaluate(() => SPOTS.length);
    const before = await count();
    await addDuplicate();
    assert.match(await page.locator('#askText').innerText(), /existe déjà/);
    await page.locator('#askNo').click();
    assert.equal(await count(), before, 'annulé : rien d’enregistré');
    assert(await page.evaluate(() => $('spotEditor').open), 'l’éditeur reste ouvert');
    await page.locator('#spotForm button[type=submit]').click();
    await page.waitForFunction(() => $('askDialog').open);
    assert.equal(await page.evaluate(() => charlyBack()), true, 'retour ferme la question');
    assert.equal(await count(), before);
    await page.locator('#spotForm button[type=submit]').click();
    await page.waitForFunction(() => $('askDialog').open);
    await page.locator('#askYes').click();
    await page.waitForFunction(n => SPOTS.length === n + 1, before);
    assert(await page.evaluate(() => store.get('charly-unsaved-since', 0) > 0), 'modification datée pour le rappel');

    // Import : la question de restauration n'apparaît que pour des spots déjà présents.
    const gpx = (lat, lon) =>
      '<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:charly="https://meteo-charly.local/gpx"><wpt lat="' +
      lat +
      '" lon="' +
      lon +
      '"><name>Importé</name><extensions><charly:favorite>true</charly:favorite></extensions></wpt></gpx>';
    await page.evaluate(x => charlyImportGPX(x), gpx(10.5, 10.5));
    await page.waitForFunction(() => /1 ajoutés/.test($('spotNotice').textContent));
    assert.equal(await page.evaluate(() => $('askDialog').open), false, 'aucun doublon : pas de question');
    page.evaluate(x => charlyImportGPX(x), gpx(10.5, 10.5));
    await page.waitForFunction(() => $('askDialog').open);
    await page.locator('#askYes').click();
    await page.waitForFunction(() => /1 métadonnées restaurées/.test($('spotNotice').textContent));

    // Raccourci alertes depuis Mes spots ; état réel dans le menu.
    await page.locator('#spotMore').click(); // #161 : menu ⋯
    await page.locator('#spotTravel').click();
    assert(await page.evaluate(() => $('travelDialog').open && !$('spotManager').open));
    await page.locator('#travelClose').click();
    await page.evaluate(() => $('menuOpen').click());
    assert.match(
      await page.locator('#travelOpen small').innerText(),
      /^Alertes désactivées · \d+ spots? enregistrés?$/
    );

    // Taille du texte (pont Android), dans Plus › Réglages (#134).
    await page.locator('#settingsOpen').click();
    assert.equal(await page.evaluate(() => $('menuDialog').open), true, '#160 : Plus reste dessous');
    assert(await page.locator('#textSizeSetting').isVisible());
    await page.locator('[data-text-zoom="115"]').click();
    assert.equal(await page.evaluate(() => window.zoomed.at(-1)), 115);
    assert.equal(await page.evaluate(() => store.get('charly-text-zoom')), 115);

    // Thème sombre : le bouton ⚙ solaire n'est plus un carré blanc.
    await page.locator('[data-theme-choice=dark]').click();
    await page.locator('#settingsClose').click();
    // La carte Réglages résume le choix (#160 : on revient sur Plus, déjà à jour).
    await page.waitForFunction(() => /^Nuit/.test($('settingsSummary').textContent));
    assert.match(await page.locator('#settingsSummary').innerText(), /^Nuit · .*Texte grand$/);
    await page.locator('#menuClose').click();
    await page.evaluate(() => $('energyMode').click());
    await page.evaluate(() => selectSpot(1));
    await page.evaluate(() => setSheetMode('detail')); // 3.7.4 : fiche en panneau moyen par défaut
    await page.waitForSelector('.solar-config');
    const bg = await page.locator('.solar-config').evaluate(e => getComputedStyle(e).backgroundColor);
    assert.notEqual(bg, 'rgb(255, 255, 255)');

    await page.reload();
    await page.waitForFunction(() => window.map && map.getStyle());
    assert.equal(await page.evaluate(() => window.zoomed[0]), 115, 'taille du texte réappliquée au démarrage');
    assert.deepEqual(errors, []);
    console.log('ergonomie-3.5: ok');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
