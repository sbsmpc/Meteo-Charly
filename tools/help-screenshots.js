'use strict';
// #80 : captures du mode d'emploi (HELP.md), avec de VRAIES données réseau et les spots d'EXEMPLE fictifs des
// captures du Store : jamais de vrais spots. JPEG de 450 px de large, légers, car embarqués dans l'APK.
//   node tools/help-screenshots.js          → app/src/main/assets/aide/*.jpg et docs/aide/*.jpg
//   node tools/help-screenshots.js eau      → seulement aide/eau.jpg
// Chromium : variable CHROMIUM, sinon celui de Playwright.
const { chromium } = require('playwright'),
  path = require('node:path'),
  fs = require('node:fs');
const { serve, launchArgs } = require('../tests/mock-network');
const { SAMPLE } = require('./store-screenshots');
const root = path.resolve(__dirname, '../app/src/main/assets'),
  OUT = [path.join(root, 'aide'), path.resolve(__dirname, '../docs/aide')];

const openMenu = p => p.click('#menuOpen').then(() => p.waitForSelector('#menuDialog[open]'));
const SHOTS = {
  carte: {},
  fiche: {
    steps: p => p.evaluate(() => selectSpot(0)),
    ready: () => !document.querySelector('#place')?.hidden && /°/.test(document.querySelector('#place').textContent)
  },
  previsions: {
    steps: async p => {
      await p.evaluate(() => selectSpot(0));
      await p.waitForFunction(() => /°/.test(document.querySelector('#place')?.textContent || ''), null, {
        timeout: 90000
      });
      await p.evaluate(() => setSheetMode('detail'));
    },
    ready: () => document.body.dataset.sheet === 'detail' && document.querySelectorAll('#days button').length > 2
  },
  calques: { steps: p => p.click('#layersFab'), ready: () => $('layerDialog').open },
  'ajouter-spot': {
    steps: p =>
      p.evaluate(() => {
        Charly.addSpotAt(43.39, 3.62, 'Ma crique préférée', 'Nature');
        $('spotFavorite').checked = true; // #142 : la tuile Favori allumée
      }),
    ready: () => $('spotEditor').open
  },
  'actions-spot': {
    steps: p => p.evaluate(() => Charly.spotContext('exemple-0')),
    ready: () => $('contextDialog').open
  },
  'mes-spots': {
    // #129 : la ★ de la barre de recherche ; #161 : météo de l'heure à droite de chaque spot.
    steps: p => p.evaluate(() => fetchMany(SPOTS).catch(() => {})).then(() => p.click('#manageSpots')),
    ready: () => $('spotManager').open && document.querySelectorAll('#spotList .spot-row').length >= 3
  },
  dormir: {
    steps: p => p.click('#locate').then(() => p.click('#nightOpen')),
    ready: () => document.querySelectorAll('.night-card').length >= 2
  },
  eau: {
    reduce: true,
    steps: p => p.click('#waterTab'),
    ready: () => !document.querySelector('#moveVerdict').hidden && document.querySelectorAll('.water-pin').length >= 2
  },
  bouger: { steps: p => p.click('#compareOpen'), ready: () => !document.querySelector('#moveVerdict').hidden },
  partir: {
    reduce: true,
    steps: async p => {
      await p.click('#compareOpen');
      await p.waitForSelector('.move-force', { timeout: 90000 });
      await p.click('.move-force');
    },
    ready: () =>
      document.querySelector('#moveVerdict').dataset.verdict === 'forced' &&
      document.querySelectorAll('.water-pin').length >= 2
  },
  // #159 : les 24 h d'abord. Prévision de contrôle simulée (rafales sur un spot, orage sur un autre), pour une
  // capture stable sans dépendre du quota d'Open-Meteo.
  alertes: {
    alerts: true,
    steps: p => openMenu(p).then(() => p.click('#travelOpen')),
    ready: () => $('travelDialog').open && document.querySelectorAll('#alertResults .alerts-row').length >= 2
  },
  menu: { steps: openMenu },
  localisation: { noLocation: true, ready: () => $('locIntro').open }
};

(async () => {
  const only = process.argv.slice(2);
  for (const d of OUT) fs.mkdirSync(d, { recursive: true });
  const server = await serve(root),
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM || chromium.executablePath(),
      args: launchArgs
    });
  const url = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const [name, s] of Object.entries(SHOTS)) {
      if (only.length && !only.includes(name)) continue;
      const page = await browser.newPage({
        viewport: { width: 360, height: 740 },
        deviceScaleFactor: 1.25,
        timezoneId: 'Europe/Paris',
        locale: 'fr-FR',
        geolocation: { latitude: 43.4, longitude: 3.65 },
        permissions: s.noLocation ? [] : ['geolocation']
      });
      await page.addInitScript(
        ({ spots, noLocation }) => {
          localStorage.setItem('charly-spots-v1', JSON.stringify(spots));
          localStorage.setItem('charly-view', JSON.stringify({ c: [3.6, 43.5], z: 9 }));
          localStorage.setItem('charly-welcome-done', 'true');
          if (!noLocation) localStorage.setItem('charly-loc-intro-done', 'true');
          localStorage.setItem('charly-move-reduced', 'false');
          localStorage.setItem('charly-move-intro-seen', 'true');
          localStorage.setItem('charly-tab', JSON.stringify('weather'));
          localStorage.setItem('charly-backup-nag', String(Date.now()));
        },
        { spots: SAMPLE, noLocation: !!s.noLocation }
      );
      if (s.alerts) {
        await page.route('**/api.open-meteo.com/**', r => {
          const u = new URL(r.request().url());
          if (u.searchParams.get('timeformat') !== 'unixtime') return r.fallback();
          const n = u.searchParams.get('latitude').split(',').length,
            t0 = Math.floor(Date.now() / 3600000) * 3600,
            time = Array.from({ length: 48 }, (_, i) => t0 - 3600 + i * 3600),
            one = k => ({
              hourly: {
                time,
                temperature_2m: time.map(() => 18),
                wind_gusts_10m: time.map(t => (k === 0 && t >= t0 + 5 * 3600 && t <= t0 + 7 * 3600 ? 78 : 25)),
                precipitation_probability: time.map(() => 10),
                weather_code: time.map(t => (k === 1 && t === t0 + 10 * 3600 ? 95 : 1))
              }
            });
          r.fulfill({ json: n > 1 ? Array.from({ length: n }, (_, k) => one(k)) : one(0) });
        });
        await page.addInitScript(() => {
          localStorage.setItem('charly-alerts', JSON.stringify({ enabled: true }));
          localStorage.setItem('charly-alerts-preview', 'true'); // #165 : écran en pause dans l'app
          localStorage.setItem('charly-watched-spots', JSON.stringify(['exemple-2', 'exemple-4']));
        });
      }
      await page.goto(url);
      await page.waitForFunction(() => window.map && map.loaded() && map.areTilesLoaded(), null, { timeout: 60000 });
      if (s.steps) await s.steps(page);
      if (s.ready) await page.waitForFunction(s.ready, null, { timeout: 90000 });
      if (s.reduce) await page.evaluate(() => Charly.move.setReduced(true));
      await page.evaluate(() =>
        document
          .querySelectorAll('.maplibregl-compact-show')
          .forEach(e => e.classList.remove('maplibregl-compact-show'))
      );
      await page.waitForTimeout(3500); // animations et tuiles
      const file = path.join(OUT[0], name + '.jpg');
      await page.screenshot({ path: file, type: 'jpeg', quality: 72 });
      fs.copyFileSync(file, path.join(OUT[1], name + '.jpg'));
      console.log('✓ aide/' + name + '.jpg · ' + Math.round(fs.statSync(file).size / 1024) + ' Ko');
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
})();
module.exports = { SHOTS };
