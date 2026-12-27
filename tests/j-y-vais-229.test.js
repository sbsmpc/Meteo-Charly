'use strict';
// #229 : « 🎯 J'y vais ». La destination (à vol d'oiseau) oriente le classement : ce qui en rapproche passe devant,
// ce qui en éloigne recule. Pastille sous la recherche, effaçable ; elle s'efface à l'arrivée (📍 J'y suis, < 1 km).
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
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    const spots = [
      { id: 'goal', name: 'Lac du Salagou', country: 'France', lat: 43.65, lon: 3.38 },
      { id: 'mid', name: 'À mi-chemin', country: 'France', lat: 43.5, lon: 3.52 },
      { id: 'back', name: 'Derrière', country: 'France', lat: 43.2, lon: 3.9 }
    ];
    await page.addInitScript(spots => {
      for (const k of ['charly-welcome-done', 'charly-loc-intro-done', 'charly-wx-intro-seen', 'charly-reduce-motion'])
        localStorage.setItem(k, 'true');
      localStorage.setItem('charly-second-intro-seen', 'true');
      localStorage.setItem('charly-spots-v1', JSON.stringify(spots));
      localStorage.setItem(
        'charly-trail',
        JSON.stringify([{ lat: 43.35, lon: 3.65, t: Date.now() - 6e5, kind: 'gps' }])
      );
    }, spots);
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.loaded());

    // Le calcul : depuis 43.35/3.65 vers le lac, le lieu à mi-chemin passe devant, celui de derrière recule.
    const b = await page.evaluate(() => {
      const o = { lat: 43.35, lon: 3.65 },
        g = { lat: 43.65, lon: 3.38 },
        cap = { goal: g, deg: 0 };
      return ['mid', 'back', 'goal'].map(id =>
        CharlyHeading.bias(
          cap,
          o,
          SPOTS.find(x => x.id === id)
        )
      );
    });
    assert.deepEqual(
      b.map(x => [x.points, x.side]),
      [
        [8, 'ahead'],
        [-8, 'behind'],
        [12, 'goal']
      ]
    );
    // Eau : avec la destination, le point en route passe devant un point plus proche mais derrière.
    const order = await page.evaluate(() => {
      const o = { lat: 43.35, lon: 3.65 },
        cap = { goal: { lat: 43.65, lon: 3.38 } },
        places = [
          { name: 'derrière, 6 km', lat: 43.31, lon: 3.71 },
          { name: 'en route, 9 km', lat: 43.41, lon: 3.58 }
        ];
      const M = CharlyMove;
      return [
        M.water({ origin: o, places }).options.map(x => x.d.name),
        M.water({ origin: o, places, bias: p => CharlyHeading.bias(cap, o, p) }).options.map(x => x.d.name)
      ];
    });
    assert.deepEqual(order[0], ['derrière, 6 km', 'en route, 9 km']);
    assert.deepEqual(order[1], ['en route, 9 km', 'derrière, 6 km']);

    // La fiche du lac : « 🎯 J'y vais » → destination, pastille, cap.
    await page.evaluate(() => selectSpot(0));
    await page.waitForSelector('#place .goal-btn', { state: 'attached' });
    assert.equal(await page.locator('#place .goal-btn').textContent(), '🎯 J’y vais');
    await page.evaluate(() => document.querySelector('#place .goal-btn').click());
    assert.equal(await page.evaluate(() => CharlyHeading.goal()?.spotId), 'goal');
    await page.waitForSelector('#place .goal-btn.done', { state: 'attached' });
    assert.match(await page.locator('#goalPill').innerText(), /^🎯 Vers Lac du Salagou · 40 km$/);
    assert.equal(await page.evaluate(() => CharlyHeading.current().label), '🎯 Vers Lac du Salagou');
    // La pastille : la voir, l'effacer.
    await page.click('#goalPill');
    await page.waitForFunction(() => $('goalInfo')?.open);
    assert.match(await page.locator('#goalInfo').innerText(), /vol d’oiseau/);
    await page.keyboard.press('Escape');
    // 📍 J'y suis sur ce spot : arrivé, la destination s'efface.
    await page.evaluate(() => Charly.toggleVisit('goal'));
    await page.waitForFunction(() => $('goalPill').hidden);
    assert.equal(await page.evaluate(() => CharlyHeading.goal()), null);
    // Arrivée par le GPS (< 1 km) : idem.
    await page.evaluate(() => {
      CharlyHeading.setGoal({ name: 'Plage', lat: 43.3, lon: 3.6 });
      CharlyHeading.record(43.303, 3.601);
    });
    assert.equal(await page.evaluate(() => CharlyHeading.goal()), null);
    assert.deepEqual(errors, []);
    console.log('✓ #229 J’y vais : classement à vol d’oiseau, Eau en route, pastille, arrivée');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
