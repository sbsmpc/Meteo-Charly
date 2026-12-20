#!/usr/bin/env node
'use strict';
/* #81 : traduire avec Poedit (ou tout éditeur gettext), une langue par fichier.
     node tools/i18n-po.js export   → po/en.po, po/de.po, po/es.po, po/it.po, po/nl.po (et po/charly.pot)
     node tools/i18n-po.js import   → app/src/main/assets/locales/xx.js depuis po/xx.po
   Le français (locales/fr.js) est la source : msgid = texte français, msgctxt = clé, msgstr = traduction.
   Les po/xx.po sont la référence des traductions ; locales/xx.js en est tiré. L'export met un po à jour avec le
   français actuel : traductions et marques « à revoir » (fuzzy) gardées, texte français changé depuis la
   traduction → « à revoir », clé disparue → retirée. L'en-tête est toujours réécrit : le nom et l'e-mail que
   Poedit y ajoute (Last-Translator) ne vont jamais dans le dépôt. L'import ignore les entrées vides ou à revoir. */
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const ROOT = path.resolve(__dirname, '..'),
  LOCALES = path.join(ROOT, 'app/src/main/assets/locales'),
  PO = path.join(ROOT, 'po'),
  LANGS = { en: 'English', de: 'Deutsch', es: 'Español', it: 'Italiano', nl: 'Nederlands' },
  PLURAL = 'nplurals=2; plural=(n != 1);'; // en, de, es, it, nl : forme 0 = « one », forme 1 = « other »

/** Lit un dictionnaire locales/xx.js (script classique qui appelle CharlyI18n.add) sans navigateur. */
function load(lang) {
  const file = path.join(LOCALES, lang + '.js'),
    dict = {};
  if (fs.existsSync(file))
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), { CharlyI18n: { add: (l, d) => Object.assign(dict, d) } });
  return dict;
}
const esc = s =>
  '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t') + '"';
const unesc = s => s.replace(/\\(["\\nt])/g, (m, c) => ({ n: '\n', t: '\t', '"': '"', '\\': '\\' })[c]);
const isPlural = v => v && typeof v === 'object';

function note(key, src) {
  const n = [];
  const s = JSON.stringify(src);
  if (/\{\w+\}/.test(s)) n.push('Variables entre accolades ({n}, {nom}…) : à garder telles quelles.');
  if (/<[a-z]/i.test(s)) n.push('Balises HTML (<b>, <a href=…>, <br>) : à garder, seul le texte se traduit.');
  if (key.endsWith('.aria')) n.push('Lu par le lecteur d’écran (aria-label), invisible.');
  if (/^ui\..+\.title$/.test(key)) n.push('Info-bulle (title).');
  if (key.endsWith('.placeholder')) n.push('Texte grisé dans un champ vide.');
  return n;
}

function exportPo() {
  const fr = load('fr');
  fs.mkdirSync(PO, { recursive: true });
  for (const lang of [null, ...Object.keys(LANGS)]) {
    const file = path.join(PO, lang ? lang + '.po' : 'charly.pot'),
      old = new Map(lang && fs.existsSync(file) ? parsePo(fs.readFileSync(file, 'utf8')).map(e => [e.msgctxt, e]) : []);
    const head = [
      '# Météo Charly — ' + (lang ? LANGS[lang] : 'modèle') + '. Source : français (locales/fr.js).',
      '# Ton de Charly : chaleureux, un brin d’humour, tutoiement (du, tú, tu, je).',
      '# Ne pas modifier msgctxt (la clé). Régénérer : node tools/i18n-po.js export',
      'msgid ""',
      'msgstr ""',
      esc('Project-Id-Version: Meteo Charly\\n').replace(/\\\\n/g, '\\n'),
      '"Language-Team: ' + (lang ? LANGS[lang] : '') + '\\n"',
      '"MIME-Version: 1.0\\n"',
      '"Content-Type: text/plain; charset=UTF-8\\n"',
      '"Content-Transfer-Encoding: 8bit\\n"',
      lang ? '"Language: ' + lang + '\\n"' : '"Language: \\n"',
      '"X-Source-Language: fr\\n"',
      '"Plural-Forms: ' + PLURAL + '\\n"',
      ''
    ];
    const body = [];
    let done = 0;
    for (const [key, src] of Object.entries(fr)) {
      const e = old.get(key) || {},
        id = isPlural(src) ? (src.one ?? src.other) : src,
        has = isPlural(src) ? e.msgstr0 || e.msgstr1 : e.msgstr,
        changed = has && (e.msgid !== id || (isPlural(src) && e.msgid_plural !== src.other));
      for (const c of note(key, src)) body.push('#. ' + c);
      if (has && (e.fuzzy || changed)) body.push('#, fuzzy');
      else if (has) done++;
      body.push('msgctxt ' + esc(key));
      if (isPlural(src)) {
        body.push('msgid ' + esc(id), 'msgid_plural ' + esc(src.other));
        body.push('msgstr[0] ' + esc(e.msgstr0 ?? ''), 'msgstr[1] ' + esc(e.msgstr1 ?? ''));
      } else body.push('msgid ' + esc(src), 'msgstr ' + esc(e.msgstr ?? ''));
      body.push('');
    }
    fs.writeFileSync(file, head.join('\n') + '\n' + body.join('\n'));
    console.log(
      '✓ ' + path.relative(ROOT, file) + (lang ? ' · ' + done + ' / ' + Object.keys(fr).length + ' traduites' : '')
    );
  }
}

/** Lecture d'un fichier .po (sous-ensemble utile : ctxt, id, id_plural, str, str[i], fuzzy). */
function parsePo(text) {
  const out = [];
  let e = null,
    field = null;
  const flush = () => {
    if (e && e.msgctxt != null) out.push(e);
    e = null;
  };
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) {
      flush();
      continue;
    }
    if (line.startsWith('#,')) {
      flush();
      e = { fuzzy: /\bfuzzy\b/.test(line) };
      continue;
    }
    if (line.startsWith('#')) continue;
    const m = line.match(/^(msgctxt|msgid_plural|msgid|msgstr(?:\[(\d)\])?)\s+"(.*)"$/);
    if (m) {
      e = e || {};
      field = m[2] != null ? 'msgstr' + m[2] : m[1];
      e[field] = unesc(m[3]);
    } else if (/^"(.*)"$/.test(line) && e && field) e[field] += unesc(line.slice(1, -1));
  }
  flush();
  return out;
}

function importPo() {
  const fr = load('fr');
  for (const lang of Object.keys(LANGS)) {
    const file = path.join(PO, lang + '.po');
    // Sans po/xx.po, un dictionnaire vide : l'app charge toujours les cinq fichiers.
    const dict = {},
      problems = [];
    for (const e of fs.existsSync(file) ? parsePo(fs.readFileSync(file, 'utf8')) : []) {
      const src = fr[e.msgctxt];
      if (src == null || e.fuzzy) continue;
      let v;
      if (isPlural(src)) {
        if (!e.msgstr0 || !e.msgstr1) continue;
        v = { one: e.msgstr0, other: e.msgstr1 };
      } else {
        if (!e.msgstr) continue;
        v = e.msgstr;
      }
      const vars = x => (JSON.stringify(x).match(/\{\w+\}/g) || []).sort().join();
      if (vars(v) !== vars(src)) {
        problems.push(e.msgctxt + ' : variables ' + vars(src) + ' attendues');
        continue;
      }
      dict[e.msgctxt] = v;
    }
    const keys = Object.keys(fr).filter(k => k in dict);
    const lines = keys.map(k => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(dict[k]));
    fs.writeFileSync(
      path.join(LOCALES, lang + '.js'),
      "'use strict';\n/* #81 : " +
        LANGS[lang] +
        ', tiré de po/' +
        lang +
        '.po par « node tools/i18n-po.js import » : ne pas modifier à la main. */\n' +
        "CharlyI18n.add('" +
        lang +
        "', " +
        (lines.length ? '{\n' + lines.join(',\n') + '\n}' : '{}') +
        ');\n'
    );
    console.log('✓ locales/' + lang + '.js · ' + keys.length + ' / ' + Object.keys(fr).length + ' traduites');
    for (const p of problems) console.log('  ⚠ ' + p);
  }
}

if (process.argv[2] === 'export') exportPo();
else if (process.argv[2] === 'import') importPo();
else console.log('Usage : node tools/i18n-po.js export | import');
