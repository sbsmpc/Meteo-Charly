'use strict';
// Accompagner un nouvel utilisateur :
// #221 « ＋ Spot » sous le titre de Ma position, même panneau réduit ;
// #220 accueil de « Je dois partir » à la première utilisation (revu avec ?) ;
// #222 au deuxième lancement, une fois : « Ton carnet de route » (avec spots) ou « Pourquoi ajouter un spot ? ».
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  const url = 'http://127.0.0.1:' + server.address().port;
  let failed = false;
  const context = async init => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      geolocation: { latitude: 43.4, longitude: 3.65 },
      permissions: ['geolocation'],
      timezoneId: 'Europe/Paris'
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', e => page.errors.push(e.message));
    // En journée, quelle que soit l'heure de la CI (la nuit, Bouger part droit au départ de nuit).
    const day = new Date('2026-07-14T10:00:00+02:00');
    await page.clock.setFixedTime(day);
    await mockNetwork(page, { offset: 7200, now: day });
    await page.addInitScript(init => {
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-loc-intro-done', 'true');
      // Installation neuve : aucun spot (la première fois seulement).
      if (!localStorage.getItem('charly-launches')) localStorage.setItem('charly-spots-v1', '[]');
      for (const [k, v] of Object.entries(init || {})) localStorage.setItem(k, v);
    }, init);
    return { ctx, page };
  };
  const load = async page => {
    await page.goto(url);
    await page.waitForFunction(() => window.map && map.loaded());
  };
  try {
    /* ---------- #222 : installation neuve ---------- */
    let { ctx, page } = await context();
    await load(page);
    await page.waitForTimeout(2000);
    assert.equal(await page.evaluate(() => !!$('secondIntro')), false, 'pas au premier lancement');
    await page.evaluate(() => $('welcomeExplore').click());

    /* ---------- #221 : Ma position ---------- */
    await page.click('#locate');
    await page.waitForSelector('#place .here-add');
    assert.equal(await page.locator('#place .here-add .visit-btn').innerText(), '＋ Spot');
    await page.evaluate(() => (document.body.dataset.sheet = 'compact'));
    assert.equal(await page.locator('#place .here-add').isVisible(), true, 'visible panneau réduit');
    await page.locator('#place .here-add .visit-btn').click();
    await page.waitForFunction(() => $('spotEditor').open);
    const at = await page.evaluate(() => [+$('spotLat').value, +$('spotLon').value]);
    assert.ok(Math.abs(at[0] - 43.4) < 1e-3 && Math.abs(at[1] - 3.65) < 1e-3, 'à ta position : ' + at);
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      for (const d of document.querySelectorAll('dialog[open]')) d.close();
      closePlace?.();
    });

    /* ---------- #220 : Je dois partir ---------- */
    await page.evaluate(() => $('compareOpen').click());
    await page.evaluate(() => $('moveIntroGo').click());
    await page.waitForSelector('.move-force', { timeout: 60000 });
    await page.click('.move-force');
    await page.waitForFunction(() => !$('forceIntro').hidden);
    assert.match(await page.locator('#forceIntroTitle').innerText(), /Tu pars quoi qu’il arrive/);
    assert.equal(await page.locator('#moveVerdict').isVisible(), false, 'l’accueil seul');
    await page.click('#forceIntroGo');
    await page.waitForFunction(() => $('moveVerdict').dataset.verdict === 'forced', null, { timeout: 60000 });
    assert.equal(await page.evaluate(() => store.get('charly-force-intro-seen')), true);
    // Le bouton ? le remontre pendant « Je dois partir ».
    await page.evaluate(() => $('moveHelp').click());
    assert.equal(await page.locator('#forceIntro').isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#forceIntro').isVisible(), false);
    // Retour au verdict, puis « Je dois partir » à nouveau : plus d'accueil.
    await page.evaluate(() => [...document.querySelectorAll('.move-force')].find(b => b.offsetParent)?.click());
    await page.waitForFunction(() => $('moveVerdict').dataset.verdict !== 'forced');
    await page.waitForSelector('.move-force');
    await page.click('.move-force');
    await page.waitForFunction(() => $('moveVerdict').dataset.verdict === 'forced', null, { timeout: 60000 });
    assert.equal(await page.locator('#forceIntro').isVisible(), false);
    await page.evaluate(() => Charly.move.close());

    /* ---------- #222 : deuxième lancement, sans spot ---------- */
    await load(page);
    await page.waitForFunction(() => $('secondIntro')?.open, null, { timeout: 8000 });
    assert.equal(await page.evaluate(() => $('secondIntro').dataset.variant), 'none');
    assert.match(await page.locator('#secondIntroTitle').innerText(), /Garde tes coins préférés/);
    assert.deepEqual(await page.$$eval('#secondIntro .welcome-actions button', b => b.map(x => x.textContent)), [
      '📍 Ajouter mon premier spot',
      '📂 Importer un fichier GPX',
      'Plus tard'
    ]);
    await page.locator('#secondIntro .welcome-later').click();
    assert.equal(await page.evaluate(() => store.get('charly-second-intro-seen')), true);
    // Troisième lancement : plus rien.
    await load(page);
    await page.waitForTimeout(2500);
    assert.equal(await page.evaluate(() => !!$('secondIntro')), false);
    assert.deepEqual(page.errors, []);
    await ctx.close();

    /* ---------- #222 : deuxième lancement, avec un spot ---------- */
    ({ ctx, page } = await context());
    await load(page);
    await page.evaluate(() => {
      $('welcomeExplore').click();
      SpotData.save([SpotData.normalize({ name: 'Crique abritée', lat: 43.3, lon: 3.5 }, 'c1')]);
    });
    await load(page);
    await page.waitForFunction(() => $('secondIntro')?.open, null, { timeout: 8000 });
    assert.equal(await page.evaluate(() => $('secondIntro').dataset.variant), 'spots');
    assert.match(await page.locator('#secondIntroTitle').innerText(), /Dis-le à Charly/);
    await page.locator('#secondIntro .primary').click();
    await page.waitForFunction(() => document.getElementById('spotManager')?.open);
    await page.waitForFunction(() => $('spotSortVisits').getAttribute('aria-pressed') === 'true');
    assert.deepEqual(page.errors, []);
    await ctx.close();

    /* ---------- #222 : utilisateur déjà installé (avant le compteur) : jamais ---------- */
    ({ ctx, page } = await context({ 'charly-welcome-done': 'true' }));
    await load(page);
    await load(page);
    await page.waitForTimeout(2500);
    assert.equal(await page.evaluate(() => !!$('secondIntro')), false);
    await ctx.close();

    /* ---------- #225 : départ de nuit, première fois ---------- */
    {
      const night = new Date('2026-07-14T03:00:00+02:00');
      const nctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Paris' });
      const np = await nctx.newPage(),
        nerr = [];
      np.on('pageerror', e => nerr.push(e.message));
      await np.clock.setFixedTime(night);
      await mockNetwork(np, { offset: 7200, now: night });
      await np.addInitScript(() => {
        for (const k of ['charly-reduce-motion', 'charly-loc-intro-done', 'charly-welcome-done'])
          localStorage.setItem(k, 'true');
      });
      await load(np);
      await np.evaluate(() => $('compareOpen').click());
      await np.waitForFunction(() => !$('nightIntro').hidden);
      assert.match(await np.locator('#nightIntroTitle').innerText(), /Délogé en pleine nuit/);
      assert.equal(await np.locator('#moveIntro').isVisible(), false, 'pas l’accueil du jour');
      assert.equal(await np.locator('#forceIntro').isVisible(), false);
      // Le calcul tourne derrière : « Voir les lieux » montre déjà le résultat.
      await np.waitForFunction(() => $('moveVerdict').dataset.verdict === 'night', null, { timeout: 20000 });
      await np.click('#nightIntroGo');
      assert.equal(await np.locator('#moveVerdict').isVisible(), true);
      assert.equal(await np.evaluate(() => store.get('charly-night-intro-seen')), true);
      // Le bouton ? le remontre ; puis plus d'accueil à la réouverture.
      await np.evaluate(() => $('moveHelp').click());
      assert.equal(await np.locator('#nightIntro').isVisible(), true);
      await np.keyboard.press('Escape');
      await np.evaluate(() => Charly.move.close());
      await np.evaluate(() => $('compareOpen').click());
      await np.waitForFunction(() => $('moveVerdict').dataset.verdict === 'night', null, { timeout: 20000 });
      assert.equal(await np.locator('#nightIntro').isVisible(), false);
      assert.deepEqual(nerr, []);
      await nctx.close();
    }
    console.log(
      'Nouvel utilisateur (#220, #221, #222, #225) : Ma position + Spot, accueils Je dois partir et nuit, 2e lancement OK'
    );
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exit(failed ? 1 : 0);
  }
})();
