'use strict';
// Captures des stores (Fastlane : IzzyOnDroid, F-Droid, Google Play), 1080 × 1920, avec de VRAIES données réseau
// (fond OpenFreeMap, météo Open-Meteo, lieux Postpass) et des spots d'EXEMPLE fictifs : jamais de vrais spots.
//   node tools/store-screenshots.js            → fastlane/metadata/android/fr-FR/images/phoneScreenshots/1.png…
// Chromium : variable CHROMIUM, sinon celui de Playwright.
const { chromium } = require('playwright'),
  path = require('node:path'),
  fs = require('node:fs');
const { serve, launchArgs } = require('../tests/mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets'),
  out = path.resolve(__dirname, '../fastlane/metadata/android/fr-FR/images/phoneScreenshots');

// Spots fictifs autour de l'étang de Thau et des Cévennes, pour l'exemple.
const SAMPLE = [
  ['Spot exemple · Plage', 43.36, 3.6, 'Plage, eau potable à 200 m'],
  ['Spot exemple · Étang', 43.42, 3.68, 'Bord d’étang calme'],
  ['Spot exemple · Garrigue', 43.73, 3.75, 'Parking en pleine nature'],
  ['Spot exemple · Causse', 43.95, 3.35, 'Vue sur le causse'],
  ['Spot exemple · Vignes', 43.47, 3.42, 'Au milieu des vignes'],
  ['Spot exemple · Rivière', 43.85, 3.98, 'Baignade en rivière']
].map(([name, lat, lon, description], i) => ({
  id: 'exemple-' + i,
  name,
  lat,
  lon,
  description,
  country: 'France',
  favorite: i === 0
}));

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const server = await serve(root),
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM || chromium.executablePath(),
      args: launchArgs
    });
  const url = 'http://127.0.0.1:' + server.address().port;
  async function shoot(n, { dark = false, steps, ready }) {
    const page = await browser.newPage({
      viewport: { width: 360, height: 640 },
      deviceScaleFactor: 3,
      timezoneId: 'Europe/Paris',
      locale: 'fr-FR',
      geolocation: { latitude: 43.4, longitude: 3.65 },
      permissions: ['geolocation']
    });
    await page.addInitScript(
      ({ spots, dark }) => {
        localStorage.setItem('charly-spots-v1', JSON.stringify(spots));
        localStorage.setItem('charly-view', JSON.stringify({ c: [3.6, 43.5], z: 9 }));
        localStorage.setItem('charly-welcome-seen', '1');
        localStorage.setItem('charly-move-intro-seen', 'true');
        localStorage.setItem('charly-tab', JSON.stringify('weather'));
        if (dark) localStorage.setItem('charly-theme', JSON.stringify('dark'));
      },
      { spots: SAMPLE, dark }
    );
    await page.goto(url);
    await page.waitForFunction(() => window.map && map.loaded() && map.areTilesLoaded(), null, { timeout: 60000 });
    if (steps) await steps(page);
    if (ready) await page.waitForFunction(ready, null, { timeout: 90000 });
    await page.waitForTimeout(3500); // animations et tuiles
    await page.screenshot({ path: path.join(out, n + '.png') });
    console.log('✓ ' + n + '.png');
    await page.close();
  }
  try {
    // 1. Météo : la fiche d'un spot, carte vivante.
    await shoot(1, {
      steps: p => p.evaluate(() => selectSpot(0)),
      ready: () => !document.querySelector('#place')?.hidden && /°/.test(document.querySelector('#place').textContent)
    });
    // 2. Dormir : le podium de la nuit.
    await shoot(2, {
      steps: p => p.click('#locate').then(() => p.click('#nightOpen')),
      ready: () =>
        document.querySelectorAll('.night-card').length >= 2 && document.querySelectorAll('.night-pin').length >= 2
    });
    // 3. Bouger : le verdict.
    await shoot(3, {
      steps: p => p.click('#compareOpen'),
      ready: () => !document.querySelector('#moveVerdict').hidden
    });
    // 4. Eau : le plus proche.
    await shoot(4, { steps: p => p.click('#waterTab'), ready: () => !document.querySelector('#moveVerdict').hidden });
    // 5. Thème sombre.
    await shoot(5, {
      dark: true,
      steps: p => p.evaluate(() => selectSpot(3)),
      ready: () => !document.querySelector('#place')?.hidden && /°/.test(document.querySelector('#place').textContent)
    });
  } finally {
    await browser.close();
    server.close();
  }
})();
