'use strict';
// 4.0 : une seule barre, quatre questions — Météo · Dormir · Eau · Bouger. La barre reste visible au-dessus
// des panneaux, l'onglet actif suit l'état réel (✕, retour Android), ☰ regroupe le reste, dernier onglet rouvert.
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
    // Après-midi fixe : de 21 h à 6 h, Bouger devient « Partir » (#93) et le test échouait le soir.
    const day = new Date();
    day.setHours(14, 0, 0, 0);
    await page.clock.setFixedTime(day);
    await mockNetwork(page);
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 9 }));
        localStorage.setItem('charly-reduce-motion', 'true');
        localStorage.setItem('charly-wx-intro-seen', 'true'); // #176 : accueil Météo déjà vu
        localStorage.setItem('charly-layer', JSON.stringify('discovery')); // ancien univers retiré
      }
    });
    const url = 'http://127.0.0.1:' + server.address().port;
    await page.goto(url);
    await page.waitForFunction(() => window.map && map.getStyle());

    const current = () => page.$eval('.bottom-nav [aria-current=page]', e => e.dataset.tab);
    const navVisible = () => page.locator('.bottom-nav').isVisible();

    // 4.6 : une barre de cinq boutons, Bouger au centre, ☰ devenu « Plus » ; plus d'univers ni de bouton flottant.
    assert.deepEqual(await page.$$eval('.bottom-nav button', els => els.map(e => e.innerText.trim())), [
      'Météo',
      'Dormir',
      'Bouger',
      'Eau',
      'Plus'
    ]);
    assert.equal(await page.evaluate(() => $('menuOpen').closest('.bottom-nav') !== null), true);
    // Bouger ressort : pastille plus grosse que les autres icônes, qui dépasse de la barre.
    const bubble = await page.$eval('.nav-move-bubble', e => e.getBoundingClientRect()),
      barTop = await page.$eval('.bottom-nav', e => e.getBoundingClientRect().top);
    assert.ok(bubble.height >= 60 && bubble.top < barTop, 'pastille Bouger au-dessus de la barre');
    // Une vraie boussole (cadran blanc, aiguille rouge ; phosphorescente le soir).
    assert.deepEqual(
      await page.$eval('.nav-compass', s => [
        s.querySelector('circle').getAttribute('fill'),
        s.querySelectorAll('.needle path').length
      ]),
      ['#fff', 2]
    );
    // Animations réduites (forcées ici) : l'aiguille ne tremble pas.
    await page.waitForTimeout(900);
    assert.equal(await page.evaluate(() => localStorage.getItem('charly-compass-day')), null);
    // Toucher Bouger : l'aiguille tourne (#122)… sauf animations réduites.
    assert.equal(
      await page.evaluate(() => {
        document.getElementById('compareOpen').dispatchEvent(new MouseEvent('click'));
        return document.querySelector('.nav-compass.spin') !== null;
      }),
      false
    );
    assert.deepEqual(
      await page.evaluate(() => {
        localStorage.setItem('charly-reduce-motion', 'false');
        document.body.classList.remove('reduce-motion');
        let buzz = 0;
        window.CharlyBridge = { ...(window.CharlyBridge || {}), haptic: () => buzz++ };
        document.getElementById('compareOpen').dispatchEvent(new MouseEvent('click'));
        const spin = [...document.querySelectorAll('.nav-compass.spin')].map(
          x => getComputedStyle(x.querySelector('.needle')).animationName
        );
        localStorage.setItem('charly-reduce-motion', 'true');
        document.body.classList.add('reduce-motion');
        return new Promise(r => setTimeout(() => r([spin, buzz > 3]), 300));
      }),
      [['compass-spin'], true]
    );
    if (await page.evaluate(() => $('compareDialog').open)) await page.locator('#compareClose').click();
    // Actif : seule l'icône se colore (soleil jaune), le bouton reste sans fond.
    const sun = await page.$eval('#exploreNav', b => [
      getComputedStyle(b.querySelector('svg circle')).fill,
      getComputedStyle(b).backgroundColor
    ]);
    assert.deepEqual(sun, ['rgb(255, 210, 63)', 'rgba(0, 0, 0, 0)']);
    // « Plus » s'allume tant que le menu est ouvert.
    await page.locator('#menuOpen').click();
    assert.equal(await page.getAttribute('#menuOpen', 'aria-expanded'), 'true');
    await page.evaluate(() => $('menuDialog').close());
    assert.equal(await page.getAttribute('#menuOpen', 'aria-expanded'), 'false');
    assert.equal(await page.locator('.map-modes').isVisible(), false);
    assert.equal(await page.locator('#sheetImmersive').isVisible(), false, 'feuille sans boutons de taille');
    assert.equal(await page.locator('#menuOpen').isVisible(), true);
    assert.equal(await page.evaluate(() => Charly.layerMode), 'weather', 'ancien univers Découvrir oublié');
    assert.equal(await current(), 'weather');

    // Calques : bouton sur la carte, six critères météo (#208 : Soleil et Solaire hors du menu) et « Sur la carte ».
    await page.locator('#layersFab').click();
    assert.deepEqual(await page.locator('.layer-dot > span').allInnerTexts(), [
      'Météo',
      'Temp.',
      'Pluie',
      'Vent',
      'Rafales',
      'Nuages'
    ]);
    assert.equal(await page.locator('.layer-switch').count(), 3);
    await page.locator('#layerClose').click();

    // Dormir : la recherche part toute seule, la barre reste là.
    await page.locator('#nightOpen').click();
    await page.waitForFunction(() => !$('nightPanel').hidden);
    assert.equal(await current(), 'night');
    assert.ok(await navVisible(), 'barre visible au-dessus du panneau de nuit');
    const panelBottom = await page.$eval('#nightPanel', e => e.getBoundingClientRect().bottom),
      navTop = await page.$eval('.bottom-nav', e => e.getBoundingClientRect().top);
    assert.ok(panelBottom <= navTop + 1, 'le panneau ne recouvre pas la barre');

    // Eau : ferme la nuit, ouvre « Où trouver de l'eau ? ».
    await page.locator('#waterTab').click();
    assert.equal(await page.evaluate(() => Charly.night.isOpen), false);
    assert.equal(await page.textContent('#moveTitle'), 'Où trouver de l’eau\u00a0?');
    assert.equal(await page.evaluate(() => Charly.move.want), 'water');
    assert.equal(await current(), 'water');
    assert.ok(await navVisible());
    assert.equal(await page.locator('#moveWant').isVisible(), false, 'l’envie est fixée par l’onglet');
    assert.equal(
      await page.locator('#moveWhen').isVisible(),
      false,
      'l’eau se cherche maintenant : pas de jour à choisir'
    );

    // Bouger : même panneau, meilleur temps.
    await page.locator('#compareOpen').click();
    assert.equal(await page.locator('#moveWhen').isVisible(), true, 'Bouger garde Aujourd’hui / Demain');
    assert.equal(await page.textContent('#moveTitle'), 'Je bouge ou je reste\u00a0?');
    assert.equal(await current(), 'move');
    // L'onglet est cliquable pendant que le panneau est ouvert (panneau non modal).
    await page.locator('#exploreNav').click();
    assert.equal(await page.evaluate(() => $('compareDialog').open), false);
    assert.equal(await current(), 'weather');

    // ✕ et retour Android ramènent sur Météo.
    await page.locator('#compareOpen').click();
    await page.locator('#compareClose').click();
    assert.equal(await current(), 'weather');
    await page.locator('#nightOpen').click();
    await page.waitForFunction(() => !$('nightPanel').hidden);
    // #27 : le retour réduit d'abord Dormir (on reste sur l'onglet), puis le ferme.
    assert.equal(await page.evaluate(() => charlyBack()), true);
    assert.equal(await current(), 'night');
    assert.equal(await page.evaluate(() => charlyBack()), true);
    assert.equal(await current(), 'weather');
    await page.locator('#waterTab').click();
    await page.keyboard.press('Escape');
    assert.equal(await current(), 'weather');

    // Météo, déjà actif : agrandit la carte, puis rouvre les prévisions.
    await page.locator('#exploreNav').click();
    assert.equal(await page.locator('body').getAttribute('data-sheet'), 'immersive');
    // #233 : en plein écran, la barre se fond en goutte Bouger ; sa bulle Météo rouvre les prévisions.
    assert.equal(await page.locator('.bottom-nav.tabs').isHidden(), true);
    await page.locator('#jellyFabMain').click();
    // (bulles encore en mouvement : un toucher direct)
    await page.evaluate(() => document.querySelector('.jfab-item[data-tab="weather"]').click());
    assert.equal(await page.locator('body').getAttribute('data-sheet'), 'compact');

    // ☰ : plus de Mes spots dans le menu (#129) ; la ★ de la recherche ouvre le gestionnaire,
    // et au retour la feuille reste visible.
    await page.locator('#menuOpen').click();
    assert.equal(await page.locator('#layerOpen').count(), 0, 'calques : seulement le bouton de la carte');
    assert.equal(await page.locator('#menuDialog #manageSpots').count(), 0);
    await page.locator('#menuClose').click();
    await page.locator('#manageSpots').click();
    assert.equal(await page.evaluate(() => $('spotManager').open), true);
    await page.evaluate(() => charlyBack());
    await page.locator('#menuOpen').click();
    await page.locator('#menuClose').click();
    assert.equal(
      await page.$eval('#sheet', e => getComputedStyle(e).visibility),
      'visible',
      '☰ ne masque pas la feuille'
    );

    // Dernier onglet rouvert au démarrage.
    await page.locator('#waterTab').click();
    assert.equal(await page.evaluate(() => store.get('charly-tab')), 'water');
    await page.reload();
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.waitForFunction(() => $('compareDialog').open, null, { timeout: 15000 });
    assert.equal(await current(), 'water');
    await page.locator('#exploreNav').click();
    assert.equal(await page.evaluate(() => store.get('charly-tab')), 'weather');

    // 4.0.4 : sur un téléphone de 360 px, ☰ reste entièrement à l'écran.
    await page.setViewportSize({ width: 360, height: 640 });
    const menuRight = await page.evaluate(() => $('menuOpen').getBoundingClientRect().right);
    assert.ok(menuRight <= 360 - 4, '☰ dans l’écran à 360 px : ' + menuRight);
    assert.deepEqual(errors, []);
    console.log('Onglets 4.0 : barre unique, Dormir, Eau, Bouger, ☰, retour et dernier onglet OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
