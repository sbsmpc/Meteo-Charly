'use strict';
// Captures des stores (Fastlane : IzzyOnDroid, F-Droid, Google Play), 1080 × 1920, avec de VRAIES données réseau
// (fond OpenFreeMap, météo Open-Meteo, lieux Postpass) et des spots d'EXEMPLE fictifs : jamais de vrais spots.
//   node tools/store-screenshots.js            → fastlane/metadata/android/fr-FR/images/phoneScreenshots/1.png…
//   node tools/store-screenshots.js --en       → la même chose en anglais, dans en-US (app et spots d'exemple en anglais)
//   node tools/store-screenshots.js --foldable --en → store/google-play/foldable-en/*.png (fiche anglaise)
//   --meteo-simulee : si Open-Meteo refuse (429), prévisions vraisemblables générées ici (carte et lieux restent réels)
//   node tools/store-screenshots.js --foldable → store/google-play/foldable/*.png (#78 : section « Pliable »
//     de la Play Console, obligatoire dès avril 2027 ; formats acceptés 1:1, 4:3, 10:16, 16:10)
// Chromium : variable CHROMIUM, sinon celui de Playwright.
const { chromium } = require('playwright'),
  path = require('node:path'),
  fs = require('node:fs');
const { serve, launchArgs } = require('../tests/mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets'),
  out = path.resolve(__dirname, '../fastlane/metadata/android/fr-FR/images/phoneScreenshots'),
  // L'app est traduite en anglais (#81) : la fiche anglaise a ses propres captures (--en).
  outEn = path.resolve(__dirname, '../fastlane/metadata/android/en-US/images/phoneScreenshots'),
  outFold = path.resolve(__dirname, '../store/google-play/foldable'),
  outFoldEn = path.resolve(__dirname, '../store/google-play/foldable-en'),
  foldable = process.argv.includes('--foldable'),
  en = process.argv.includes('--en'),
  simulated = process.argv.includes('--meteo-simulee');

const { simulatedForecast } = require('./simulated-forecast');

// #202 : quelques visites « J'y suis » (dates relatives à aujourd'hui), pour le carnet de visites.
const ago = n => {
  const d = new Date(Date.now() - n * 864e5);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};
const VISITS = {
  0: [2, 33, 371],
  1: [12],
  4: [64, 402],
  5: [150]
};
// Spots fictifs autour de l'étang de Thau et des Cévennes, pour l'exemple.
// 4.2 : chacun a sa catégorie (icône et couleur du type), deux sont payants (badge €).
const SAMPLE = [
  ['Spot exemple · Plage', 43.36, 3.6, 'Plage, eau potable à 200 m', 'Nature'],
  ['Spot exemple · Étang', 43.42, 3.68, 'Bord d’étang calme', 'Aire de camping-car', true],
  ['Spot exemple · Garrigue', 43.73, 3.75, 'Parking en pleine nature', 'Parking'],
  ['Spot exemple · Causse', 43.95, 3.35, 'Vue sur le causse', 'Nature'],
  ['Spot exemple · Vignes', 43.47, 3.42, 'Au milieu des vignes', 'Terroir'],
  ['Spot exemple · Rivière', 43.85, 3.98, 'Baignade en rivière', 'Camping', true]
].map(([name, lat, lon, description, category, paid], i) => ({
  id: 'exemple-' + i,
  name,
  lat,
  lon,
  description,
  category,
  paid: !!paid,
  country: 'France',
  favorite: i === 0,
  visits: (VISITS[i] || []).map(n => ({ d: ago(n), wx: { t: 17 - (n % 6), code: n % 3 ? 1 : 0, wind: 12, rainP: 5 } }))
}));

// Les mêmes spots fictifs, nommés en anglais pour la fiche anglaise (catégories inchangées : elles donnent l'icône).
const SAMPLE_EN = SAMPLE.map((s, i) => ({
  ...s,
  name: [
    'Sample spot · Beach',
    'Sample spot · Lagoon',
    'Sample spot · Scrubland',
    'Sample spot · Plateau',
    'Sample spot · Vineyard',
    'Sample spot · River'
  ][i],
  description: [
    'Beach, drinking water 200 m away',
    'Quiet lagoon shore',
    'Car park in the wild',
    'View over the plateau',
    'In the middle of the vineyards',
    'River swimming'
  ][i]
}));

module.exports = { SAMPLE, SAMPLE_EN };
if (require.main === module)
  (async () => {
    const dest = foldable ? (en ? outFoldEn : outFold) : en ? outEn : out;
    fs.mkdirSync(dest, { recursive: true });
    const server = await serve(root),
      browser = await chromium.launch({
        executablePath: process.env.CHROMIUM || chromium.executablePath(),
        args: launchArgs
      });
    const url = 'http://127.0.0.1:' + server.address().port;
    async function shoot(n, { dark = false, steps, ready, reduce = false, viewport = { width: 360, height: 640 } }) {
      const page = await browser.newPage({
        viewport,
        deviceScaleFactor: 3,
        timezoneId: 'Europe/Paris',
        locale: en ? 'en-GB' : 'fr-FR',
        geolocation: { latitude: 43.4, longitude: 3.65 },
        permissions: ['geolocation']
      });
      await page.addInitScript(
        ({ spots, dark, lang }) => {
          localStorage.setItem('charly-spots-v1', JSON.stringify(spots));
          localStorage.setItem('charly-lang', JSON.stringify(lang));
          localStorage.setItem('charly-wx-intro-seen', 'true');
          localStorage.setItem('charly-view', JSON.stringify({ c: [3.6, 43.5], z: 9 }));
          localStorage.setItem('charly-welcome-done', 'true');
          localStorage.setItem('charly-loc-intro-done', 'true');
          localStorage.setItem('charly-move-reduced', 'false');
          localStorage.setItem('charly-move-intro-seen', 'true');
          localStorage.setItem('charly-force-intro-seen', 'true');
          localStorage.setItem('charly-night-intro-seen', 'true'); // #225
          localStorage.setItem('charly-sky', 'true'); // #224 : décoché par défaut, montré allumé ici
          localStorage.setItem('charly-tab', JSON.stringify('weather'));
          // #193 : pas de proposition « Tu choisis souvent… » d'après les visites d'exemple.
          const no = { at: Date.now(), answer: 'no' };
          localStorage.setItem('charly-taste-asked', JSON.stringify({ temp: no, wind: no }));
          if (dark) localStorage.setItem('charly-theme', JSON.stringify('dark'));
        },
        { spots: en ? SAMPLE_EN : SAMPLE, dark, lang: en ? 'en' : 'fr' }
      );
      if (simulated)
        await page.route('https://api.open-meteo.com/**', r =>
          r.fulfill({
            headers: { 'access-control-allow-origin': '*' },
            json: simulatedForecast(new URL(r.request().url()))
          })
        );
      await page.goto(url);
      await page.waitForFunction(() => window.map && map.loaded() && map.areTilesLoaded(), null, { timeout: 60000 });
      if (steps) await steps(page);
      if (ready) await page.waitForFunction(ready, null, { timeout: 90000 });
      // Repères numérotés : panneau réduit (il recadre la carte), pour les voir au-dessus.
      if (reduce) await page.evaluate(() => Charly.move.setReduced(true));
      // La mention des sources de carte reste repliée (le « i »), comme dans l'app après quelques secondes.
      await page.evaluate(() =>
        document
          .querySelectorAll('.maplibregl-compact-show')
          .forEach(e => e.classList.remove('maplibregl-compact-show'))
      );
      await page.waitForTimeout(3500); // animations et tuiles
      // Le contour de focus d'un clic simulé (deux arcs en haut des panneaux) n'existe pas au doigt : on l'ôte.
      await page.evaluate(() => document.activeElement?.blur());
      await page.screenshot({ path: path.join(dest, n + '.png') });
      console.log('✓ ' + n + '.png');
      await page.close();
    }
    // Le verdict dépend de la météo du jour : pour montrer « Bouge ! », météo mise en scène (pluie au point de départ,
    // soleil sur le spot exemple · Vignes), comme dans les tests.
    const stageMove = async p => {
      await p.evaluate(() => {
        const sample = (place, rain) => {
          const time = [],
            start = new Date();
          start.setHours(0, 0, 0, 0);
          for (let i = 0; i < 48; i++) {
            const d = new Date(start.getTime() + i * 3600e3);
            time.push(isoDay(Math.floor(i / 24)) + 'T' + pad(d.getHours()) + ':00');
          }
          const arr = f => time.map((_, i) => f(i % 24));
          const offset = -start.getTimezoneOffset() * 60;
          cached.set(key(place), {
            at: Date.now(),
            data: completeForecast({
              offset,
              hourly: {
                time,
                temperature_2m: arr(h => (rain ? 13 : 16 + Math.min(h, 15) / 3)),
                apparent_temperature: arr(() => (rain ? 10 : 19)),
                wind_gusts_10m: arr(() => (rain ? 45 : 15)),
                wind_speed_10m: arr(() => (rain ? 25 : 8)),
                wind_direction_10m: arr(() => 300),
                precipitation_probability: arr(() => (rain ? 90 : 5)),
                precipitation: arr(() => (rain ? 2 : 0)),
                weather_code: arr(() => (rain ? 63 : 0)),
                cloud_cover: arr(() => (rain ? 100 : 5)),
                is_day: arr(h => (h >= 8 && h < 21 ? 1 : 0))
              },
              daily: {
                time: [isoDay(0), isoDay(1)],
                sunrise: [isoDay(0) + 'T08:00', isoDay(1) + 'T08:00'],
                sunset: [isoDay(0) + 'T21:00', isoDay(1) + 'T21:00'],
                sunshine_duration: [rain ? 0 : 30000, rain ? 0 : 30000],
                shortwave_radiation_sum: [5, 5]
              }
            })
          });
        };
        const c = map.getCenter();
        sample({ lat: c.lat, lon: c.lng }, true);
        sample({ lat: 43.4, lon: 3.65 }, true); // position GPS simulée des captures
        if (window.userMarker) {
          const u = userMarker.getLngLat();
          sample({ lat: u.lat, lon: u.lng }, true);
        }
        for (const s of SPOTS) sample(s, !/Vignes|Vineyard/.test(s.name));
      });
    };
    // #78 : pliables. Écran intérieur carré (1:1, 2106 px comme le profil foldable_1_1 de Google),
    // intérieur 4:3 à plat, écran extérieur 10:16. Au moins trois, dont un 1:1.
    const SQUARE = { width: 702, height: 702 },
      WIDE = { width: 800, height: 600 },
      OUTER = { width: 360, height: 576 };
    if (foldable)
      try {
        await shoot('1-interieur-1x1-meteo', {
          viewport: SQUARE,
          steps: p => p.evaluate(() => selectSpot(0)),
          ready: () =>
            !document.querySelector('#place')?.hidden && /°/.test(document.querySelector('#place').textContent)
        });
        // Le verdict dépend de la météo du jour : pour montrer « Bouge ! », météo mise en scène sur cette capture
        // seulement (pluie au point de départ, soleil sur le spot exemple · Vignes), comme dans les tests.
        await shoot('2-interieur-1x1-bouger', {
          viewport: SQUARE,
          steps: async p => {
            await stageMove(p);
            await p.evaluate(() => document.getElementById('compareOpen').click());
          },
          ready: () =>
            !document.querySelector('#moveVerdict').hidden &&
            document.querySelector('.move-word')?.textContent === tr('move.go')
        });
        await shoot('3-interieur-4x3-dormir', {
          viewport: WIDE,
          steps: p => p.click('#locate').then(() => p.evaluate(() => document.getElementById('nightOpen').click())),
          ready: () =>
            document.querySelectorAll('.night-card').length >= 2 && document.querySelectorAll('.night-pin').length >= 2
        });
        await shoot('4-exterieur-10x16-eau', {
          viewport: OUTER,
          reduce: true,
          steps: p => p.evaluate(() => document.getElementById('waterTab').click()),
          ready: () =>
            !document.querySelector('#moveVerdict').hidden && document.querySelectorAll('.water-pin').length >= 2
        });
        return;
      } finally {
        await browser.close();
        server.close();
      }
    try {
      // 1. Météo : la fiche d'un spot, carte vivante, et « 📍 J'y suis » avec ses visites (#202).
      await shoot(1, {
        steps: p => p.evaluate(() => selectSpot(0)),
        ready: () =>
          !document.querySelector('#place')?.hidden &&
          /°/.test(document.querySelector('#place').textContent) &&
          !!document.querySelector('#place .visit-row')
      });
      // 2. Bouger : le verdict « Bouge ! » (météo mise en scène).
      await shoot(2, {
        steps: async p => {
          await stageMove(p);
          await p.evaluate(() => document.getElementById('compareOpen').click());
        },
        ready: () =>
          !document.querySelector('#moveVerdict').hidden &&
          document.querySelector('.move-word')?.textContent === tr('move.go')
      });
      // 3. Dormir : le podium de la nuit.
      await shoot(3, {
        steps: p => p.click('#locate').then(() => p.evaluate(() => document.getElementById('nightOpen').click())),
        ready: () =>
          document.querySelectorAll('.night-card').length >= 2 && document.querySelectorAll('.night-pin').length >= 2
      });
      // 4. Calques (#208) : le critère météo, puis « Sur la carte » (Mes spots, Aires, Points d'eau).
      await shoot(4, {
        steps: async p => {
          await p.evaluate(() => Charly.openLayers());
          await p.waitForTimeout(600);
          await p.evaluate(() => {
            const body = document
              .querySelector('#layerDialog .layer-group')
              .closest('.layer-body, .sheet-body, form, div');
            document.querySelector('#layerDialog .layer-group').scrollIntoView({ block: 'start' });
            body?.scrollBy?.(0, -8);
          });
        },
        ready: () => document.querySelectorAll('.layer-switch').length === 3
      });
      // 5. Eau : les trois plus proches, numérotés sur la carte (#53).
      await shoot(5, {
        reduce: true,
        steps: p => p.evaluate(() => document.getElementById('waterTab').click()),
        ready: () =>
          !document.querySelector('#moveVerdict').hidden && document.querySelectorAll('.water-pin').length >= 2
      });
      // 6. « Je dois partir » : les propositions sur la carte (#59).
      await shoot(6, {
        reduce: true,
        steps: async p => {
          await p.evaluate(() => document.getElementById('compareOpen').click());
          await p.waitForSelector('.move-force', { timeout: 90000 });
          await p.click('.move-force');
        },
        ready: () =>
          document.querySelector('#moveVerdict').dataset.verdict === 'forced' &&
          document.querySelectorAll('.water-pin').length >= 2
      });
      // 7. Mes spots, triés par visite : le carnet de route (#202).
      await shoot(7, {
        steps: async p => {
          await p.evaluate(() => document.getElementById('manageSpots').click());
          await p.waitForFunction(() => document.getElementById('spotManager')?.open);
          await p.locator('#spotSortVisits').click();
        },
        ready: () => document.querySelectorAll('#spotList .visit-seen').length >= 3
      });
      // 8. Thème sombre.
      await shoot(8, {
        dark: true,
        steps: p => p.evaluate(() => selectSpot(3)),
        ready: () => !document.querySelector('#place')?.hidden && /°/.test(document.querySelector('#place').textContent)
      });
    } finally {
      await browser.close();
      server.close();
    }
  })();
