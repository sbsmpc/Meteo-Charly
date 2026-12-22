'use strict';
// #173 : le bouton Météo suit le calque choisi.
// #174 : son icône (et sa couleur) changent avec le calque ; Découvrir garde le dernier calque météo.
// #175 : le panneau des prévisions met le critère du calque en grand ; la température rejoint les tuiles.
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
    const now = new Date('2026-07-14T10:00:00+02:00');
    await page.clock.setFixedTime(now);
    await mockNetwork(page, { offset: 7200, now });
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 8 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-layer', JSON.stringify('wind'));
      window.CharlyBridge = { configureAlerts() {}, appearance() {}, navigate() {} };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());

    const nav = () =>
      page.$eval('#exploreNav', b => ({
        layer: b.dataset.layer,
        paths: b.querySelectorAll('svg path').length,
        aria: b.getAttribute('aria-label'),
        stroke: getComputedStyle(b.querySelector('svg')).stroke,
        label: b.querySelector('span').textContent
      }));
    // #174 : calque Vent au démarrage → icône de vent, couleur de la pastille, libellé inchangé.
    assert.deepEqual(await nav(), {
      layer: 'wind',
      paths: 3,
      aria: 'Météo · Vent',
      stroke: 'rgb(19, 138, 125)',
      label: 'Météo'
    });

    await page.evaluate(() => {
      const time = [],
        start = new Date(2026, 6, 14);
      for (let i = 0; i < 48; i++) {
        const d = new Date(start.getTime() + i * 3600e3);
        time.push(isoDay(Math.floor(i / 24)) + 'T' + pad(d.getHours()) + ':00');
      }
      const arr = f => time.map((_, i) => f(i % 24));
      const place = { name: 'Ici', lat: 43, lon: 3 };
      cached.set(key(place), {
        at: Date.now(),
        data: completeForecast({
          offset: 7200,
          hourly: {
            time,
            temperature_2m: arr(() => 22),
            apparent_temperature: arr(() => 20),
            wind_gusts_10m: arr(() => 55),
            wind_speed_10m: arr(() => 31),
            wind_direction_10m: arr(() => 315),
            precipitation_probability: arr(h => (h >= 14 && h < 17 ? 70 : 10)),
            precipitation: arr(h => (h >= 14 && h < 17 ? 0.8 : 0)),
            weather_code: arr(() => 3),
            cloud_cover: arr(() => 80)
          },
          daily: {
            time: [isoDay(0), isoDay(1)],
            sunrise: [isoDay(0) + 'T06:30', isoDay(1) + 'T06:31'],
            sunset: [isoDay(0) + 'T21:30', isoDay(1) + 'T21:29'],
            sunshine_duration: [5.5 * 3600, 3600],
            shortwave_radiation_sum: [24, 5]
          }
        })
      });
      selectPlace(place);
    });
    await page.waitForSelector('#place .now');
    const panel = () =>
      page.evaluate(() => ({
        focus: document.querySelector('#place .now').dataset.focus || null,
        big: document.querySelector('#place .now-temp').textContent,
        line: document.querySelector('#place .now-desc').textContent,
        pill: document.querySelector('#place .focus-pill')?.textContent || null,
        tiles: [...document.querySelectorAll('#place .stat > span')].map(s => s.textContent.replace(/^\S+ /, '')),
        hour: document.querySelector('#place .hours button.active b')?.textContent
      }));

    // #175 : Vent en grand, avec la direction et les rafales ; Température prend la tuile du vent.
    assert.deepEqual(await panel(), {
      focus: 'wind',
      big: '31km/h',
      line: 'de NO · rafales 55 km/h',
      pill: 'Calque Vent ›',
      tiles: ['Température', 'Pluie', 'Soleil', 'Nuages'],
      hour: '31'
    });
    assert.equal(
      await page.$eval('#place .focus-arrow svg', s => s.style.transform),
      'rotate(495deg)',
      'la flèche montre où va le vent'
    );
    // La pastille ouvre l'écran Calques.
    await page.evaluate(() => setSheetMode('detail'));
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await page.locator('#place .focus-pill').click();
    assert.equal(await page.evaluate(() => $('layerDialog').open), true);
    await page.evaluate(() => $('layerDialog').close());

    // Pluie : probabilité, cumul et créneau ; la frise suit.
    await page.evaluate(() => Charly.chooseLayer('rain'));
    await page.evaluate(() => {
      hour = 15;
      draw();
    });
    let p = await panel();
    assert.equal(p.focus, 'rain');
    assert.equal(p.big, '70%');
    assert.equal(p.line, '0,8 mm · de 14:00 à 17:00');
    assert.deepEqual(p.tiles, ['Température', 'Vent', 'Soleil', 'Nuages']);
    assert.equal(p.hour, '70%');
    assert.equal((await nav()).layer, 'rain');
    assert.equal((await nav()).aria, 'Météo · Pluie');

    // Solaire : production du jour (24 MJ/m², 300 Wc, 75 % → 1,5 kWh).
    await page.evaluate(() => {
      Charly.chooseLayer('solar'); // autre univers : la fiche se referme, on la rouvre
      selectPlace({ name: 'Ici', lat: 43, lon: 3 });
    });
    await page.waitForSelector('#place .now');
    p = await panel();
    assert.equal(p.focus, 'solar');
    assert.equal(p.big, '1,5kWh');
    assert.match(p.line, /^300 Wc · 75 % · 5,5 h de soleil/);
    assert.equal((await nav()).layer, 'solar');

    // Découvrir n'est pas un critère : le bouton garde le dernier calque météo.
    await page.evaluate(() => Charly.chooseLayer('discovery'));
    assert.equal((await nav()).layer, 'solar');

    // Météo : rien ne change, température en grand, pas de pastille, icône soleil.
    await page.evaluate(() => {
      Charly.chooseLayer('weather');
      selectPlace({ name: 'Ici', lat: 43, lon: 3 });
    });
    await page.waitForSelector('#place .now');
    p = await panel();
    assert.equal(p.focus, null);
    assert.equal(p.big, '22°');
    assert.equal(p.pill, null);
    assert.deepEqual(p.tiles, ['Vent', 'Pluie', 'Soleil', 'Nuages']);
    const n = await nav();
    assert.equal(n.layer, 'weather');
    assert.equal(n.aria, null);
    assert.equal(n.stroke, 'rgb(224, 161, 0)', 'Météo garde son soleil jaune');

    // Thème sombre : la couleur du calque s'éclaircit.
    await page.evaluate(() => {
      Charly.chooseLayer('wind');
      document.documentElement.dataset.theme = 'dark';
    });
    assert.equal((await nav()).stroke, 'rgb(69, 209, 189)');
    assert.deepEqual(errors, []);
    console.log('✓ #173 bouton Météo : icône et critère du calque');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
