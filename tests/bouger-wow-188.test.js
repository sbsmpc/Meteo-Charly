'use strict';
// #188 : Bouger montre le gain. Frise « Ici / Là-bas » heure par heure selon le critère du calque (soleil, pluie,
// rafales, température), trajet animé du départ vers le spot gagnant sur la carte, et « moment carte » : à la
// première réponse « Bouge ! », le panneau s'abaisse le temps de voir la flèche, puis remonte.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

async function openPage(browser, server, { layer, motion = false, reduced = false }) {
  const page = await browser.newPage({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' }),
    errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const now = new Date('2026-07-14T10:00:00+02:00');
  // L'animation a besoin d'un temps qui s'écoule ; sans animation, l'heure figée suffit.
  if (motion) {
    await page.clock.install({ time: now });
    await page.clock.resume();
  } else await page.clock.setFixedTime(now);
  await mockNetwork(page, { offset: 7200, now });
  await page.addInitScript(
    ({ layer, motion, reduced }) => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
      if (!motion) localStorage.setItem('charly-reduce-motion', 'true');
      if (reduced) localStorage.setItem('charly-move-reduced', 'true');
      localStorage.setItem('charly-move-intro-seen', 'true');
      localStorage.setItem('charly-wx-intro-seen', 'true');
      localStorage.setItem('charly-layer', JSON.stringify(layer));
      window.CharlyBridge = { configureAlerts() {}, appearance() {}, navigate() {} };
    },
    { layer, motion, reduced }
  );
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.waitForFunction(() => window.map && map.getStyle() && map.isStyleLoaded());
  // Ici : pluie, rafales et chaleur qui varient d'heure en heure. À 33 km : beau, calme, doux (un nuage à 15 h).
  await page.evaluate(() => {
    map.jumpTo({ center: [3, 43], zoom: 8 });
    SPOTS.splice(0, SPOTS.length, {
      id: 'a',
      name: 'Crique abritée',
      country: 'France',
      lat: 43.12,
      lon: 3 + 30 / 81.3
    });
    const weather = (place, good) => {
      const time = [],
        start = new Date(2026, 6, 14);
      for (let i = 0; i < 48; i++) {
        const d = new Date(start.getTime() + i * 3600e3);
        time.push(isoDay(Math.floor(i / 24)) + 'T' + pad(d.getHours()) + ':00');
      }
      const f = fn => time.map((_, i) => fn(i % 24)),
        wave = h => Math.sin(h * 1.7) * 0.5 + 0.5;
      cached.set(key(place), {
        at: Date.now(),
        data: completeForecast({
          offset: 7200,
          hourly: {
            time,
            temperature_2m: f(h => (good ? 22 + Math.round(wave(h) * 3) : 30 + Math.round(wave(h) * 6))),
            apparent_temperature: f(() => 20),
            wind_gusts_10m: f(h => (good ? 14 + Math.round(wave(h) * 14) : 45 + Math.round(wave(h) * 30))),
            wind_speed_10m: f(() => 10),
            wind_direction_10m: f(() => 0),
            precipitation_probability: f(h =>
              good ? (h === 15 ? 45 : Math.round(wave(h) * 15)) : 40 + Math.round(wave(h) * 55)
            ),
            precipitation: f(h => (good ? 0 : wave(h) > 0.6 ? 1 : 0)),
            weather_code: f(h => (good ? (h === 15 ? 3 : 0) : wave(h) > 0.6 ? 61 : 3)),
            cloud_cover: f(h => (good ? (h === 15 ? 80 : 10) : 90))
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
    weather({ lat: 43, lon: 3 }, false);
    weather(SPOTS[0], true);
  });
  return { page, errors };
}
const openMove = async page => {
  await page.evaluate(() => $('compareOpen').click());
  await page.waitForFunction(() => document.querySelector('.move-word')?.textContent === 'Bouge !');
};
const cells = (page, from, to) =>
  page.$$eval('#moveVerdict .move-frise-cell', (els, [a, b]) => els.slice(a, b).map(e => e.textContent), [from, to]);
const tripLayers = page =>
  page.evaluate(() => ['move-trip-line', 'move-trip-casing', 'move-trip-halo'].filter(l => map.getLayer(l)).length);

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    // 1. Le critère du calque choisit ce que montre la frise.
    const expect = {
      weather: ['sun', 'Le ciel, heure par heure', /^(☀️|⛅|☁️|🌧️)$/, '+7 h de soleil'],
      rain: ['dry', 'Risque de pluie (%), heure par heure', /^\d{1,3}$/, '+8 h au sec'],
      gust: ['calm', 'Rafales (km/h), heure par heure', /^\d{1,3}$/, '+9 h sans rafales'],
      temperature: ['mild', 'Température (°C), heure par heure', /^\d{1,2}°$/, '+9 h agréables']
    };
    for (const [layer, [crit, title, cell, gain]] of Object.entries(expect)) {
      const { page, errors } = await openPage(browser, server, { layer });
      await openMove(page);
      assert.equal(await page.locator('.move-frise').getAttribute('data-crit'), crit, layer);
      assert.equal(await page.locator('.move-frise-title').innerText(), title);
      const here = await cells(page, 0, 10),
        there = await cells(page, 10, 20);
      assert.equal(here.length + there.length, 20, '10 h → 19 h, deux rangées');
      for (const t of here) assert.match(t, cell, layer + ' ici : ' + t);
      assert.equal(there[0], '🚐', 'la route occupe la première heure là-bas');
      for (const t of there.slice(1)) assert.match(t, cell, layer + ' là-bas : ' + t);
      assert.equal(await page.locator('.move-frise-gain').innerText(), gain);
      assert.match(await page.locator('.move-frise-say').innerText(), /^🚐 Arrivée vers 11 h · /);
      assert.match(
        await page.locator('.move-frise-grid').getAttribute('aria-label'),
        /^Heure par heure : \d+ bonnes heures ici ; là-bas, \d+ bonnes heures après l’arrivée vers 11 h\.$/
      );
      if (layer === 'weather')
        assert.equal(
          await page.locator('.move-frise-say').innerText(),
          '🚐 Arrivée vers 11 h · soleil jusqu’à 15 h +7 h de soleil',
          'la première belle série, et le même compte de soleil que la phrase du verdict'
        );
      if (layer === 'gust') {
        assert.deepEqual(await cells(page, 0, 3), ['46', '58', '75']);
        assert.equal(await page.locator('.move-frise-cell.good').count(), 9, 'toutes les heures calmes là-bas');
        // Sans animation : le trajet est sur la carte tout de suite, pas de « moment carte ».
        assert.equal(await tripLayers(page), 3);
        assert.equal(await page.locator('.move-trip-chip').innerText(), '40 min · +9 h sans rafales');
        assert.equal(await page.locator('#compareDialog').evaluate(d => d.classList.contains('move-reveal')), false);
        await page.locator('#compareClose').click();
        assert.equal(await tripLayers(page), 0, 'fermer Bouger efface le trajet');
        assert.equal(await page.locator('.move-trip-chip').count(), 0);
      }
      assert.deepEqual(errors, []);
      await page.close();
    }

    // 2. Le moment carte : le panneau s'abaisse, la carte montre départ et spot au-dessus, puis le panneau remonte.
    {
      const { page, errors } = await openPage(browser, server, { layer: 'weather', motion: true });
      await openMove(page);
      const dlg = page.locator('#compareDialog');
      assert.deepEqual(
        await dlg.evaluate(d => [d.classList.contains('move-reveal'), d.classList.contains('reduced')]),
        [true, true]
      );
      assert.equal(await page.locator('.move-frise').isVisible(), false, 'panneau au plus court');
      await page.waitForTimeout(1500);
      const seen = await page.evaluate(() => {
        const top = map.getContainer().getBoundingClientRect().top,
          edge = $('compareDialog').getBoundingClientRect().top;
        const inside = p => {
          const q = map.project(p);
          return q.x > 0 && q.x < innerWidth && q.y + top > 80 && q.y + top < edge;
        };
        return [inside([3, 43]), inside([SPOTS[0].lon, SPOTS[0].lat])];
      });
      assert.deepEqual(seen, [true, true], 'départ et spot visibles au-dessus du panneau');
      assert.equal(await page.locator('.move-trip-tip').isVisible(), true);
      await page.waitForFunction(() => !$('compareDialog').classList.contains('move-reveal'), null, { timeout: 4000 });
      assert.equal(await dlg.evaluate(d => d.classList.contains('reduced')), false, 'le panneau remonte');
      assert.equal(await page.evaluate(() => store.get('charly-move-reduced', false)), false, 'préférence intacte');
      assert.equal(await page.locator('.move-frise').isVisible(), true);
      assert.equal(await tripLayers(page), 3, 'le trajet reste, on le revoit en réduisant le panneau');

      // Une seule fois par ouverture : changer de jour ne rejoue pas le moment carte.
      await page.locator('#moveWhen [data-when="1"]').click();
      await page.waitForTimeout(300);
      assert.equal(await dlg.evaluate(d => d.classList.contains('move-reveal')), false);

      // Nouvelle ouverture : le moment revient ; un toucher sur le panneau le termine aussitôt.
      await page.locator('#compareClose').click();
      await openMove(page);
      assert.equal(await dlg.evaluate(d => d.classList.contains('move-reveal')), true);
      await page.locator('#compareDialog .spot-head h2').click();
      assert.deepEqual(
        await dlg.evaluate(d => [d.classList.contains('move-reveal'), d.classList.contains('reduced')]),
        [false, false]
      );
      assert.deepEqual(errors, []);
      await page.close();
    }

    // 3. Panneau réduit par choix : pas de va-et-vient, la carte cadre directement le trajet.
    {
      const { page, errors } = await openPage(browser, server, { layer: 'weather', motion: true, reduced: true });
      await openMove(page);
      assert.equal(await page.locator('#compareDialog').evaluate(d => d.classList.contains('move-reveal')), false);
      await page.waitForTimeout(1500);
      assert.equal(await tripLayers(page), 3);
      assert.equal(await page.locator('#compareDialog').evaluate(d => d.classList.contains('reduced')), true);
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('Bouger montre le gain (#188) : frise par critère, trajet sur la carte, moment carte OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
