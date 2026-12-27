'use strict';
// #233 : plus de barre. La goutte Bouger seule en bas à droite ; un toucher sort Météo, Dormir, Eau et Plus ;
// retoucher ou maintenir : Bouger. Le panneau du bas est une card à côté de la goutte. Option « Bouton à gauche ».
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
    const poll = { polling: 100 };

    // Pas de barre ; la goutte en bas à droite, la card à sa gauche, la pastille ☀️ (Météo actif).
    assert.equal(await page.locator('.bottom-nav.tabs').isHidden(), true);
    const box = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect();
      return { fab: r('#jellyFab'), sheet: r('.sheet'), badge: document.querySelector('.jfab-badge').textContent };
    });
    assert.ok(box.fab.right > 360 && box.fab.bottom > 800, 'goutte en bas à droite');
    assert.ok(box.sheet.right <= box.fab.left, 'la card laisse la place à la goutte');
    assert.equal(box.badge, '☀️');
    // La pastille suit le calque (retour du test) : Rafales 💨, Pluie 🌧️, puis Météo ☀️.
    for (const [layer, icon] of [
      ['gust', '💨'],
      ['rain', '🌧️'],
      ['weather', '☀️']
    ]) {
      await page.evaluate(l => Charly.chooseLayer(l), layer);
      await page.waitForFunction(i => document.querySelector('.jfab-badge').textContent === i, icon, { polling: 100 });
    }

    // Un toucher : les 4 bulles, dans l'ordre.
    await page.locator('#jellyFabMain').click();
    assert.equal(await page.evaluate(() => Charly.jellyFab.open), true);
    assert.deepEqual(
      await page.evaluate(() => [...document.querySelectorAll('.jfab-item span')].map(b => b.textContent)),
      ['Météo', 'Dormir', 'Eau', 'Plus']
    );
    // Dormir : la première fois, comme le premier toucher (la recherche de nuit part), pastille 🌙.
    await page.evaluate(() => document.querySelector('.jfab-item[data-tab="night"]').click());
    await page.waitForFunction(() => document.body.dataset.tab === 'night', null, poll);
    assert.equal(await page.evaluate(() => Charly.jellyFab.open), false);
    assert.equal(await page.locator('.jfab-badge').textContent(), '🌙');
    assert.equal(await page.locator('#jellyFab').isVisible(), true, 'la goutte reste sur Dormir');
    // Retoucher la goutte, bulles ouvertes : Bouger, avec son accueil du premier toucher.
    await page.locator('#jellyFabMain').click();
    await page.locator('#jellyFabMain').click();
    await page.waitForFunction(() => document.body.dataset.tab === 'move', null, poll);
    await page.waitForFunction(() => !$('moveIntro').hidden, null, poll);
    assert.equal(await page.locator('.jfab-badge').isHidden(), true);
    await page.evaluate(() => $('moveIntroGo').click());
    // Eau puis Plus.
    await page.locator('#jellyFabMain').click();
    await page.evaluate(() => document.querySelector('.jfab-item[data-tab="water"]').click());
    await page.waitForFunction(() => document.body.dataset.tab === 'water', null, poll);
    await page.locator('#jellyFabMain').click();
    await page.evaluate(() => document.querySelector('.jfab-item[data-tab="more"]').click());
    await page.waitForFunction(() => $('menuDialog').open, null, poll);
    await page.keyboard.press('Escape');
    // Toucher ailleurs : les bulles rentrent.
    await page.locator('#jellyFabMain').click();
    await page.mouse.click(120, 300);
    assert.equal(await page.evaluate(() => Charly.jellyFab.open), false);
    // Retour sur Météo, puis maintenir la goutte : Bouger directement, sans les bulles.
    await page.locator('#jellyFabMain').click();
    await page.evaluate(() => document.querySelector('.jfab-item[data-tab="weather"]').click());
    await page.waitForFunction(() => document.body.dataset.tab === 'weather', null, poll);
    await page.clock.install({ time: now });
    const fab = await page.locator('#jellyFabMain').boundingBox();
    await page.mouse.move(fab.x + fab.width / 2, fab.y + fab.height / 2);
    await page.mouse.down();
    await page.clock.runFor(500);
    await page.mouse.up();
    await page.waitForFunction(() => document.body.dataset.tab === 'move', null, poll);
    assert.equal(await page.evaluate(() => Charly.jellyFab.open), false, 'le maintien n’ouvre pas les bulles');

    // Réglages › Bouton à gauche : la goutte passe à gauche, la card à droite ; gardé au redémarrage.
    await page.evaluate(() => $('settingsOpen').click());
    assert.equal(await page.locator('[data-i18n="settings.fabLeft"]').innerText(), 'Bouton à gauche');
    assert.match(
      await page.locator('[data-i18n="settings.fabLeft.note"]').innerText(),
      /^Cette option place le bouton en bas à gauche/
    );
    await page.locator('#fabLeft').check();
    await page.evaluate(() => {
      $('settingsDialog').close();
      Charly.move.close(); // rouvrir sur Météo : la card du bas est visible
    });
    await page.waitForFunction(() => document.body.dataset.tab === 'weather', null, poll);
    await page.reload();
    await page.waitForFunction(() => window.map && map.loaded());
    await page.waitForFunction(() => document.querySelector('.sheet').getBoundingClientRect().width > 0, null, poll);
    const left = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect();
      return { fab: r('#jellyFab'), sheet: r('.sheet'), on: document.body.classList.contains('fab-left') };
    });
    assert.equal(left.on, true);
    assert.ok(left.fab.left < 30, 'goutte en bas à gauche');
    assert.ok(left.sheet.left >= left.fab.right, 'la card passe à droite');
    assert.equal(await page.evaluate(() => $('fabLeft').checked), true);
    assert.deepEqual(errors, []);
    console.log('✓ #233 goutte Bouger seule : bulles, retoucher ou maintenir = Bouger, card, bouton à gauche');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
