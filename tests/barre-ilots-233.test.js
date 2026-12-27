'use strict';
// #233 : barre en îlots flottants translucides, dock contextuel, glisser gauche/droite pour changer d'onglet.
// Le premier glissé vers Bouger fait comme le premier toucher : l'accueil de Bouger s'affiche.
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
    const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        timezoneId: 'Europe/Paris',
        hasTouch: true
      }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const now = new Date('2026-07-14T10:00:00+02:00'); // de jour : Bouger, pas « Partir »
    await page.clock.setFixedTime(now);
    await mockNetwork(page, { offset: 7200, now, intro: true });
    await page.addInitScript(() => {
      for (const k of [
        'charly-welcome-done',
        'charly-loc-intro-done',
        'charly-wx-intro-seen',
        'charly-reduce-motion',
        'charly-second-intro-seen',
        'charly-night-intro-seen'
      ])
        localStorage.setItem(k, 'true');
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.loaded());

    // Îlots : la barre est transparente, l'îlot est flouté ; le dock de Météo a ses deux raccourcis.
    const look = await page.evaluate(() => {
      const bar = document.querySelector('.bottom-nav.tabs'),
        before = getComputedStyle(bar, '::before');
      return {
        bg: getComputedStyle(bar).backgroundColor,
        blur: before.backdropFilter || before.webkitBackdropFilter,
        radius: before.borderRadius,
        dock: [...document.querySelectorAll('#contextDockActions button')].map(b => b.textContent),
        hasDock: document.body.classList.contains('has-dock')
      };
    });
    assert.equal(look.bg, 'rgba(0, 0, 0, 0)');
    assert.match(look.blur, /blur\(18px\)/);
    assert.equal(look.radius, '24px');
    assert.deepEqual(look.dock, []);
    assert.equal(look.hasDock, false, 'sans destination, pas de dock');

    // Glisser vers la gauche sur la barre : Météo → Dormir ; le clic qui suit n'ouvre pas Météo.
    const swipe = async (from, to) => {
      const bar = await page.locator('.bottom-nav.tabs').boundingBox(),
        y = bar.y + bar.height / 2;
      await page.mouse.move(from, y);
      await page.mouse.down();
      await page.mouse.move((from + to) / 2, y, { steps: 3 });
      await page.mouse.move(to, y, { steps: 3 });
      await page.mouse.up();
    };
    await swipe(120, 40);
    await page.waitForFunction(() => document.body.dataset.tab === 'night', null, { polling: 100 });
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => document.body.dataset.tab), 'night');
    // Dormir : pas de raccourci, le dock disparaît (pas de destination).
    assert.equal(await page.locator('#contextDock').isHidden(), true);
    // Encore à gauche : Bouger, avec son accueil comme au premier toucher.
    await swipe(200, 100);
    await page.waitForFunction(() => document.body.dataset.tab === 'move', null, { polling: 100 });
    await page.waitForFunction(() => !$('moveIntro').hidden, null, { polling: 100 });
    // Vers la droite : retour à Dormir. Un petit glissé (< 45 px) ne change rien.
    await page.evaluate(() => $('moveIntroGo')?.click());
    await swipe(100, 220);
    await page.waitForFunction(() => document.body.dataset.tab === 'night', null, { polling: 100 });
    await swipe(150, 125); // sur Dormir : un simple toucher
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => document.body.dataset.tab), 'night');
    // « Plus » n'est pas un onglet : on ne glisse pas au-delà d'Eau.
    assert.equal(await page.evaluate(() => Charly.swipeTab(-60) && Charly.swipeTab(-60)), true);
    await page.waitForFunction(() => document.body.dataset.tab === 'water', null, { polling: 100 });
    assert.equal(await page.evaluate(() => Charly.swipeTab(-60)), false);
    assert.equal(await page.evaluate(() => $('menuDialog').open), false);
    // La destination s'affiche dans le dock, sur tous les onglets.
    await page.evaluate(() => CharlyHeading.setGoal({ name: 'Lac du Salagou', lat: 43.65, lon: 3.38 }));
    await page.waitForFunction(() => !$('contextDock').hidden && !$('goalPill').hidden, null, { polling: 100 });
    assert.equal(await page.evaluate(() => $('goalPill').parentElement.id), 'contextDock');
    await page.evaluate(() => $('exploreNav').click());
    await page.waitForFunction(() => document.body.dataset.tab === 'weather', null, { polling: 100 });
    if ((await page.evaluate(() => document.body.dataset.sheet)) === 'immersive')
      await page.evaluate(() => $('exploreNav').click());
    // Le dock ne chevauche ni la barre ni le panneau du bas.
    const boxes = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect();
      return { dock: r('#contextDock'), bar: r('.bottom-nav.tabs'), sheet: r('.sheet') };
    });
    assert.ok(boxes.dock.bottom <= boxes.bar.top, 'dock au-dessus de la barre');
    assert.ok(boxes.sheet.bottom <= boxes.dock.top + 1, 'panneau au-dessus du dock');
    // Carte plein écran : la barre fond en goutte Bouger ; un toucher sort les bulles, la goutte reste Bouger.
    await page.evaluate(() => CharlyHeading.clearGoal());
    await page.evaluate(() => $('exploreNav').click());
    await page.waitForFunction(() => document.body.dataset.tab === 'weather', null, { polling: 100 });
    if ((await page.evaluate(() => document.body.dataset.sheet)) !== 'immersive')
      await page.evaluate(() => $('exploreNav').click());
    await page.waitForFunction(() => !$('jellyFab').hidden, null, { polling: 100 });
    assert.equal(await page.locator('.bottom-nav.tabs').isHidden(), true);
    await page.evaluate(() => $('jellyFabMain').click());
    assert.equal(await page.evaluate(() => Charly.jellyFab.open), true);
    assert.deepEqual(
      await page.evaluate(() => [...document.querySelectorAll('.jfab-item span')].map(b => b.textContent)),
      ['Météo', 'Dormir', 'Eau', 'Plus']
    );
    // Une bulle : Dormir s'ouvre, la goutte disparaît (on n'est plus en plein écran sur Météo).
    await page.evaluate(() => document.querySelector('.jfab-item[data-tab="night"]').click());
    await page.waitForFunction(() => document.body.dataset.tab === 'night' && $('jellyFab').hidden, null, {
      polling: 100
    });
    // Retour au plein écran, goutte ouverte puis retouchée : Bouger.
    await page.evaluate(() => $('exploreNav').click());
    await page.waitForFunction(() => document.body.dataset.tab === 'weather', null, { polling: 100 });
    if ((await page.evaluate(() => document.body.dataset.sheet)) !== 'immersive')
      await page.evaluate(() => $('exploreNav').click());
    await page.waitForFunction(() => !$('jellyFab').hidden, null, { polling: 100 });
    await page.evaluate(() => {
      $('jellyFabMain').click();
      $('jellyFabMain').click();
    });
    await page.waitForFunction(() => document.body.dataset.tab === 'move', null, { polling: 100 });
    assert.deepEqual(errors, []);
    console.log(
      '✓ #233 îlots flottants, dock contextuel, glisser pour changer d’onglet (premier glissé = premier toucher)'
    );
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
