'use strict';
// 4.8.3 : clavier fermé par le bouton retour d'Android (le champ garde le focus) → la barre du bas revient ;
// spot enregistré sans nom ni coordonnées → message visible (la WebView n'affiche pas les bulles « required »).
// #142 : écran en trois étapes, pastilles de catégorie, options au clavier, messages par oubli.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');
(async () => {
  const server = await serve(root);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    args: launchArgs
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => typeof SPOTS === 'object' && SPOTS.length > 0);
    const nav = () => page.evaluate(() => getComputedStyle(document.querySelector('.bottom-nav')).visibility);

    /* ---------- Clavier ---------- */
    // Focus rendu au champ sans clavier (fermeture de Mes spots sur Android) : barre et panneaux restent.
    await page.locator('#query').focus();
    assert.equal(await nav(), 'visible');
    await page.setViewportSize({ width: 390, height: 480 }); // clavier ouvert (adjustResize)
    await page.waitForTimeout(250); // un événement resize par étape, comme l'animation du clavier
    assert.equal(await nav(), 'hidden');
    await page.setViewportSize({ width: 390, height: 800 }); // clavier fermé, focus resté sur le champ
    await page.waitForFunction(() => document.activeElement?.id !== 'query');
    assert.equal(await nav(), 'visible');
    assert.equal(await page.locator('#results').isVisible(), false);

    /* ---------- Formulaire vide (#142 : un message par oubli, dans l'ordre de l'écran) ---------- */
    await page.locator('#manageSpots').click();
    await page.locator('#spotAdd').click();
    assert.equal(await page.locator('#spotWhereMain').innerText(), 'Pas encore placé');
    assert.equal(await page.locator('#spotCoordsBox').evaluate(d => d.open), false);
    await page.locator('#spotForm button[type=submit]').click();
    assert.match(await page.locator('#spotError').innerText(), /^Place le spot : .* Donne un nom à ce spot\.$/);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'spotGPS');
    assert.equal(await page.locator('#spotWhere').evaluate(e => e.classList.contains('bad')), true);
    assert.equal(await page.locator('#spotName').getAttribute('aria-invalid'), 'true');
    await page.locator('#spotName').fill('Test');
    assert.equal(await page.locator('#spotName').getAttribute('aria-invalid'), null, 'corrigé : plus rouge');
    assert.equal(await page.locator('#spotError').innerText(), '');

    /* Coordonnées hors limites : la saisie se déplie, curseur sur la latitude. */
    await page.locator('#spotCoordsBox summary').click();
    await page.locator('#spotLat').fill('142.1');
    await page.locator('#spotLon').fill('2.1');
    assert.match(await page.locator('#spotWhereSub').innerText(), /Coordonnées saisies/);
    await page.locator('#spotCoordsBox summary').click(); // replié avant l'envoi
    await page.locator('#spotForm button[type=submit]').click();
    assert.match(await page.locator('#spotError').innerText(), /^Coordonnées hors limites/);
    assert.equal(await page.locator('#spotCoordsBox').evaluate(d => d.open), true);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'spotLat');
    assert.equal(await page.locator('#spotLat').getAttribute('aria-invalid'), 'true');
    await page.locator('#spotLat').fill('42.1');

    /* Catégorie en pastilles, options au clavier. */
    await page.locator('.add-chip', { hasText: 'Parking' }).click();
    assert.equal(await page.locator('#spotCategory').inputValue(), 'Parking');
    assert.equal(await page.locator('.add-chip', { hasText: 'Parking' }).getAttribute('aria-pressed'), 'true');
    await page.locator('.add-chip', { hasText: 'Parking' }).click();
    assert.equal(await page.locator('#spotCategory').inputValue(), '', 'retouchée : désélectionnée');
    await page.locator('.add-chip', { hasText: 'Nature' }).click();
    await page.locator('#spotFavorite').focus();
    await page.keyboard.press('Space');
    assert.equal(await page.locator('#spotFavorite').isChecked(), true);
    assert.equal(
      await page.locator('label.tog-fav').evaluate(e => getComputedStyle(e).backgroundImage.includes('gradient')),
      true
    );
    await page.locator('#spotForm button[type=submit]').click();
    await page.waitForFunction(() => !document.getElementById('spotEditor')?.open);
    assert.deepEqual(
      await page.evaluate(() => SPOTS.filter(s => s.name === 'Test').map(s => [s.category, s.favorite, s.lat])),
      [['Nature', true, 42.1]]
    );
    assert.deepEqual(errors, []);
    console.log('OK clavier et formulaire 4.8.3');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
