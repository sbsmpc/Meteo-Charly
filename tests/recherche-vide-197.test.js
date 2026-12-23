'use strict';
// #197 : champ de recherche vide touché sur une installation neuve. Avant : seul « Mon spot · 1 » apparaissait.
// Maintenant : une ligne d'aide, les 3 spots les plus proches quand il n'y a ni favori ni récent (hors lieux à
// éviter), « Voir mes N spots » ; sans aucun spot, « Ajouter mon premier spot » ouvre l'éditeur.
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
    await mockNetwork(page);
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3, 43], z: 9 }));
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-welcome-done', 'true');
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    const quick = () => page.$$eval('#results > *', els => els.map(e => e.innerText.replace(/\s*\n\s*/g, ' | ')));
    const touch = async () => {
      await page.evaluate(() => {
        hideResults();
        $('query').blur();
      });
      await page.locator('#query').click();
      await page.waitForFunction(() => !$('results').hidden);
    };

    // 1. Un seul spot, ni favori ni récent : aide, le plus proche, « Voir mon spot ».
    await page.evaluate(() => {
      SPOTS.splice(0, SPOTS.length, { id: 'a', name: 'Plage', country: 'France', lat: 43, lon: 3.1 });
      localStorage.removeItem('charly-recent-spots');
      map.jumpTo({ center: [3, 43] });
    });
    await touch();
    assert.deepEqual(await quick(), [
      'Tape une ville, une adresse, un nom de spot ou des coordonnées GPS.',
      'LES PLUS PROCHES',
      '◆ | Plage | France · 8 km',
      'Voir mon spot | ›'
    ]);

    // 2. Cinq spots dont un à éviter : les 3 plus proches, sans le lieu à éviter.
    await page.evaluate(() => {
      SPOTS.splice(
        0,
        SPOTS.length,
        { id: 'a', name: 'Loin', country: 'France', lat: 43, lon: 3.9 },
        { id: 'b', name: 'Proche', country: 'France', lat: 43, lon: 3.05 },
        { id: 'c', name: 'Bruyant', country: 'France', lat: 43, lon: 3.01, avoid: true },
        { id: 'd', name: 'Moyen', country: 'France', lat: 43, lon: 3.3 },
        { id: 'e', name: 'Milieu', country: 'France', lat: 43, lon: 3.5 }
      );
    });
    await touch();
    assert.deepEqual((await quick()).slice(1), [
      'LES PLUS PROCHES',
      '◆ | Proche | France · 4 km',
      '◆ | Moyen | France · 24 km',
      '◆ | Milieu | France · 41 km',
      'Voir mes 5 spots | ›'
    ]);
    // Un toucher ouvre la fiche du spot.
    await page.locator('#results button', { hasText: 'Proche' }).click();
    await page.waitForFunction(() => selected && selected.spotId === 'b');
    await page.evaluate(() => closePlace());

    // 3. Avec un récent, la section « les plus proches » laisse la place.
    await touch();
    const withRecent = await quick();
    assert.equal(withRecent[1], 'VUS RÉCEMMENT');
    assert.ok(!withRecent.includes('LES PLUS PROCHES'));

    // 4. Aucun spot : aide et « Ajouter mon premier spot », qui ouvre l'éditeur.
    await page.evaluate(() => SPOTS.splice(0, SPOTS.length));
    await touch();
    assert.deepEqual(await quick(), [
      'Tape une ville, une adresse, un nom de spot ou des coordonnées GPS.',
      '📍 Ajouter mon premier spot | ›'
    ]);
    await page.locator('#results .r-add').click();
    await page.waitForFunction(() => $('spotEditor')?.open);
    assert.equal(await page.locator('#results').isHidden(), true);

    assert.deepEqual(errors, []);
    console.log('Recherche, champ vide (#197) : aide, les plus proches, Voir mes spots, premier spot OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
