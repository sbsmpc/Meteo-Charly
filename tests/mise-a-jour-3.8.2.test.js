'use strict';
// 3.8.2 : la version publique installée PAR-DESSUS une version avec spots (même identifiant, même clé de
// signature) garde les spots enregistrés sur le téléphone. destinations.js ne sert qu'au tout premier
// lancement : vide dans la version publique, il ne doit ni effacer la liste ni rouvrir l'écran de bienvenue.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

const SAVED = [
  {
    id: 'a',
    name: 'Calanque tranquille',
    country: 'France',
    lat: 43.1,
    lon: 3.1,
    category: 'Parking',
    favorite: true,
    lists: ['Été']
  },
  { id: 'b', name: 'Parking bruyant', country: 'Espagne', lat: 42.3, lon: 3.2, avoid: true },
  { id: 'c', name: 'Ajouté à la main', country: 'France', lat: 44, lon: 2, description: 'Vue sur le lac' }
];

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 820 } }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.route('**/destinations.js', r =>
      r.fulfill({ contentType: 'text/javascript', body: '// Version publique\nconst destinations = [];' })
    );
    // État laissé par la version avec spots : la liste vit dans le stockage de l'app, pas dans l'APK.
    await page.addInitScript(saved => {
      if (sessionStorage.getItem('installed')) return;
      sessionStorage.setItem('installed', '1');
      localStorage.setItem('charly-spots-v1', JSON.stringify(saved));
      localStorage.setItem('charly-seed-categories-v1', '1');
    }, SAVED);
    for (const step of ['mise à jour', 'relance']) {
      if (step === 'relance') await page.reload();
      else await page.goto('http://127.0.0.1:' + server.address().port);
      await page.waitForFunction(() => window.map && typeof SPOTS === 'object');
      await page.waitForTimeout(500);
      const s = await page.evaluate(() => SPOTS.map(d => ({ ...d })));
      assert.deepEqual(
        s.map(d => d.name),
        SAVED.map(d => d.name),
        step + ' : spots conservés'
      );
      assert.equal(s[0].favorite, true, step + ' : favori conservé');
      assert.deepEqual(s[0].lists, ['Été'], step + ' : liste conservée');
      assert.equal(s[0].category, 'Parking', step + ' : catégorie conservée');
      assert.equal(s[1].avoid, true, step + ' : lieu à éviter conservé');
      assert.equal(s[2].description, 'Vue sur le lac', step + ' : description conservée');
      assert.equal(
        await page.evaluate(() => !!document.getElementById('welcome')?.open),
        false,
        step + ' : pas de bienvenue'
      );
    }
    assert.deepEqual(errors, []);
    console.log('Mise à jour par-dessus une version avec spots : spots, favoris, listes et catégories conservés OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
