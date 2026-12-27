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

  const load = l => {
    const d = {};
    require('node:vm').runInNewContext(fs.readFileSync(path.join(root, 'locales', l + '.js'), 'utf8'), {
      CharlyI18n: { add: (x, o) => Object.assign(d, o) }
    });
    return d;
  };
  const fr = load('fr'),
    fullEn =
      "CharlyI18n.add('en', " +
      JSON.stringify({
        ...Object.fromEntries(
          Object.entries(fr).map(([k, v]) => [
            k,
            typeof v === 'string' ? 'EN ' + v : { one: 'EN ' + v.one, other: 'EN ' + v.other }
          ])
        ),
        ...load('en')
      }) +
      ');';

  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const open = async locale => {
      const page = await browser.newPage({ viewport: { width: 390, height: 820 }, locale }),
        errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await mockNetwork(page, { lang: null });
      // Le mécanisme est testé avec un anglais complet, quel que soit l'avancement de po/en.po : les textes
      // anglais encore à traduire sont servis préfixés « EN ».
      await page.route('**/locales/en.js', r => r.fulfill({ contentType: 'text/javascript', body: fullEn }));
      await page.goto('http://127.0.0.1:' + server.address().port);
      await page.waitForFunction(() => typeof map?.getStyle === 'function' && map.getStyle());
      return { page, errors };
    };

    // 1. Téléphone en français : français. Téléphone en portugais (non proposé) : anglais.
    const { page, errors } = await open('fr-FR');
    const state = p => p.evaluate(() => [CharlyI18n.lang, CharlyI18n.locale, document.documentElement.lang] + '');
    assert.equal(await state(page), 'fr,fr-FR,fr');
    assert.equal(await page.evaluate(() => $('langSetting').hidden), false, 'réglage « Langue » dès deux langues');
    const de = await open('pt-PT');
    assert.equal(await state(de.page), 'en,en-GB,en');
    assert.equal(await de.page.locator('#exploreNav span').innerText(), 'Weather');
    // Textes envoyés à Java (notifications, messages) : ceux de la langue de l'appli, phénomènes en minuscule.
    const nat = p => p.evaluate(() => nativeTexts());
    const frNat = await nat(page),
      enNat = await nat(de.page);
    assert.equal(frNat['kind.wind'], 'rafales');
    assert.equal(frNat['when.today'], 'dès {h}');
    assert.deepEqual(frNat['photos.unreadable'], {
      one: 'Une photo n’a pas pu être lue.',
      other: '{n} photos n’ont pas pu être lues.'
    });
    assert.deepEqual(Object.keys(enNat), Object.keys(frNat));
    assert.equal(enNat['when.today'], await de.page.evaluate(() => CharlyI18n.raw('alert.from')));
    assert.notEqual(enNat['when.today'], 'dès {h}');
    // Heure de la journée : « 14 h » en français, « 2 PM » en anglais (listes, alertes, Bouger, notifications).
    const clocks = p =>
      p.evaluate(() => [CharlyI18n.clock(14), CharlyI18n.clock(14, 30), CharlyI18n.clock(0), CharlyI18n.hourShort(9)]);
    assert.deepEqual(await clocks(page), ['14 h', '14 h 30', '0 h', '09h']);
    assert.deepEqual(await clocks(de.page), ['2 PM', '2:30 PM', '12 AM', '9 AM']);
    assert.equal(enNat.hours[14], '2 PM');
    assert.equal(frNat.hours[14], '14 h');

    // 2. Rendu identique : chaque texte balisé de index.html est exactement celui de locales/fr.js.
    // Espaces de mise en forme du HTML ignorés : le navigateur les fond à l'affichage.
    const drift = await page.evaluate(async () => {
      const src = new DOMParser().parseFromString(await (await fetch('./index.html')).text(), 'text/html'),
        out = [];
      for (const el of src.querySelectorAll('[data-i18n]'))
        if (el.textContent.replace(/\s+/g, ' ').trim() !== CharlyI18n.raw(el.dataset.i18n, 'fr').replace(/\s+/g, ' '))
          out.push(el.dataset.i18n);
      for (const el of src.querySelectorAll('[data-i18n-html]'))
        if (el.innerHTML.replace(/\s+/g, ' ').trim() !== CharlyI18n.raw(el.dataset.i18nHtml, 'fr'))
          out.push(el.dataset.i18nHtml);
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
      'Plus : véhicule, solaire, aide, réglages'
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

    // 4. Néerlandais traduit à 10 % : pas encore imposé (anglais en attendant), mais proposé avec son taux.
    const en = await open('nl-NL');
    const partial = await en.page.evaluate(() => {
      const fr = Object.keys(CharlyI18n.dump('fr')),
        few = Object.fromEntries(fr.slice(-Math.ceil(fr.length / 10)).map(k => [k, 'NL ' + k]));
      CharlyI18n.add('nl', few);
      CharlyI18n.start();
      return [CharlyI18n.lang, $('langSetting').hidden, [...$('langSelect').options].map(o => o.textContent).at(-1)];
    });
    assert.deepEqual(partial, ['en', false, 'Nederlands · 10 %']);
    // Traduit à 80 % et plus : la langue du téléphone l'emporte ; variables, pluriels ; secours en anglais.
    const r = await en.page.evaluate(() => {
      const fr = CharlyI18n.dump('fr');
      // Les textes du début (barre, « Automatique ») restent non traduits : le secours se voit.
      const keys = Object.keys(fr).slice(-Math.ceil(Object.keys(fr).length * 0.8));
      CharlyI18n.add('nl', Object.fromEntries(keys.map(k => [k, 'NL'])));
      CharlyI18n.add('nl', {
        'test.spots': { one: '{n} spot bij {name}', other: '{n} spots bij {name}' },
        'settings.language': 'Taal'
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
      lang: 'nl',
      locale: 'nl-NL',
      html: 'nl',
      one: '1 spot bij Col',
      many: '1.234 spots bij Col',
      fallback: 'Water',
      missing: 'nope.key',
      title: 'Taal',
      options: [
        ':Auto (phone language)',
        'fr:Français',
        'en:English',
        'de:Deutsch',
        'es:Español',
        'it:Italiano',
        'nl:Nederlands'
      ] // #120 : allemand, espagnol et italien traduits
    });
    await en.page.evaluate(() => $('menuOpen').click());
    await en.page.locator('#settingsOpen').click();
    assert.equal(await en.page.locator('#langSetting').isVisible(), true);
    // Forcer le français recharge l'app en français.
    await en.page.locator('#langSelect').selectOption('fr');
    await en.page.waitForFunction(
      () => typeof map?.getStyle === 'function' && map.getStyle() && CharlyI18n.lang === 'fr'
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

    // 6. Langues partielles permises, mais pas de clé inconnue du français ni de variable différente.
    const gaps = await page.evaluate(() => {
      const out = [],
        vars = v =>
          JSON.stringify(v)
            .match(/\{\w+\}/g)
            ?.sort() + '';
      for (const l of CharlyI18n.available())
        for (const k of Object.keys(CharlyI18n.dump('fr'))) {
          const v = CharlyI18n.dump(l)[k];
          if (v != null && vars(v) !== vars(CharlyI18n.dump('fr')[k])) out.push(l + ' : ' + k + ' variables');
        }
      for (const l of CharlyI18n.SUPPORTED)
        for (const k of Object.keys(CharlyI18n.dump(l)))
          if (!(k in CharlyI18n.dump('fr'))) out.push(l + ' : ' + k + ' inconnue');
      return out;
    });
    assert.deepEqual(gaps, []);

    assert.deepEqual([...errors, ...de.errors, ...en.errors], []);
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
