'use strict';
// #35 : partager un spot (WhatsApp, Signal, SMS…) : texte lisible sans l'app, par la feuille de partage d'Android,
// depuis la fiche et depuis le menu du spot ; hors Android, partage du navigateur ou copie du texte.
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
    const context = await browser.newContext({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.addInitScript(() => {
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem(
        'charly-spots-v1',
        JSON.stringify([
          {
            id: 's1',
            name: 'Plage des Pins',
            country: 'France',
            lat: 43.36,
            lon: 3.6,
            description: 'Sol plat,   calme la nuit.\nEau à 200 m.'
          },
          { id: 's2', name: 'Parking bruyant', country: 'France', lat: 43.5, lon: 3.7, avoid: true }
        ])
      );
      window.shared = [];
      window.CharlyBridge = { share: (title, text) => window.shared.push([title, text]), configureAlerts() {} };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());

    // Depuis la fiche du spot.
    await page.evaluate(() => selectSpot(SPOTS.findIndex(d => d.id === 's1')));
    await page.evaluate(() => setSheetMode('detail')); // les actions sont dans la fiche dépliée
    await page.locator('#place .actions button', { hasText: 'Partager' }).click();
    const [[title, text]] = await page.evaluate(() => window.shared);
    assert.equal(title, 'Plage des Pins');
    assert.equal(
      text,
      [
        '📍 Plage des Pins',
        'Sol plat, calme la nuit. Eau à 200 m.',
        '43.360000, 3.600000',
        'Google Maps : https://maps.google.com/?q=43.360000,3.600000',
        'OpenStreetMap : https://www.openstreetmap.org/?mlat=43.360000&mlon=3.600000#map=16/43.360000/3.600000',
        '— partagé avec Météo Charly'
      ].join('\n')
    );

    // Depuis le menu « ••• » d'un lieu à éviter : l'avertissement part avec.
    await page.evaluate(() => Charly.spotContext('s2'));
    await page.locator('#contextActions button', { hasText: 'Partager ce spot' }).click();
    const second = await page.evaluate(() => window.shared[1][1]);
    assert.match(second, /^📍 Parking bruyant\n⛔ Lieu à éviter\n43\.500000, 3\.700000\n/);

    // Une note très longue est coupée à 280 caractères.
    const long = await page.evaluate(() => shareText({ name: 'X', lat: 1, lon: 2, description: 'a'.repeat(400) }));
    assert.equal(long.split('\n')[1].length, 280);

    // Hors Android, sans partage du navigateur : le texte est copié.
    await page.evaluate(() => {
      delete window.CharlyBridge.share;
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    });
    await page.evaluate(() => sharePlace(SPOTS[0]));
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^📍 Plage des Pins\n/);

    assert.deepEqual(errors, []);
    console.log('Partage de spot (#35) : OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
