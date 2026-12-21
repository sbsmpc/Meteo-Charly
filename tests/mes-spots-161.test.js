'use strict';
// #161 : « Mes spots » autour de moi : tri par distance numéroté, mini-carte, pastilles de tri et de filtre,
// menu ⋯ (import, export, partage, alertes, lieu à éviter, filtre carte), actions d'un spot derrière ⋮.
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
    const context = await browser.newContext({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.addInitScript(() => {
      localStorage.setItem('charly-alerts-preview', 'true'); // #165 : écran Alertes en pause dans l'app
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-welcome-done', 'true');
      localStorage.setItem('charly-loc-intro-done', 'true');
      // Centre de la carte : Sète. « Abeille » est la plus loin, « Zèbre » la plus proche.
      localStorage.setItem('charly-view', JSON.stringify({ c: [3.7, 43.4], z: 9 }));
      localStorage.setItem(
        'charly-spots-v1',
        JSON.stringify([
          { id: 'a', name: 'Abeille', country: 'France', lat: 44.2, lon: 3.7, category: 'Nature' },
          { id: 'm', name: 'Mouette', country: 'Espagne', lat: 43.6, lon: 3.7, category: 'Parking', favorite: true },
          { id: 'z', name: 'Zèbre', country: 'France', lat: 43.41, lon: 3.7, category: 'Nature' }
        ])
      );
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => typeof map !== 'undefined' && map.getStyle());
    await page.evaluate(() => $('manageSpots').click());
    await page.locator('#spotManager').waitFor();

    // Près de moi par défaut : du plus proche au plus loin, numérotés, distance en tête, sans groupes de pays.
    const names = () => page.locator('#spotList .spot-row strong').allTextContents();
    assert.deepEqual(await names(), ['1 · Zèbre', '2 · ★ Mouette', '3 · Abeille']);
    assert.equal(await page.locator('#spotList .spot-group').count(), 0);
    assert.match(await page.locator('#spotList .spot-row').first().locator('.spot-km').innerText(), /^1,1 km$/);
    assert.equal(await page.locator('#spotSortNear').getAttribute('aria-pressed'), 'true');

    // Mini-carte : toi + les spots numérotés ; un numéro met la ligne en évidence.
    assert.equal(await page.locator('#spotMiniMap').isVisible(), true);
    assert.deepEqual(await page.locator('#spotMiniMap .spots-pin').allTextContents(), ['1', '2', '3']);
    assert.equal(await page.locator('#spotMiniMap .spots-me').count(), 1);
    await page.locator('#spotMiniMap .spots-pin', { hasText: '3' }).click();
    await page.waitForFunction(() => document.querySelector('.spot-row[data-id="a"]').classList.contains('flash'));

    // A → Z : classement par pays puis par nom, plus de mini-carte ; le choix est retenu.
    await page.locator('#spotSortName').click();
    assert.deepEqual(
      await names(),
      ['Mouette', 'Abeille', 'Zèbre'].map((n, i) => (i ? n : '★ ' + n))
    );
    assert.deepEqual(await page.locator('#spotList .spot-group').allTextContents(), ['Espagne', 'France']);
    assert.equal(await page.locator('#spotMiniMap').isVisible(), false);
    await page.reload();
    await page.waitForFunction(() => typeof map !== 'undefined' && map.getStyle());
    await page.evaluate(() => $('manageSpots').click());
    await page.waitForFunction(() => $('spotSortName').getAttribute('aria-pressed') === 'true');
    assert.deepEqual(await names(), ['★ Mouette', 'Abeille', 'Zèbre']);
    await page.locator('#spotSortNear').click();
    assert.deepEqual(await names(), ['1 · Zèbre', '2 · ★ Mouette', '3 · Abeille']);

    // Pastille Favoris : filtre, pastille pressée, compteur de filtres actifs sur « Rechercher et filtrer ».
    await page.locator('#spotFavChip').click();
    assert.deepEqual(await names(), ['1 · ★ Mouette']);
    assert.equal(await page.locator('#spotFavChip').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#spotFilterCount').innerText(), '1');
    await page.locator('#spotFavChip').click();
    assert.equal(await page.locator('#spotFilterCount').innerText(), '');
    // Les filtres détaillés sont repliés.
    assert.equal(await page.locator('#spotSearch').isVisible(), false);
    await page.locator('#spotFilterBox summary').click();
    await page.locator('#spotSearch').fill('abe');
    assert.deepEqual(await names(), ['1 · Abeille']);
    assert.equal(await page.locator('#spotFilterCount').innerText(), '1');
    await page.locator('#spotSearch').fill('');

    // Menu ⋯ : les mêmes actions qu'avant, fermé par défaut, par un clic dehors ou après un choix.
    assert.equal(await page.locator('#spotMenu').isVisible(), false);
    await page.locator('#spotMore').click();
    assert.equal(await page.locator('#spotMore').getAttribute('aria-expanded'), 'true');
    for (const id of ['spotImport', 'spotExport', 'spotShare', 'spotTravel', 'spotAddAvoid', 'spotMapFilter'])
      assert.equal(await page.locator('#' + id).isVisible(), true, id);
    await page.locator('#spotCount').click();
    assert.equal(await page.locator('#spotMenu').isVisible(), false);
    await page.locator('#spotMore').click();
    await page.locator('#spotAddAvoid').click();
    assert.equal(await page.locator('#spotMenu').isVisible(), false);
    assert(await page.locator('#spotAvoid').isChecked());
    await page.locator('#spotEditor .spot-head button').last().click();
    await page.waitForFunction(() => !$('spotEditor').open);

    // ⋮ : actions du spot (★, GPS, ✎, ✕) repliées, ouvertes à la demande.
    const row = page.locator('#spotList .spot-row').first();
    assert.equal(await row.locator('.spot-row-actions').isVisible(), false);
    await row.locator('.spot-dots').click();
    assert.equal(await row.locator('.spot-dots').getAttribute('aria-expanded'), 'true');
    assert.equal(await row.locator('.spot-row-actions button').count(), 4);
    assert.equal(await row.locator('.spot-row-actions').isVisible(), true);
    await row.locator('.spot-dots').click();
    assert.equal(await row.locator('.spot-row-actions').isVisible(), false);

    // Météo de l'heure à droite, dès que la prévision du spot est en mémoire.
    await page.evaluate(() => fetchMany(SPOTS).catch(() => {}));
    await page.evaluate(() => $('spotClose').click());
    await page.waitForFunction(() => !$('spotManager').open);
    await page.evaluate(() => $('manageSpots').click());
    await page.waitForFunction(() => /°$/.test(document.querySelector('.spot-row .spot-wx')?.textContent || ''));

    // Fermer Mes spots referme aussi le menu ⋯.
    await page.locator('#spotMore').click();
    await page.locator('#spotClose').click();
    await page.waitForFunction(() => !$('spotManager').open);
    assert.equal(await page.locator('#spotMenu').isHidden(), true);

    assert.deepEqual(errors, []);
    console.log('Mes spots autour de moi (#161) : OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
