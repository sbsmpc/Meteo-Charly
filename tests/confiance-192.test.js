'use strict';
// #192 : indice de confiance de Bouger. Au verdict « Bouge ! », une requête (ici + spot gagnant, 4 modèles météo),
// chaque modèle refait le calcul ; pastille ✅ sûr / 🟡 plutôt sûr / ❔ incertain, détail du gain par modèle.
// Rien sur « Reste. », rien hors connexion ou en cas de 429, rien si moins de 2 modèles couvrent le lieu.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');
const MODELS = ['ecmwf_ifs025', 'icon_seamless', 'gfs_seamless', 'meteofrance_seamless'];

// Réponse Open-Meteo multi-lieux et multi-modèles : variables suffixées par modèle. `sky[model]` : 'sun', 'rain' ou
// null (modèle absent ici) pour le spot ; ici, pluie pour tous.
function answer(sky) {
  const time = [];
  for (let d = 14; d <= 16; d++)
    for (let h = 0; h < 24; h++) time.push(`2026-07-${d}T${String(h).padStart(2, '0')}:00`);
  const place = kind => {
    const hourly = { time };
    for (const m of MODELS) {
      const k = kind === 'here' ? 'rain' : sky[m];
      const v = f => time.map((t, i) => (k == null ? null : f(i % 24)));
      Object.assign(hourly, {
        ['temperature_2m_' + m]: v(() => (k === 'rain' ? 17 : 24)),
        ['weather_code_' + m]: v(() => (k === 'rain' ? 63 : 0)),
        ['wind_gusts_10m_' + m]: v(() => 18),
        ['precipitation_probability_' + m]: v(() => (k === 'rain' ? 90 : 5)),
        ['precipitation_' + m]: v(() => (k === 'rain' ? 2 : 0)),
        ['cloud_cover_' + m]: v(() => (k === 'rain' ? 100 : 5)),
        ['is_day_' + m]: v(h => (h >= 7 && h < 21 ? 1 : 0))
      });
    }
    return { utc_offset_seconds: 7200, hourly };
  };
  return [place('here'), place('spot')];
}

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const now = new Date('2026-07-14T10:00:00+02:00');
    await page.clock.setFixedTime(now);
    await mockNetwork(page, { offset: 7200, now });
    let sky = {},
      status = 200,
      asked = [];
    await page.route(/api\.open-meteo\.com\/v1\/forecast\?.*models=/, r => {
      asked.push(new URL(r.request().url()).searchParams);
      return status === 200
        ? r.fulfill({ json: answer(sky), headers: { 'access-control-allow-origin': '*' } })
        : r.fulfill({ status, body: '{}', headers: { 'access-control-allow-origin': '*' } });
    });
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-move-intro-seen', 'true');
      localStorage.setItem('charly-wx-intro-seen', 'true');
      localStorage.setItem('charly-move-aires', 'false');
      window.CharlyBridge = { configureAlerts() {}, appearance() {}, navigate() {} };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    // Prévision habituelle (modèle automatique) : pluie ici, soleil à 30 km.
    await page.evaluate(() => {
      map.jumpTo({ center: [3, 43], zoom: 8 });
      SPOTS.splice(0, SPOTS.length, { id: 'a', name: 'Plage proche', country: 'France', lat: 43, lon: 3 + 30 / 81.3 });
      window.weather = (place, kind) => {
        const time = [],
          start = new Date(2026, 6, 14);
        for (let i = 0; i < 48; i++) {
          const d = new Date(start.getTime() + i * 3600e3);
          time.push(isoDay(Math.floor(i / 24)) + 'T' + pad(d.getHours()) + ':00');
        }
        const arr = f => time.map(() => f()),
          rain = kind === 'rain';
        cached.set(key(place), {
          at: Date.now(),
          data: completeForecast({
            offset: 7200,
            hourly: {
              time,
              temperature_2m: arr(() => (rain ? 17 : 24)),
              apparent_temperature: arr(() => 20),
              wind_gusts_10m: arr(() => 18),
              wind_speed_10m: arr(() => 8),
              wind_direction_10m: arr(() => 0),
              precipitation_probability: arr(() => (rain ? 90 : 5)),
              precipitation: arr(() => (rain ? 2 : 0)),
              weather_code: arr(() => (rain ? 63 : 0)),
              cloud_cover: arr(() => (rain ? 100 : 5))
            },
            daily: {
              time: [isoDay(0), isoDay(1)],
              sunrise: [isoDay(0) + 'T06:30', isoDay(1) + 'T06:31'],
              sunset: [isoDay(0) + 'T21:30', isoDay(1) + 'T21:29'],
              sunshine_duration: [0, 0],
              shortwave_radiation_sum: [5, 5]
            }
          })
        });
      };
      weather({ lat: 43, lon: 3 }, 'rain');
      weather(SPOTS[0], 'sun');
    });
    const open = async () => {
      await page.evaluate(() => $('compareDialog').open && $('compareClose').click());
      await page.evaluate(() => $('compareOpen').click());
      await page.waitForFunction(() => !$('moveVerdict').hidden && !$('compareDialog').classList.contains('move-busy'));
    };
    const pill = async () => {
      await page.waitForTimeout(400);
      if (!(await page.locator('#moveVerdict .move-conf').count())) return null;
      return [
        await page.locator('.move-conf').getAttribute('data-level'),
        (await page.locator('.move-conf').innerText()).replace(/\s+/g, ' ').trim()
      ];
    };

    // 1. Les 4 modèles voient le soleil là-bas : ✅, une seule requête (2 lieux, 4 modèles), détail au toucher.
    sky = { ecmwf_ifs025: 'sun', icon_seamless: 'sun', gfs_seamless: 'sun', meteofrance_seamless: 'sun' };
    await open();
    assert.equal(await page.locator('.move-word').innerText(), 'Bouge !');
    assert.deepEqual(await pill(), ['sure', '✅ Charly est sûr de lui 4 modèles météo d’accord · détail ›']);
    assert.equal(asked.length, 1);
    assert.equal(asked[0].get('models'), MODELS.join(','));
    assert.equal(asked[0].get('latitude').split(',').length, 2, 'ici + le spot gagnant');
    assert.equal(await page.locator('#moveConfDetail').isVisible(), false);
    await page.locator('.move-conf').click();
    assert.equal(await page.locator('.move-conf').getAttribute('aria-expanded'), 'true');
    const rows = await page.$$eval('.move-conf-row', els => els.map(e => e.innerText.replace(/\s+/g, ' ').trim()));
    assert.equal(rows.length, 4);
    assert.match(rows[0], /^🇪🇺 Européen \+\d h$/);
    assert.match(rows[3], /^🇫🇷 Français \+\d h$/);
    // Réouverture dans l'heure : la réponse en cache sert, pas de nouvelle requête.
    await page.evaluate(() => $('compareClose').click());
    await page.evaluate(() => $('compareOpen').click());
    await page.waitForFunction(() => document.querySelector('#moveVerdict .move-conf'));
    assert.equal(asked.length, 1, 'en cache une heure');

    // 2. Un modèle voit la pluie : 🟡 plutôt sûr, « rien » pour lui dans le détail.
    sky = { ...sky, meteofrance_seamless: 'rain' };
    await page.evaluate(() => (SPOTS[0].lon += 0.001)); // autre clé de cache
    await open();
    assert.deepEqual(await pill(), ['likely', '🟡 Plutôt sûr 3 modèles sur 4 d’accord · détail ›']);
    await page.locator('.move-conf').click();
    assert.match(await page.locator('.move-conf-row').nth(3).innerText(), /Français\s+rien/);

    // 3. Deux sur quatre : ❔ incertain, avec l'heure où ils divergent (dès l'arrivée, 11 h).
    sky = { ...sky, gfs_seamless: 'rain' };
    await page.evaluate(() => (SPOTS[0].lon += 0.001));
    await open();
    assert.deepEqual(await pill(), [
      'doubt',
      '❔ Prévision incertaine les modèles hésitent à partir de 11 h · détail ›'
    ]);

    // 4. Un seul modèle couvre le lieu : pas d'indice.
    sky = { ecmwf_ifs025: 'sun', icon_seamless: null, gfs_seamless: null, meteofrance_seamless: null };
    await page.evaluate(() => (SPOTS[0].lon += 0.001));
    await open();
    assert.equal(await pill(), null);

    // 5. Quota dépassé (429) : pas d'indice, aucun message d'erreur.
    status = 429;
    sky = { ecmwf_ifs025: 'sun', icon_seamless: 'sun', gfs_seamless: 'sun', meteofrance_seamless: 'sun' };
    await page.evaluate(() => (SPOTS[0].lon += 0.001));
    await open();
    assert.equal(await pill(), null);
    assert.doesNotMatch(await page.locator('#moveStatus').innerText(), /erreur|429/i);
    status = 200;

    // 6. « Reste. » : aucune requête des modèles.
    await page.evaluate(() => weather(SPOTS[0], 'rain'));
    const before = asked.length;
    await open();
    assert.equal(await page.locator('.move-word').innerText(), 'Reste.');
    await page.waitForTimeout(400);
    assert.equal(asked.length, before);
    assert.equal(await page.locator('.move-conf').count(), 0);

    assert.deepEqual(errors, []);
    console.log('Indice de confiance (#192) : sûr, plutôt sûr, incertain, cache, modèles absents, 429, Reste OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
