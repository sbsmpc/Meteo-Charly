'use strict';
// Audit 5.0 : « À propos » traduit avec un numéro de version à deux chiffres (5.0). Depuis la 4.9, la recherche
// attendait trois chiffres (4.8.7) : le menu et la fiche restaient en français dans toutes les langues.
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
    const version = require('node:fs')
      .readFileSync(path.join(root, '../AndroidManifest.xml'), 'utf8')
      .match(/versionName="([^"]+)"/)[1];
    for (const [lang, menu, about] of [
      ['en', 'ⓘ About Météo Charly ', 'Version {v} · free software (MIT)'],
      ['fr', 'ⓘ À propos de Météo Charly ', 'Version {v} · logiciel libre (MIT)']
    ]) {
      const page = await browser.newPage();
      await mockNetwork(page, { lang });
      await page.goto('http://127.0.0.1:' + server.address().port);
      await page.waitForFunction(() => window.map);
      const [m, a] = await page.evaluate(() => [$('menuAbout').textContent, $('aboutVersion').textContent]);
      assert.equal(m, menu + version, lang + ' : menu À propos');
      assert.equal(a, about.replace('{v}', version), lang + ' : version de la fiche À propos');
      await page.close();
    }
    console.log('À propos traduit avec la version ' + version + ' (en, fr) OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
