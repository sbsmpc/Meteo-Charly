'use strict';
// #81 : traduire avec Poedit. Aller-retour po ↔ locales, marque « à revoir », nom et e-mail du traducteur jamais
// repris, variable oubliée refusée, et dépôt à jour (po/ et locales/ conformes à fr.js).
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  { execFileSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..'),
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'charly-po-'));
const run = (cwd, cmd) => execFileSync('node', ['tools/i18n-po.js', cmd], { cwd, encoding: 'utf8' });
try {
  // Une clé par sens : le même texte français sous deux clés obligerait à le traduire deux fois. Un même mot
  // de sens différent (accord, contexte) peut garder deux clés : l'ajouter à SAME avec la raison.
  const SAME = {
      'spots.undo': 'Annuler une suppression (Undo), pas une question (Cancel)',
      'time.clock': 'Heure de la journée (14 h → 14:00), pas une durée (3 h → 3 hr)',
      'time.hm': 'Durée (1 h 05 → 1 hr 05), pas l’heure de la journée (time.clockHM : 8 h 05 → 8:05)'
    },
    fr = {};
  require('node:vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'app/src/main/assets/locales/fr.js'), 'utf8'), {
    CharlyI18n: { add: (l, d) => Object.assign(fr, d) }
  });
  const seen = new Map(),
    twice = [];
  for (const [k, v] of Object.entries(fr)) {
    const s = JSON.stringify(v);
    if (seen.has(s) && !SAME[k]) twice.push(seen.get(s) + ' = ' + k);
    else seen.set(s, k);
  }
  assert.deepEqual(twice, [], 'même texte français sous deux clés : réutiliser la première');
  // Chaque tr('clé') écrit en toutes lettres dans le code existe en français (sinon la clé s'afficherait).
  const assets = path.join(ROOT, 'app/src/main/assets'),
    unknown = [];
  for (const f of fs.readdirSync(assets).filter(f => f.endsWith('.js') && f !== 'i18n.js'))
    for (const [, k] of fs.readFileSync(path.join(assets, f), 'utf8').matchAll(/\btr\('([\w.]+)'[,)]/g))
      if (!(k in fr)) unknown.push(f + ' : ' + k);
  assert.deepEqual(unknown, [], 'clé absente de locales/fr.js');
  // Textes de Java : chaque clé envoyée par NATIVE_TEXTS (app.js) existe, et le français de secours écrit en Java
  // est celui de fr.js (minuscule pour les phénomènes, « rafales 70 km/h »). Rien d'oublié dans un sens ni l'autre.
  const nat = {};
  for (const [, k, v] of fs
    .readFileSync(path.join(assets, 'app.js'), 'utf8')
    .match(/const NATIVE_TEXTS = \{([^}]+)\}/)[1]
    .matchAll(/'?([\w.]+)'?: '([\w.]+)'/g))
    nat[k] = v;
  const javaDir = path.join(ROOT, 'app/src/main/java/fr/meteoch/charly'),
    used = new Set(),
    wrong = [];
  const lower = v => v.charAt(0).toLowerCase() + v.slice(1);
  for (const f of fs.readdirSync(javaDir)) {
    const src = fs.readFileSync(path.join(javaDir, f), 'utf8');
    for (const [, kind, k, rest] of src.matchAll(
      /Texts\.(get|plural)\(\w+(?:\.this)?, ?"([\w.]+)", ?((?:"(?:[^"\\]|\\.)*"|\([^()]*\)|[^()"])*)\)/g
    )) {
      used.add(k);
      const lits = [...rest.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(m => m[1]),
        v = fr[nat[k]],
        want = kind === 'plural' ? [v?.one, v?.other] : [k.startsWith('kind.') ? lower(String(v)) : v],
        got = lits.slice(0, want.length);
      if (!nat[k] || !(nat[k] in fr)) wrong.push(f + ' : ' + k + ' absente de NATIVE_TEXTS ou de fr.js');
      else if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(f + ' : ' + k + ' ' + got + ' ≠ ' + want);
    }
    assert.doesNotMatch(
      src.replace(/Texts\.(get|plural)\([^;]*/g, '').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ''),
      /"[^"]*[éèàù«»’][^"]*"/,
      f + ' : texte français hors de Texts.get'
    );
  }
  for (const k of Object.keys(nat)) if (!used.has(k)) wrong.push('NATIVE_TEXTS : ' + k + ' inutilisée en Java');
  assert.deepEqual(wrong, [], 'textes de Java');

  // Le dépôt est à jour : réexporter et réimporter ne change rien.
  const before = [
    'po/en.po',
    'po/nl.po',
    'po/charly.pot',
    'app/src/main/assets/locales/en.js',
    'app/src/main/assets/locales/nl.js'
  ].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8'));
  fs.mkdirSync(path.join(tmp, 'tools'));
  fs.mkdirSync(path.join(tmp, 'app/src/main/assets/locales'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'po'), path.join(tmp, 'po'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'tools/i18n-po.js'), path.join(tmp, 'tools/i18n-po.js'));
  fs.copyFileSync(
    path.join(ROOT, 'app/src/main/assets/locales/fr.js'),
    path.join(tmp, 'app/src/main/assets/locales/fr.js')
  );
  run(tmp, 'export');
  run(tmp, 'import');
  assert.deepEqual(
    [
      'po/en.po',
      'po/nl.po',
      'po/charly.pot',
      'app/src/main/assets/locales/en.js',
      'app/src/main/assets/locales/nl.js'
    ].map(f => fs.readFileSync(path.join(tmp, f), 'utf8')),
    before,
    'po/ ou locales/ pas à jour : node tools/i18n-po.js export puis import'
  );

  // Traductions faites dans Poedit (avec son en-tête Last-Translator), sur une langue encore vide.
  const po = path.join(tmp, 'po/nl.po');
  let text = fs.readFileSync(po, 'utf8');
  const set = (key, msgstr, fuzzy) => {
    const re = new RegExp('(msgctxt "' + key.replace(/\./g, '\\.') + '"\\nmsgid ".*"\\n)msgstr ""');
    assert.match(text, re, key);
    text = text.replace(re, (m, a) => (fuzzy ? '' : '') + a + 'msgstr ' + JSON.stringify(msgstr));
    if (fuzzy) text = text.replace('msgctxt "' + key + '"', '#, fuzzy\nmsgctxt "' + key + '"');
  };
  set('nav.weather', 'Weather');
  set('nav.night', 'Sleep', true);
  set('ui.locAsk.6', '<b>Move</b>: is the extra sun worth the drive?');
  text = text.replace('"Language: nl\\n"', '"Language: nl\\n"\n"Last-Translator: Jo <jo@example.org>\\n"');
  fs.writeFileSync(po, text);
  // Une variable oubliée est refusée (clé de test ajoutée au français).
  const frFile = path.join(tmp, 'app/src/main/assets/locales/fr.js');
  fs.writeFileSync(
    frFile,
    fs.readFileSync(frFile, 'utf8').replace("'app.nameCaps'", "'test.vars': 'Il y a {n} spots',\n  'app.nameCaps'")
  );
  run(tmp, 'export');
  text = fs.readFileSync(po, 'utf8');
  set('test.vars', 'There are spots');
  fs.writeFileSync(po, text);
  const out = run(tmp, 'import');
  assert.match(out, /locales\/nl\.js · 2 \/ \d+ traduites/);
  assert.match(out, /⚠ test\.vars : variables \{n\} attendues/);
  const en = fs.readFileSync(path.join(tmp, 'app/src/main/assets/locales/nl.js'), 'utf8');
  assert.match(en, /"nav\.weather": "Weather"/);
  assert.match(en, /"ui\.locAsk\.6": "<b>Move<\/b>: is the extra sun worth the drive\?"/);
  assert.doesNotMatch(en, /Sleep|There are/, 'à revoir ou variable oubliée : pas dans l’app');

  // Réexport : traductions et « à revoir » gardés, e-mail retiré ; français modifié → « à revoir ».
  fs.writeFileSync(
    frFile,
    fs.readFileSync(frFile, 'utf8').replace("'nav.weather': 'Météo'", "'nav.weather': 'La météo'")
  );
  run(tmp, 'export');
  text = fs.readFileSync(po, 'utf8');
  assert.doesNotMatch(text, /jo@example\.org|Last-Translator/);
  assert.match(text, /#, fuzzy\nmsgctxt "nav\.night"\nmsgid "Dormir"\nmsgstr "Sleep"/);
  assert.match(text, /#, fuzzy\nmsgctxt "nav\.weather"\nmsgid "La météo"\nmsgstr "Weather"/);
  assert.match(text, /msgctxt "ui\.locAsk\.6"\nmsgid ".*"\nmsgstr "<b>Move<\/b>/);
  console.log('OK — traductions Poedit : aller-retour, « à revoir », e-mail retiré, variables vérifiées');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
