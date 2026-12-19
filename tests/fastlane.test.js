'use strict';
// #17 : métadonnées Fastlane (IzzyOnDroid, F-Droid, Play) valides et à jour de la version de l'app.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const root = path.join(__dirname, '..'),
  meta = path.join(root, 'fastlane/metadata/android'),
  manifest = fs.readFileSync(path.join(root, 'app/src/main/AndroidManifest.xml'), 'utf8'),
  code = manifest.match(/versionCode="(\d+)"/)[1];
const chars = f => [...fs.readFileSync(f, 'utf8').trim()].length;
// Largeur et hauteur d'un PNG (en-tête IHDR).
const size = f => {
  const b = fs.readFileSync(f);
  assert.equal(b.toString('latin1', 1, 4), 'PNG', f);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};
for (const lang of ['fr-FR', 'en-US']) {
  const d = path.join(meta, lang);
  const title = chars(path.join(d, 'title.txt')),
    short = chars(path.join(d, 'short_description.txt')),
    full = chars(path.join(d, 'full_description.txt'));
  assert.ok(title > 0 && title <= 30, lang + ' titre : ' + title);
  assert.ok(short > 0 && short <= 80, lang + ' description courte : ' + short);
  assert.ok(full > 0 && full <= 4000, lang + ' description : ' + full);
  const log = path.join(d, 'changelogs', code + '.txt');
  assert.ok(fs.existsSync(log), lang + ' : notes de la version ' + code + ' manquantes (changelogs/' + code + '.txt)');
  for (const f of fs.readdirSync(path.join(d, 'changelogs')))
    assert.ok(chars(path.join(d, 'changelogs', f)) <= 500, lang + ' ' + f + ' : 500 caractères au plus');
  assert.deepEqual(size(path.join(d, 'images/icon.png')), [512, 512]);
  assert.deepEqual(size(path.join(d, 'images/featureGraphic.png')), [1024, 500]);
}
// #44 : de 2 à 8 captures par langue (Google Play) ; la fiche anglaise reprend les captures françaises.
const pngs = lang =>
  fs
    .readdirSync(path.join(meta, lang, 'images/phoneScreenshots'))
    .filter(f => f.endsWith('.png'))
    .sort();
for (const lang of ['fr-FR', 'en-US']) {
  const list = pngs(lang);
  assert.ok(list.length >= 2 && list.length <= 8, lang + ' : ' + list.length + ' captures (2 à 8)');
  for (const f of list) {
    const [w, h] = size(path.join(meta, lang, 'images/phoneScreenshots', f));
    assert.ok(w >= 320 && h >= 320 && h / w >= 1.7 && h / w <= 2.4, f + ' : capture téléphone ' + w + ' × ' + h);
  }
}
assert.deepEqual(pngs('en-US'), pngs('fr-FR'), 'mêmes captures en anglais');
console.log('Métadonnées Fastlane : OK');
