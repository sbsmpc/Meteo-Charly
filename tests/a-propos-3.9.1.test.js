'use strict';
// 3.9.1 : « À propos » — version alignée sur le manifeste (partout), crédits complets avec licences,
// « Sur ce téléphone » (spots, véhicule, aires embarquées), liens, ouverture depuis ⓘ et depuis Plus.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

// Une seule vérité pour la version : le manifeste. L'app, package.json et le README doivent suivre.
const manifest = fs.readFileSync(path.resolve(__dirname, '../app/src/main/AndroidManifest.xml'), 'utf8');
const version = manifest.match(/android:versionName="([^"]+)"/)[1];
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert.ok(html.includes('À propos de Météo Charly ' + version + '<'), 'bouton du menu Plus');
assert.ok(html.includes('Version ' + version + ' ·'), 'en-tête de l’À propos');
for (const m of html.matchAll(/(?:Météo Charly|Version|version) (\d+\.\d+(?:\.\d+)?)\b/g))
  assert.equal(m[1], version, 'version affichée oubliée : « ' + m[0] + ' »');
const pkg = require('../package.json').version;
assert.ok(pkg === version || pkg === version + '.0', 'package.json ' + pkg + ' ≠ ' + version);
// Badge du README public (le dépôt privé a son propre README, sans badge).
const readme = fs.readFileSync(path.resolve(__dirname, '../README.md'), 'utf8');
if (/shields\.io\/badge\/version-/.test(readme))
  assert.ok(readme.includes('version-' + version + '-'), 'badge du README');

const BUNDLE = {
  version: 1,
  generated: '2026-12-17',
  rows: [
    ['N1', 43, 3, 0, 'Aire A', 0, ''],
    ['N2', 44, 4, 2, '', 1, '']
  ]
};

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 820 } }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.route('**/public-spots.json', r => r.fulfill({ json: BUNDLE }));
    await page.addInitScript(() => {
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-vehicle', JSON.stringify({ height: 2.9, weight: null }));
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.evaluate(() =>
      SPOTS.splice(
        0,
        SPOTS.length,
        { id: 'a', name: 'Plage', country: 'France', lat: 43, lon: 3 },
        { id: 'b', name: 'Col', country: 'France', lat: 44, lon: 4 },
        { id: 'c', name: 'Bruyant', country: 'France', lat: 45, lon: 5, avoid: true }
      )
    );

    // Depuis ⓘ (barre de recherche).
    await page.evaluate(() => $('info').click());
    assert.equal(await page.evaluate(() => $('about').open), true);
    await page.waitForFunction(() => /2 aires, parkings et vidanges embarqués/.test($('aboutLocal').textContent));
    const local = await page.$$eval('#aboutLocal li', els => els.map(e => e.textContent));
    assert.deepEqual(local, [
      '2 spots et 1 lieu à éviter',
      'Véhicule : 2,90 m',
      'Aucun trajet récent enregistré', // #26
      '2 aires, parkings et vidanges embarqués (OpenStreetMap du 17 décembre 2026)'
    ]);
    const credits = await page.textContent('.about-credits');
    for (const t of [
      'Open-Meteo',
      'CC BY 4.0',
      'OpenFreeMap',
      'OpenStreetMap',
      'ODbL 1.0',
      'Postpass',
      'Wikipédia',
      'CC BY-SA 4.0',
      'MapLibre'
    ])
      assert.ok(credits.includes(t), t);
    const links = await page.$$eval('#about a', els => els.map(a => a.href));
    assert.ok(
      links.every(h => h.startsWith('https://')),
      'liens https seulement (ouverts dans le navigateur)'
    );
    assert.ok(links.includes('https://github.com/sbsmpc/Meteo-Charly/blob/main/PRIVACY.md'));
    assert.equal(
      await page.locator('#about').evaluate(e => e.scrollWidth <= e.clientWidth + 1),
      true,
      'aucun débordement horizontal'
    );
    await page.click('#close');
    assert.equal(await page.evaluate(() => $('about').open), false);

    // #123 / #125 / #129 / #134 : Plus, cartes couleur (Mon véhicule, Aide, Réglages…) qui disent où on en est.
    await page.click('#menuOpen');
    assert.deepEqual(
      await page.$$eval('.menu-grid .menu-tile', els =>
        els.map(e => [e.id, e.querySelector('strong').textContent, e.querySelector('small').textContent])
      ),
      [
        ['vehicleOpen', 'Mon véhicule', '2,90 m'],
        ['travelOpen', 'Alertes & hors connexion', 'Bientôt disponible'], // #165 : en pause
        ['solarOpen', 'Mon solaire', 'Configurer mes panneaux'],
        ['helpOpen', 'Aide', 'Le mode d’emploi illustré'],
        ['settingsOpen', 'Réglages', 'Auto · Français']
      ]
    );
    // #165 : seule la tuile Alertes est inactive, et la toucher n'ouvre rien.
    assert.equal(await page.getAttribute('#travelOpen', 'aria-disabled'), 'true');
    assert.deepEqual(await page.$$eval('.menu-grid .menu-tile[aria-disabled]', els => els.map(e => e.id)), [
      'travelOpen'
    ]);
    await page.click('#travelOpen', { force: true });
    assert.equal(await page.evaluate(() => $('travelDialog').open || !$('menuDialog').open), false);
    assert.deepEqual(
      await page.$$eval('.menu-tile', els => els.map(e => e.querySelectorAll('svg').length)),
      [2, 2, 2, 2, 2],
      'icône dessinée et son reflet, plus d’emoji'
    );
    assert.equal(
      await page.locator('#menuDialog .compare-check, #menuDialog .theme-options').count(),
      0,
      'réglages hors du menu'
    );
    await page.click('#menuClose');

    // Depuis Plus, sans spot ni véhicule.
    await page.evaluate(() => {
      SPOTS.splice(0, SPOTS.length);
      $('vehicleHeight').value = '';
      $('vehicleHeight').dispatchEvent(new Event('change'));
      $('menuDialog').showModal();
    });
    await page.click('#menuAbout');
    assert.match(await page.textContent('#aboutLocal'), /Aucun spot pour l’instant/);
    assert.match(await page.textContent('#aboutLocal'), /Véhicule non renseigné/);
    // Retour Android : ferme l'À propos.
    assert.equal(await page.evaluate(() => window.charlyBack()), true);
    assert.equal(await page.evaluate(() => $('about').open), false);

    assert.deepEqual(errors, []);
    console.log('À propos : version alignée, crédits, sur ce téléphone, liens, retour OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
