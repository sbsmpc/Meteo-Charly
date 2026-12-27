'use strict';
// #80 : mode d'emploi illustré. Les pages (app et GitHub Pages) correspondent à HELP.md et HELP.en.md, chaque
// capture existe aux deux endroits, les deux langues ont les mêmes rubriques, et l'aide s'ouvre dans l'app
// (menu ☰, liens contextuels), hors connexion, puis se referme avec le retour Android.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  { execFileSync } = require('node:child_process');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const { render } = require('../tools/help-pages');
const ROOT = path.resolve(__dirname, '..'),
  assets = path.join(ROOT, 'app/src/main/assets');

(async () => {
  let failed = false,
    browser,
    server;
  try {
    // 1. Pages à jour, identiques dans l'app et en ligne.
    execFileSync(process.execPath, [path.join(ROOT, 'tools/help-pages.js'), '--check'], { stdio: 'pipe' });
    for (const f of ['aide.html', 'aide-en.html'])
      assert.equal(fs.readFileSync(path.join(assets, f), 'utf8'), fs.readFileSync(path.join(ROOT, 'docs', f), 'utf8'));

    // 2. Mêmes rubriques et mêmes captures en français et en anglais ; chaque capture existe, aux deux endroits.
    const fr = render(fs.readFileSync(path.join(ROOT, 'HELP.md'), 'utf8')),
      en = render(fs.readFileSync(path.join(ROOT, 'HELP.en.md'), 'utf8'));
    const ids = r => [...r.body.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(ids(en), ids(fr), 'mêmes ancres fr / en');
    assert.deepEqual(en.images, fr.images, 'mêmes captures fr / en');
    assert.ok(fr.toc.length >= 10, fr.toc.length + ' rubriques');
    let weight = 0;
    for (const img of fr.images) {
      const a = path.join(assets, img),
        d = path.join(ROOT, 'docs', img);
      assert.ok(fs.existsSync(a) && fs.existsSync(d), 'capture manquante : ' + img);
      assert.ok(fs.readFileSync(a).equals(fs.readFileSync(d)), 'capture différente dans docs/ : ' + img);
      weight += fs.statSync(a).size;
    }
    const files = fs.readdirSync(path.join(assets, 'aide')).map(f => 'aide/' + f);
    assert.deepEqual(
      files.filter(f => !fr.images.includes(f)),
      [],
      'capture inutilisée'
    );
    assert.ok(weight < 1024 * 1024, 'captures : ' + Math.round(weight / 1024) + ' Ko (moins de 1 Mo dans l’APK)');
    // Liens internes vers une rubrique existante.
    for (const r of [fr, en])
      for (const [, a] of r.body.matchAll(/href="#([^"]+)"/g)) assert.ok(ids(r).includes(a), 'ancre absente : #' + a);

    // Page d'accueil du site (https://sbsmpc.github.io/Meteo-Charly/) : elle mène à l'aide, à la confidentialité
    // et au téléchargement, et chaque page locale qu'elle cite existe.
    const home = fs.readFileSync(path.join(ROOT, 'docs/index.html'), 'utf8');
    for (const target of ['aide.html', 'aide-en.html', 'privacy.html', 'privacy-en.html', 'releases/latest'])
      assert.ok(home.includes(target), 'accueil : lien vers ' + target);
    for (const [, local] of home.matchAll(/(?:href|src)="([^":#]+)"/g))
      assert.ok(fs.existsSync(path.join(ROOT, 'docs', local)), 'accueil : ' + local + ' absent de docs/');

    // 3. Dans l'app : menu ☰ › Aide, liens contextuels, retour Android. Tout le réseau est simulé.
    server = await serve(assets);
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page, {});
    await page.addInitScript(() => localStorage.setItem('charly-reduce-motion', 'true'));
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    const html = fs.readFileSync(path.join(assets, 'index.html'), 'utf8');
    for (const [, a] of html.matchAll(/data-help="([^"]+)"/g))
      assert.ok(a === 'haut' || ids(fr).includes(a), 'lien contextuel vers une rubrique absente : ' + a);

    await page.evaluate(() => $('menuOpen').click());
    await page.click('#helpOpen');
    await page.waitForFunction(() => $('helpDialog').open);
    const help = page.frameLocator('#helpFrame');
    await help.locator('h1').waitFor();
    assert.match(await help.locator('h1').innerText(), /Mode d'emploi/);
    assert.equal(await help.locator('.toc li').count(), fr.toc.length);
    // Les captures s'affichent (chargées depuis l'app, pas d'Internet).
    await help.locator('.toc a[href="#eau"]').click();
    const img = help.locator('#eau img');
    await img.waitFor();
    await page.waitForFunction(
      () => document.querySelector('#helpFrame').contentDocument.querySelector('#eau img')?.naturalWidth > 0
    );
    // Retour Android : l'aide se ferme, le menu reste.
    assert.equal(await page.evaluate(() => charlyBack()), true);
    assert.deepEqual(await page.evaluate(() => [$('helpDialog').open, $('menuDialog').open]), [false, true]);
    await page.evaluate(() => $('menuDialog').close());

    // Lien contextuel : Bouger › ? › « Tout savoir sur Bouger » ouvre la rubrique, au-dessus de Bouger.
    await page.evaluate(() => Charly.openHelp('bouger'));
    await page.waitForFunction(() => /#bouger$/.test(document.querySelector('#helpFrame').contentWindow.location.href));
    await page.click('#helpClose');
    assert.equal(await page.evaluate(() => $('helpDialog').open), false);
    assert.deepEqual(errors, []);
    console.log(
      'Aide (#80) : pages à jour, ' +
        fr.toc.length +
        ' rubriques, ' +
        fr.images.length +
        ' captures, ouverture dans l’app OK'
    );
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser?.close();
    server?.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
