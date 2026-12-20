'use strict';
// #81 (étape 1) : fondation des traductions. Rien ne change à l'écran : le français de index.html et celui de
// locales/fr.js sont identiques ; la langue suit le téléphone dès qu'un dictionnaire existe (sinon anglais,
// sinon français) ; pluriels, variables et formats suivent la langue ; plus de « fr-FR » codé en dur.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

(async () => {
  // Formats : la locale passe par CharlyI18n partout (seul repli : limits.js hors de l'app).
  for (const f of fs.readdirSync(root).filter(f => f.endsWith('.js') && f !== 'i18n.js')) {
    const lines = fs
      .readFileSync(path.join(root, f), 'utf8')
      .split('\n')
      .filter(l => /fr-FR/.test(l) && !/typeof CharlyI18n/.test(l));
    assert.deepEqual(lines, [], f + ' : locale « fr-FR » codée en dur');
  }

  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const open = async locale => {
      const page = await browser.newPage({ viewport: { width: 390, height: 820 }, locale }),
        errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await mockNetwork(page);
      await page.goto('http://127.0.0.1:' + server.address().port);
      await page.waitForFunction(() => typeof window.map?.getStyle === 'function' && map.getStyle());
      return { page, errors };
    };

    // 1. Téléphone en allemand, seul le français existe : tout reste en français, pas de réglage « Langue ».
    const { page, errors } = await open('de-DE');
    assert.equal(
      await page.evaluate(() => [CharlyI18n.lang, CharlyI18n.locale, document.documentElement.lang] + ''),
      'fr,fr-FR,fr'
    );
    assert.equal(await page.evaluate(() => $('langSetting').hidden), true);

    // 2. Rendu identique : chaque texte balisé de index.html est exactement celui de locales/fr.js.
    // Espaces de mise en forme du HTML ignorés : le navigateur les fond à l'affichage.
    const drift = await page.evaluate(async () => {
      const src = new DOMParser().parseFromString(await (await fetch('./index.html')).text(), 'text/html'),
        out = [];
      for (const el of src.querySelectorAll('[data-i18n]'))
        if (el.textContent.replace(/\s+/g, ' ').trim() !== CharlyI18n.raw(el.dataset.i18n, 'fr'))
          out.push(el.dataset.i18n);
      for (const [d, a] of [
        ['i18nAria', 'aria-label'],
        ['i18nTitle', 'title'],
        ['i18nPlaceholder', 'placeholder']
      ])
        for (const el of src.querySelectorAll('*'))
          if (el.dataset[d] && el.getAttribute(a) !== CharlyI18n.raw(el.dataset[d], 'fr')) out.push(el.dataset[d]);
      return out;
    });
    assert.deepEqual(drift, [], 'index.html et locales/fr.js divergent');
    assert.equal(await page.locator('#exploreNav span').innerText(), 'Météo');
    assert.equal(
      await page.locator('#menuOpen').getAttribute('aria-label'),
      'Plus : mes spots, alertes, véhicule, réglages, aide'
    );

    // 3. Choix de la langue (pure).
    const pick = (...a) => page.evaluate(a => CharlyI18n.pick(...a), a);
    assert.equal(await pick(['de-AT', 'fr'], ['fr'], null), 'fr');
    assert.equal(await pick(['pt-BR'], ['fr', 'en'], null), 'en', 'langue absente : anglais');
    assert.equal(await pick(['pt-BR'], ['fr'], null), 'fr', 'sans anglais : français');
    assert.equal(await pick(['nl_BE', 'en'], ['fr', 'en', 'nl'], null), 'nl');
    assert.equal(await pick(['NL-be'], ['fr', 'en', 'nl'], 'fr'), 'fr', 'choix forcé');
    assert.equal(await pick(['es-ES'], ['fr', 'en', 'es'], 'de'), 'es', 'choix forcé indisponible : téléphone');
    assert.equal(await pick(['fr-CA', 'en'], ['fr', 'en'], null), 'fr');

    // 4. Un deuxième dictionnaire : la langue du téléphone (anglais) l'emporte ; variables, pluriels, secours.
    const en = await open('en-US');
    const r = await en.page.evaluate(() => {
      CharlyI18n.add('en', {
        'test.spots': { one: '{n} spot near {name}', other: '{n} spots near {name}' },
        'settings.language': 'Language'
      });
      CharlyI18n.start();
      return {
        lang: CharlyI18n.lang,
        locale: CharlyI18n.locale,
        html: document.documentElement.lang,
        one: tr('test.spots', { n: 1, name: 'Col' }),
        many: tr('test.spots', { n: 1234, name: 'Col' }),
        fallback: tr('nav.water'),
        missing: tr('nope.key'),
        title: document.querySelector('#langSetting h3').textContent,
        options: [...document.querySelectorAll('#langSelect option')].map(o => o.value + ':' + o.textContent)
      };
    });
    assert.deepEqual(r, {
      lang: 'en',
      locale: 'en-GB',
      html: 'en',
      one: '1 spot near Col',
      many: '1,234 spots near Col',
      fallback: 'Eau',
      missing: 'nope.key',
      title: 'Language',
      options: [':Automatique (langue du téléphone)', 'fr:Français', 'en:English']
    });
    await en.page.locator('#menuOpen').click();
    assert.equal(await en.page.locator('#langSetting').isVisible(), true);
    // Forcer le français recharge l'app en français.
    await en.page.locator('#langSelect').selectOption('fr');
    await en.page.waitForFunction(
      () => typeof window.map?.getStyle === 'function' && map.getStyle() && CharlyI18n.lang === 'fr'
    );
    assert.equal(await en.page.evaluate(() => localStorage.getItem('charly-lang')), '"fr"');

    // 5. Pluriels et nombres en français.
    assert.deepEqual(
      await page.evaluate(() => {
        CharlyI18n.add('fr', { 'test.n': { one: '{n} lieu', other: '{n} lieux' } });
        return [tr('test.n', { n: 0 }), tr('test.n', { n: 1 }), tr('test.n', { n: 2 }), CharlyI18n.num(1234.5)];
      }),
      ['0 lieu', '1 lieu', '2 lieux', '1\u202f234,5']
    );

    // 6. Toutes les langues ont les clés du français, avec les mêmes variables.
    const gaps = await page.evaluate(() => {
      const out = [],
        vars = v =>
          JSON.stringify(v)
            .match(/\{\w+\}/g)
            ?.sort() + '';
      for (const l of CharlyI18n.available())
        for (const k of Object.keys(CharlyI18n.dump('fr'))) {
          const v = CharlyI18n.dump(l)[k];
          if (v == null) out.push(l + ' : ' + k + ' manquante');
          else if (vars(v) !== vars(CharlyI18n.dump('fr')[k])) out.push(l + ' : ' + k + ' variables');
        }
      return out;
    });
    assert.deepEqual(gaps, []);

    assert.deepEqual([...errors, ...en.errors], []);
    console.log('OK — traductions (fondation) : rendu identique, choix de la langue, pluriels, formats');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
