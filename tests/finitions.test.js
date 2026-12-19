'use strict';
// #82 : version finale pour le Store. Aucun texte de remplissage ni fonction annoncée « bientôt » dans l'interface
// et la fiche ; tous les liens sont en HTTPS ; la liste des liens vérifiés par tools/check-links.js est complète.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const { collect, pages, sources } = require('../tools/check-links');
const ROOT = path.resolve(__dirname, '..');

(async () => {
  try {
    // 1. Textes de remplissage et fonctions inachevées, dans ce que l'utilisateur ou l'examinateur peut lire.
    const files = sources().filter(f => !/(README|CHANGELOG)\.md$/.test(f));
    const BAD =
      /\b(TODO|FIXME|XXX|lorem|ipsum)\b|bientôt disponible|prochainement|à venir|en construction|coming soon|work in progress/i;
    const found = [];
    for (const f of files)
      fs.readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => BAD.test(line) && found.push(path.relative(ROOT, f) + ':' + (i + 1) + ' ' + line.trim()));
    assert.deepEqual(found, [], 'texte de remplissage');

    // 2. Liens : tous en HTTPS (sauf l'espace de noms GPX, qui n'est jamais ouvert).
    const all = collect();
    const http = [...all.keys()].filter(u => u.startsWith('http:') && !u.startsWith('http://www.topografix.com/GPX/'));
    assert.deepEqual(http, [], 'liens en clair');

    // 3. Les pages à vérifier en ligne : l'À propos, les licences des données, la politique de confidentialité.
    const list = pages(all).map(([u]) => u);
    for (const u of [
      'https://www.openstreetmap.org/copyright',
      'https://open-meteo.com/',
      'https://sbsmpc.github.io/Meteo-Charly/privacy.html',
      'https://github.com/sbsmpc/Meteo-Charly/issues'
    ])
      assert.ok(list.includes(u), 'lien vérifié : ' + u);
    // … mais pas les adresses d'API ni les préfixes complétés par le code.
    for (const u of list) assert.doesNotMatch(u, /[?=&]$|\/v1\/|\/api\b|\.local\b/, 'pas une page : ' + u);
    assert.ok(list.length >= 15, list.length + ' liens');
    // Nos pages GitHub Pages se vérifient dans docs/ (publiées à la fusion), sans réseau.
    const { check } = require('../tools/check-links');
    const own = await check('https://sbsmpc.github.io/Meteo-Charly/aide.html'),
      missing = await check('https://sbsmpc.github.io/Meteo-Charly/absente.html');
    assert.deepEqual([own.ok, missing.dead], [true, true], 'pages du dépôt');
    console.log('Finitions (#82) : pas de remplissage, HTTPS, ' + list.length + ' liens à vérifier OK');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  }
})();
