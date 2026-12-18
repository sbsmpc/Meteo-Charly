'use strict';
// Notes de release tirées du CHANGELOG (tools/release-notes.js), utilisées par les deux workflows de release.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  { execFileSync } = require('node:child_process');
const { section, notes } = require('../tools/release-notes');

const CL = '# Historique\n\n## 4.1 — Titre\n- a\n\n## 4.0.2 — Autre\n- b\n- c\n\n## 4.0.1 — Vieux\n- d\n';
assert.equal(section(CL, '4.0.2'), '- b\n- c');
assert.equal(section(CL, '4.0.1'), '- d', 'dernière section');
assert.equal(section(CL, '4.0'), '', '« 4.0 » ne prend pas « 4.0.2 »');
assert.equal(section(CL, '4.1'), '- a');

const n = notes(CL, '4.0.2');
assert.match(n, /^- b\n- c\n\n---\nVérifier le téléchargement : `sha256sum -c Meteo-Charly-4\.0\.2\.apk\.sha256`\n$/);
assert.match(notes(CL, '9.9'), /^Voir CHANGELOG\.md\./);
assert.match(notes(CL, '4.0.2', { unsigned: true }), /^> ⚠️ \*\*Brouillon : APK NON SIGNÉ/);
const a = notes(CL, '4.0.2', { attach: true });
assert.match(a, /^<!-- Avant « Publish » : joindre Meteo-Charly-4\.0\.2\.apk .*\.sha256\. -->\n\n- b/);

// Le vrai CHANGELOG a bien une section pour la version de l'app.
const root = path.join(__dirname, '..'),
  version = fs
    .readFileSync(path.join(root, 'app/src/main/AndroidManifest.xml'), 'utf8')
    .match(/versionName="([^"]+)"/)[1];
const out = execFileSync(process.execPath, [path.join(root, 'tools/release-notes.js'), version], { encoding: 'utf8' });
assert.doesNotMatch(out, /^Voir CHANGELOG/, 'section « ## ' + version + ' » présente dans CHANGELOG.md');
assert.throws(() =>
  execFileSync(process.execPath, [path.join(root, 'tools/release-notes.js'), 'v1'], { stdio: 'ignore' })
);
console.log('Notes de release : OK');
